import { Readable } from "node:stream";
import { z } from "zod";
import { fail, guard } from "@/lib/api";
import { exportPackage } from "@/services/publishing";

export const GET = (req: Request, { params }: { params: Promise<{ id: string }> }) => guard(req, "editor", async () => {
  const p = z.object({ id: z.uuid(), channel: z.uuid() }).safeParse({ id: (await params).id, channel: new URL(req.url).searchParams.get("channel") });
  if (!p.success) return fail(404, "Video not found");
  const { name, stream } = await exportPackage(p.data.channel, p.data.id);
  return new Response(Readable.toWeb(stream) as ReadableStream, { headers: { "content-type": "application/zip", "content-disposition": `attachment; filename="${name}"`, "cache-control": "no-store" } });
});
