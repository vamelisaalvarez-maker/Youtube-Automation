import { and, eq, sql } from "drizzle-orm";
import { db, pool, schema } from "@/db";
import { PermanentError, UserError, errorText } from "@/lib/errors";
import { log } from "@/lib/log";

export type Job = typeof schema.jobs.$inferSelect;
export type JobContext = { job: Job; progress: (text: string) => Promise<void> };
export type Handler = (ctx: JobContext) => Promise<string>;
type Enqueue = {
  type: string; channelId?: string | null; itemId?: string | null; payload?: Record<string, unknown>;
  dedupeKey?: string; runAt?: Date; maxAttempts?: number; requestedBy?: string | null;
};

const LEASE_SECONDS = 120;

/** With a dedupeKey, returns the job already waiting or running instead of adding a second one. */
export async function enqueue(j: Enqueue): Promise<string> {
  const [row] = await db.insert(schema.jobs).values(j)
    .onConflictDoNothing({ target: schema.jobs.dedupeKey, where: sql`status in ('queued','running')` })
    .returning({ id: schema.jobs.id });
  if (row) return row.id;
  const [existing] = await db.select({ id: schema.jobs.id }).from(schema.jobs)
    .where(and(eq(schema.jobs.dedupeKey, j.dedupeKey!), sql`status in ('queued','running')`));
  return existing?.id ?? enqueue(j);
}

/** Claims one due job. An expired lease means the worker died, so the job is claimed again. */
export async function claim(): Promise<Job | null> {
  await pool.query(`update jobs set status = 'failed', finished_at = now(), lease_until = null,
      error = 'The worker stopped while running this job, and no attempts are left.'
    where status = 'running' and lease_until < now() and attempts >= max_attempts`);
  const { rows } = await pool.query<{ id: string }>(
    `update jobs set status = 'running', attempts = attempts + 1, lease_until = now() + make_interval(secs => $1), error = null
     where id = (select id from jobs
       where (status = 'queued' and run_at <= now()) or (status = 'running' and lease_until < now())
       order by run_at limit 1 for update skip locked)
     returning id`, [LEASE_SECONDS]);
  if (!rows[0]) return null;
  return (await db.select().from(schema.jobs).where(eq(schema.jobs.id, rows[0].id)))[0];
}

/** Attempt number is a fence: a worker that lost its lease can't overwrite the newer attempt. */
const mine = (job: Job) => and(eq(schema.jobs.id, job.id), eq(schema.jobs.attempts, job.attempts), eq(schema.jobs.status, "running"));

export async function run(job: Job, handlers: Record<string, Handler>, onFailed?: (job: Job, error: string) => Promise<void>) {
  const beat = setInterval(() => {
    db.update(schema.jobs).set({ leaseUntil: sql`now() + make_interval(secs => ${LEASE_SECONDS})` }).where(mine(job))
      .catch((e) => log.error("lease renewal failed", { job: job.id, error: errorText(e) }));
  }, (LEASE_SECONDS / 3) * 1000);
  try {
    const handler = handlers[job.type];
    if (!handler) throw new PermanentError(`No handler for job type "${job.type}"`);
    const result = await handler({
      job,
      progress: async (text) => { await db.update(schema.jobs).set({ progress: text }).where(mine(job)); },
    });
    await db.update(schema.jobs).set({ status: "succeeded", result, finishedAt: new Date(), leaseUntil: null, progress: "" }).where(mine(job));
    log.info("job done", { job: job.id, type: job.type });
  } catch (e) {
    const error = errorText(e);
    const final = e instanceof PermanentError || e instanceof UserError || job.attempts >= job.maxAttempts;
    log.error("job failed", { job: job.id, type: job.type, attempt: job.attempts, final, error });
    if (final) {
      await db.update(schema.jobs).set({ status: "failed", error, finishedAt: new Date(), leaseUntil: null }).where(mine(job));
      await onFailed?.(job, error);
    } else {
      const delay = 15 * 4 ** (job.attempts - 1);
      await db.update(schema.jobs).set({ status: "queued", error, leaseUntil: null, runAt: sql`now() + make_interval(secs => ${delay})` }).where(mine(job));
    }
  } finally {
    clearInterval(beat);
  }
}
