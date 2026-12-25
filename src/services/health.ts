import { getSettings } from "@/lib/settings";
import { count, eq, gte, sum } from "drizzle-orm";
import { db, schema } from "@/db";

export async function workerOnline() {
  const [row] = await db.select().from(schema.settings).where(eq(schema.settings.key, "worker"));
  const at = (row?.value as { at?: string } | undefined)?.at;
  return !!at && Date.now() - Date.parse(at) < 60_000;
}

/** Tokens used since the first of the month (UTC), and what they cost at the prices in Settings. */
export async function aiUsage() {
  const u = schema.llmUsage, now = new Date();
  const [[row], { llmInputPrice, llmOutputPrice }] = await Promise.all([
    db.select({ calls: count(), input: sum(u.inputTokens).mapWith(Number), output: sum(u.outputTokens).mapWith(Number) }).from(u)
      .where(gte(u.createdAt, new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)))),
    getSettings(),
  ]);
  const input = row.input ?? 0, output = row.output ?? 0;
  return { calls: row.calls, input, output, usd: (input * llmInputPrice + output * llmOutputPrice) / 1e6 };
}
