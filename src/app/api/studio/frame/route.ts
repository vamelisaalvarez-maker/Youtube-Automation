import { eq } from "drizzle-orm";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { z } from "zod";
import { db, schema } from "@/db";
import { fail, guard } from "@/lib/api";
import { GRADES, planOf, type Grade } from "@/lib/cinema";
import { ffmpeg } from "@/lib/proc";
import { downloadTo } from "@/lib/storage";
import { getChannel } from "@/services/channels";
import { cardSvg } from "@/services/render/cards";
import { TAG709, gradeFilter } from "@/services/render/look";
import { latestScript } from "@/services/scripts";

const query = z.object({ item: z.uuid(), scene: z.coerce.number().int().min(0), grade: z.enum(Object.keys(GRADES) as [Grade, ...Grade[]]).optional(), strength: z.coerce.number().min(0).max(100).optional() });
/** One scene as a small still: its designed card, or its footage with the chosen look. Uses the same drawing code as the render. */
export const GET = (req: Request) => guard(req, "viewer", async () => {
  const q = query.safeParse(Object.fromEntries(new URL(req.url).searchParams));
  if (!q.success) return fail(400, "Unknown frame");
  const [item] = await db.select().from(schema.items).where(eq(schema.items.id, q.data.item)), s = item && (await latestScript(item.id))?.content.scenes[q.data.scene];
  if (!s) return fail(404, "Scene not found");
  const portrait = item.format === "short", [w, h] = portrait ? [360, 640] : [640, 360], plan = planOf(item.plan), headers = { "content-type": "image/jpeg", "cache-control": "private, max-age=600", "content-security-policy": "default-src 'none'; sandbox" };
  const [a] = s.assetId ? await db.select().from(schema.assets).where(eq(schema.assets.id, s.assetId)) : [];
  if (!a) { const { brand } = await getChannel(item.channelId); return new Response(new Uint8Array(await sharp(Buffer.from(cardSvg(s, w * 2, h * 2, brand))).resize(w, h).jpeg({ quality: 82 }).toBuffer()), { headers }); }
  const dir = await mkdtemp(path.join(os.tmpdir(), "yta-pv-"));
  try {
    const src = path.join(dir, "src"), out = path.join(dir, "o.jpg"), f = s.focus ?? { x: 0.5, y: 0.5 };
    await downloadTo(a.storageKey, src);
    const look = gradeFilter(q.data.grade ?? s.grade ?? plan.grade, q.data.strength ?? plan.gradeStrength);
    await ffmpeg([...(a.kind === "video" ? ["-ss", String((s.trim ?? 0) + Math.min(0.5, (a.durationSec ?? 1) / 2))] : []), "-i", src, "-frames:v", "1", "-vf", `scale=${w}:${h}:force_original_aspect_ratio=increase:flags=lanczos,crop=${w}:${h}:x='(iw-ow)*${f.x}':y='(ih-oh)*${f.y}'${look ? `,${look}` : ""},${TAG709}`, "-q:v", "4", out]);
    return new Response(new Uint8Array(await readFile(out)), { headers });
  } finally { await rm(dir, { recursive: true, force: true }); }
});
