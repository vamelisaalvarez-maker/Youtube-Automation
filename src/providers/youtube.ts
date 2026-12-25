import { createHash } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { getCredential } from "@/lib/credentials";
import { decrypt, encrypt, token } from "@/lib/crypto";
import { env } from "@/lib/env";
import { NotConfiguredError, PermanentError, errorText } from "@/lib/errors";
import { http, httpJson } from "@/lib/http";
import { getSettings } from "@/lib/settings";

const DATA = "https://www.googleapis.com/youtube/v3";
const UPLOAD = "https://www.googleapis.com/upload/youtube/v3";
const SERVICE = "YouTube";

export const SCOPES = [
  "https://www.googleapis.com/auth/youtube.readonly",
  "https://www.googleapis.com/auth/youtube.upload",
  "https://www.googleapis.com/auth/youtube.force-ssl", // captions
  "https://www.googleapis.com/auth/yt-analytics.readonly",
];

// ---------- quota ----------
// Costs from developers.google.com/youtube/v3/determine_quota_cost, read 2026-12-25: search.list and
// videos.insert each have their own bucket of 100 calls a day; everything else shares 10,000 units.
type Bucket = "search" | "upload" | "units";
export const quotaDay = (now = new Date()) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", dateStyle: "short" }).format(now);

export async function spend(bucket: Bucket, units: number) {
  const s = await getSettings();
  const limit = { search: s.searchDailyLimit, upload: s.uploadDailyLimit, units: s.unitDailyLimit }[bucket];
  const u = schema.apiUsage;
  if (units > limit) throw new PermanentError(`This needs ${units} YouTube API ${bucket}, above your daily limit of ${limit}.`);
  const [row] = await db.insert(u).values({ day: quotaDay(), bucket, units })
    .onConflictDoUpdate({ target: [u.day, u.bucket], set: { units: sql`${u.units} + ${units}` }, setWhere: sql`${u.units} + ${units} <= ${limit}` })
    .returning();
  if (!row) throw new PermanentError(`Today's YouTube API limit for ${bucket === "units" ? "general requests" : bucket === "search" ? "searches" : "uploads"} (${limit}) is used up. It resets at midnight Pacific Time.`);
}

// ---------- auth ----------
async function oauthClient() {
  const [id, secret] = await Promise.all([getCredential("GOOGLE_CLIENT_ID"), getCredential("GOOGLE_CLIENT_SECRET")]);
  if (!id || !secret) throw new NotConfiguredError("Add your Google OAuth client ID and secret under Settings first.");
  return { id, secret };
}
export const redirectUri = () => `${env().APP_URL}/api/youtube/callback`;

export async function authorizationUrl(channelId: string) {
  const { id } = await oauthClient();
  const verifier = token(), nonce = token();
  const q = new URLSearchParams({
    client_id: id, redirect_uri: redirectUri(), response_type: "code", scope: SCOPES.join(" "),
    access_type: "offline", prompt: "consent", state: nonce,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256",
  });
  return { url: `https://accounts.google.com/o/oauth2/v2/auth?${q}`, flow: JSON.stringify({ nonce, verifier, channelId }) };
}

type TokenResponse = { access_token: string; refresh_token?: string; expires_in: number; scope: string };
const tokenCall = (body: Record<string, string>) =>
  httpJson<TokenResponse>("https://oauth2.googleapis.com/token", {
    service: "Google sign-in", method: "POST", body: new URLSearchParams(body),
    headers: { "content-type": "application/x-www-form-urlencoded" },
  });

export async function connect(channelId: string, code: string, verifier: string) {
  const { id, secret } = await oauthClient();
  const t = await tokenCall({ client_id: id, client_secret: secret, code, code_verifier: verifier, grant_type: "authorization_code", redirect_uri: redirectUri() });
  if (!t.refresh_token) throw new PermanentError("Google did not return a refresh token. Remove this app's access at myaccount.google.com/permissions, then connect again.");
  const missing = SCOPES.filter((s) => !t.scope.split(" ").includes(s));
  if (missing.length) throw new PermanentError(`Some permissions were not granted: ${missing.map((s) => s.split("/").pop()).join(", ")}. Connect again and tick every box.`);
  const { items } = await dataApi<{ items?: ChannelResource[] }>("channels", { part: "snippet,statistics,contentDetails", mine: "true" }, t.access_token);
  const c = items?.[0];
  if (!c) throw new PermanentError("That Google account has no YouTube channel.");
  const row = {
    channelId, ytChannelId: c.id, title: c.snippet.title, scopes: t.scope, status: "connected" as const, lastError: null,
    refreshToken: encrypt(t.refresh_token, `yt:${channelId}`), accessToken: encrypt(t.access_token, `yt:${channelId}`),
    accessExpiresAt: new Date(Date.now() + t.expires_in * 1000), uploadsPlaylist: c.contentDetails.relatedPlaylists.uploads,
    subscribers: Number(c.statistics.subscriberCount ?? 0), totalViews: Number(c.statistics.viewCount ?? 0),
  };
  await db.insert(schema.youtubeConnections).values(row).onConflictDoUpdate({ target: schema.youtubeConnections.channelId, set: row });
  return c.snippet.title;
}

export async function getConnection(channelId: string) {
  return (await db.select().from(schema.youtubeConnections).where(eq(schema.youtubeConnections.channelId, channelId)))[0] ?? null;
}

export async function accessToken(channelId: string) {
  const c = await getConnection(channelId);
  if (!c) throw new NotConfiguredError("This channel isn't connected to YouTube. Connect it under Settings.");
  if (c.status === "auth_required") throw new NotConfiguredError("YouTube access has expired. Connect the channel again under Settings.");
  if (c.accessExpiresAt.getTime() > Date.now() + 120_000) return decrypt(c.accessToken, `yt:${channelId}`);
  const { id, secret } = await oauthClient();
  try {
    const t = await tokenCall({ client_id: id, client_secret: secret, refresh_token: decrypt(c.refreshToken, `yt:${channelId}`), grant_type: "refresh_token" });
    await db.update(schema.youtubeConnections).set({
      accessToken: encrypt(t.access_token, `yt:${channelId}`), accessExpiresAt: new Date(Date.now() + t.expires_in * 1000), status: "connected", lastError: null,
    }).where(eq(schema.youtubeConnections.channelId, channelId));
    return t.access_token;
  } catch (e) {
    if (/invalid_grant|expired or revoked/i.test(errorText(e))) {
      await db.update(schema.youtubeConnections).set({ status: "auth_required", lastError: errorText(e) }).where(eq(schema.youtubeConnections.channelId, channelId));
      throw new NotConfiguredError("YouTube access has expired or was revoked. Connect the channel again under Settings.");
    }
    throw e;
  }
}
export async function disconnect(channelId: string) {
  const c = await getConnection(channelId);
  if (!c) return;
  // Best effort: the local copy is deleted whether or not Google confirms.
  await http("https://oauth2.googleapis.com/revoke", { service: "Google", method: "POST", body: new URLSearchParams({ token: decrypt(c.refreshToken, `yt:${channelId}`) }) }).catch(() => undefined);
  await db.delete(schema.youtubeConnections).where(and(eq(schema.youtubeConnections.channelId, channelId)));
}

// ---------- Data API ----------
export type ChannelResource = {
  id: string; snippet: { title: string; customUrl?: string; publishedAt: string };
  statistics: { viewCount?: string; subscriberCount?: string; hiddenSubscriberCount?: boolean; videoCount?: string };
  contentDetails: { relatedPlaylists: { uploads: string } };
};
export type VideoResource = {
  id: string;
  snippet: { title: string; publishedAt: string; channelId: string; channelTitle: string; tags?: string[]; thumbnails?: Record<string, { url: string }> };
  statistics?: { viewCount?: string; likeCount?: string; commentCount?: string };
  contentDetails?: { duration: string };
  status?: { privacyStatus: string; uploadStatus: string; failureReason?: string; rejectionReason?: string; publishAt?: string };
};

async function dataApi<T>(path: string, params: Record<string, string>, bearer?: string): Promise<T> {
  await spend(path === "search" ? "search" : "units", 1);
  const q = new URLSearchParams(params);
  const headers: Record<string, string> = {};
  if (bearer) headers.authorization = `Bearer ${bearer}`;
  else {
    const key = await getCredential("YOUTUBE_API_KEY");
    if (!key) throw new NotConfiguredError("Add a YouTube Data API key under Settings to research public YouTube data.");
    headers["x-goog-api-key"] = key;
  }
  return httpJson<T>(`${DATA}/${path}?${q}`, { service: SERVICE, headers });
}
const chunk = <T>(xs: T[], n: number) => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));

export async function searchVideos(q: string, o: { region?: string; language?: string; publishedAfter?: Date; order?: string; max?: number } = {}) {
  const r = await dataApi<{ items: { id: { videoId: string } }[] }>("search", {
    part: "snippet", type: "video", q, maxResults: String(o.max ?? 25), order: o.order ?? "relevance",
    ...(o.region && { regionCode: o.region }), ...(o.language && { relevanceLanguage: o.language }),
    ...(o.publishedAfter && { publishedAfter: o.publishedAfter.toISOString() }),
  });
  return r.items.map((i) => i.id.videoId);
}
export async function getVideos(ids: string[], bearer?: string, part = "snippet,statistics,contentDetails") {
  const out: VideoResource[] = [];
  for (const c of chunk(ids, 50)) out.push(...(await dataApi<{ items: VideoResource[] }>("videos", { part, id: c.join(","), maxResults: "50" }, bearer)).items);
  return out;
}
export async function getChannels(ids: string[], bearer?: string) {
  const out: ChannelResource[] = [];
  for (const c of chunk([...new Set(ids)], 50)) out.push(...((await dataApi<{ items?: ChannelResource[] }>("channels", { part: "snippet,statistics,contentDetails", id: c.join(","), maxResults: "50" }, bearer)).items ?? []));
  return out;
}
/** Accepts @handle, a channel ID, or a channel URL. */
export async function resolveChannel(input: string) {
  const s = decodeURIComponent(input.trim());
  const id = s.match(/(?:^|channel\/)(UC[\w-]{22})/)?.[1];
  const handle = s.match(/(?:^|youtube\.com\/)@([^/?#\s]+)/)?.[1];
  if (!id && !handle) throw new PermanentError("Enter a channel handle such as @name, a channel ID, or a link to the channel.");
  const r = await dataApi<{ items?: ChannelResource[] }>("channels", { part: "snippet,statistics,contentDetails", ...(id ? { id } : { forHandle: "@" + handle }) });
  if (!r.items?.[0]) throw new PermanentError(`No YouTube channel matches "${input}".`);
  return r.items[0];
}
export async function playlistVideoIds(playlistId: string, max: number, bearer?: string) {
  const ids: string[] = [];
  let pageToken = "";
  while (ids.length < max) {
    const r = await dataApi<{ items: { contentDetails: { videoId: string } }[]; nextPageToken?: string }>("playlistItems",
      { part: "contentDetails", playlistId, maxResults: String(Math.min(50, max - ids.length)), ...(pageToken && { pageToken }) }, bearer);
    ids.push(...r.items.map((i) => i.contentDetails.videoId));
    if (!r.nextPageToken) break;
    pageToken = r.nextPageToken;
  }
  return ids;
}
/** Public top-level comments that ask something. Commenter names are not kept. */
export async function commentQuestions(videoId: string) {
  try {
    const r = await dataApi<{ items: { snippet: { topLevelComment: { snippet: { textDisplay: string } } } }[] }>("commentThreads",
      { part: "snippet", videoId, order: "relevance", maxResults: "50", textFormat: "plainText" });
    return r.items.map((i) => i.snippet.topLevelComment.snippet.textDisplay.trim()).filter((t) => t.includes("?") && t.length < 280 && !/https?:|@\w/.test(t));
  } catch (e) {
    if (/disabled comments|commentsDisabled|could not be found/i.test(errorText(e))) return [];
    throw e;
  }
}
export function parseDuration(iso: string) {
  const m = iso.match(/^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/);
  if (!m) return 0;
  const [d, h, min, s] = m.slice(1).map((x) => Number(x ?? 0));
  return d * 86400 + h * 3600 + min * 60 + s;
}

// ---------- upload ----------
export type VideoInsert = {
  title: string; description: string; tags: string[]; categoryId: string; language: string;
  visibility: "private" | "unlisted" | "public"; publishAt: Date | null;
  madeForKids: boolean; containsSyntheticMedia: boolean; hasPaidPromotion: boolean;
};
export const videoResource = (v: VideoInsert) => ({
  snippet: { title: v.title, description: v.description, tags: v.tags, categoryId: v.categoryId, defaultLanguage: v.language, defaultAudioLanguage: v.language },
  status: {
    // YouTube accepts publishAt only on private videos; it turns public at that time.
    privacyStatus: v.publishAt ? "private" : v.visibility, ...(v.publishAt && { publishAt: v.publishAt.toISOString() }),
    selfDeclaredMadeForKids: v.madeForKids, containsSyntheticMedia: v.containsSyntheticMedia,
  },
  paidProductPlacementDetails: { hasPaidProductPlacement: v.hasPaidPromotion },
});

export async function startUpload(bearer: string, v: VideoInsert, size: number) {
  await spend("upload", 1);
  const res = await http(`${UPLOAD}/videos?uploadType=resumable&part=snippet,status,paidProductPlacementDetails`, {
    service: SERVICE, method: "POST", body: JSON.stringify(videoResource(v)),
    headers: { authorization: `Bearer ${bearer}`, "content-type": "application/json; charset=utf-8", "x-upload-content-length": String(size), "x-upload-content-type": "video/mp4" },
  });
  const session = res.headers.get("location");
  if (!session) throw new Error("YouTube did not return an upload address");
  return session;
}
const CHUNK = 32 * 256 * 1024;

/** Sends the file from wherever YouTube says it got to, so an interrupted upload continues instead of duplicating. */
export async function continueUpload(o: {
  session: string; bearer: () => Promise<string>; size: number; read: (start: number, end: number) => Promise<Buffer>; onProgress?: (pct: number) => Promise<void>;
}): Promise<string> {
  const put = async (range: string, body?: Buffer) => {
    const res = await http(o.session, {
      service: SERVICE, method: "PUT", timeoutMs: 300_000, retries: 0, okStatuses: [308], redirect: "manual",
      headers: { authorization: `Bearer ${await o.bearer()}`, "content-range": range }, body: body && new Uint8Array(body),
    });
    if (res.status !== 308) return { id: ((await res.json()) as { id: string }).id };
    const r = res.headers.get("range");
    return { next: r ? Number(r.split("-")[1]) + 1 : 0 };
  };
  let state = await put(`bytes */${o.size}`);
  while (!("id" in state) || !state.id) {
    const start = state.next!;
    const end = Math.min(start + CHUNK, o.size) - 1;
    if (end < start) throw new Error("YouTube has the whole file but did not confirm the video");
    state = await put(`bytes ${start}-${end}/${o.size}`, await o.read(start, end));
    if (state.next != null) await o.onProgress?.(Math.round((state.next / o.size) * 100));
  }
  return state.id;
}

export async function setThumbnail(bearer: string, videoId: string, image: Buffer) {
  await spend("units", 50);
  await http(`${UPLOAD}/thumbnails/set?videoId=${encodeURIComponent(videoId)}&uploadType=media`, {
    service: SERVICE, method: "POST", body: new Uint8Array(image), timeoutMs: 120_000, retries: 2,
    headers: { authorization: `Bearer ${bearer}`, "content-type": "image/jpeg" },
  });
}
export async function insertCaptions(bearer: string, videoId: string, language: string, srt: string) {
  await spend("units", 400);
  const boundary = `yta${token()}`;
  const body = [
    `--${boundary}`, "Content-Type: application/json; charset=UTF-8", "",
    JSON.stringify({ snippet: { videoId, language, name: "", isDraft: false } }),
    `--${boundary}`, "Content-Type: application/octet-stream", "", srt, `--${boundary}--`, "",
  ].join("\r\n");
  await http(`${UPLOAD}/captions?part=snippet&uploadType=multipart`, {
    service: SERVICE, method: "POST", body, timeoutMs: 120_000,
    headers: { authorization: `Bearer ${bearer}`, "content-type": `multipart/related; boundary=${boundary}` },
  });
}

// ---------- Analytics API ----------
/** Runs one report and returns rows keyed by column name. */
export async function report(bearer: string, params: Record<string, string>) {
  const r = await httpJson<{ columnHeaders: { name: string }[]; rows?: (string | number)[][] }>(
    `https://youtubeanalytics.googleapis.com/v2/reports?${new URLSearchParams({ ids: "channel==MINE", ...params })}`,
    { service: "YouTube Analytics", headers: { authorization: `Bearer ${bearer}` } });
  return (r.rows ?? []).map((row) => Object.fromEntries(r.columnHeaders.map((h, i) => [h.name, row[i]])) as Record<string, string | number>);
}
