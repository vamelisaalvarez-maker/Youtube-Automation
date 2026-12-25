import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { fail, guard } from "@/lib/api";
import { slugify } from "@/lib/format";
import { reportCsv } from "@/services/reports";

export const GET = (req: Request, { params }: { params: Promise<{ id: string }> }) => guard(req, "viewer", async () => {
  const id = z.uuid().safeParse((await params).id);
  const [r] = id.success ? await db.select().from(schema.reports).where(eq(schema.reports.id, id.data)) : [];
  if (!r) return fail(404, "Report not found");
  return new Response("\uFEFF" + reportCsv(r.body), { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${slugify(r.title)}.csv"` } });
});
