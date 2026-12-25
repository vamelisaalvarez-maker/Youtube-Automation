import { eq } from "drizzle-orm";
import { db, schema } from "@/db";

export async function workerOnline() {
  const [row] = await db.select().from(schema.settings).where(eq(schema.settings.key, "worker"));
  const at = (row?.value as { at?: string } | undefined)?.at;
  return !!at && Date.now() - Date.parse(at) < 60_000;
}
