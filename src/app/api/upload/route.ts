import { createWriteStream } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { z } from "zod";
import { record } from "@/lib/activity";
import { fail, guard } from "@/lib/api";
import { UserError } from "@/lib/errors";
import { allow } from "@/lib/rate-limit";
import { LICENSES, MAX_UPLOAD, attachToScene, storeFile } from "@/services/assets";
import { getChannel, getItem } from "@/services/channels";

const query = z.object({
  channel: z.uuid(), item: z.uuid().optional(), name: z.string().min(1).max(200), license: z.enum(Object.keys(LICENSES) as [keyof typeof LICENSES, ...(keyof typeof LICENSES)[]]),
  attribution: z.string().max(500).default(""), audioKind: z.enum(["voice", "music", "sfx"]).default("voice"), ai: z.enum(["no", "illustration", "realistic"]).default("no"),
  scene: z.coerce.number().int().min(0).optional(), slot: z.enum(["assetId", "voiceAssetId", "sfxAssetId"]).optional(),
});
/** The file is the raw request body, streamed to disk, so large videos don't pass through memory. */
export const POST = (req: Request) => guard(req, "editor", async (user) => {
  const q = query.safeParse(Object.fromEntries(new URL(req.url).searchParams));
  if (!q.success) return fail(400, "State your rights to this file, and choose what it is.");
  if (!(await allow(`upload:${user.id}`, 200, 3600))) return fail(429, "Too many uploads in the last hour. Try again later.");
  if (!req.body) return fail(400, "The file is empty.");
  const d = q.data;
  await getChannel(d.channel);
  if (d.item) await getItem(d.channel, d.item);
  const dir = await mkdtemp(path.join(os.tmpdir(), "yta-up-"));
  try {
    const file = path.join(dir, "file");
    let n = 0;
    const cap = new Transform({ transform(c, _e, cb) { n += c.length; cb(n > MAX_UPLOAD ? new UserError("Files can be up to 500 MB.") : null, c); } });
    await pipeline(Readable.fromWeb(req.body as never), cap, createWriteStream(file));
    const a = await storeFile(file, { channelId: d.channel, itemId: d.item ?? null, name: d.name, source: "Upload", license: LICENSES[d.license], attribution: d.attribution, aiGenerated: d.ai !== "no", realisticAi: d.ai === "realistic", audioKind: d.audioKind });
    if (d.item && d.scene != null && d.slot) await attachToScene(d.channel, d.item, d.scene, d.slot, a.id, user.name);
    await record({ channelId: d.channel, itemId: d.item, userId: user.id, actor: user.name, action: "changed", summary: `Uploaded "${d.name}" (${LICENSES[d.license].toLowerCase()})` });
    return Response.json({ id: a.id, kind: a.kind });
  } finally { await rm(dir, { recursive: true, force: true }); }
});
