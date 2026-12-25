import { randomUUID } from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import sharp from "sharp";
import { z } from "zod";
import { db, schema } from "@/db";
import { record } from "@/lib/activity";
import { sha256 } from "@/lib/crypto";
import { UserError } from "@/lib/errors";
import { readBuffer, storage } from "@/lib/storage";
import type { Brand, ThumbConcept } from "@/lib/types";
import type { JobContext } from "@/jobs/queue";
import { asData, generate } from "@/providers/llm";
import { getAsset } from "./assets";
import { channelBrief, getChannel, getItem } from "./channels";
import { LOCKED } from "./ideas";
import { fit, textBlock } from "./render/cards";
import { latestScript, narrationOf } from "./scripts";

export const LAYOUTS = { split: "Split: text beside the picture", banner: "Banner: text across the bottom", badge: "Badge: short label over a full picture", frame: "Frame: text in a bordered box" } as const;
const W = 1280, H = 720;

const lum = (hex: string) => {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
export const contrast = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const bestOn = (bg: string, options: string[]) => [...options].sort((a, b) => contrast(b, bg) - contrast(a, bg))[0];

export async function drawThumbnail(c: ThumbConcept, b: Brand, picture: Buffer | null) {
  const ink = bestOn(b.background, [b.text, "#FFFFFF", "#101418"]), accentInk = bestOn(b.primary, [b.background, "#101418", "#FFFFFF"]);
  const headline = c.headline.trim(), kicker = c.kicker.trim();
  const bg = await (picture
    ? sharp(picture, { limitInputPixels: 80_000_000 }).rotate().resize(W, H, { fit: "cover", position: "attention" })
    : sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect width="100%" height="100%" fill="${b.background}"/><circle cx="1010" cy="330" r="330" fill="${b.secondary}" opacity=".45"/><circle cx="1130" cy="600" r="150" fill="${b.primary}" opacity=".8"/></svg>`))).png().toBuffer();
  let svg = "", ratio = contrast(ink, b.background);
  const tag = (x: number, y: number) => { if (!kicker) return ""; const f = fit(kicker, { w: 460, h: 60, max: 42, min: 24 }); const w = f.lines[0].length * f.size * 0.72 + 44; return `<rect x="${x}" y="${y}" width="${w}" height="${f.size * 1.7}" fill="${b.primary}"/>${textBlock({ size: f.size, lines: f.lines.slice(0, 1) }, x + 22, y + f.size * 0.33, accentInk, { weight: 800 })}`; };
  if (c.layout === "split") {
    const f = fit(headline, { w: 600, h: 470, max: 150, min: 60, line: 1.05 }), y = (H - f.height) / 2 + (kicker ? 30 : 0);
    svg = `<path d="M0 0H740L660 720H0Z" fill="${b.background}"/><path d="M740 0H764L684 720H660Z" fill="${b.primary}"/>${tag(50, y - 100)}${textBlock(f, 50, y, ink, { weight: 800, line: 1.05 })}`;
  } else if (c.layout === "banner") {
    const f = fit(headline, { w: W - 120, h: 230, max: 140, min: 56, line: 1.05 }), top = H - f.height - 70;
    svg = `<rect y="${top}" width="${W}" height="${H - top}" fill="${b.background}"/><rect y="${top}" width="${W}" height="14" fill="${b.primary}"/>${textBlock(f, 60, top + 42, ink, { weight: 800, line: 1.05 })}${tag(60, 50)}`;
  } else if (c.layout === "badge") {
    const f = fit(headline, { w: 760, h: 250, max: 130, min: 56, line: 1.05 });
    ratio = contrast(accentInk, b.primary);
    svg = `<rect x="50" y="${H - f.height - 130}" width="850" height="${f.height + 80}" fill="${b.primary}"/>${textBlock(f, 90, H - f.height - 90, accentInk, { weight: 800, line: 1.05 })}${kicker ? `<g>${textBlock(fit(kicker, { w: 700, h: 60, max: 44, min: 26 }), 90, H - f.height - 200, "#FFFFFF", { extra: 'stroke="#101418" stroke-width="8" paint-order="stroke"' })}</g>` : ""}`;
  } else {
    const f = fit(headline, { w: 820, h: 330, max: 130, min: 56, line: 1.05 }), y = (H - f.height) / 2;
    svg = `<rect x="170" y="${y - 70}" width="940" height="${f.height + 140}" fill="${b.background}" stroke="${b.primary}" stroke-width="14"/>${textBlock(f, W / 2, y, ink, { weight: 800, line: 1.05, anchor: "middle" })}${kicker ? tag(200, y - 110) : ""}`;
  }
  const image = await sharp(bg).composite([{ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${svg}</svg>`) }]).jpeg({ quality: 88, mozjpeg: true }).toBuffer();
  return { image, contrast: Math.round(ratio * 10) / 10 };
}

const conceptSchema = z.object({ concepts: z.array(z.object({
  layout: z.enum(["split", "banner", "badge", "frame"]), headline: z.string().describe("Two to five words. Must be true of the video"), kicker: z.string().describe("Optional label of one to three words, or empty"),
  focal: z.string().describe("The single picture idea that carries the thumbnail"), rationale: z.string().describe("Why this earns the click honestly"),
})) });

export async function generateThumbnails({ job, progress }: JobContext) {
  const channelId = job.channelId!, itemId = job.itemId!;
  const { assetId } = z.object({ assetId: z.uuid().nullish() }).parse(job.payload);
  const [channel, item, script] = await Promise.all([getChannel(channelId), getItem(channelId, itemId), latestScript(itemId)]);
  await progress("Writing concepts");
  const { data, provenance } = await generate({
    task: "thumbnails", schema: conceptSchema,
    prompt: `Propose four clearly different thumbnail concepts, one for each layout, for this video. One dominant idea each, readable on a phone, no text that merely repeats the title, no exaggeration, nothing the video doesn't deliver.\n${channelBrief(channel)}\n${asData("video", { title: item.title, hook: item.brief.hook, script: script ? narrationOf(script.content).slice(0, 6000) : "" })}`,
    simulate: () => {
      const short = item.title.replace(/[:?!].*$/, "").split(/\s+/);
      const cut = (n: number) => short.slice(0, n).join(" ");
      return { concepts: (["split", "banner", "badge", "frame"] as const).map((layout, i) => ({ layout, headline: [cut(5), item.title.slice(0, 60), cut(4), item.brief.primaryKeyword.slice(0, 40) || cut(3)][i], kicker: item.brief.videoFormat, focal: "Add a picture that shows the result", rationale: "Taken from the title. Write your own wording." })) };
    },
  });
  await progress("Drawing thumbnails");
  for (const c of data.concepts.slice(0, 6)) await makeThumbnail(channelId, itemId, { ...c, headline: c.headline.slice(0, 80), kicker: c.kicker.slice(0, 30), assetId: assetId ?? null }, provenance === "live" ? "estimate" : "simulated");
  await record({ channelId, itemId, actor: provenance === "live" ? "AI" : "Template", action: "generated", summary: `Drew ${data.concepts.length} thumbnail options for "${item.title}"` });
  return `${data.concepts.length} thumbnail options ready`;
}
export async function makeThumbnail(channelId: string, itemId: string, concept: ThumbConcept, provenance: "estimate" | "simulated" | "manual") {
  const [channel, item] = await Promise.all([getChannel(channelId), getItem(channelId, itemId)]);
  if (LOCKED.includes(item.status)) throw new UserError("This video is already scheduled or published.");
  let picture: Buffer | null = null;
  if (concept.assetId) {
    const a = await getAsset(channelId, concept.assetId);
    if (a.kind !== "image") throw new UserError("Choose an image for the thumbnail picture.");
    picture = await readBuffer(a.storageKey);
  }
  const { image, contrast: ratio } = await drawThumbnail(concept, channel.brand, picture);
  const key = `thumbnails/${itemId}/${randomUUID()}.jpg`;
  await storage().put(key, image, "image/jpeg");
  const [row] = await db.insert(schema.thumbnails).values({ itemId, concept: { ...concept, contrast: ratio }, storageKey: key, sha256: sha256(image), provenance }).returning();
  return row;
}
export const listThumbnails = (itemId: string) => db.select().from(schema.thumbnails).where(eq(schema.thumbnails.itemId, itemId)).orderBy(desc(schema.thumbnails.createdAt));
export async function selectThumbnail(channelId: string, itemId: string, id: string, actor: string) {
  const item = await getItem(channelId, itemId);
  if (LOCKED.includes(item.status)) throw new UserError("This video is already scheduled or published. Change its thumbnail in YouTube Studio.");
  await db.transaction(async (tx) => {
    await tx.update(schema.thumbnails).set({ selected: false }).where(eq(schema.thumbnails.itemId, itemId));
    const r = await tx.update(schema.thumbnails).set({ selected: true }).where(and(eq(schema.thumbnails.id, id), eq(schema.thumbnails.itemId, itemId))).returning();
    if (!r.length) throw new UserError("That thumbnail no longer exists.");
  });
  await record({ channelId, itemId, actor, action: "changed", summary: `Chose a thumbnail for "${item.title}"` });
}
