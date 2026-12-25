import { Readable } from "node:stream";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { fail, guard } from "@/lib/api";
import { storage } from "@/lib/storage";
import { slugify } from "@/lib/format";

async function find(kind: string, id: string): Promise<{ key: string; mime: string; name: string } | null> {
  if (kind === "asset") { const [a] = await db.select().from(schema.assets).where(eq(schema.assets.id, id)); return a ? { key: a.storageKey, mime: a.mime, name: slugify(a.name) } : null; }
  if (kind === "thumbnail") { const [t] = await db.select().from(schema.thumbnails).where(eq(schema.thumbnails.id, id)); return t ? { key: t.storageKey, mime: "image/jpeg", name: "thumbnail.jpg" } : null; }
  if (kind === "render") { const [r] = await db.select().from(schema.renders).where(eq(schema.renders.id, id)); return r?.storageKey ? { key: r.storageKey, mime: "video/mp4", name: "video.mp4" } : null; }
  return null;
}
export const GET = (req: Request, { params }: { params: Promise<{ kind: string; id: string }> }) => guard(req, "viewer", async () => {
  const { kind, id } = await params;
  const f = z.uuid().safeParse(id).success ? await find(kind, id) : null;
  if (!f) return fail(404, "File not found");
  const size = await storage().size(f.key).catch(() => -1);
  if (size < 0) return fail(404, "The file is missing from storage");
  const headers: Record<string, string> = { "content-type": f.mime, "accept-ranges": "bytes", "cache-control": "private, max-age=86400, immutable", "content-security-policy": "default-src 'none'; sandbox" };
  if (new URL(req.url).searchParams.has("download")) headers["content-disposition"] = `attachment; filename="${f.name}"`;
  const m = req.headers.get("range")?.match(/^bytes=(\d*)-(\d*)$/);
  let range: { start: number; end: number } | undefined;
  if (m && (m[1] || m[2])) {
    range = m[1] ? { start: Number(m[1]), end: m[2] ? Math.min(Number(m[2]), size - 1) : size - 1 } : { start: Math.max(0, size - Number(m[2])), end: size - 1 };
    if (range.start > range.end) return new Response(null, { status: 416, headers: { "content-range": `bytes */${size}` } });
    headers["content-range"] = `bytes ${range.start}-${range.end}/${size}`;
  }
  headers["content-length"] = String(range ? range.end - range.start + 1 : size);
  return new Response(Readable.toWeb(await storage().read(f.key, range)) as ReadableStream, { status: range ? 206 : 200, headers });
});
