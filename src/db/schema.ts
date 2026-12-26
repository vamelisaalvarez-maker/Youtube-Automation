import { sql } from "drizzle-orm";
import {
  bigint, boolean, date, doublePrecision, index, integer, jsonb, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid, type AnyPgColumn,
} from "drizzle-orm/pg-core";
import type {
  Brand, Brief, CampaignStats, ComplianceFinding, FactCheck, NicheEvidence, NicheProfile, QcReport, RenderSpec, ReportBody, ScoreEntry, ScriptContent, ThumbConcept, TextTrack,
} from "@/lib/types";
import type { Plan } from "@/lib/cinema";

/** Where a value came from. Shown next to the value everywhere in the UI. */
export type Provenance = "live" | "estimate" | "simulated" | "manual";

const id = () => uuid("id").primaryKey().defaultRandom();
const created = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const updated = () => timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date());
const ts = (name: string) => timestamp(name, { withTimezone: true });
const prov = () => text("provenance").$type<Provenance>().notNull();

export const users = pgTable("users", {
  id: id(),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  passwordHash: text("password_hash").notNull(),
  role: text("role").$type<"owner" | "editor" | "viewer">().notNull(),
  createdAt: created(),
});

export const sessions = pgTable("sessions", {
  tokenHash: text("token_hash").primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  expiresAt: ts("expires_at").notNull(),
  createdAt: created(),
});

export const rateLimits = pgTable("rate_limits", {
  key: text("key").primaryKey(),
  count: integer("count").notNull(),
  resetAt: ts("reset_at").notNull(),
});

export const settings = pgTable("settings", { key: text("key").primaryKey(), value: jsonb("value").notNull(), updatedAt: updated() });

export const credentials = pgTable("credentials", {
  provider: text("provider").primaryKey(),
  secret: text("secret"),
  lastTestAt: ts("last_test_at"),
  lastTestOk: boolean("last_test_ok"),
  lastError: text("last_error"),
  updatedAt: updated(),
});

export type YppJoined = "none" | "expanded" | "full";
export const channels = pgTable("channels", {
  id: id(),
  name: text("name").notNull(),
  concept: text("concept").notNull().default(""),
  audience: text("audience").notNull().default(""),
  pillars: jsonb("pillars").$type<string[]>().notNull().default([]),
  tone: text("tone").notNull().default("Clear, friendly and practical"),
  language: text("language").notNull().default("en"),
  country: text("country").notNull().default("US"),
  currency: text("currency").notNull().default("USD"),
  brand: jsonb("brand").$type<Brand>().notNull(),
  // Which part of the YouTube Partner Program the owner says the channel is already in. YouTube's API doesn't tell us.
  yppJoined: text("ypp_joined").$type<YppJoined>().notNull().default("none"),
  isDemo: boolean("is_demo").notNull().default(false),
  createdAt: created(),
});

export const youtubeConnections = pgTable("youtube_connections", {
  channelId: uuid("channel_id").primaryKey().references(() => channels.id, { onDelete: "cascade" }),
  ytChannelId: text("yt_channel_id").notNull(),
  title: text("title").notNull(),
  refreshToken: text("refresh_token").notNull(),
  accessToken: text("access_token").notNull(),
  accessExpiresAt: ts("access_expires_at").notNull(),
  scopes: text("scopes").notNull(),
  uploadsPlaylist: text("uploads_playlist"),
  subscribers: integer("subscribers"),
  totalViews: bigint("total_views", { mode: "number" }),
  status: text("status").$type<"connected" | "auth_required" | "error">().notNull().default("connected"),
  lastError: text("last_error"),
  lastSyncedAt: ts("last_synced_at"),
  createdAt: created(),
});

export const niches = pgTable("niches", {
  id: id(),
  channelId: uuid("channel_id").notNull().references(() => channels.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  category: text("category").notNull(),
  status: text("status").$type<"candidate" | "approved" | "rejected">().notNull().default("candidate"),
  scores: jsonb("scores").$type<ScoreEntry[]>().notNull(),
  profile: jsonb("profile").$type<NicheProfile>().notNull(),
  evidence: jsonb("evidence").$type<NicheEvidence>().notNull(),
  provenance: prov(),
  createdAt: created(),
}, (t) => [index("niches_channel").on(t.channelId)]);

export const competitors = pgTable("competitors", {
  id: id(),
  channelId: uuid("channel_id").notNull().references(() => channels.id, { onDelete: "cascade" }),
  ytChannelId: text("yt_channel_id").notNull(),
  title: text("title").notNull(),
  url: text("url").notNull(),
  subscribers: integer("subscribers"),
  totalViews: bigint("total_views", { mode: "number" }),
  videoCount: integer("video_count"),
  uploadsPlaylist: text("uploads_playlist"),
  questions: jsonb("questions").$type<string[]>().notNull().default([]),
  notes: text("notes").notNull().default(""),
  provenance: prov(),
  lastSyncedAt: ts("last_synced_at"),
  createdAt: created(),
}, (t) => [uniqueIndex("competitor_unique").on(t.channelId, t.ytChannelId)]);

export const competitorVideos = pgTable("competitor_videos", {
  id: id(),
  competitorId: uuid("competitor_id").notNull().references(() => competitors.id, { onDelete: "cascade" }),
  ytVideoId: text("yt_video_id").notNull(),
  title: text("title").notNull(),
  publishedAt: ts("published_at").notNull(),
  views: bigint("views", { mode: "number" }),
  likes: integer("likes"),
  comments: integer("comments"),
  durationSec: integer("duration_sec").notNull(),
  thumbnailUrl: text("thumbnail_url"),
  provenance: prov(),
}, (t) => [uniqueIndex("competitor_video_unique").on(t.competitorId, t.ytVideoId)]);

export const reports = pgTable("reports", {
  id: id(),
  channelId: uuid("channel_id").notNull().references(() => channels.id, { onDelete: "cascade" }),
  type: text("type").notNull(),
  title: text("title").notNull(),
  body: jsonb("body").$type<ReportBody>().notNull(),
  provenance: prov(),
  createdAt: created(),
}, (t) => [index("reports_channel").on(t.channelId, t.type)]);

export const ITEM_STATUSES = [
  "idea", "researching", "script_draft", "script_approved", "production", "video_ready",
  "awaiting_review", "approved", "scheduled", "published", "performance_review",
] as const;
export type ItemStatus = (typeof ITEM_STATUSES)[number];

export const items = pgTable("content_items", {
  id: id(),
  channelId: uuid("channel_id").notNull().references(() => channels.id, { onDelete: "cascade" }),
  nicheId: uuid("niche_id").references(() => niches.id, { onDelete: "set null" }),
  title: text("title").notNull(),
  format: text("format").$type<"long" | "short">().notNull(),
  strategy: text("strategy").$type<"evergreen" | "trending">().notNull().default("evergreen"),
  status: text("status").$type<ItemStatus>().notNull().default("idea"),
  plannedFor: date("planned_for"),
  brief: jsonb("brief").$type<Brief>().notNull(),
  /** How the video is produced. Read it with planOf(), which fills in defaults. */
  plan: jsonb("plan").$type<Partial<Plan>>(),
  /** The long video a Short was cut from. */
  sourceItemId: uuid("source_item_id").references((): AnyPgColumn => items.id, { onDelete: "set null" }),
  provenance: prov(),
  createdAt: created(),
  updatedAt: updated(),
}, (t) => [index("items_channel_status").on(t.channelId, t.status), index("items_planned").on(t.channelId, t.plannedFor)]);

export const scripts = pgTable("scripts", {
  id: id(),
  itemId: uuid("item_id").notNull().references(() => items.id, { onDelete: "cascade" }),
  version: integer("version").notNull(),
  style: text("style").notNull(),
  content: jsonb("content").$type<ScriptContent>().notNull(),
  factCheck: jsonb("fact_check").$type<FactCheck>(),
  provenance: prov(),
  createdAt: created(),
  updatedAt: updated(),
}, (t) => [uniqueIndex("script_version").on(t.itemId, t.version)]);

export const assets = pgTable("assets", {
  id: id(),
  channelId: uuid("channel_id").notNull().references(() => channels.id, { onDelete: "cascade" }),
  itemId: uuid("item_id").references(() => items.id, { onDelete: "set null" }),
  kind: text("kind").$type<"image" | "video" | "voice" | "music" | "sfx">().notNull(),
  name: text("name").notNull(),
  storageKey: text("storage_key").notNull(),
  mime: text("mime").notNull(),
  bytes: integer("bytes").notNull(),
  durationSec: doublePrecision("duration_sec"),
  source: text("source").notNull(),
  license: text("license").notNull(),
  attribution: text("attribution").notNull().default(""),
  sourceUrl: text("source_url"),
  aiGenerated: boolean("ai_generated").notNull().default(false),
  realisticAi: boolean("realistic_ai").notNull().default(false),
  /** Made by a stand-in for a provider that isn't connected. Can never be published. */
  simulated: boolean("simulated").notNull().default(false),
  width: integer("width"),
  height: integer("height"),
  createdAt: created(),
}, (t) => [index("assets_channel").on(t.channelId, t.kind)]);

export const renders = pgTable("renders", {
  id: id(),
  itemId: uuid("item_id").notNull().references(() => items.id, { onDelete: "cascade" }),
  scriptId: uuid("script_id").notNull().references(() => scripts.id, { onDelete: "cascade" }),
  aspect: text("aspect").$type<"16:9" | "9:16" | "1:1" | "4:5">().notNull(),
  quality: text("quality").$type<"draft" | "final">().notNull(),
  status: text("status").$type<"rendering" | "ready" | "failed">().notNull().default("rendering"),
  storageKey: text("storage_key"),
  bytes: bigint("bytes", { mode: "number" }),
  sha256: text("sha256"),
  durationSec: doublePrecision("duration_sec"),
  captions: jsonb("captions").$type<TextTrack>(),
  chapters: jsonb("chapters").$type<{ at: number; title: string }[]>(),
  usedAssetIds: jsonb("used_asset_ids").$type<string[]>().notNull().default([]),
  voiceProvider: text("voice_provider"),
  simulated: boolean("simulated").notNull().default(false),
  /** Set for a preview of one scene. */
  scene: integer("scene"),
  spec: jsonb("spec").$type<RenderSpec>(),
  qc: jsonb("qc").$type<QcReport>(),
  error: text("error"),
  createdAt: created(),
}, (t) => [index("renders_item").on(t.itemId)]);

/** Every request to a paid or simulated generator. The key stops the same request from being paid for twice. */
export const generations = pgTable("generations", {
  id: id(),
  channelId: uuid("channel_id").notNull().references(() => channels.id, { onDelete: "cascade" }),
  itemId: uuid("item_id").references(() => items.id, { onDelete: "set null" }),
  scene: integer("scene"),
  kind: text("kind").$type<"video" | "image" | "voice">().notNull(),
  provider: text("provider").notNull(),
  model: text("model").notNull(),
  requestKey: text("request_key").notNull(),
  request: jsonb("request").$type<Record<string, unknown>>().notNull(),
  /** "unknown": the request left, but no answer came back, so it may have been charged. Never sent again by itself. */
  status: text("status").$type<"queued" | "submitting" | "running" | "succeeded" | "failed" | "unknown">().notNull().default("queued"),
  providerJobId: text("provider_job_id"),
  estimateUsd: doublePrecision("estimate_usd").notNull().default(0),
  actualUsd: doublePrecision("actual_usd"),
  simulated: boolean("simulated").notNull().default(false),
  assetId: uuid("asset_id").references(() => assets.id, { onDelete: "set null" }),
  storageKey: text("storage_key"),
  meta: jsonb("meta").$type<Record<string, unknown>>(),
  error: text("error"),
  createdAt: created(),
  updatedAt: updated(),
}, (t) => [index("generations_item").on(t.itemId, t.createdAt), index("generations_created").on(t.createdAt), uniqueIndex("generations_open").on(t.channelId, t.requestKey).where(sql`status not in ('failed')`)]);

/** People, places and things that must look the same in every scene. */
export const references = pgTable("visual_references", {
  id: id(),
  channelId: uuid("channel_id").notNull().references(() => channels.id, { onDelete: "cascade" }),
  kind: text("kind").$type<"character" | "location" | "object" | "style">().notNull(),
  name: text("name").notNull(),
  description: text("description").notNull(),
  assetId: uuid("asset_id").references(() => assets.id, { onDelete: "set null" }),
  createdAt: created(),
}, (t) => [index("references_channel").on(t.channelId)]);

export const thumbnails = pgTable("thumbnails", {
  id: id(),
  itemId: uuid("item_id").notNull().references(() => items.id, { onDelete: "cascade" }),
  concept: jsonb("concept").$type<ThumbConcept>().notNull(),
  storageKey: text("storage_key").notNull(),
  sha256: text("sha256").notNull(),
  selected: boolean("selected").notNull().default(false),
  provenance: prov(),
  createdAt: created(),
}, (t) => [index("thumbs_item").on(t.itemId)]);

export const metadata = pgTable("video_metadata", {
  itemId: uuid("item_id").primaryKey().references(() => items.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  titleOptions: jsonb("title_options").$type<string[]>().notNull().default([]),
  description: text("description").notNull(),
  tags: jsonb("tags").$type<string[]>().notNull().default([]),
  hashtags: jsonb("hashtags").$type<string[]>().notNull().default([]),
  pinnedComment: text("pinned_comment").notNull().default(""),
  endScreen: text("end_screen").notNull().default(""),
  categoryId: text("category_id").notNull().default("27"),
  containsSyntheticMedia: boolean("contains_synthetic_media").notNull().default(false),
  hasPaidPromotion: boolean("has_paid_promotion").notNull().default(false),
  madeForKids: boolean("made_for_kids").notNull().default(false),
  provenance: prov(),
  updatedAt: updated(),
});

export const complianceChecks = pgTable("compliance_checks", {
  id: id(),
  itemId: uuid("item_id").notNull().references(() => items.id, { onDelete: "cascade" }),
  packageHash: text("package_hash").notNull(),
  verdict: text("verdict").$type<"clear" | "warnings" | "blocked">().notNull(),
  findings: jsonb("findings").$type<ComplianceFinding[]>().notNull(),
  createdAt: created(),
}, (t) => [index("compliance_item").on(t.itemId, t.createdAt)]);

/** Publish approval is bound to packageHash: any later change to the video or metadata voids it. */
export const approvals = pgTable("approvals", {
  id: id(),
  itemId: uuid("item_id").notNull().references(() => items.id, { onDelete: "cascade" }),
  kind: text("kind").$type<"script" | "storyboard" | "publish">().notNull(),
  subjectHash: text("subject_hash").notNull(),
  userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
  note: text("note").notNull().default(""),
  createdAt: created(),
}, (t) => [index("approvals_item").on(t.itemId, t.kind)]);

export const publications = pgTable("publications", {
  id: id(),
  itemId: uuid("item_id").notNull().references(() => items.id, { onDelete: "cascade" }),
  mode: text("mode").$type<"live" | "manual" | "simulated">().notNull(),
  state: text("state").$type<"queued" | "uploading" | "processing" | "scheduled" | "published" | "failed" | "simulated">().notNull(),
  packageHash: text("package_hash").notNull(),
  visibility: text("visibility").$type<"private" | "unlisted" | "public">().notNull(),
  publishAt: ts("publish_at"),
  uploadSession: text("upload_session"),
  ytVideoId: text("yt_video_id"),
  thumbnailState: text("thumbnail_state"),
  captionsState: text("captions_state"),
  error: text("error"),
  createdAt: created(),
  updatedAt: updated(),
}, (t) => [
  index("publications_item").on(t.itemId),
  // One in-flight or completed real upload per item, enforced by the database.
  uniqueIndex("publications_one_live").on(t.itemId).where(sql`mode <> 'simulated' and state <> 'failed'`),
]);

export const ytVideos = pgTable("yt_videos", {
  channelId: uuid("channel_id").notNull().references(() => channels.id, { onDelete: "cascade" }),
  ytVideoId: text("yt_video_id").notNull(),
  itemId: uuid("item_id").references(() => items.id, { onDelete: "set null" }),
  title: text("title").notNull(),
  publishedAt: ts("published_at").notNull(),
  durationSec: integer("duration_sec").notNull(),
  isShort: boolean("is_short").notNull(),
  topic: text("topic").notNull().default(""),
  retention: jsonb("retention").$type<{ at: number; ratio: number }[]>(),
  impressions: bigint("impressions", { mode: "number" }),
  ctr: doublePrecision("ctr"),
  provenance: prov(),
}, (t) => [primaryKey({ columns: [t.channelId, t.ytVideoId] })]);

export const videoDaily = pgTable("video_metrics_daily", {
  channelId: uuid("channel_id").notNull().references(() => channels.id, { onDelete: "cascade" }),
  ytVideoId: text("yt_video_id").notNull(),
  day: date("day").notNull(),
  views: integer("views").notNull(),
  watchMinutes: doublePrecision("watch_minutes").notNull(),
  likes: integer("likes").notNull().default(0),
  comments: integer("comments").notNull().default(0),
  shares: integer("shares").notNull().default(0),
  subsGained: integer("subs_gained").notNull().default(0),
  provenance: prov(),
}, (t) => [primaryKey({ columns: [t.channelId, t.ytVideoId, t.day] })]);

export const channelDaily = pgTable("channel_metrics_daily", {
  channelId: uuid("channel_id").notNull().references(() => channels.id, { onDelete: "cascade" }),
  day: date("day").notNull(),
  views: integer("views").notNull(),
  watchMinutes: doublePrecision("watch_minutes").notNull(),
  likes: integer("likes").notNull().default(0),
  comments: integer("comments").notNull().default(0),
  shares: integer("shares").notNull().default(0),
  subsGained: integer("subs_gained").notNull().default(0),
  subsLost: integer("subs_lost").notNull().default(0),
  shortsViews: integer("shorts_views").notNull().default(0),
  provenance: prov(),
}, (t) => [primaryKey({ columns: [t.channelId, t.day] })]);

export const trafficDaily = pgTable("traffic_sources_daily", {
  channelId: uuid("channel_id").notNull().references(() => channels.id, { onDelete: "cascade" }),
  day: date("day").notNull(),
  source: text("source").notNull(),
  views: integer("views").notNull(),
  provenance: prov(),
}, (t) => [primaryKey({ columns: [t.channelId, t.day, t.source] })]);

export const affiliateLinks = pgTable("affiliate_links", {
  id: id(),
  channelId: uuid("channel_id").notNull().references(() => channels.id, { onDelete: "cascade" }),
  program: text("program").notNull(),
  product: text("product").notNull(),
  url: text("url").notNull(),
  slug: text("slug").notNull().unique(),
  commission: text("commission").notNull().default(""),
  keywords: jsonb("keywords").$type<string[]>().notNull().default([]),
  hasUsed: boolean("has_used").notNull().default(false),
  active: boolean("active").notNull().default(true),
  createdAt: created(),
});

export const itemAffiliates = pgTable("item_affiliates", {
  itemId: uuid("item_id").notNull().references(() => items.id, { onDelete: "cascade" }),
  linkId: uuid("link_id").notNull().references(() => affiliateLinks.id, { onDelete: "cascade" }),
}, (t) => [primaryKey({ columns: [t.itemId, t.linkId] })]);

export const affiliateClicks = pgTable("affiliate_clicks", {
  id: id(),
  linkId: uuid("link_id").notNull().references(() => affiliateLinks.id, { onDelete: "cascade" }),
  itemId: uuid("item_id").references(() => items.id, { onDelete: "set null" }),
  createdAt: created(),
}, (t) => [index("clicks_link").on(t.linkId, t.createdAt)]);

export const SPONSOR_STAGES = ["prospect", "contacted", "negotiating", "agreed", "delivering", "completed", "declined"] as const;
export const sponsors = pgTable("sponsors", {
  id: id(),
  channelId: uuid("channel_id").notNull().references(() => channels.id, { onDelete: "cascade" }),
  itemId: uuid("item_id").references(() => items.id, { onDelete: "set null" }),
  brand: text("brand").notNull(),
  category: text("category").notNull().default(""),
  website: text("website").notNull().default(""),
  contactName: text("contact_name").notNull().default(""),
  contactEmail: text("contact_email").notNull().default(""),
  stage: text("stage").$type<(typeof SPONSOR_STAGES)[number]>().notNull().default("prospect"),
  deliverables: text("deliverables").notNull().default(""),
  priceMinor: bigint("price_minor", { mode: "number" }),
  currency: text("currency").notNull().default("USD"),
  research: text("research").notNull().default(""),
  researchSources: jsonb("research_sources").$type<{ title: string; url: string }[]>().notNull().default([]),
  outreach: text("outreach").notNull().default(""),
  campaign: jsonb("campaign").$type<CampaignStats>().notNull().default({}),
  nextStepOn: date("next_step_on"),
  createdAt: created(),
  updatedAt: updated(),
});

export const offers = pgTable("offers", {
  id: id(),
  channelId: uuid("channel_id").notNull().references(() => channels.id, { onDelete: "cascade" }),
  type: text("type").$type<"ebook" | "template" | "checklist" | "course" | "download" | "resource" | "service" | "consultation" | "membership">().notNull(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  pitch: text("pitch").notNull().default(""),
  url: text("url").notNull().default(""),
  priceMinor: bigint("price_minor", { mode: "number" }),
  currency: text("currency").notNull().default("USD"),
  status: text("status").$type<"planned" | "live" | "retired">().notNull().default("planned"),
  createdAt: created(),
});

export const leads = pgTable("leads", {
  id: id(),
  offerId: uuid("offer_id").notNull().references(() => offers.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  email: text("email").notNull(),
  message: text("message").notNull().default(""),
  status: text("status").$type<"new" | "contacted" | "won" | "lost">().notNull().default("new"),
  createdAt: created(),
});

/** Actual money only. Estimates are never stored here. */
export const transactions = pgTable("transactions", {
  id: id(),
  channelId: uuid("channel_id").notNull().references(() => channels.id, { onDelete: "cascade" }),
  itemId: uuid("item_id").references(() => items.id, { onDelete: "set null" }),
  kind: text("kind").$type<"revenue" | "expense" | "platform_fee">().notNull(),
  source: text("source").notNull(),
  description: text("description").notNull().default(""),
  occurredOn: date("occurred_on").notNull(),
  amountMinor: bigint("amount_minor", { mode: "number" }).notNull(),
  currency: text("currency").notNull(),
  /** Units of the channel's base currency per 1 unit of `currency`, fixed when recorded. */
  rateToBase: doublePrecision("rate_to_base").notNull(),
  isDemo: boolean("is_demo").notNull().default(false),
  createdAt: created(),
}, (t) => [index("tx_channel_day").on(t.channelId, t.occurredOn)]);

export type JobStatus = "queued" | "running" | "succeeded" | "failed" | "cancelled";
export const jobs = pgTable("jobs", {
  id: id(),
  type: text("type").notNull(),
  channelId: uuid("channel_id").references(() => channels.id, { onDelete: "cascade" }),
  itemId: uuid("item_id").references(() => items.id, { onDelete: "cascade" }),
  payload: jsonb("payload").$type<Record<string, unknown>>().notNull().default({}),
  status: text("status").$type<JobStatus>().notNull().default("queued"),
  progress: text("progress").notNull().default(""),
  attempts: integer("attempts").notNull().default(0),
  maxAttempts: integer("max_attempts").notNull().default(3),
  runAt: ts("run_at").notNull().defaultNow(),
  leaseUntil: ts("lease_until"),
  dedupeKey: text("dedupe_key"),
  result: text("result"),
  error: text("error"),
  requestedBy: uuid("requested_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: created(),
  finishedAt: ts("finished_at"),
}, (t) => [
  index("jobs_ready").on(t.status, t.runAt),
  uniqueIndex("jobs_dedupe").on(t.dedupeKey).where(sql`status in ('queued','running')`),
]);

export const schedules = pgTable("schedules", {
  id: id(),
  channelId: uuid("channel_id").notNull().references(() => channels.id, { onDelete: "cascade" }),
  type: text("type").notNull(),
  cron: text("cron").notNull(),
  timezone: text("timezone").notNull().default("UTC"),
  enabled: boolean("enabled").notNull().default(false),
  nextRunAt: ts("next_run_at"),
  lastRunAt: ts("last_run_at"),
}, (t) => [uniqueIndex("schedule_unique").on(t.channelId, t.type)]);

export const activity = pgTable("activity_log", {
  id: id(),
  channelId: uuid("channel_id").references(() => channels.id, { onDelete: "cascade" }),
  itemId: uuid("item_id").references(() => items.id, { onDelete: "set null" }),
  userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
  actor: text("actor").notNull(),
  action: text("action").$type<"generated" | "changed" | "approved" | "rejected" | "published" | "failed" | "synced" | "connected">().notNull(),
  summary: text("summary").notNull(),
  createdAt: created(),
}, (t) => [index("activity_channel").on(t.channelId, t.createdAt)]);

export const notifications = pgTable("notifications", {
  id: id(),
  channelId: uuid("channel_id").references(() => channels.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  href: text("href").notNull().default("/"),
  readAt: ts("read_at"),
  createdAt: created(),
});

export const launchTasks = pgTable("launch_tasks", {
  id: id(),
  channelId: uuid("channel_id").notNull().references(() => channels.id, { onDelete: "cascade" }),
  phase: text("phase").notNull(),
  title: text("title").notNull(),
  detail: text("detail").notNull().default(""),
  href: text("href").notNull().default(""),
  dueOn: date("due_on").notNull(),
  hours: doublePrecision("hours").notNull(),
  position: integer("position").notNull(),
  doneAt: ts("done_at"),
});

export const policySnapshots = pgTable("policy_snapshots", {
  url: text("url").primaryKey(),
  title: text("title").notNull(),
  contentHash: text("content_hash"),
  checkedAt: ts("checked_at"),
  changedAt: ts("changed_at"),
  reviewedAt: ts("reviewed_at"),
  lastError: text("last_error"),
});

export const apiUsage = pgTable("api_usage", {
  day: date("day").notNull(),
  bucket: text("bucket").notNull(),
  units: integer("units").notNull(),
}, (t) => [primaryKey({ columns: [t.day, t.bucket] })]);

export const llmUsage = pgTable("llm_usage", {
  id: id(),
  task: text("task").notNull(),
  model: text("model").notNull(),
  inputTokens: integer("input_tokens").notNull(),
  outputTokens: integer("output_tokens").notNull(),
  createdAt: created(),
});
