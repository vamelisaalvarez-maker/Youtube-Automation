import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";

/** Empty means: use the rule YouTube publishes for the date, see yppRule in services/money. */
const orYouTubes = z.preprocess((v) => (v === "" ? null : v), z.coerce.number().min(1).nullable()).default(null);

const zPrice = (n: number) => z.coerce.number().min(0).default(n);

/** Every adjustable assumption lives here, editable under Settings. */
export const settingsSchema = z.object({
  llmModel: z.string().min(1).default("claude-opus-5-6"),
  llmEffort: z.enum(["low", "medium", "high"]).default("medium"),
  webResearch: z.boolean().default(true),
  imageModel: z.string().min(1).default("gpt-image-2.6-flare"),
  voiceModel: z.string().min(1).default("eleven_multilingual_v2"),
  allowSimulated: z.boolean().default(true),
  searchDailyLimit: z.coerce.number().int().min(1).default(100),
  uploadDailyLimit: z.coerce.number().int().min(1).default(100),
  unitDailyLimit: z.coerce.number().int().min(1).default(10_000),
  shortsMaxSeconds: z.coerce.number().int().min(15).max(180).default(180),
  policyMaxAgeDays: z.coerce.number().int().min(1).default(30),
  similarityWarnPct: z.coerce.number().int().min(10).max(100).default(60),
  minVideosForInsight: z.coerce.number().int().min(2).default(3),
  // USD for a million tokens, list price of the default model on 2026-12-10. Change them with the model.
  llmInputPrice: z.coerce.number().min(0).default(4),
  llmOutputPrice: z.coerce.number().min(0).default(20),
  sponsorCpmLow: z.coerce.number().min(0).default(10),
  sponsorCpmHigh: z.coerce.number().min(0).default(30),
  weights: z.record(z.string(), z.coerce.number().min(0).max(10)).default({
    demand: 3, trend: 1, competition: 2, gaps: 2, intent: 2, advertiser: 1, rpm: 1,
    affiliate: 2, sponsorship: 1, products: 1, ease: 2, sustainability: 2,
  }),
  // YPP thresholds, checked against support.google.com/youtube/answer/72851 and /13429240 on 2026-12-25.
  // The full program's hours and views change by date, so they are only stored when someone sets their own.
  ypp: z.object({
    expandedSubs: z.coerce.number().default(500), expandedUploads: z.coerce.number().default(3),
    expandedHours: z.coerce.number().default(3000), expandedShorts: z.coerce.number().default(3_000_000),
    fullSubs: z.coerce.number().default(1000), fullHours: orYouTubes,
    fullShorts: orYouTubes, verifiedOn: z.string().default("2026-12-25"),
  }).prefault({}),
  // Spending limits for paid generators, in USD. Nothing paid ever starts without a person pressing a button that shows the price.
  budget: z.object({
    monthlyUsd: z.coerce.number().min(0).default(10), perVideoUsd: z.coerce.number().min(0).default(5), dailyClips: z.coerce.number().int().min(0).default(10), dailyImages: z.coerce.number().int().min(0).default(30),
    /** Clips up to this price may be made before the storyboard is approved. */
    beforeApprovalUsd: z.coerce.number().min(0).default(0), ownerOverUsd: z.coerce.number().min(0).default(2), prefer: z.enum(["free", "paid"]).default("free"),
  }).prefault({}),
  // USD. Runway and Kling: their own price pages. Google, OpenAI and ElevenLabs: secondary sources or an estimate. All read on 2026-12-26.
  prices: z.object({
    "runway:gen4.5": zPrice(0.12), "runway:gen4_turbo": zPrice(0.05), "veo:veo-3.1-generate-preview": zPrice(0.4), "veo:veo-3.1-fast-generate-preview": zPrice(0.12), "veo:veo-3.1-lite-generate-preview": zPrice(0.08),
    "kling:kling-3.0-turbo": zPrice(0.14), image: zPrice(0.04), voicePer1k: zPrice(0.1), storageGbMonth: zPrice(0),
  }).prefault({}),
  fxToUsd: z.record(z.string(), z.coerce.number().positive()).default({ USD: 1 }),
  fxUpdatedAt: z.string().default(""),
});
export type AppSettings = z.infer<typeof settingsSchema>;

export async function getSettings(): Promise<AppSettings> {
  const [row] = await db.select().from(schema.settings).where(eq(schema.settings.key, "app"));
  return settingsSchema.parse(row?.value ?? {});
}
export async function saveSettings(patch: Partial<Record<keyof AppSettings, unknown>>) {
  const value = settingsSchema.parse({ ...(await getSettings()), ...patch });
  await db.insert(schema.settings).values({ key: "app", value })
    .onConflictDoUpdate({ target: schema.settings.key, set: { value, updatedAt: new Date() } });
  return value;
}
