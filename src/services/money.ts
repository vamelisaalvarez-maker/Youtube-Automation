import { and, desc, eq, gte, lte } from "drizzle-orm";
import { db, schema } from "@/db";
import type { YppJoined } from "@/db/schema";
import { record } from "@/lib/activity";
import { UserError } from "@/lib/errors";
import { isoDay } from "@/lib/format";
import { httpJson } from "@/lib/http";
import { CURRENCIES, convert, toMinor } from "@/lib/money";
import { getSettings, saveSettings, type AppSettings } from "@/lib/settings";
import { channelSeries, rangeOf, totals } from "./analytics";
import { getItem, type Channel } from "./channels";
import { getConnection } from "@/providers/youtube";

const tx = schema.transactions;
export const REVENUE_SOURCES = ["YouTube ads", "Affiliate commissions", "Sponsorships", "Digital products", "Services", "Memberships", "Other"] as const;
export const EXPENSE_SOURCES = ["Software", "AI usage", "Equipment", "Freelancers", "Music and stock", "Other"] as const;

/** Units of `base` for one unit of `from`, through USD. */
export function crossRate(s: Pick<AppSettings, "fxToUsd">, from: string, base: string) {
  if (from === base) return 1;
  const a = s.fxToUsd[from], b = s.fxToUsd[base];
  if (!a || !b) throw new UserError(`No exchange rate for ${!a ? from : base}. Add it under Settings, or enter the rate on this form.`);
  return a / b;
}
export async function refreshRates() {
  const others = CURRENCIES.filter((c) => c !== "USD");
  const r = await httpJson<{ date: string; rates: Record<string, number> }>(`https://api.frankfurter.dev/v1/latest?base=USD&symbols=${others.join(",")}`, { service: "Exchange rate service" });
  const fxToUsd = { ...(await getSettings()).fxToUsd, USD: 1, ...Object.fromEntries(Object.entries(r.rates).map(([c, v]) => [c, 1 / v])) };
  await saveSettings({ fxToUsd, fxUpdatedAt: r.date });
  return r.date;
}
export async function addTransaction(channel: Channel, v: { kind: "revenue" | "expense" | "platform_fee"; source: string; description: string; occurredOn: string; amount: string; currency: string; rate?: number; itemId?: string }, actor: string) {
  if (v.occurredOn > isoDay(new Date(Date.now() + 864e5))) throw new UserError("Record money once it has been earned or spent. The date can't be in the future.");
  if (v.itemId) await getItem(channel.id, v.itemId);
  let amountMinor: number;
  try { amountMinor = toMinor(v.amount, v.currency); } catch (e) { throw new UserError((e as Error).message); }
  const rateToBase = v.currency === channel.currency ? 1 : v.rate ?? crossRate(await getSettings(), v.currency, channel.currency);
  await db.insert(tx).values({ channelId: channel.id, kind: v.kind, source: v.source, description: v.description, occurredOn: v.occurredOn, amountMinor, currency: v.currency, rateToBase, itemId: v.itemId ?? null, isDemo: channel.isDemo });
  await record({ channelId: channel.id, itemId: v.itemId, actor, action: "changed", summary: `Recorded ${v.kind.replace("_", " ")}: ${v.source}` });
}
export const deleteTransaction = (channelId: string, id: string) => db.delete(tx).where(and(eq(tx.id, id), eq(tx.channelId, channelId)));

type Row = Pick<typeof tx.$inferSelect, "kind" | "source" | "occurredOn" | "amountMinor" | "currency" | "rateToBase" | "itemId">;
/** All totals are in minor units of the base currency. */
export function summarize(rows: Row[], base: string) {
  const zero = () => ({ gross: 0, expenses: 0, fees: 0, affiliate: 0, net: 0 });
  const total = zero(), months = new Map<string, ReturnType<typeof zero>>(), sources = new Map<string, number>(), items = new Map<string, number>();
  for (const r of rows) {
    const v = convert(r.amountMinor, r.currency, base, r.rateToBase), m = r.occurredOn.slice(0, 7);
    if (!months.has(m)) months.set(m, zero());
    for (const t of [total, months.get(m)!]) {
      if (r.kind === "revenue") { t.gross += v; if (r.source === "Affiliate commissions") t.affiliate += v; } else if (r.kind === "expense") t.expenses += v; else t.fees += v;
      t.net = t.gross - t.expenses - t.fees;
    }
    if (r.kind === "revenue") sources.set(r.source, (sources.get(r.source) ?? 0) + v);
    if (r.itemId) items.set(r.itemId, (items.get(r.itemId) ?? 0) + (r.kind === "revenue" ? v : -v));
  }
  const keys = [...months.keys()].sort(), series: ({ month: string } & ReturnType<typeof zero>)[] = [];
  if (keys.length) for (const d = new Date(keys[0] + "-01T00:00:00Z"); isoDay(d).slice(0, 7) <= keys.at(-1)!; d.setUTCMonth(d.getUTCMonth() + 1)) { const m = isoDay(d).slice(0, 7); series.push({ month: m, ...(months.get(m) ?? zero()) }); }
  return { total, months: series, sources: [...sources].map(([source, amount]) => ({ source, amount })).sort((a, b) => b.amount - a.amount), items: [...items].map(([itemId, net]) => ({ itemId, net })).sort((a, b) => b.net - a.net) };
}
export async function moneySummary(channel: Channel, from?: string, to?: string) {
  const rows = await db.select().from(tx).where(and(eq(tx.channelId, channel.id), from ? gte(tx.occurredOn, from) : undefined, to ? lte(tx.occurredOn, to) : undefined)).orderBy(desc(tx.occurredOn), desc(tx.createdAt));
  return { rows, ...summarize(rows, channel.currency) };
}

export type YppInput = { subs: number | null; watchHours: number | null; shorts90: number | null; uploads90: number | null };
/** What a new applicant needs for ad revenue, from support.google.com/youtube/answer/12843009. Channels already in are not affected. */
export const YPP_CHANGE = { from: "2027-02-01", fullHours: 8000, fullShorts: 20_000_000 };
export const yppRule = (day: string) => (day < YPP_CHANGE.from ? { fullHours: 4000, fullShorts: 10_000_000 } : { fullHours: YPP_CHANGE.fullHours, fullShorts: YPP_CHANGE.fullShorts });
/** Progress towards each tier on a given day (YYYY-MM-DD). A tier needs its subscribers (and uploads) plus either watch hours or Shorts views. */
export function yppProgress(i: YppInput, t: AppSettings["ypp"], day: string, joined: YppJoined = "none") {
  const rule = yppRule(day), fullHours = t.fullHours ?? rule.fullHours, fullShorts = t.fullShorts ?? rule.fullShorts;
  const bar = (label: string, have: number | null, need: number) => ({ label, have, need, pct: have == null ? 0 : Math.min(100, Math.floor((have / need) * 100)), met: have != null && have >= need });
  const tier = (name: string, isIn: boolean, unlocks: string, must: ReturnType<typeof bar>[], either: ReturnType<typeof bar>[]) => ({ name, joined: isIn, unlocks, must, either, numbersMet: must.every((b) => b.met) && either.some((b) => b.met) });
  return [
    tier("Expanded program", joined !== "none", "Fan funding, such as memberships and Supers, and selected Shopping features", [bar("Subscribers", i.subs, t.expandedSubs), bar("Public uploads, 90 days", i.uploads90, t.expandedUploads)], [bar("Public watch hours, 12 months", i.watchHours, t.expandedHours), bar("Public Shorts views, 90 days", i.shorts90, t.expandedShorts)]),
    tier("Full program", joined === "full", "Ad and YouTube Premium revenue sharing", [bar("Subscribers", i.subs, t.fullSubs)], [bar("Public watch hours, 12 months", i.watchHours, fullHours), bar("Public Shorts views, 90 days", i.shorts90, fullShorts)]),
  ];
}
export async function yppStatus(channel: Channel) {
  const [conn, year, quarter, { ypp }, vids] = await Promise.all([
    getConnection(channel.id), channelSeries(channel.id, rangeOf(365)), channelSeries(channel.id, rangeOf(90)), getSettings(),
    db.select({ at: schema.ytVideos.publishedAt }).from(schema.ytVideos).where(eq(schema.ytVideos.channelId, channel.id)),
  ]);
  const y = totals(year), q = totals(quarter), has = year.length > 0;
  // Shorts-feed hours don't count. Their share is approximated by views, so this is a rough figure.
  const hours = has ? Math.round((y.watchMinutes / 60) * (y.views ? y.longViews / y.views : 1)) : null;
  const input: YppInput = { subs: conn?.subscribers ?? (channel.isDemo ? year.reduce((n, r) => n + r.subsGained - r.subsLost, 0) : null), watchHours: hours, shorts90: has ? q.shortsViews : null, uploads90: vids.length ? vids.filter((v) => +v.at > Date.now() - 90 * 864e5).length : null };
  const today = isoDay(new Date()), joined = channel.yppJoined;
  // Only worth announcing while it is ahead, still applies to this channel, and isn't replaced by the owner's own numbers.
  const change = today < YPP_CHANGE.from && joined !== "full" && (ypp.fullHours == null || ypp.fullShorts == null) ? YPP_CHANGE : null;
  return { tiers: yppProgress(input, ypp, today, joined), change, provenance: y.provenance, days: year.length, verifiedOn: ypp.verifiedOn };
}
