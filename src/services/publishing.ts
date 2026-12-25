import { and, desc, eq, inArray, isNotNull, lte, ne } from "drizzle-orm";
import { ZipFile } from "yazl";
import type { Readable } from "node:stream";
import { db, schema } from "@/db";
import { notify, record } from "@/lib/activity";
import { getCredential } from "@/lib/credentials";
import { PermanentError, UserError, errorText } from "@/lib/errors";
import { HttpError } from "@/lib/http";
import { readBuffer, storage } from "@/lib/storage";
import { enqueue, type Job, type JobContext } from "@/jobs/queue";
import { accessToken, continueUpload, getConnection, getVideos, insertCaptions, setThumbnail, startUpload, videoResource } from "@/providers/youtube";
import { sendEvent } from "@/providers/webhook";
import { evaluate, latestCheck, publishApproval, verdictOf } from "./compliance";
import { loadPackage } from "./package";
import { toSrt } from "./render/timeline";

const pub = schema.publications;
type Who = { id: string; name: string };
export type Publication = typeof pub.$inferSelect;
export const watchUrl = (id: string) => `https://www.youtube.com/watch?v=${id}`;

/** The explicit human approval. It is tied to the exact package the reviewer saw. */
export async function approvePublish(channelId: string, itemId: string, v: { seenHash: string; acknowledged: boolean; note: string }, user: Who) {
  const { p, findings } = await evaluate(channelId, itemId);
  if (p.hash !== v.seenHash) throw new UserError("Something in this video changed while you were reviewing. Reload the page and review it again.");
  const check = await latestCheck(itemId);
  if (!check || check.packageHash !== p.hash) throw new UserError("Run the pre-publication check on the current version first.");
  if (verdictOf(findings) === "blocked") throw new UserError(`Fix this first: ${findings.find((f) => f.level === "block")!.title}.`);
  if (verdictOf([...findings, ...check.findings]) === "warnings" && !v.acknowledged) throw new UserError("Confirm that you have read the points to review.");
  await db.transaction(async (tx) => {
    await tx.insert(schema.approvals).values({ itemId, kind: "publish", subjectHash: p.hash, userId: user.id, note: v.note });
    await tx.update(schema.items).set({ status: "approved" }).where(eq(schema.items.id, itemId));
    await tx.insert(schema.activity).values({ channelId, itemId, userId: user.id, actor: user.name, action: "approved", summary: `Approved "${p.title}" for publishing` });
  });
}
export async function sendBack(channelId: string, itemId: string, note: string, user: Who) {
  const p = await loadPackage(channelId, itemId);
  if (!["awaiting_review", "approved"].includes(p.item.status)) throw new UserError("This video isn't waiting for review.");
  await db.transaction(async (tx) => {
    await tx.delete(schema.approvals).where(and(eq(schema.approvals.itemId, itemId), eq(schema.approvals.kind, "publish")));
    await tx.update(schema.items).set({ status: "video_ready" }).where(eq(schema.items.id, itemId));
    await tx.insert(schema.activity).values({ channelId, itemId, userId: user.id, actor: user.name, action: "rejected", summary: `Sent "${p.item.title}" back: ${note || "no reason given"}` });
  });
}
async function requireApproved(channelId: string, itemId: string) {
  const { p, findings } = await evaluate(channelId, itemId);
  if (!(await publishApproval(itemId, p.hash))) throw new PermanentError("This exact version hasn't been approved for publishing. Any change to the video, thumbnail or details needs a new approval.");
  const block = findings.find((f) => f.level === "block");
  if (block) throw new PermanentError(`Publishing stopped by the checklist: ${block.title}.`);
  return p;
}

export type PublishRequest = { mode: "live" | "simulated"; visibility: "private" | "unlisted" | "public"; publishAt: Date | null };
export async function requestPublish(channelId: string, itemId: string, r: PublishRequest, user: Who) {
  const p = await requireApproved(channelId, itemId);
  if (r.publishAt && r.publishAt.getTime() < Date.now() + 15 * 60_000) throw new UserError("Choose a publishing time at least 15 minutes from now.");
  const base = { itemId, packageHash: p.hash, visibility: r.publishAt ? "public" as const : r.visibility, publishAt: r.publishAt };
  if (r.mode === "simulated") {
    videoResource(p.insert(r.visibility, r.publishAt));
    await db.insert(pub).values({ ...base, mode: "simulated", state: "simulated" });
    await record({ channelId, itemId, userId: user.id, actor: user.name, action: "generated", summary: `Practice run for "${p.title}". Nothing was sent to YouTube` });
    return { message: "Practice run finished. Nothing was sent to YouTube, and the video is still unpublished." };
  }
  if (p.channel.isDemo) throw new UserError("The demo channel can't publish to YouTube.");
  if (!(await getConnection(channelId))) throw new UserError("Connect this channel to YouTube under Settings, or export the package and upload it yourself.");
  const [row] = await db.insert(pub).values({ ...base, mode: "live", state: "queued" }).onConflictDoNothing().returning();
  if (!row) throw new UserError("This video already has an upload in progress or completed.");
  const jobId = await enqueue({ type: "publish.upload", channelId, itemId, payload: { publicationId: row.id }, dedupeKey: `upload:${itemId}`, requestedBy: user.id, maxAttempts: 6 });
  await record({ channelId, itemId, userId: user.id, actor: user.name, action: "approved", summary: `Started the YouTube upload of "${p.title}"${r.publishAt ? ` for ${r.publishAt.toISOString().slice(0, 16).replace("T", " ")} UTC` : ` as ${r.visibility}`}` });
  return { message: "Upload started", jobId };
}

const setPub = (id: string, v: Partial<Publication>) => db.update(pub).set(v).where(eq(pub.id, id));

export async function upload({ job, progress }: JobContext) {
  const channelId = job.channelId!, itemId = job.itemId!, id = String(job.payload.publicationId);
  const [row] = await db.select().from(pub).where(and(eq(pub.id, id), eq(pub.itemId, itemId)));
  if (!row || row.mode !== "live") throw new PermanentError("That upload no longer exists.");
  const p = await loadPackage(channelId, itemId);
  let videoId = row.ytVideoId;
  if (!videoId) {
    // Checked again here, right before anything leaves this server.
    const ok = await requireApproved(channelId, itemId);
    if (ok.hash !== row.packageHash) throw new PermanentError("The video changed after publishing was requested. Request publishing again.");
    const size = await storage().size(ok.render!.storageKey!);
    let session = row.uploadSession;
    if (!session) {
      session = await startUpload(await accessToken(channelId), ok.insert(row.visibility, row.publishAt && row.publishAt.getTime() > Date.now() ? row.publishAt : null), size);
      await setPub(id, { uploadSession: session, state: "uploading" });
    }
    try {
      videoId = await continueUpload({
        session, size, bearer: () => accessToken(channelId), onProgress: (n) => progress(`Uploading to YouTube: ${n}%`),
        read: async (start, end) => { const c: Buffer[] = []; for await (const x of await storage().read(ok.render!.storageKey!, { start, end })) c.push(Buffer.from(x)); return Buffer.concat(c); },
      });
    } catch (e) {
      // YouTube forgets unfinished sessions after a while. The next attempt then starts a new one.
      if (e instanceof HttpError && (e.status === 404 || e.status === 410)) await setPub(id, { uploadSession: null });
      throw e;
    }
    await setPub(id, { ytVideoId: videoId, state: "processing" });
  }
  // The video is on YouTube now. Trouble with extras is reported, never retried by uploading the video again.
  const extra = async (name: string, f: () => Promise<unknown>) => { await progress(`Adding ${name}`); try { await f(); return "done"; } catch (e) { return `failed: ${errorText(e)}`; } };
  if (row.thumbnailState !== "done") await setPub(id, { thumbnailState: await extra("the thumbnail", async () => setThumbnail(await accessToken(channelId), videoId!, await readBuffer(p.thumbnail!.storageKey))) });
  if (row.captionsState !== "done" && p.render?.captions?.length) await setPub(id, { captionsState: await extra("captions", async () => insertCaptions(await accessToken(channelId), videoId!, p.channel.language, toSrt(p.render!.captions!))) });
  await enqueue({ type: "publish.status", channelId, itemId, payload: { publicationId: id, checks: 0 }, dedupeKey: `status:${id}`, runAt: new Date(Date.now() + 60_000) });
  await db.update(schema.items).set({ status: "scheduled" }).where(eq(schema.items.id, itemId));
  await record({ channelId, itemId, actor: "Automation", action: "published", summary: `Uploaded "${p.title}" to YouTube. Waiting for processing` });
  return `Uploaded: ${watchUrl(videoId)}`;
}

/** Asks YouTube what actually happened, and only then calls the video scheduled or published. */
export async function checkStatus({ job }: JobContext) {
  const channelId = job.channelId!, itemId = job.itemId!, id = String(job.payload.publicationId), checks = Number(job.payload.checks ?? 0);
  const [row] = await db.select().from(pub).where(and(eq(pub.id, id), eq(pub.itemId, itemId)));
  if (!row?.ytVideoId) return "Nothing to check";
  const [v] = await getVideos([row.ytVideoId], await accessToken(channelId), "snippet,status");
  const again = (runAt: Date) => enqueue({ type: "publish.status", channelId, itemId, payload: { publicationId: id, checks: checks + 1 }, dedupeKey: `status:${id}:${checks + 1}`, runAt });
  const fail = async (why: string) => {
    await setPub(id, { state: "failed", error: why });
    await db.update(schema.items).set({ status: "approved" }).where(eq(schema.items.id, itemId));
    await record({ channelId, itemId, actor: "YouTube", action: "failed", summary: why });
    await notify(channelId, why, `/publishing?item=${itemId}`);
    return why;
  };
  if (!v?.status) return fail("YouTube no longer has this video. It may have been deleted.");
  const s = v.status;
  if (s.uploadStatus === "failed" || s.uploadStatus === "rejected" || s.uploadStatus === "deleted") return fail(`YouTube refused the video: ${s.failureReason ?? s.rejectionReason ?? s.uploadStatus}`);
  if (s.uploadStatus === "uploaded") { if (checks < 60) await again(new Date(Date.now() + 5 * 60_000)); return "YouTube is still processing the video"; }
  if (s.publishAt && s.privacyStatus === "private") {
    await setPub(id, { state: "scheduled", error: null });
    await again(new Date(Math.max(Date.parse(s.publishAt), Date.now()) + 5 * 60_000));
    return "Scheduled on YouTube";
  }
  // Uploads from API projects that Google hasn't audited are locked to private.
  const locked = row.visibility !== "private" && s.privacyStatus === "private";
  await setPub(id, { state: "published", visibility: s.privacyStatus as Publication["visibility"], error: locked ? "YouTube kept this video private. Google does this for API projects that haven't passed its audit. Change the visibility in YouTube Studio, or request the audit." : null });
  await db.update(schema.items).set({ status: "published" }).where(eq(schema.items.id, itemId));
  await record({ channelId, itemId, actor: "YouTube", action: "published", summary: `"${v.snippet.title}" is on YouTube as ${s.privacyStatus}` });
  await notify(channelId, locked ? `"${v.snippet.title}" was uploaded, but YouTube kept it private` : `"${v.snippet.title}" is on YouTube (${s.privacyStatus})`, `/publishing?item=${itemId}`);
  await sendEvent("video.published", { title: v.snippet.title, url: watchUrl(row.ytVideoId), visibility: s.privacyStatus });
  return `On YouTube as ${s.privacyStatus}`;
}
export async function uploadFailed(job: Job, error: string) {
  const id = String(job.payload.publicationId);
  const [row] = await db.select().from(pub).where(eq(pub.id, id));
  if (!row || row.ytVideoId) return;
  await setPub(id, { state: "failed", error });
  await db.update(schema.items).set({ status: "approved" }).where(eq(schema.items.id, row.itemId));
}

export const parseVideoId = (s: string) => s.trim().match(/^(?:https?:\/\/)?(?:(?:www\.|m\.)?youtube\.com\/(?:watch\?(?:[^#]*&)?v=|shorts\/|live\/)|youtu\.be\/)([\w-]{11})(?=$|[?&#/])/)?.[1] ?? null;
/** For creators who upload the exported package themselves. */
export async function markManual(channelId: string, itemId: string, url: string, user: Who) {
  const p = await requireApproved(channelId, itemId);
  const videoId = parseVideoId(url);
  if (!videoId) throw new UserError("Paste the video's YouTube link, such as https://www.youtube.com/watch?v=...");
  let checked = "The link wasn't checked, because no YouTube API key is saved.";
  if (await getCredential("YOUTUBE_API_KEY")) {
    const [v] = await getVideos([videoId]);
    if (!v) throw new UserError("YouTube has no public or unlisted video at that link.");
    checked = `YouTube confirms the video "${v.snippet.title}".`;
  }
  const [row] = await db.insert(pub).values({ itemId, mode: "manual", state: "published", packageHash: p.hash, visibility: "public", ytVideoId: videoId }).onConflictDoNothing().returning();
  if (!row) throw new UserError("This video already has an upload in progress or completed.");
  await db.update(schema.items).set({ status: "published" }).where(eq(schema.items.id, itemId));
  await record({ channelId, itemId, userId: user.id, actor: user.name, action: "published", summary: `Marked "${p.title}" as published by hand. ${checked}` });
  return `Marked as published. ${checked}`;
}

/** Everything needed to upload by hand, in one ZIP. Works without any credentials. */
export async function exportPackage(channelId: string, itemId: string): Promise<{ name: string; stream: Readable }> {
  const p = await requireApproved(channelId, itemId);
  const d = p.disclosures, zip = new ZipFile(), s = (text: string, name: string) => zip.addBuffer(Buffer.from(text), name);
  zip.addReadStreamLazy("video.mp4", { compress: false }, (cb) => { storage().read(p.render!.storageKey!).then((r) => cb(null, r), (e) => cb(e, null as never)); });
  zip.addBuffer(await readBuffer(p.thumbnail!.storageKey), "thumbnail.jpg", { compress: false });
  if (p.render!.captions?.length) s(toSrt(p.render!.captions), `captions.${p.channel.language}.srt`);
  s(p.description, "description.txt");
  s(JSON.stringify({ ...videoResource(p.insert("private", null)), pinnedComment: p.meta!.pinnedComment, endScreen: p.meta!.endScreen, approvedPackage: p.hash }, null, 2), "metadata.json");
  s(`How to upload this video

1. Open https://studio.youtube.com and choose Create, then Upload videos. Select video.mp4.
2. Title: ${p.title}
3. Paste the text from description.txt.
4. Upload thumbnail.jpg as the thumbnail.
5. Audience: ${d.madeForKids ? "Yes, it's made for kids" : "No, it's not made for kids"}
6. Paid promotion: ${d.hasPaidPromotion ? "tick the box, this video contains paid promotion" : "leave unticked"}
7. Altered or synthetic content (AI use): ${d.containsSyntheticMedia ? "Yes" : "No"}
8. Tags: ${p.meta!.tags.join(", ") || "none"}
9. Under Subtitles, upload the .srt file.
10. End screen: ${p.meta!.endScreen || "your choice"}
11. Choose the visibility or a schedule, and publish.
12. Pin this comment: ${p.meta!.pinnedComment || "none"}
13. Back in the app, paste the video's link under Publishing.
`, "UPLOAD-STEPS.txt");
  zip.end();
  return { name: `${p.item.format}-${p.item.id.slice(0, 8)}.zip`, stream: zip.outputStream as unknown as Readable };
}
export async function publicationsOf(channelId: string) {
  return db.select({ p: pub, title: schema.items.title, format: schema.items.format }).from(pub).innerJoin(schema.items, eq(schema.items.id, pub.itemId)).where(eq(schema.items.channelId, channelId)).orderBy(desc(pub.createdAt)).limit(100);
}
/** A week after publishing there is enough data to look at. */
export async function moveToReview(channelId: string) {
  const old = db.select({ id: pub.itemId }).from(pub).where(and(eq(pub.state, "published"), ne(pub.mode, "simulated"), isNotNull(pub.ytVideoId), lte(pub.updatedAt, new Date(Date.now() - 7 * 864e5))));
  return db.update(schema.items).set({ status: "performance_review" }).where(and(eq(schema.items.channelId, channelId), eq(schema.items.status, "published"), inArray(schema.items.id, old))).returning({ title: schema.items.title });
}
