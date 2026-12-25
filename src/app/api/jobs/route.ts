import { and, desc, eq, inArray, or } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { fail, guard } from "@/lib/api";
import { JOB_NAMES } from "@/services/workflows";
import { workerOnline } from "@/services/health";

export const GET = (req: Request) => guard(req, "viewer", async () => {
  const q = new URL(req.url).searchParams, channel = z.uuid().safeParse(q.get("channel"));
  if (!channel.success) return fail(400, "Unknown channel");
  const ids = (q.get("ids") ?? "").split(",").filter((x) => z.uuid().safeParse(x).success).slice(0, 50), j = schema.jobs;
  const rows = await db.select({ id: j.id, type: j.type, status: j.status, progress: j.progress, result: j.result, error: j.error, itemTitle: schema.items.title, runAt: j.runAt }).from(j).leftJoin(schema.items, eq(schema.items.id, j.itemId))
    .where(and(eq(j.channelId, channel.data), or(inArray(j.status, ["queued", "running"]), ids.length ? inArray(j.id, ids) : undefined))).orderBy(desc(j.createdAt)).limit(100);
  // Checks planned for later, such as a scheduled video's status, aren't "running".
  const jobs = rows.filter((r) => r.status !== "queued" || +r.runAt < Date.now() + 60_000 || ids.includes(r.id)).map(({ runAt: _, ...r }) => { void _; return { ...r, name: JOB_NAMES[r.type] ?? r.type }; });
  return Response.json({ jobs, workerOnline: await workerOnline() });
});
