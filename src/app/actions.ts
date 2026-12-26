"use server";
import { and, count, eq, isNull, or, sql } from "drizzle-orm";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db, schema } from "@/db";
import { SPONSOR_STAGES } from "@/db/schema";
import { enqueue } from "@/jobs/queue";
import { action, formObject, zBool, zCommas, zId, zLines, zOptional, type ActionState } from "@/lib/action";
import { record } from "@/lib/activity";
import { checkLogin, createSession, endSession, setSessionCookie } from "@/lib/auth";
import { CHANNEL_COOKIE, channelAction } from "@/lib/channel";
import { CREDENTIALS, saveCredential, type CredentialName } from "@/lib/credentials";
import { hashPassword, sha256 } from "@/lib/crypto";
import { env } from "@/lib/env";
import { UserError } from "@/lib/errors";
import { CURRENCIES, toMinor } from "@/lib/money";
import { allow } from "@/lib/rate-limit";
import { saveSettings, settingsSchema, getSettings } from "@/lib/settings";
import { clearTests, INTEGRATIONS, testIntegration } from "@/providers/integrations";
import { sendEvent } from "@/providers/webhook";
import { disconnect } from "@/providers/youtube";
import { importStudioCsv } from "@/services/analytics";
import { addGeneratedImage, addStock, attachToScene, deleteAsset } from "@/services/assets";
import { createChannel, getItem, requireNiche } from "@/services/channels";
import { addCompetitor, addManualCompetitor } from "@/services/competitors";
import { markPolicyReviewed } from "@/services/compliance";
import { briefSchema, createIdea, decideIdea, deleteItem, planItem, updateItem } from "@/services/ideas";
import { moveTask, startLaunch, toggleTask } from "@/services/launch";
import { addTransaction, deleteTransaction, refreshRates } from "@/services/money";
import { CATEGORIES } from "@/services/niche-seeds";
import { CRITERIA, decideNiche } from "@/services/niches";
import { saveAffiliate, saveOffer, setItemAffiliate } from "@/services/partners";
import { approvePublish, markManual, requestPublish, sendBack } from "@/services/publishing";
import { renderOptions } from "@/services/render/options";
import { approveScript, contentSchema, resolveClaim, saveScript } from "@/services/scripts";
import { saveMetadata } from "@/services/seo";
import { makeThumbnail, selectThumbnail } from "@/services/thumbnails";
import { runWorkflow, saveSchedule } from "@/services/workflows";

const zDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a date");
const zText = (max: number) => z.string().trim().min(1, "This can't be empty").max(max);
const zUrl = z.url({ protocol: /^https?$/, error: "Enter a full link that starts with https://" });
const zCurrency = z.enum(CURRENCIES);
const zColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Choose a colour");
const zItem = z.object({ itemId: zId });
const zPassword = z.string().min(10, "Use at least 10 characters").max(200);
const ip = async () => (await headers()).get("x-forwarded-for")?.split(",")[0].trim() || "local";
const pickChannel = async (id: string) => { (await cookies()).set(CHANNEL_COOKIE, id, { httpOnly: true, sameSite: "lax", path: "/", maxAge: 365 * 86400 }); };
const job = (message: string, jobId: string) => ({ message, jobId });

// ---------- account ----------
/** Works without a session, so it validates and limits by itself. */
export async function signIn(_p: ActionState, fd: FormData): Promise<ActionState> {
  const v = z.object({ email: z.email("Enter your email address").max(200), password: z.string().min(1, "Enter your password").max(200) }).safeParse(formObject(fd));
  if (!v.success) return { ok: false, message: v.error.issues[0].message };
  const email = v.data.email.toLowerCase();
  if (!(await allow(`login:${sha256(email)}`, 10, 900)) || !(await allow(`login-ip:${await ip()}`, 50, 900))) return { ok: false, message: "Too many attempts. Wait 15 minutes, then try again." };
  const user = await checkLogin(email, v.data.password);
  if (!user) return { ok: false, message: "That email and password don't match." };
  await setSessionCookie(await createSession(user.id));
  redirect("/");
}
export async function signOut() { await endSession(); redirect("/login"); }

export async function setUp(_p: ActionState, fd: FormData): Promise<ActionState> {
  const v = z.object({ name: zText(80), email: z.email("Enter a valid email address"), password: zPassword, channel: zText(80), currency: zCurrency, country: z.string().regex(/^[A-Z]{2}$/), language: z.string().regex(/^[a-z]{2}$/), token: z.string().default("") }).safeParse(formObject(fd));
  if (!v.success) return { ok: false, message: `${v.error.issues[0].path.join(".")}: ${v.error.issues[0].message}` };
  const d = v.data, needed = env().SETUP_TOKEN;
  if (process.env.NODE_ENV === "production" && !needed) return { ok: false, message: "Set SETUP_TOKEN on the server first. It stops strangers from claiming a new installation." };
  if (!(await allow("setup", 20, 900))) return { ok: false, message: "Too many attempts. Wait 15 minutes, then try again." };
  if (needed && sha256(d.token) !== sha256(needed)) return { ok: false, message: "That setup code is wrong. It is the SETUP_TOKEN value on your server." };
  const passwordHash = await hashPassword(d.password);
  const user = await db.transaction(async (tx) => {
    // The lock makes sure that two people can't both become the first owner.
    await tx.execute(sql`select pg_advisory_xact_lock(7001)`);
    const [{ n }] = await tx.select({ n: count() }).from(schema.users);
    if (n) return null;
    return (await tx.insert(schema.users).values({ name: d.name, email: d.email.toLowerCase(), passwordHash, role: "owner" }).returning())[0];
  });
  if (!user) return { ok: false, message: "This installation already has an owner. Sign in instead." };
  const channel = await createChannel({ name: d.channel, language: d.language, country: d.country, currency: d.currency });
  await pickChannel(channel.id);
  await setSessionCookie(await createSession(user.id));
  redirect("/");
}
export const addUser = action("owner", z.object({ name: zText(80), email: z.email(), password: zPassword, role: z.enum(["owner", "editor", "viewer"]) }), async (v, user) => {
  const r = await db.insert(schema.users).values({ name: v.name, email: v.email.toLowerCase(), role: v.role, passwordHash: await hashPassword(v.password) }).onConflictDoNothing().returning();
  if (!r.length) throw new UserError("Someone already uses that email address.");
  await record({ userId: user.id, actor: user.name, action: "changed", summary: `Added ${v.name} as ${v.role}` });
  return `${v.name} can sign in now. Give them the password privately.`;
});
export const removeUser = action("owner", z.object({ id: zId }), async ({ id }, user) => {
  if (id === user.id) throw new UserError("You can't remove your own account.");
  await db.delete(schema.users).where(eq(schema.users.id, id));
  return "Account removed and signed out everywhere";
});
export const changePassword = action("viewer", z.object({ current: z.string(), next: zPassword }), async (v, user) => {
  if (!(await allow(`pw:${user.id}`, 10, 900)) || !(await checkLogin(user.email, v.current))) throw new UserError("Your current password is wrong.");
  await db.update(schema.users).set({ passwordHash: await hashPassword(v.next) }).where(eq(schema.users.id, user.id));
  await db.delete(schema.sessions).where(eq(schema.sessions.userId, user.id));
  await setSessionCookie(await createSession(user.id));
  return "Password changed. Other devices were signed out.";
});
export const switchChannel = action("viewer", z.object({ id: zId }), async ({ id }) => {
  await pickChannel(id);
  redirect("/");
});
export const markRead = channelAction("viewer", z.object({}), async (_v, { channel }) => {
  const n = schema.notifications;
  await db.update(n).set({ readAt: new Date() }).where(and(isNull(n.readAt), or(eq(n.channelId, channel.id), isNull(n.channelId))));
  return "All read";
});

// ---------- plan ----------
export const discoverNiches = channelAction("editor", z.object({ categories: z.array(z.enum(CATEGORIES)).min(1, "Choose at least one category").max(6, "Choose up to six categories"), notes: z.string().max(1000).default("") }), async (v, { user, channel }) =>
  job("Niche research started", await enqueue({ type: "niche.discover", channelId: channel.id, payload: v, dedupeKey: `niche:${channel.id}`, requestedBy: user.id })));
export const decideNicheAction = channelAction("owner", z.object({ id: zId, status: z.enum(["approved", "rejected", "candidate"]) }), async (v, { user, channel }) => {
  await decideNiche(channel.id, v.id, v.status, user);
  return v.status === "approved" ? "Niche approved. You can now draft the channel strategy and ideas." : v.status === "rejected" ? "Niche rejected" : "Niche reopened";
});
export const draftStrategyAction = channelAction("owner", z.object({}), async (_v, { user, channel }) => { await requireNiche(channel.id); return job("Drafting", await enqueue({ type: "strategy.draft", channelId: channel.id, dedupeKey: `strategy:${channel.id}`, requestedBy: user.id })); });
export const saveWeights = action("owner", z.object(Object.fromEntries(Object.keys(CRITERIA).map((k) => [k, z.coerce.number().min(0).max(10)]))), async (v) => { await saveSettings({ weights: v }); return "Weights saved. All niches were scored again."; });

export const addCompetitorAction = channelAction("editor", z.object({ channel: zText(200) }), async (v, { user, channel }) => {
  const c = await addCompetitor(channel.id, v.channel);
  await record({ channelId: channel.id, userId: user.id, actor: user.name, action: "changed", summary: `Started tracking ${c.title}` });
  return job(`Added ${c.title}`, await runWorkflow(channel.id, "competitors.sync", user.id));
});
export const addManualCompetitorAction = channelAction("editor", z.object({ title: zText(120), url: zUrl, subscribers: zOptional(z.coerce.number().int().min(0)), notes: z.string().max(2000).default("") }), async (v, { channel }) => { await addManualCompetitor(channel.id, v); return `Added ${v.title}`; });
export const removeCompetitor = channelAction("editor", z.object({ id: zId }), async ({ id }, { channel }) => { await db.delete(schema.competitors).where(and(eq(schema.competitors.id, id), eq(schema.competitors.channelId, channel.id))); return "Removed"; });
export const runWorkflowAction = channelAction("editor", z.object({ type: z.string() }), async (v, { user, channel }) => job("Started", await runWorkflow(channel.id, v.type, user.id)));

export const generateIdeasAction = channelAction("editor", z.object({ count: z.coerce.number().int().min(1).max(20), format: z.enum(["long", "short"]), strategy: z.enum(["evergreen", "trending"]), theme: z.string().max(500).default("") }), async (v, { user, channel }) => {
  await requireNiche(channel.id);
  return job("Working on ideas", await enqueue({ type: "ideas.generate", channelId: channel.id, payload: v, dedupeKey: `ideas:${channel.id}`, requestedBy: user.id }));
});
export const createIdeaAction = channelAction("editor", z.object({ title: zText(100), format: z.enum(["long", "short"]), primaryKeyword: zText(100) }), async (v, { user, channel }) => { await createIdea(channel.id, v, user.name); return "Idea added"; });
export const saveIdea = channelAction("editor", zItem.extend({ title: zText(100), strategy: z.enum(["evergreen", "trending"]), secondaryKeywords: zCommas, talkingPoints: zLines }).extend(briefSchema.omit({ secondaryKeywords: true, talkingPoints: true }).shape), async ({ itemId, title, strategy, ...brief }, { user, channel }) => {
  await updateItem(channel.id, itemId, { title, strategy, brief }, user.name);
  return "Saved";
});
export const planItemAction = channelAction("editor", zItem.extend({ plannedFor: z.union([zDay, z.literal("")]) }), async (v, { channel }) => { await planItem(channel.id, v.itemId, v.plannedFor || null); return v.plannedFor ? "Date saved" : "Taken off the calendar"; });
export const decideIdeaAction = channelAction("editor", zItem.extend({ approve: zBool }), async (v, { user, channel }) => { await decideIdea(channel.id, v.itemId, v.approve, user.name); return v.approve ? "Idea approved. Next: write the script." : "Moved back to ideas"; });
export const deleteItemAction = channelAction("editor", zItem, async (v, { user, channel }) => { await deleteItem(channel.id, v.itemId, user.name); return "Deleted"; });
export const fillCalendarAction = channelAction("editor", z.object({ days: z.coerce.number().int().refine((n) => [30, 60, 90].includes(n)), longPerWeek: z.coerce.number().min(0).max(7), shortsPerWeek: z.coerce.number().min(0).max(14), start: zDay }), async (v, { user, channel }) => {
  await requireNiche(channel.id);
  if (!v.longPerWeek && !v.shortsPerWeek) throw new UserError("Choose at least one video or Short a week.");
  return job("Planning", await enqueue({ type: "calendar.fill", channelId: channel.id, payload: v, dedupeKey: `calendar:${channel.id}`, requestedBy: user.id }));
});

// ---------- make ----------
const itemJob = (type: string, message: string) => async (v: { itemId: string } & Record<string, unknown>, c: { user: { id: string }; channel: { id: string } }) => {
  const { itemId, ...payload } = v;
  await getItem(c.channel.id, itemId);
  return job(message, await enqueue({ type, channelId: c.channel.id, itemId, payload, dedupeKey: `${type}:${itemId}`, requestedBy: c.user.id }));
};
export const generateScriptAction = channelAction("editor", zItem.extend({ style: zText(100), instructions: z.string().max(3000).default("") }), itemJob("script.generate", "Writing"));
export const saveScriptAction = channelAction("editor", zItem.extend({ style: zText(100), content: z.string().max(500_000) }), async (v, { user, channel }) => {
  let raw: unknown;
  try { raw = JSON.parse(v.content); } catch { throw new UserError("The script couldn't be read. Reload the page and try again."); }
  const c = contentSchema.safeParse(raw);
  if (!c.success) { const i = c.error.issues[0]; throw new UserError(`${i.path.join(" ")}: ${i.message}`); }
  return `Saved as version ${await saveScript(channel.id, v.itemId, c.data, v.style, user.name)}`;
});
export const factCheckAction = channelAction("editor", zItem, itemJob("script.factcheck", "Checking claims"));
export const resolveClaimAction = channelAction("editor", zItem.extend({ index: z.coerce.number().int().min(0), sourceUrl: zOptional(zUrl) }), async (v, { user, channel }) => { await resolveClaim(channel.id, v.itemId, v.index, v.sourceUrl ?? "", user.name); return "Confirmed"; });
export const approveScriptAction = channelAction("editor", zItem, async (v, { user, channel }) => { await approveScript(channel.id, v.itemId, user); return "Script approved. Next: make the video."; });

export const renderAction = channelAction("editor", zItem.extend({ aspect: renderOptions.shape.aspect, quality: renderOptions.shape.quality, burnCaptions: zBool, introOutro: zBool, music: z.string().max(100) }), itemJob("render", "Rendering"));
export const attachAction = channelAction("editor", zItem.extend({ scene: z.coerce.number().int().min(0), slot: z.enum(["assetId", "voiceAssetId", "sfxAssetId"]), assetId: zOptional(zId) }), async (v, { channel }) => { await attachToScene(channel.id, v.itemId, v.scene, v.slot, v.assetId ?? null); return v.assetId ? "Added to the scene" : "Removed from the scene"; });
export const generateImageAction = channelAction("editor", zItem.extend({ scene: zOptional(z.coerce.number().int().min(0)), prompt: zText(2000), portrait: zBool, realistic: zBool, take: zBool }), async (v, { user, channel }) => {
  await getItem(channel.id, v.itemId);
  if (!(await allow(`image:${channel.id}`, 60, 3600))) throw new UserError("60 images were made in the last hour. Wait a little, to keep costs under control.");
  const a = await addGeneratedImage(channel.id, v.itemId, v, user.role);
  if (v.scene != null) await attachToScene(channel.id, v.itemId, v.scene, "assetId", a.id);
  return "Image added";
});
export const addStockAction = channelAction("editor", zItem.extend({ scene: zOptional(z.coerce.number().int().min(0)), provider: z.enum(["pexels", "openverse"]), q: zText(200), kind: z.enum(["image", "video"]), portrait: zBool, id: zText(100) }), async (v, { channel }) => {
  await getItem(channel.id, v.itemId);
  const a = await addStock(channel.id, v.itemId, v);
  if (v.scene != null) await attachToScene(channel.id, v.itemId, v.scene, "assetId", a.id);
  return `Added, with its licence (${a.license})`;
});
export const deleteAssetAction = channelAction("editor", z.object({ id: zId }), async (v, { user, channel }) => { await deleteAsset(channel.id, v.id, user.name); return "Deleted"; });
export const generateThumbnailsAction = channelAction("editor", zItem.extend({ assetId: zOptional(zId) }), itemJob("thumbnails.generate", "Drawing"));
export const makeThumbnailAction = channelAction("editor", zItem.extend({ layout: z.enum(["split", "banner", "badge", "frame"]), headline: zText(80), kicker: z.string().trim().max(30).default(""), assetId: zOptional(zId) }), async (v, { channel }) => {
  const t = await makeThumbnail(channel.id, v.itemId, { layout: v.layout, headline: v.headline, kicker: v.kicker, focal: "", rationale: "Your own design", assetId: v.assetId ?? null }, "manual");
  return `Thumbnail made. Text contrast is ${t.concept.contrast}:1${t.concept.contrast! < 4.5 ? ", which is hard to read. Change your brand colours." : "."}`;
});
export const selectThumbnailAction = channelAction("editor", zItem.extend({ id: zId }), async (v, { user, channel }) => { await selectThumbnail(channel.id, v.itemId, v.id, user.name); return "Chosen"; });
export const generateSeoAction = channelAction("editor", zItem, itemJob("seo.generate", "Writing"));
export const saveMetadataAction = channelAction("editor", zItem.extend({ title: zText(100), description: z.string().trim().max(4500), tags: zCommas, hashtags: zCommas, pinnedComment: z.string().max(1000), endScreen: z.string().max(500), categoryId: z.string().regex(/^\d+$/), containsSyntheticMedia: zBool, hasPaidPromotion: zBool, madeForKids: zBool }), async ({ itemId, ...v }, { user, channel }) => { await saveMetadata(channel.id, itemId, v, user.name); return "Saved"; });
export const setItemAffiliateAction = channelAction("editor", zItem.extend({ linkId: zId, on: zBool }), async (v, { channel }) => { await setItemAffiliate(channel.id, v.itemId, v.linkId, v.on); return v.on ? "Added to the description" : "Removed"; });

// ---------- publish ----------
export const checkAction = channelAction("editor", zItem, itemJob("compliance.run", "Checking"));
export const approvePublishAction = channelAction("owner", zItem.extend({ seenHash: z.string(), acknowledged: zBool, note: z.string().max(500).default("") }), async (v, { user, channel }) => { await approvePublish(channel.id, v.itemId, v, user); return "Approved. Nothing is published until you choose how below."; });
export const sendBackAction = channelAction("owner", zItem.extend({ note: z.string().max(500).default("") }), async (v, { user, channel }) => { await sendBack(channel.id, v.itemId, v.note, user); return "Sent back"; });
export const publishAction = channelAction("owner", zItem.extend({ mode: z.enum(["live", "simulated"]), when: z.enum(["now", "schedule"]).default("now"), visibility: z.enum(["private", "unlisted", "public"]), publishAt: zOptional(z.iso.datetime()) }), async (v, { user, channel }) => {
  if (v.when === "schedule" && !v.publishAt) throw new UserError("Choose the date and time.");
  return requestPublish(channel.id, v.itemId, { mode: v.mode, visibility: v.visibility, publishAt: v.when === "schedule" ? new Date(v.publishAt!) : null }, user);
});
export const markManualAction = channelAction("owner", zItem.extend({ url: zText(300) }), async (v, { user, channel }) => markManual(channel.id, v.itemId, v.url, user));
export const policyReviewed = action("editor", z.object({ url: z.string() }), async (v, user) => { await markPolicyReviewed(v.url, user.name); return "Marked as read"; });
export const importCsvAction = channelAction("editor", z.object({ file: z.instanceof(File) }), async ({ file }, { user, channel }) => {
  if (!file.size || file.size > 2_000_000) throw new UserError("Choose a CSV file under 2 MB.");
  const n = await importStudioCsv(channel.id, await file.text());
  await record({ channelId: channel.id, userId: user.id, actor: user.name, action: "changed", summary: `Imported impressions for ${n} videos` });
  return `Imported impressions and click-through rate for ${n} videos`;
});

// ---------- earn ----------
export const addTransactionAction = channelAction("editor", z.object({ kind: z.enum(["revenue", "expense", "platform_fee"]), source: zText(80), description: z.string().max(300).default(""), occurredOn: zDay, amount: zText(30), currency: zCurrency, rate: zOptional(z.coerce.number().positive()), itemId: zOptional(zId) }), async (v, { user, channel }) => { await addTransaction(channel, v, user.name); return "Recorded"; });
export const deleteTransactionAction = channelAction("editor", z.object({ id: zId }), async (v, { channel }) => { await deleteTransaction(channel.id, v.id); return "Deleted"; });
export const refreshRatesAction = action("editor", z.object({}), async () => `Rates updated. The European Central Bank published them on ${await refreshRates()}.`);
export const saveAffiliateAction = channelAction("editor", z.object({ id: zOptional(zId), program: zText(100), product: zText(120), url: zUrl, commission: z.string().max(100).default(""), keywords: zCommas, hasUsed: zBool, active: zBool }), async ({ id, ...v }, { channel }) => { await saveAffiliate(channel.id, id, v); return "Saved"; });
const sponsorFields = z.object({ brand: zText(120), category: z.string().max(100).default(""), website: z.union([zUrl, z.literal("")]).default(""), contactName: z.string().max(120).default(""), contactEmail: z.union([z.email(), z.literal("")]).default("") });
export const addSponsor = channelAction("editor", sponsorFields, async (v, { channel }) => { await db.insert(schema.sponsors).values({ channelId: channel.id, currency: channel.currency, ...v }); return `Added ${v.brand}`; });
const zCount = zOptional(z.coerce.number().int().min(0));
export const saveSponsor = channelAction("editor", sponsorFields.extend({ id: zId, stage: z.enum(SPONSOR_STAGES), itemId: zOptional(zId), deliverables: z.string().max(1000).default(""), price: z.string().default(""), currency: zCurrency, outreach: z.string().max(5000).default(""), nextStepOn: z.union([zDay, z.literal("")]).default(""), views: zCount, clicks: zCount, conversions: zCount, note: z.string().max(1000).default("") }), async ({ id, price, itemId, nextStepOn, views, clicks, conversions, note, ...v }, { user, channel }) => {
  if (itemId) await getItem(channel.id, itemId);
  let priceMinor: number | null = null;
  if (price.trim()) try { priceMinor = toMinor(price, v.currency); } catch (e) { throw new UserError((e as Error).message); }
  const r = await db.update(schema.sponsors).set({ ...v, priceMinor, itemId: itemId ?? null, nextStepOn: nextStepOn || null, campaign: { views, clicks, conversions, note } }).where(and(eq(schema.sponsors.id, id), eq(schema.sponsors.channelId, channel.id))).returning();
  if (!r.length) throw new UserError("That sponsor no longer exists.");
  await record({ channelId: channel.id, userId: user.id, actor: user.name, action: "changed", summary: `Updated the sponsor ${v.brand} (${v.stage})` });
  return "Saved";
});
export const deleteSponsor = channelAction("editor", z.object({ id: zId }), async ({ id }, { channel }) => { await db.delete(schema.sponsors).where(and(eq(schema.sponsors.id, id), eq(schema.sponsors.channelId, channel.id))); redirect("/sponsors"); });
export const researchSponsorAction = channelAction("editor", z.object({ id: zId }), async ({ id }, { user, channel }) => job("Researching", await enqueue({ type: "sponsor.research", channelId: channel.id, payload: { sponsorId: id }, dedupeKey: `sponsor:${id}`, requestedBy: user.id })));
export const saveOfferAction = channelAction("editor", z.object({ id: zOptional(zId), type: z.enum(["ebook", "template", "checklist", "course", "download", "resource", "service", "consultation", "membership"]), name: zText(120), pitch: z.string().max(2000).default(""), url: z.union([zUrl, z.literal("")]).default(""), price: z.string().default(""), currency: zCurrency, status: z.enum(["planned", "live", "retired"]) }), async ({ id, price, ...v }, { channel }) => {
  let priceMinor: number | null = null;
  if (price.trim()) try { priceMinor = toMinor(price, v.currency); } catch (e) { throw new UserError((e as Error).message); }
  await saveOffer(channel.id, id, { ...v, priceMinor });
  return "Saved";
});
export const setLeadStatus = channelAction("editor", z.object({ id: zId, status: z.enum(["new", "contacted", "won", "lost"]) }), async (v, { channel }) => {
  const mine = db.select({ id: schema.offers.id }).from(schema.offers).where(eq(schema.offers.channelId, channel.id));
  await db.update(schema.leads).set({ status: v.status }).where(and(eq(schema.leads.id, v.id), sql`${schema.leads.offerId} in ${mine}`));
  return "Saved";
});
export const deleteLead = channelAction("owner", z.object({ id: zId }), async (v, { channel }) => {
  await db.delete(schema.leads).where(and(eq(schema.leads.id, v.id), sql`${schema.leads.offerId} in ${db.select({ id: schema.offers.id }).from(schema.offers).where(eq(schema.offers.channelId, channel.id))}`));
  return "Personal details deleted";
});
/** Public form. No session: a hidden trap field, a rate limit and strict validation protect it instead. */
export async function submitLead(_p: ActionState, fd: FormData): Promise<ActionState> {
  const v = z.object({ slug: z.string().max(80), name: zText(120), email: z.email("Enter a valid email address").max(200), message: z.string().trim().max(2000).default(""), consent: zBool, company_site: z.string().default("") }).safeParse(formObject(fd));
  if (!v.success) return { ok: false, message: v.error.issues[0].message };
  if (!v.data.consent) return { ok: false, message: "Tick the box so we may reply to you." };
  const thanks = { ok: true, message: "Thank you. Your message was sent." };
  if (v.data.company_site) return thanks;
  if (!(await allow(`lead:${await ip()}`, 5, 3600)) || !(await allow(`lead-form:${v.data.slug}`, 100, 3600))) return { ok: false, message: "Too many messages. Try again later." };
  const [o] = await db.select().from(schema.offers).where(and(eq(schema.offers.slug, v.data.slug), eq(schema.offers.status, "live")));
  if (!o) return { ok: false, message: "This page is no longer taking messages." };
  await db.insert(schema.leads).values({ offerId: o.id, name: v.data.name, email: v.data.email, message: v.data.message });
  await db.insert(schema.notifications).values({ channelId: o.channelId, title: `New message about "${o.name}"`, href: "/monetization?view=offers" });
  await sendEvent("lead.created", { offer: o.name, name: v.data.name, email: v.data.email, message: v.data.message });
  return thanks;
}

// ---------- run ----------
export const saveScheduleAction = channelAction("owner", z.object({ type: z.string(), cron: zText(60), timezone: zText(60), enabled: zBool }), async (v, { user, channel }) => { await saveSchedule(channel.id, v, user.name); return v.enabled ? "Saved and switched on" : "Saved and switched off"; });
export const retryJob = channelAction("editor", z.object({ id: zId }), async ({ id }, { channel }) => {
  const j = schema.jobs;
  // Uploads restart from Publishing, where the approval is checked again.
  const [old] = await db.select().from(j).where(and(eq(j.id, id), eq(j.channelId, channel.id), eq(j.status, "failed")));
  if (!old) throw new UserError("That job can't be started again.");
  if (old.type.startsWith("publish.")) throw new UserError("Start the upload again under Publishing.");
  return job("Started again", await enqueue({ type: old.type, channelId: channel.id, itemId: old.itemId, payload: old.payload, dedupeKey: old.dedupeKey ?? undefined }));
});
export const cancelJob = channelAction("editor", z.object({ id: zId }), async ({ id }, { channel }) => {
  const j = schema.jobs, r = await db.update(j).set({ status: "cancelled", finishedAt: new Date() }).where(and(eq(j.id, id), eq(j.channelId, channel.id), eq(j.status, "queued"), sql`${j.type} not like 'publish.%'`)).returning();
  if (!r.length) throw new UserError("Only work that hasn't started can be cancelled.");
  return "Cancelled";
});
export const startLaunchAction = channelAction("editor", z.object({ start: zDay, hoursPerWeek: z.coerce.number().min(2).max(80), hoursPerVideo: z.coerce.number().min(1).max(60), budget: z.enum(["low", "medium", "high"]) }), async (v, { channel }) => {
  const p = await startLaunch(channel.id, v);
  return `Plan made: ${p.videos} video${p.videos === 1 ? "" : "s"} and ${p.shorts} Shorts in about ${Math.round(p.total)} hours.${p.tight ? " That is more than you said you have. Start later, or move some dates." : ""}`;
});
export const toggleTaskAction = channelAction("editor", z.object({ id: zId, done: zBool }), async (v, { channel }) => { await toggleTask(channel.id, v.id, v.done); return v.done ? "Done" : "Reopened"; });
export const moveTaskAction = channelAction("editor", z.object({ id: zId, dueOn: zDay }), async (v, { channel }) => { await moveTask(channel.id, v.id, v.dueOn); return "Moved"; });

export const saveChannel = channelAction("owner", z.object({
  name: zText(80), concept: z.string().max(2000).default(""), audience: z.string().max(1000).default(""), pillars: zLines, tone: zText(300), language: z.string().regex(/^[a-z]{2}$/), country: z.string().regex(/^[A-Z]{2}$/), currency: zCurrency, tagline: z.string().max(100).default(""), yppJoined: z.enum(["none", "expanded", "full"]).default("none"),
  primary: zColor, secondary: zColor, background: zColor, text: zColor, voiceProvider: z.enum(["local", "elevenlabs"]), voiceId: zText(100), voiceSpeed: z.coerce.number().min(0.7).max(1.3), pronunciations: zLines,
}), async (v, { user, channel }) => {
  const { tagline, primary, secondary, background, text, voiceProvider, voiceId, voiceSpeed, pronunciations, ...rest } = v;
  if (v.currency !== channel.currency) {
    const [{ n }] = await db.select({ n: count() }).from(schema.transactions).where(eq(schema.transactions.channelId, channel.id));
    if (n) throw new UserError("The currency can't change once money is recorded, because earlier exchange rates are fixed to it.");
  }
  const map = Object.fromEntries(pronunciations.map((l) => l.split("=").map((x) => x.trim())).filter((p) => p.length === 2 && p[0] && p[1]) as [string, string][]);
  await db.update(schema.channels).set({ ...rest, pillars: rest.pillars.slice(0, 8), brand: { tagline, primary, secondary, background, text, voiceProvider, voiceId, voiceSpeed, pronunciations: map } }).where(eq(schema.channels.id, channel.id));
  await record({ channelId: channel.id, userId: user.id, actor: user.name, action: "changed", summary: "Updated the channel settings" });
  return "Saved";
});
export const addChannelAction = action("owner", z.object({ name: zText(80), currency: zCurrency, country: z.string().regex(/^[A-Z]{2}$/), language: z.string().regex(/^[a-z]{2}$/) }), async (v) => { const c = await createChannel(v); await pickChannel(c.id); redirect("/"); });
export const saveCredentialAction = action("owner", z.object({ name: z.enum(Object.keys(CREDENTIALS) as [CredentialName, ...CredentialName[]]), value: z.string().trim().max(500).default("") }), async (v, user) => {
  if (process.env[v.name]) throw new UserError("This key is set on the server and can only be changed there.");
  if (v.name === "WEBHOOK_URL" && v.value && !/^https:\/\//.test(v.value)) throw new UserError("The webhook address must start with https://");
  await saveCredential(v.name, v.value);
  await clearTests(INTEGRATIONS.filter((i) => i.keys.includes(v.name)).map((i) => i.id));
  await record({ userId: user.id, actor: user.name, action: "connected", summary: `${v.value ? "Saved" : "Removed"} the ${CREDENTIALS[v.name]}` });
  return v.value ? "Saved and encrypted. Test it next." : "Removed";
});
export const testIntegrationAction = action("owner", z.object({ id: z.string() }), async ({ id }) => { const e = await testIntegration(id); if (e) throw new UserError(e); return "It works"; });
export const disconnectYouTube = channelAction("owner", z.object({}), async (_v, { user, channel }) => { await disconnect(channel.id); await record({ channelId: channel.id, userId: user.id, actor: user.name, action: "connected", summary: "Disconnected YouTube" }); return "Disconnected. The stored access was deleted."; });
export const saveAppSettings = action("owner", z.object({}).loose(), async (raw, user) => {
  const { ypp: _y, weights: _w, budget: _b, prices: _p, fxToUsd: _f, fxUpdatedAt: _u, ...editable } = settingsSchema.shape;
  void [_y, _w, _b, _p, _f, _u];
  const patch: Record<string, unknown> = {};
  for (const k of Object.keys(editable)) patch[k] = k === "webResearch" || k === "allowSimulated" ? raw[k] === "on" : raw[k];
  const cur = await getSettings();
  const group = (name: "budget" | "prices") => Object.fromEntries(Object.keys(cur[name]).map((k) => [k, raw[`${name}.${k}`] ?? cur[name][k as never]]));
  const ypp = Object.fromEntries(Object.keys(cur.ypp).map((k) => [k, raw[`ypp.${k}`] ?? cur.ypp[k as keyof typeof cur.ypp]]));
  const fx = Object.fromEntries(CURRENCIES.filter((c) => c !== "USD" && String(raw[`fx.${c}`] ?? "").trim()).map((c) => [c, raw[`fx.${c}`]]));
  const next = settingsSchema.safeParse({ ...cur, ...patch, ypp, budget: group("budget"), prices: group("prices"), fxToUsd: { ...fx, USD: 1 } });
  if (!next.success) throw new UserError(`${next.error.issues[0].path.join(" ")}: ${next.error.issues[0].message}`);
  if (next.data.sponsorCpmLow > next.data.sponsorCpmHigh) throw new UserError("The low sponsor rate must be below the high one.");
  await saveSettings(next.data);
  await record({ userId: user.id, actor: user.name, action: "changed", summary: "Updated the app settings" });
  return "Saved";
});
