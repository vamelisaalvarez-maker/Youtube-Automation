import { randomUUID } from "node:crypto";
import { and, eq, gte, isNotNull, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { sha256 } from "@/lib/crypto";
import { PermanentError, UserError, errorText } from "@/lib/errors";
import { HttpError } from "@/lib/http";
import { getSettings, type AppSettings } from "@/lib/settings";

const g = schema.generations;
export type Generation = typeof g.$inferSelect;
/** What a request cost, or is expected to cost until the provider says. A refusal that cost nothing is stored as 0. */
const cost = sql<number>`coalesce(sum(coalesce(${g.actualUsd}, ${g.estimateUsd})), 0)::float`;
const monthStart = () => { const d = new Date(); return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)); };
const dayStart = () => new Date(new Date().toISOString().slice(0, 10));
export const usd = (n: number) => `$${n.toFixed(n > 0 && n < 0.1 ? 3 : 2)}`;

type Tx = Pick<typeof db, "select">;
export async function spending(itemId: string | null, tx: Tx = db) {
  const real = eq(g.simulated, false);
  // One after the other: inside a transaction they share a single connection.
  const [month] = await tx.select({ usd: cost }).from(g).where(and(real, gte(g.createdAt, monthStart())));
  const [item] = itemId ? await tx.select({ usd: cost }).from(g).where(and(real, eq(g.itemId, itemId))) : [{ usd: 0 }];
  const today = await tx.select({ kind: g.kind, n: sql<number>`count(*)::int` }).from(g).where(and(real, gte(g.createdAt, dayStart()), sql`${g.provider} <> 'local'`)).groupBy(g.kind);
  const count = (k: string) => today.find((t) => t.kind === k)?.n ?? 0;
  return { monthUsd: month.usd, itemUsd: item.usd, clipsToday: count("video"), imagesToday: count("image") };
}
export type Ask = { kind: Generation["kind"]; usd: number; storyboardApproved: boolean; role: string; capUsd: number | null };
/** Pure, so every rule can be tested. Returns why a paid request may not start, or null. */
export function refusal(a: Ask, s: Awaited<ReturnType<typeof spending>>, b: AppSettings["budget"]): string | null {
  const cap = Math.min(b.perVideoUsd, a.capUsd ?? Infinity);
  if (a.kind === "video" && s.clipsToday >= b.dailyClips) return `Today's limit of ${b.dailyClips} clips is used up. An owner can raise it under Costs.`;
  if (a.kind === "image" && s.imagesToday >= b.dailyImages) return `Today's limit of ${b.dailyImages} images is used up. An owner can raise it under Costs.`;
  if (s.monthUsd + a.usd > b.monthlyUsd + 1e-9) return `This costs about ${usd(a.usd)}, and ${usd(Math.max(0, b.monthlyUsd - s.monthUsd))} is left of this month's ${usd(b.monthlyUsd)}.`;
  if (s.itemUsd + a.usd > cap + 1e-9) return `This costs about ${usd(a.usd)}, and ${usd(Math.max(0, cap - s.itemUsd))} is left of the ${usd(cap)} limit for this video.`;
  if (a.kind === "video" && !a.storyboardApproved && a.usd > b.beforeApprovalUsd) return "Approve the storyboard before paying for clips.";
  if (a.kind !== "voice" && a.usd > b.ownerOverUsd && a.role !== "owner") return `Requests over ${usd(b.ownerOverUsd)} need an owner.`;
  return null;
}
export type Reserve = Omit<Ask, "usd"> & { channelId: string; itemId: string | null; scene?: number | null; provider: string; model: string; usd: number; simulated?: boolean; request: Record<string, unknown>; key: unknown };
/** Checks the limits and books the cost in one step, so two people can't both spend the last dollar. An identical open request is returned, not repeated. */
export async function reserve(r: Reserve): Promise<{ row: Generation; repeated: boolean }> {
  const { budget } = await getSettings(), requestKey = sha256(JSON.stringify([r.kind, r.provider, r.model, r.key]));
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(71002)`);
    const [open] = await tx.select().from(g).where(and(eq(g.channelId, r.channelId), eq(g.requestKey, requestKey), sql`${g.status} <> 'failed'`));
    if (open) return { row: open, repeated: true };
    if (!r.simulated && r.provider !== "local") {
      const no = refusal(r, await spending(r.itemId, tx), budget);
      if (no) throw new UserError(no);
    }
    const [row] = await tx.insert(g).values({ channelId: r.channelId, itemId: r.itemId, scene: r.scene ?? null, kind: r.kind, provider: r.provider, model: r.model, requestKey, request: r.request, estimateUsd: r.simulated ? 0 : r.usd, simulated: !!r.simulated }).returning();
    return { row, repeated: false };
  });
}
export const mark = (id: string, v: Partial<Generation>) => db.update(g).set(v).where(eq(g.id, id));
/** A clear refusal cost nothing and may be tried again. Anything else might have been charged, so it is never repeated by itself. */
export async function settleFailure(id: string, e: unknown): Promise<never> {
  const http = [e, (e as Error)?.cause].find((x): x is HttpError => x instanceof HttpError), refused = !!http && http.status >= 400 && http.status < 500 && http.status !== 408;
  await mark(id, refused ? { status: "failed", actualUsd: 0, error: errorText(e) } : { status: "unknown", error: errorText(e) });
  if (refused) throw new PermanentError(`${errorText(e)}. Nothing was charged.`, { cause: e });
  throw new PermanentError(`No clear answer came back: ${errorText(e)}. It may have been charged, so it won't be sent again by itself. Check the provider's own dashboard, then clear it under Costs.`, { cause: e });
}
/** A paid request that answers directly, such as an image or a line of speech. */
export async function paidCall<T>(r: Reserve, call: () => Promise<T>, done: (row: Generation, result: T) => Promise<Partial<Generation>>): Promise<Generation> {
  const { row, repeated } = await reserve(r);
  if (repeated) {
    if (row.status === "succeeded") return row;
    throw new UserError(row.status === "unknown" ? "This same request got no clear answer earlier and may have been charged. Clear it under Costs before you pay again." : "This same request is already running.");
  }
  await mark(row.id, { status: "submitting" });
  let result: T;
  try { result = await call(); } catch (e) { return settleFailure(row.id, e); }
  // The money is spent from here on, whatever happens to the file.
  await mark(row.id, { actualUsd: r.usd });
  const extra = await done(row, result).catch(async (e) => { await mark(row.id, { status: "unknown", error: `Paid for, but the file couldn't be kept: ${errorText(e)}` }); throw e; });
  const [saved] = await db.update(g).set({ status: "succeeded", ...extra }).where(eq(g.id, row.id)).returning();
  return saved;
}
/** After a person has looked at the provider's dashboard. */
export async function clearUnknown(channelId: string, id: string, charged: boolean) {
  const r = await db.update(g).set({ status: "failed", ...(charged ? {} : { actualUsd: 0 }) }).where(and(eq(g.id, id), eq(g.channelId, channelId), sql`${g.status} in ('unknown','submitting')`)).returning();
  if (!r.length) throw new UserError("That request is already settled.");
}
export const listGenerations = (itemId: string) => db.select().from(g).where(and(eq(g.itemId, itemId), isNotNull(g.kind))).orderBy(sql`${g.createdAt} desc`).limit(60);
export const newTake = () => randomUUID().slice(0, 8);
