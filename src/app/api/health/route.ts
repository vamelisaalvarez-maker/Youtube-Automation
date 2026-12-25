import { sql } from "drizzle-orm";
import { db } from "@/db";
import { workerOnline } from "@/services/health";

export const dynamic = "force-dynamic";
/** For uptime monitors. Fails when the database is down, and reports the worker separately. */
export async function GET() {
  try { await db.execute(sql`select 1`); return Response.json({ ok: true, database: true, worker: await workerOnline() }); }
  catch { return Response.json({ ok: false, database: false }, { status: 503 }); }
}
