import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { record } from "@/lib/activity";
import { UserError } from "@/lib/errors";
import { words } from "@/lib/format";
import type { JobContext } from "@/jobs/queue";
import { asData, generate } from "@/providers/llm";
import { channelBrief, getChannel, getItem } from "./channels";
import { LOCKED } from "./ideas";
import { latestScript, narrationOf } from "./scripts";

export type Metadata = typeof schema.metadata.$inferSelect;
/** YouTube category IDs that can be assigned to a video. */
export const YT_CATEGORIES: Record<string, string> = { "27": "Education", "28": "Science and technology", "26": "How-to and style", "22": "People and blogs", "19": "Travel and events", "24": "Entertainment", "25": "News and politics" };

const seoSchema = z.object({
  titles: z.array(z.string()).describe("Five accurate titles under 70 characters, each with a different angle"),
  description: z.string().describe("Natural description: the first two lines say what the viewer gets. No links, hashtags, chapters or keyword lists"),
  tags: z.array(z.string()).describe("8 to 15 relevant tags"), hashtags: z.array(z.string()).describe("Up to three"),
  pinnedComment: z.string().describe("A genuine question for viewers"), endScreen: z.string().describe("What to offer in the last 20 seconds, and why"), categoryId: z.enum(Object.keys(YT_CATEGORIES) as [string, ...string[]]),
});
/** YouTube counts a tag that contains a space as two characters longer, for its quotation marks. */
export const tagLength = (tags: string[]) => tags.reduce((n, t) => n + t.length + (t.includes(" ") ? 2 : 0), Math.max(0, tags.length - 1));
export function cleanTags(tags: string[]) {
  const out: string[] = [];
  for (const t of new Set(tags.map((x) => x.replace(/[<>#,"]/g, "").trim()).filter(Boolean))) if (tagLength([...out, t]) <= 500) out.push(t);
  return out;
}
export const cleanHashtags = (h: string[]) => [...new Set(h.map((x) => "#" + x.replace(/[^\p{L}\p{N}_]/gu, "")).filter((x) => x.length > 1))].slice(0, 5);

export async function generateSeo({ job }: JobContext) {
  const channelId = job.channelId!, itemId = job.itemId!;
  const [channel, item, script, others] = await Promise.all([
    getChannel(channelId), getItem(channelId, itemId), latestScript(itemId), db.select({ title: schema.items.title }).from(schema.items).where(eq(schema.items.channelId, channelId)).limit(50),
  ]);
  if (LOCKED.includes(item.status)) throw new UserError("This video is already scheduled or published.");
  if (!script) throw new UserError("Write the script first, so the title and description match what the video says.");
  const { data, provenance } = await generate({
    task: "seo", schema: seoSchema,
    prompt: `Write YouTube metadata for this video. Everything must be true of the script. No clickbait the video doesn't deliver, and no keyword stuffing.\n${channelBrief(channel)}\n${asData("brief", { title: item.title, ...item.brief })}\n${asData("script", narrationOf(script.content).slice(0, 20_000))}\n${asData("other videos on the channel, for the end screen", others.map((o) => o.title))}`,
    simulate: () => ({
      titles: [item.title], description: `[Write two lines that say what the viewer gets from "${item.title}"]`, tags: [item.brief.primaryKeyword, ...item.brief.secondaryKeywords, ...words(item.title)].slice(0, 12),
      hashtags: words(item.brief.primaryKeyword).slice(0, 2), pinnedComment: script.content.engagementPrompt, endScreen: "Link the most closely related video", categoryId: "27",
    }),
  });
  const v = {
    title: data.titles[0]?.slice(0, 100) ?? item.title, titleOptions: data.titles.map((t) => t.slice(0, 100)), description: data.description.slice(0, 4000), tags: cleanTags(data.tags), hashtags: cleanHashtags(data.hashtags),
    pinnedComment: data.pinnedComment, endScreen: data.endScreen, categoryId: data.categoryId, provenance: provenance === "live" ? "estimate" as const : "simulated" as const,
  };
  // Disclosure answers are the creator's. Regenerating text never resets them.
  await db.insert(schema.metadata).values({ itemId, ...v }).onConflictDoUpdate({ target: schema.metadata.itemId, set: v });
  await record({ channelId, itemId, actor: provenance === "live" ? "AI" : "Template", action: "generated", summary: `Wrote title and description options for "${item.title}"` });
  return "Titles, description and tags are ready to edit";
}
export const getMetadata = async (itemId: string): Promise<Metadata | null> => (await db.select().from(schema.metadata).where(eq(schema.metadata.itemId, itemId)))[0] ?? null;
export async function saveMetadata(channelId: string, itemId: string, v: Omit<Metadata, "itemId" | "titleOptions" | "provenance" | "updatedAt">, actor: string) {
  const item = await getItem(channelId, itemId);
  if (LOCKED.includes(item.status)) throw new UserError("This video is already scheduled or published. Edit its details in YouTube Studio.");
  const row = { ...v, tags: cleanTags(v.tags), hashtags: cleanHashtags(v.hashtags), provenance: "manual" as const };
  await db.insert(schema.metadata).values({ itemId, ...row }).onConflictDoUpdate({ target: schema.metadata.itemId, set: row });
  await record({ channelId, itemId, actor, action: "changed", summary: `Saved the title and description for "${item.title}"` });
}
/** Advice on the current draft. Rules of thumb, never a promise about ranking. */
export function seoAdvice(m: Pick<Metadata, "title" | "description" | "tags">, keyword: string) {
  const k = keyword.toLowerCase(), has = (s: string) => !k || words(k).every((w) => s.toLowerCase().includes(w));
  return [
    { ok: m.title.length <= 70, text: `Title is ${m.title.length} characters. Longer than about 70 is often cut off.` },
    { ok: has(m.title), text: `Title covers the main keyword "${keyword}".` },
    { ok: has(m.description.slice(0, 200)), text: "The first lines of the description cover the main keyword." },
    { ok: m.description.length >= 150, text: `Description is ${m.description.length} characters. Aim for at least 150 useful ones.` },
    { ok: m.tags.length >= 3 && m.tags.length <= 20, text: `${m.tags.length} tags. YouTube says tags play a minimal role, so a few accurate ones are enough.` },
  ];
}
