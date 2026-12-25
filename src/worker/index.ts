import { db, pool, schema } from "@/db";
import { claim, run } from "@/jobs/queue";
import { env } from "@/lib/env";
import { errorText } from "@/lib/errors";
import { log } from "@/lib/log";
import { HANDLERS, onJobFailed, tick } from "@/services/automation";

env();
const CONCURRENCY = Math.max(1, Number(process.env.WORKER_CONCURRENCY ?? 2));
let stopping = false;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function heartbeat() {
  const value = { at: new Date().toISOString() };
  await db.insert(schema.settings).values({ key: "worker", value }).onConflictDoUpdate({ target: schema.settings.key, set: { value } });
}
async function every(ms: number, name: string, f: () => Promise<unknown>) {
  while (!stopping) {
    await f().catch((e) => log.error(`${name} failed`, { error: errorText(e) }));
    for (let t = 0; t < ms && !stopping; t += 500) await sleep(500);
  }
}
async function lane() {
  while (!stopping) {
    try {
      const job = await claim();
      if (job) await run(job, HANDLERS, onJobFailed);
      else await sleep(1000);
    } catch (e) {
      log.error("queue error", { error: errorText(e) });
      await sleep(5000);
    }
  }
}
for (const s of ["SIGTERM", "SIGINT"] as const) process.on(s, () => {
  if (stopping) process.exit(1);
  stopping = true;
  log.info("worker stopping after current jobs");
});
log.info("worker started", { concurrency: CONCURRENCY });
await Promise.all([every(15_000, "heartbeat", heartbeat), every(30_000, "scheduler", () => tick()), ...Array.from({ length: CONCURRENCY }, lane)]);
await pool.end();
log.info("worker stopped");
