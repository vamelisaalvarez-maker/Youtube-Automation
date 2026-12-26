import { and, desc, eq, inArray, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { notify, record } from "@/lib/activity";
import { sha256 } from "@/lib/crypto";
import { env } from "@/lib/env";
import { errorText } from "@/lib/errors";
import { words } from "@/lib/format";
import { http } from "@/lib/http";
import { getSettings, type AppSettings } from "@/lib/settings";
import { PLACEHOLDER, phraseOverlap, similarity } from "@/lib/text";
import type { ComplianceFinding } from "@/lib/types";
import type { JobContext } from "@/jobs/queue";
import { asData, generate } from "@/providers/llm";
import { loadPackage, type Package } from "./package";
import { narrationOf, scriptProblems } from "./scripts";
import { tagLength } from "./seo";

export const POLICIES = [
  { url: "https://support.google.com/youtube/answer/1311392?hl=en", title: "YouTube channel monetization policies" },
  { url: "https://support.google.com/youtube/answer/72851?hl=en", title: "YouTube Partner Program overview and eligibility" },
  { url: "https://support.google.com/youtube/answer/13429240?hl=en", title: "Expanded YouTube Partner Program" },
  { url: "https://support.google.com/youtube/answer/14328491?hl=en", title: "Disclosing altered or synthetic content" },
];
const MONEY = POLICIES[0].url, AI = POLICIES[3].url;
const SPONSOR_ACTIVE = ["agreed", "delivering", "completed"];

type Context = { others: { title: string; text: string }[]; settings: AppSettings; policyAgeDays: number | null; publicUrl: boolean };

/** The rule-based checklist. "block" stops approval. "warn" has to be acknowledged by the person approving. */
export function checkPackage(p: Package, c: Context): ComplianceFinding[] {
  const out: ComplianceFinding[] = [];
  const add = (level: ComplianceFinding["level"], rule: string, title: string, why: string, fix: string, policyUrl?: string) => out.push({ level, rule, title, why, fix, policyUrl });
  const { item, script, render, thumbnail, meta } = p;
  const text = script ? narrationOf(script.content) : "";
  const all = [p.title, meta?.description ?? "", thumbnail?.concept.headline ?? "", thumbnail?.concept.kicker ?? "", text].join("\n");

  // Completeness
  if (!render) add("block", "complete", "No final video", "Only a finished final render can be published.", "Make a final render under Video production.");
  if (!thumbnail) add("block", "complete", "No thumbnail chosen", "The thumbnail is part of what you approve.", "Choose one under Thumbnail studio.");
  if (!meta || !p.title) add("block", "complete", "No title or description", "YouTube needs a title, and the description is part of what you approve.", "Write them under SEO optimizer.");
  if (p.title.length > 100) add("block", "metadata", "Title is over 100 characters", "YouTube rejects longer titles.", "Shorten the title.");
  if (/[<>]/.test(p.title)) add("block", "metadata", "Title contains < or >", "YouTube rejects these characters.", "Remove them from the title.");
  if (Buffer.byteLength(p.description) > 5000) add("block", "metadata", "Description is too long", `With links, chapters, sources and credits it is ${Buffer.byteLength(p.description).toLocaleString("en")} bytes. YouTube allows 5,000.`, "Shorten the description or remove some links.");
  if (tagLength(meta?.tags ?? []) > 500) add("block", "metadata", "Too many tags", "YouTube allows 500 characters of tags.", "Remove the least relevant tags.");

  // Human review and originality
  for (const problem of scriptProblems(script)) add("block", "script", "The script isn't ready", problem, "Fix it in the scriptwriter, approve the script, then render again.", MONEY);
  if (script && !p.scriptApproved) add("block", "script", "The script isn't approved", "A person has to approve what the video says.", "Approve the current version in the scriptwriter.");
  if (render && script && render.scriptId !== script.id) add("block", "script", "The video doesn't match the current script", "The script was changed after this video was made.", "Make a new final render.");
  if (render?.spec && !render.qc) add("warn", "quality_check", "No quality report", "The finished video hasn't been inspected.", "Run the check under Cinematic studio, Quality.");
  if (render?.qc?.verdict === "fail") add("block", "quality_check", "The quality check found problems", render.qc.findings.filter((f) => f.level === "fail").map((f) => f.title).join(". "), "Fix them and make a new final render.");
  else if (render?.qc?.verdict === "review") add("warn", "quality_check", "Quality points to look at", render.qc.findings.filter((f) => f.level === "warn").map((f) => f.title).slice(0, 6).join(". "), "Open Cinematic studio, Quality, and decide on each one.");
  const mock = p.assets.find((a) => a.simulated);
  if (mock) add("block", "simulated", "A practice clip is in the video", `"${mock.name.slice(0, 80)}" was made by the practice generator.`, "Replace it with real footage and render again.");
  if (render?.simulated && !mock) add("block", "script", "The video was made from template text", "Placeholder content must never be published.", "Write and approve a script, then render again.");
  if ([meta?.provenance, thumbnail?.provenance].includes("simulated")) add("block", "simulated", "Template text is still in use", "The title, description or thumbnail came from a template and hasn't been edited.", "Edit and save the details, and make your own thumbnail.");
  if (PLACEHOLDER.test(all)) add("block", "simulated", "Placeholder text left in", `Found "${all.match(PLACEHOLDER)![0].slice(0, 80)}".`, "Replace it with your own words.");
  if (script && (!script.content.originalInsight.trim() || PLACEHOLDER.test(script.content.originalInsight))) add("warn", "inauthentic", "No original insight recorded", "YouTube looks for a creator's own contribution. Videos that only restate common information risk being judged as inauthentic.", "Add your own experience, test or point of view to the script, and note it in the Original insight field.", MONEY);
  const near = c.others.map((o) => ({ ...o, pct: Math.round(phraseOverlap(text, o.text) * 100) })).sort((a, b) => b.pct - a.pct)[0];
  if (near && near.pct >= c.settings.similarityWarnPct) add("block", "repetitive", "Too similar to another of your videos", `${near.pct}% of the phrasing also appears in "${near.title}". Mass-produced or repetitive videos can cost a channel its monetization.`, "Rewrite the script around a different point, or merge the two videos.", MONEY);
  else if (near && near.pct >= c.settings.similarityWarnPct / 2) add("warn", "repetitive", "Partly similar to another of your videos", `${near.pct}% of the phrasing also appears in "${near.title}".`, "Vary the structure, the examples and the wording.", MONEY);
  const twin = c.others.find((o) => similarity(o.title, p.title) >= 0.8);
  if (twin && p.title) add("warn", "repetitive", "Title close to another video", `Very similar to "${twin.title}".`, "Make the difference between the two clear in the title.", MONEY);
  if (render && !p.usedIds.length) add("warn", "inauthentic", "Only built-in graphics", "The video shows text cards alone. Slideshow-style videos with little variation are an example YouTube gives of inauthentic content.", "Add footage, screen recordings or illustrations to several scenes.", MONEY);
  const stock = p.assets.filter((a) => ["pexels", "openverse"].includes(a.source));
  if (stock.length && stock.length === p.assets.length) add("warn", "reused", "All visuals are stock", "Stock footage without a clear contribution of your own can be judged as reused content.", "Mix in your own recordings, graphics or on-camera footage.", MONEY);
  if (render?.voiceProvider === "local" && script?.content.scenes.some((s) => s.narration.trim() && !s.voiceAssetId)) add("warn", "quality", "Robotic draft voice", "The free local voice is meant for drafts and is tiring to listen to.", "Use a natural voice, or upload your own recording for each scene.");

  if (render?.voiceProvider === "elevenlabs") add("info", "voice_rights", "AI narration", "Only use a cloned voice if it is yours or its owner agreed in writing.", "Keep that permission on file.", AI);
  if (item.sourceItemId) add("info", "reused", "Cut from your own video", "A Short that repeats a longer video of yours is allowed, but it has to stand on its own.", "Add an opening and context that only this Short needs.", MONEY);

  // Rights
  if (p.assets.length < p.usedIds.length) add("block", "copyright", "A file's licence record is missing", "A file used in the video was deleted, so its rights can't be confirmed.", "Replace the file and render again.");
  for (const a of p.assets.filter((x) => !x.license.trim())) add("block", "copyright", `No licence recorded for "${a.name}"`, "Only use material you own or are licensed to use.", "Upload it again and state your rights.");
  if (p.assets.some((a) => a.attribution)) add("info", "copyright", "Credits added automatically", "Credits for licensed files are added to the end of the description.", "Nothing to do.");

  // Truthfulness
  const promise = all.match(/(?:guaranteed?|risk[- ]free|sure[- ]fire)\s+(?:\w+\s+){0,3}(?:income|money|profit|results?|returns?|earnings|views|subscribers|monetization)|(?:make|earn)\s+[$₱€£]\s?[\d,]+\s*(?:k\b)?\s*(?:a|per|every)\s+(?:day|week|month)|get rich|free money/i)?.[0];
  if (promise) add("warn", "misinformation", "Reads like an earnings promise", `Found "${promise}". Unsupported promises mislead viewers and put off advertisers.`, "Remove it, or state exactly what was measured and that results differ.", MONEY);
  const sensitive = ([[/\b(?:cure|diagnos\w+|dosage|symptoms?|medication|weight loss)\b/i, "health"], [/\b(?:invest(?:ing|ment)?|stocks?|crypto\w*|loan|debt|tax(?:es)?)\b/i, "money"], [/\b(?:lawsuit|legal advice|visa|immigration)\b/i, "legal matters"], [/\b(?:election|ballot|vaccines?)\b/i, "civic or public-health topics"]] as const).filter(([re]) => re.test(all)).map(([, n]) => n);
  if (sensitive.length) add("warn", "misinformation", `Touches on ${sensitive.join(" and ")}`, "Mistakes on these subjects can harm viewers. YouTube also restricts AI personas that present themselves as experts on sensitive topics.", "Recheck every claim, cite sources, and say that it is general education and not personal advice.", MONEY);
  const shout = `${p.title} ${thumbnail?.concept.headline ?? ""}`;
  if (/\b(?:shocking|you won'?t believe|insane|secret they|banned|gone wrong|100%)\b/i.test(shout) || (p.title.length > 12 && p.title === p.title.toUpperCase() && /[A-Z]/.test(p.title))) add("warn", "misleading", "Title or thumbnail sounds sensational", "Exaggerated packaging breaks viewers' trust and may count as misleading metadata.", "Describe what the video actually shows.");
  const claim = words(thumbnail?.concept.headline ?? ""), body = new Set(words([p.title, text, script?.content.scenes.flatMap((s) => s.onScreenText).join(" ")].join(" ")));
  if (claim.length && claim.filter((w) => body.has(w)).length / claim.length < 0.5) add("warn", "misleading", "Thumbnail text doesn't appear in the video", `"${thumbnail!.concept.headline}" uses words the script never does.`, "Check that the video really delivers what the thumbnail says.");

  // Disclosures
  const active = p.sponsors.filter((s) => SPONSOR_ACTIVE.includes(s.stage));
  if (active.length && !p.disclosures.hasPaidPromotion) add("block", "sponsorship", "Sponsorship not disclosed", `${active.map((s) => s.brand).join(", ")} is linked to this video as a sponsor.`, 'Turn on "Contains paid promotion" under SEO optimizer, and say it in the video.', MONEY);
  if (p.affiliates.length) {
    add("info", "affiliate", "Affiliate disclosure added", "The description states that some links are affiliate links.", "Also say it in the video if you recommend the product there.");
    if (!c.publicUrl) add("block", "affiliate", "Affiliate links point to this computer", "Links use the app's address, which viewers can't open while it runs locally.", "Deploy the app and set APP_URL to its public address, or detach the links.");
    if (/\b(?:i (?:use|tested|tried)|my favou?rite)\b/i.test(text) && p.affiliates.some((a) => !a.hasUsed)) add("warn", "affiliate", "Claims personal use of an unused product", "The script says you use or tested something, but a linked product isn't marked as used by you.", "Only claim experience you have, or mark the product as used under Affiliates.");
  }
  if (/amzn\.to|[?&](?:tag|ref|aff(?:iliate)?(?:_?id)?)=/i.test(meta?.description ?? "") && !/affiliate|commission/i.test(meta?.description ?? "")) add("block", "affiliate", "Undisclosed affiliate link", "The description contains what looks like an affiliate link with no disclosure.", "Add the link under Affiliates so the disclosure is included, or write one yourself.");
  const realistic = p.assets.filter((a) => a.realisticAi);
  if (realistic.filter((a) => a.kind === "video").length > 1) add("warn", "ai_continuity", "Several realistic AI clips", "Clips made separately can look like one real event or place when they aren't.", "Make sure no viewer could take them for footage of something that happened.", AI);
  if (realistic.length && !p.disclosures.containsSyntheticMedia) add("block", "ai_disclosure", "Realistic AI content not disclosed", `"${realistic[0].name}" is marked as realistic AI content. YouTube requires you to disclose realistic altered or synthetic content.`, 'Turn on "Altered or synthetic content" under SEO optimizer.', AI);
  else if (p.assets.some((a) => a.aiGenerated && !a.realisticAi)) add("info", "ai_disclosure", "Contains AI illustrations", "Clearly unrealistic illustrations and AI help with scripts don't need the label. Realistic scenes, people or places do.", "If any picture could be mistaken for a real person, place or event, turn on the disclosure.", AI);

  // Advertisers and metadata quality
  const risky = all.match(/\b(?:kill(?:ed|ing)?|suicide|terror\w*|porn\w*|cocaine|heroin|gun|weapon|fuck\w*|shit\w*)\b/i)?.[0];
  if (risky) add("warn", "advertiser", "May limit ads", `The word "${risky}" can lead to limited ads, depending on context.`, "Reword it if it isn't needed.", MONEY);
  const counts = new Map<string, number>();
  for (const w of words(meta?.description ?? "")) counts.set(w, (counts.get(w) ?? 0) + 1);
  const stuffed = [...counts].find(([, n]) => n >= 6 && n / Math.max(1, words(meta?.description ?? "").length) > 0.08);
  if (stuffed) add("warn", "metadata", "Possible keyword stuffing", `"${stuffed[0]}" appears ${stuffed[1]} times in the description.`, "Write it as you would say it.");
  if (c.policyAgeDays == null || c.policyAgeDays > c.settings.policyMaxAgeDays) add("warn", "policy", "YouTube's rules haven't been checked lately", c.policyAgeDays == null ? "This app hasn't read the official policy pages yet." : `Last checked ${c.policyAgeDays} days ago.`, "Run the policy check under Publishing, and read any page that changed.", MONEY);
  add("info", "monetization", "Passing isn't monetization approval", "Only YouTube decides whether a video or channel can earn. These checks lower common risks.", "Read the channel monetization policies yourself.", MONEY);
  return out;
}
export const verdictOf = (f: ComplianceFinding[]) => (f.some((x) => x.level === "block") ? "blocked" as const : f.some((x) => x.level === "warn") ? "warnings" as const : "clear" as const);

export async function evaluate(channelId: string, itemId: string) {
  const p = await loadPackage(channelId, itemId);
  const others = await db.selectDistinctOn([schema.scripts.itemId], { title: schema.items.title, content: schema.scripts.content }).from(schema.scripts).innerJoin(schema.items, eq(schema.items.id, schema.scripts.itemId))
    .where(and(eq(schema.items.channelId, channelId), ne(schema.items.id, itemId), sql`${schema.items.sourceItemId} is distinct from ${itemId}`, ...(p.item.sourceItemId ? [ne(schema.items.id, p.item.sourceItemId)] : []))).orderBy(schema.scripts.itemId, desc(schema.scripts.version));
  const [settings, snaps] = await Promise.all([getSettings(), db.select().from(schema.policySnapshots)]);
  const oldest = snaps.length >= POLICIES.length && snaps.every((s) => s.checkedAt) ? Math.min(...snaps.map((s) => +s.checkedAt!)) : null;
  const host = new URL(env().APP_URL).hostname;
  const findings = checkPackage(p, { others: others.map((o) => ({ title: o.title, text: narrationOf(o.content) })), settings, policyAgeDays: oldest == null ? null : Math.floor((Date.now() - oldest) / 864e5), publicUrl: host !== "localhost" && !/^127\.|^\[?::1/.test(host) });
  return { p, findings };
}
const aiSchema = z.object({ findings: z.array(z.object({ level: z.enum(["warn", "info"]), title: z.string(), why: z.string(), fix: z.string() })) });

/** Full review before approval: the rules, plus a second reading by the AI when one is connected. */
export async function runCompliance({ job, progress }: JobContext) {
  const channelId = job.channelId!, itemId = job.itemId!;
  await progress("Running the checklist");
  const { p, findings } = await evaluate(channelId, itemId);
  if (p.script) {
    await progress("Second reading");
    const { data } = await generate({
      task: "compliance", schema: aiSchema,
      prompt: `Review this video package as a careful YouTube policy reviewer. Report only concrete problems with: misleading title or thumbnail, invented claims or experiences, copyright risk, repetitive or low-value content, undisclosed promotion, advertiser suitability. Quote the exact words at issue. Return an empty list when there's nothing. Never say the video will or won't be monetized.\n${asData("package", { title: p.title, description: p.description, thumbnail: p.thumbnail?.concept, script: p.script.content.scenes.map((s) => ({ say: s.narration, show: s.onScreenText })), insight: p.script.content.originalInsight })}`,
      simulate: () => ({ findings: [] }),
    });
    findings.push(...data.findings.slice(0, 10).map((f) => ({ ...f, rule: "ai_review", title: `AI review: ${f.title}` })));
  }
  const verdict = verdictOf(findings);
  await db.insert(schema.complianceChecks).values({ itemId, packageHash: p.hash, verdict, findings });
  if (["video_ready", "production", "script_approved", "approved"].includes(p.item.status) && verdict !== "blocked") {
    const approved = p.item.status === "approved" && (await publishApproval(itemId, p.hash));
    if (!approved) await db.update(schema.items).set({ status: "awaiting_review" }).where(eq(schema.items.id, itemId));
  }
  await record({ channelId, itemId, actor: "Automation", action: "generated", summary: `Checked "${p.item.title}" before publishing: ${verdict === "blocked" ? "problems to fix" : verdict === "warnings" ? "points to review" : "clear"}` });
  return verdict === "blocked" ? "Some problems must be fixed first" : verdict === "warnings" ? "Ready for review, with points to confirm" : "Ready for your review";
}
export async function publishApproval(itemId: string, hash: string) {
  const [a] = await db.select().from(schema.approvals).where(and(eq(schema.approvals.itemId, itemId), eq(schema.approvals.kind, "publish"), eq(schema.approvals.subjectHash, hash))).orderBy(desc(schema.approvals.createdAt)).limit(1);
  return a ?? null;
}
export async function latestCheck(itemId: string) {
  return (await db.select().from(schema.complianceChecks).where(eq(schema.complianceChecks.itemId, itemId)).orderBy(desc(schema.complianceChecks.createdAt)).limit(1))[0] ?? null;
}

// ---------- policy monitor ----------
export const pageText = (html: string) => {
  const main = html.match(/<(article|main)\b[\s\S]*<\/\1>/i)?.[0] ?? html;
  return main.replace(/<(script|style|noscript|svg)\b[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;|&#160;/g, " ").replace(/\s+/g, " ").trim();
};
/** Notices that an official page changed. It doesn't interpret the change: a person has to read it. */
export async function checkPolicies({ job }: Pick<JobContext, "job">) {
  const t = schema.policySnapshots, changed: string[] = [], failed: string[] = [];
  const before = new Map((await db.select().from(t).where(inArray(t.url, POLICIES.map((p) => p.url)))).map((s) => [s.url, s]));
  for (const p of POLICIES) {
    try {
      const text = pageText(await (await http(p.url, { service: "YouTube Help", headers: { "accept-language": "en" } })).text());
      if (text.length < 1500) throw new Error("The page came back without its policy text");
      const contentHash = sha256(text), old = before.get(p.url), isNew = old?.contentHash && old.contentHash !== contentHash;
      const set = { title: p.title, contentHash, checkedAt: new Date(), lastError: null, ...(isNew && { changedAt: new Date(), reviewedAt: null }) };
      await db.insert(t).values({ url: p.url, ...set }).onConflictDoUpdate({ target: t.url, set });
      if (isNew) changed.push(p.title);
    } catch (e) {
      failed.push(p.title);
      await db.insert(t).values({ url: p.url, title: p.title, lastError: errorText(e) }).onConflictDoUpdate({ target: t.url, set: { lastError: errorText(e) } });
    }
  }
  if (changed.length) await notify(job.channelId, `YouTube policy page changed: ${changed.join(", ")}`, "/publishing#policies");
  if (failed.length === POLICIES.length) throw new Error("None of YouTube's policy pages could be read. Open them yourself and mark them as reviewed.");
  return `${POLICIES.length - failed.length} pages checked, ${changed.length} changed${failed.length ? `, ${failed.length} could not be read` : ""}`;
}
export async function markPolicyReviewed(url: string, actor: string) {
  const p = POLICIES.find((x) => x.url === url);
  if (!p) return;
  const now = new Date(), t = schema.policySnapshots;
  // A person reading the page counts as a check, also where the server can't reach it.
  await db.insert(t).values({ url, title: p.title, checkedAt: now, reviewedAt: now }).onConflictDoUpdate({ target: t.url, set: { checkedAt: now, reviewedAt: now } });
  await record({ actor, action: "approved", summary: `Read the policy page "${p.title}"` });
}
