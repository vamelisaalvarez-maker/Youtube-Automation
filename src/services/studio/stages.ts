import type { loadPackage } from "../package";
import type { listGenerations } from "./budget";
import { sceneHash, storyboardApproval } from "./scenes";
import { planOf, PRESETS } from "@/lib/cinema";

export type Stage = { name: string; state: "done" | "now" | "waiting" | "problem"; note: string; href: string };
type Input = { p: Awaited<ReturnType<typeof loadPackage>>; board: Awaited<ReturnType<typeof storyboardApproval>>; generations: Awaited<ReturnType<typeof listGenerations>>; hasNiche: boolean; checked: boolean; published: boolean; qc: string | null };
/** Where a video stands, read from what exists. Nothing here is ticked by hand. */
export function stagesOf({ p, board, generations, hasNiche, checked, published, qc }: Input): Stage[] {
  const { item, script, render, thumbnail, meta } = p, plan = planOf(item.plan), scenes = script?.content.scenes ?? [], q = `?item=${item.id}`, studio = (v: string) => `/studio${q}&view=${v}`, n = scenes.length, out: Stage[] = [];
  const add = (name: string, done: boolean, note: string, href: string, problem = false) => out.push({ name, state: problem ? "problem" : done ? "done" : "waiting", note, href });
  const directed = scenes.filter((s) => s.shot).length, approvedScenes = scenes.filter((s) => s.approved === sceneHash(s)).length, stuck = generations.filter((g) => g.status === "unknown").length, failed = generations.filter((g) => g.status === "failed").length, cards = scenes.filter((s) => !s.assetId).length, fresh = !!render && render.scriptId === script?.id;
  const claims = script?.factCheck?.claims.filter((c) => !c.resolved).length ?? 0;
  add("Topic", item.status !== "idea", item.status === "idea" ? "Approve the idea" : item.title, `/ideas?id=${item.id}`);
  add("Audience", hasNiche && !!item.brief.audience, item.brief.audience || "Describe who it is for", `/ideas?id=${item.id}`);
  add("Research and facts", !!script?.factCheck && !claims && !script.content.needsFactCheck, claims ? `${claims} open claims` : script?.factCheck ? "Checked" : "Run the fact check", `/scripts${q}`, claims > 0);
  add("Script", p.scriptApproved, p.scriptApproved ? "Approved" : script ? "Needs your approval" : "Not written yet", `/scripts${q}`);
  add("Story and opening", !!plan.hookType, plan.hookType ? "Opening chosen" : "Choose an opening", studio("story"));
  add("Storyboard", !!board, board ? "Approved" : directed ? `${approvedScenes} of ${n} scenes approved` : "Needs direction", studio("board"));
  add("Visual direction", n > 0 && directed === n, n ? `${directed} of ${n} scenes directed` : "Write the script first", studio("board"));
  add("Footage and images", n > 0 && cards < n && !stuck, stuck ? `${stuck} request${stuck > 1 ? "s" : ""} without a clear answer` : n ? `${n - cards} of ${n} scenes have footage, the rest use graphics${failed ? `. ${failed} failed` : ""}` : "Write the script first", stuck ? studio("costs") : studio("board"), stuck > 0);
  add("Narration", scenes.some((s) => s.voiceAssetId) || p.channel.brand.voiceProvider !== "local", scenes.some((s) => s.voiceAssetId) ? "Your own recordings" : p.channel.brand.voiceProvider === "local" ? "Draft voice only" : "Natural voice", studio("sound"));
  add("Music and effects", plan.music !== "none" || scenes.some((s) => s.sfx || s.sfxAssetId), plan.music === "none" ? "No music" : "Chosen", studio("sound"));
  add("Timeline", scenes.some((s) => s.layers?.length || s.graphics?.length || s.hold), "Layers, graphics and timing", studio("timeline"));
  add("Colour", plan.preset !== "custom" || plan.gradeStrength !== 60, PRESETS[plan.preset]?.name ?? "Custom look", studio("sound"));
  add("Graphics and captions", !!render?.captions?.length, render ? `${render.captions?.length ?? 0} captions` : "Made with the render", studio("timeline"));
  add("Final render", fresh, render ? (fresh ? "Matches the current script" : "Older than the script") : "Not made yet", `/production${q}`, !!render && !fresh);
  add("Quality check", !!qc && qc !== "fail", qc === "fail" ? "Problems found" : qc === "review" ? "Points to look at" : qc === "pass" ? "No problems found" : "After the final render", studio("quality"), qc === "fail");
  add("Thumbnail", !!thumbnail, thumbnail ? "Chosen" : "Make three and choose one", `/thumbnails${q}`);
  add("Title and description", !!meta && meta.provenance !== "simulated", meta ? "Saved" : "Not written yet", `/seo${q}`);
  add("Your approval", ["approved", "scheduled", "published", "performance_review"].includes(item.status), checked ? "Checked, waiting for you" : "Run the pre-publication check", `/publishing${q}`);
  add("Publishing", published, published ? "On YouTube" : "Only you can start this", `/publishing${q}`);
  const next = out.find((s) => s.state === "waiting");
  if (next) next.state = "now";
  return out;
}
