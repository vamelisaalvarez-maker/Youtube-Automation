import { sql } from "drizzle-orm";
import { db, schema } from "@/db";

/** Fixed window, counted in Postgres so it holds across instances. Returns false when over the limit. */
export async function allow(key: string, limit: number, windowSeconds: number) {
  const reset = sql`now() + make_interval(secs => ${windowSeconds})`;
  const r = schema.rateLimits;
  const [row] = await db.insert(r).values({ key, count: 1, resetAt: reset as unknown as Date })
    .onConflictDoUpdate({
      target: r.key,
      set: {
        count: sql`case when ${r.resetAt} < now() then 1 else ${r.count} + 1 end`,
        resetAt: sql`case when ${r.resetAt} < now() then ${reset} else ${r.resetAt} end`,
      },
    }).returning({ count: r.count });
  return row.count <= limit;
}
