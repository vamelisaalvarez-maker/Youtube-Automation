import { z } from "zod";
import type { BrollMatch } from "@/lib/cinema";
import { getCredential } from "@/lib/credentials";
import { errorText } from "@/lib/errors";
import { words } from "@/lib/format";
import type { Scene } from "@/lib/types";
import type { JobContext } from "@/jobs/queue";
import { asData, generate } from "@/providers/llm";
import { searchStock } from "@/providers/media";
import { listAssets } from "../assets";
import { getItem } from "../channels";
import { latestScript } from "../scripts";
import { UserError } from "@/lib/errors";
import { patchScene } from "./scenes";

const stem = (w: string) => w.replace(/(?:ing|ed|es|s)$/, "");
const GENERIC = new Set(["footage", "shot", "show", "scene", "video", "image", "photo", "clip", "stock", "illustration", "simple", "flat", "text", "step", "part", "close", "wide", "view", "camera"]);
const termsOf = (s: string) => [...new Set(words(s).filter((w) => !GENERIC.has(w) && w.length > 2).map(stem))];
/** What should be visible counts most, then the subject, then what is said. */
export const wantedTerms = (s: Scene) => { const m = new Map<string, number>(); for (const [text, w] of [[s.footage, 3], [s.shot?.subject ?? "", 3], [s.shot?.description ?? "", 2], [s.visualPrompt, 1.5], [s.heading, 1.5], [s.narration, 1]] as const) for (const t of termsOf(text)) m.set(t, Math.max(m.get(t) ?? 0, w)); return m; };
export const stockQuery = (s: Scene) => { const top = words(s.footage.split(/[.;]/)[0]).filter((w) => !GENERIC.has(w)).slice(0, 4); return (top.length ? top : words(s.shot?.subject || s.heading).slice(0, 4)).join(" "); };
/** 0 to 100, with the reason. Rules only compare words: they can't see the picture. */
export function relevance(s: Scene, title: string, kind: "image" | "video") {
  const want = wantedTerms(s), have = new Set(termsOf(title)), hits = [...want].filter(([t]) => have.has(t)).sort((a, b) => b[1] - a[1]);
  if (!hits.length) return { score: 0, why: "No shared words. Look at it before using it" };
  const got = hits.reduce((n, [, w]) => n + w, 0), full = [...want.values()].sort((a, b) => b - a).slice(0, 4).reduce((n, w) => n + w, 0);
  return { score: Math.round(Math.min(1, got / full) * 90 + (kind === "video" ? 10 : 0)), why: `Matches ${hits.slice(0, 4).map(([t]) => t).join(", ")}${kind === "video" ? ", and it moves" : ""}` };
}
export async function matchBroll({ job, progress }: JobContext) {
  const channelId = job.channelId!, itemId = job.itemId!, { scene: n } = z.object({ scene: z.coerce.number().int().min(0) }).parse(job.payload);
  const [item, script, assets, pexels] = await Promise.all([getItem(channelId, itemId), latestScript(itemId), listAssets(channelId), getCredential("PEXELS_API_KEY")]), s = script?.content.scenes[n];
  if (!s) throw new UserError("That scene no longer exists.");
  const q = stockQuery(s), portrait = item.format === "short", notes: string[] = [];
  const found: Omit<BrollMatch, "score" | "why">[] = assets.filter((a) => (a.kind === "image" || a.kind === "video") && !a.simulated).map((a) => ({ provider: "library", kind: a.kind as "image" | "video", id: a.id, q, title: a.name, preview: `/api/media/asset/${a.id}`, license: a.license, sourceUrl: a.sourceUrl ?? "" }));
  await progress(`Searching for "${q}"`);
  if (q) await Promise.all((pexels ? [["pexels", "video"], ["pexels", "image"], ["openverse", "image"]] as const : [["openverse", "image"]] as const).map(async ([provider, kind]) => {
    try { found.push(...(await searchStock(provider, q, kind, portrait)).map((h) => ({ provider, kind, id: h.id, q, title: h.title, preview: h.preview, license: h.license, sourceUrl: h.sourceUrl }))); } catch (e) { notes.push(errorText(e).slice(0, 160)); }
  }));
  let ranked: BrollMatch[] = found.map((f) => ({ ...f, ...relevance(s, `${f.title}`, f.kind) })).filter((f) => f.provider !== "library" || f.score >= 25).sort((a, b) => b.score - a.score).slice(0, 24);
  if (ranked.length) {
    await progress("Judging how well each one fits");
    const { data, provenance } = await generate({
      task: "broll.match", schema: z.object({ scores: z.array(z.object({ n: z.number().int(), score: z.number().describe("0 to 100"), why: z.string().describe("At most 15 words") })) }),
      prompt: `Judge how well each candidate picture or clip illustrates what the narrator says in this scene. You only have titles, so score vague titles low. Prefer literal, specific matches over decoration, and give 0 to anything that would mislead.\n${asData("scene", { say: s.narration, show: s.footage, shot: s.shot?.description ?? "" })}\n${asData("candidates", ranked.map((r, i) => ({ n: i, title: r.title, kind: r.kind })))}`,
      simulate: () => ({ scores: [] }),
    });
    if (provenance === "live") ranked = ranked.map((r, i) => { const x = data.scores.find((y) => y.n === i); return x ? { ...r, score: Math.max(0, Math.min(100, Math.round(x.score))), why: x.why.slice(0, 160) } : r; }).sort((a, b) => b.score - a.score);
  }
  await patchScene(channelId, itemId, n, (x) => { x.matches = ranked.slice(0, 8); });
  if (!ranked.length && notes.length) throw new UserError(`Nothing found in your library, and stock search failed: ${notes[0]}`);
  return `${Math.min(8, ranked.length)} suggestions for scene ${n + 1}${notes.length ? `. One library didn't answer: ${notes[0]}` : ""}`;
}
