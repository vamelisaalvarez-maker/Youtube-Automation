import { and, eq } from "drizzle-orm";
import sharp from "sharp";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { db, schema } from "@/db";
import { saveCredential } from "@/lib/credentials";
import { saveSettings } from "@/lib/settings";
import { isoDay, addDays } from "@/lib/format";
import { HttpError } from "@/lib/http";
import { generate } from "@/providers/llm";
import { quotaDay, spend } from "@/providers/youtube";
import { calendarSafe } from "./util";
import { evaluate, markPolicyReviewed, POLICIES, runCompliance, checkPolicies } from "@/services/compliance";
import { approvePublish, checkStatus, exportPackage, markManual, parseVideoId, requestPublish, sendBack, upload } from "@/services/publishing";
import { discover, listNiches, measure, measuredScores, totalScore, decideNiche } from "@/services/niches";
import { deleteItem, fillCalendar, generateIdeas, spreadDates } from "@/services/ideas";
import { render } from "@/services/render";
import { approveScript, factCheck, generateScript, latestScript, resolveClaim, saveScript, scanClaims } from "@/services/scripts";
import { makeThumbnail, selectThumbnail, contrast } from "@/services/thumbnails";
import { cleanTags, generateSeo, saveMetadata, tagLength } from "@/services/seo";
import { getItem } from "@/services/channels";
import { connectYouTube, ctx, goodScript, makeChannel, makeItem, makeUser, mockFetch } from "./helpers";
import { z } from "zod";

afterEach(() => vi.unstubAllGlobals());
let user: Awaited<ReturnType<typeof makeUser>>;
beforeAll(async () => { user = await makeUser(); for (const p of POLICIES) await markPolicyReviewed(p.url, "Rin"); });

const status = async (channelId: string, id: string) => (await getItem(channelId, id)).status;
const details = { title: "Price your first freelance project", description: "Work out a fair price for your first freelance project, step by step, with a real example.", tags: ["freelance pricing"], hashtags: [], pinnedComment: "", endScreen: "", categoryId: "27", containsSyntheticMedia: false, hasPaidPromotion: false, madeForKids: false };

/** Everything up to a reviewed package. The render is a stub file, because rendering has its own tests. */
async function readyItem(lines?: string[]) {
  const channel = await makeChannel(), item = await makeItem(channel.id);
  await saveScript(channel.id, item.id, goodScript(lines), "Channel tone", "Rin");
  await factCheck(ctx(channel.id, {}, item.id));
  const s = (await latestScript(item.id))!;
  for (const i of s.factCheck!.claims.keys()) await resolveClaim(channel.id, item.id, i, "", "Rin");
  await approveScript(channel.id, item.id, user);
  const { storage } = await import("@/lib/storage");
  const key = `renders/${item.id}/x.mp4`;
  await storage().put(key, Buffer.alloc(1000, 1), "video/mp4");
  await db.insert(schema.renders).values({ itemId: item.id, scriptId: (await latestScript(item.id))!.id, aspect: "16:9", quality: "final", status: "ready", storageKey: key, bytes: 1000, sha256: "abc", durationSec: 60, captions: [{ start: 0, end: 1, text: "Hi" }], chapters: [], voiceProvider: "elevenlabs" });
  await selectThumbnail(channel.id, item.id, (await makeThumbnail(channel.id, item.id, { layout: "split", headline: "Price your project", kicker: "", focal: "", rationale: "" }, "manual")).id, "Rin");
  await saveMetadata(channel.id, item.id, details, "Rin");
  return { channel, item };
}
async function approved() {
  const x = await readyItem();
  await runCompliance(ctx(x.channel.id, {}, x.item.id));
  const { p } = await evaluate(x.channel.id, x.item.id);
  await approvePublish(x.channel.id, x.item.id, { seenHash: p.hash, acknowledged: true, note: "" }, user);
  return { ...x, hash: p.hash };
}

describe("niches", () => {
  it("scores measured evidence and weights it", () => {
    const now = new Date("2026-06-01"), at = (d: number) => new Date(+now - d * 864e5);
    const m = measure([{ views: 1000, publishedAt: at(10), subscribers: 500 }, { views: 4000, publishedAt: at(200), subscribers: 2_000_000 }, { views: 0, publishedAt: at(300), subscribers: null }, { views: 9000, publishedAt: at(100), subscribers: 9000 }], now);
    expect(m).toMatchObject({ sampledVideos: 4, medianViews: 2500, recentShare: 0.25, medianSubscribers: 9000 });
    expect(m.smallChannelShare).toBeCloseTo(1 / 3);
    const s = measuredScores(m);
    expect(s.every((x) => x.score >= 0 && x.score <= 10 && x.provenance === "live")).toBe(true);
    expect(s.find((x) => x.criterion === "trend")!.score).toBe(5);
    expect(totalScore([{ criterion: "a", score: 10, provenance: "live", rationale: "" }, { criterion: "b", score: 0, provenance: "estimate", rationale: "" }], { a: 3, b: 1 })).toEqual({ total: 75, measuredPct: 75 });
  });
  it("labels template niches as simulated, gives 30 topics, and approves one at a time", async () => {
    const c = await makeChannel();
    await discover(ctx(c.id, { categories: ["Travel guides", "Home improvement"] }));
    await discover(ctx(c.id, { categories: ["Travel guides"] })); // a retry adds nothing
    let list = await listNiches(c.id);
    expect(list).toHaveLength(2);
    for (const n of list) { expect(n.provenance).toBe("simulated"); expect(n.profile.topics.length).toBeGreaterThanOrEqual(30); expect(n.scores).toHaveLength(12); expect(n.measuredPct).toBe(0); }
    for (const n of list) await decideNiche(c.id, n.id, "approved", user);
    list = await listNiches(c.id);
    expect(list.filter((n) => n.status === "approved")).toHaveLength(1);
  });
  it("uses real YouTube figures when a key exists", async () => {
    await saveCredential("YOUTUBE_API_KEY", "yk");
    try {
      const ids = Array.from({ length: 6 }, (_, i) => `v${i}`);
      const calls = mockFetch((u) => u.pathname.endsWith("/search") ? { json: { items: ids.map((videoId) => ({ id: { videoId } })) } }
        : u.pathname.endsWith("/videos") ? { json: { items: ids.map((id) => ({ id, snippet: { title: id, publishedAt: new Date(Date.now() - 50 * 864e5).toISOString(), channelId: "c" + id }, statistics: { viewCount: "50000" }, contentDetails: { duration: "PT5M" } })) } }
          : { json: { items: ids.map((id) => ({ id: "c" + id, statistics: { subscriberCount: "1000" } })) } });
      const c = await makeChannel();
      await discover(ctx(c.id, { categories: ["Travel guides"] }));
      const [n] = await listNiches(c.id);
      expect(n.evidence).toMatchObject({ sampledVideos: 6, medianViews: 50000 });
      expect(n.scores.filter((s) => s.provenance === "live")).toHaveLength(4);
      expect(calls.every((x) => !x.url.search.includes("yk"))).toBe(true);
    } finally { await saveCredential("YOUTUBE_API_KEY", ""); }
  });
});

describe("ideas and calendar", () => {
  it("needs an approved niche", async () => { const c = await makeChannel(); await expect(generateIdeas(c.id, { count: 1, format: "long", strategy: "evergreen", theme: "" })).rejects.toThrow("Approve a niche first"); });
  it.each([30, 60, 90])("spreads %i days evenly", (days) => {
    const d = spreadDates("2026-01-01", days, 2, 3);
    expect(d.filter((x) => x.format === "long")).toHaveLength(Math.floor((days / 7) * 2));
    expect(d.every((x) => x.day >= "2026-01-01" && x.day < addDays("2026-01-01", days))).toBe(true);
  });
  it("fills open slots once, and running it again adds nothing", async () => {
    const c = await makeChannel(), item = await makeItem(c.id), start = isoDay(new Date());
    const run = () => fillCalendar(ctx(c.id, { days: 30, longPerWeek: 1, shortsPerWeek: 1, start }));
    await run();
    const rows = () => db.select().from(schema.items).where(eq(schema.items.channelId, c.id));
    const first = await rows();
    expect(first).toHaveLength(8);
    expect(first.find((x) => x.id === item.id)!.plannedFor).not.toBeNull();
    await run();
    expect(await rows()).toHaveLength(8);
    calendarSafe(first);
  });
});

describe("scripts", () => {
  it("never approves template text", async () => {
    const c = await makeChannel(), i = await makeItem(c.id);
    await generateScript(ctx(c.id, { style: "Channel tone" }, i.id));
    await expect(approveScript(c.id, i.id, user)).rejects.toThrow(/placeholder.*template.*fact check/is);
  });
  it("finds claims, blocks approval until they're resolved, and voids approval on edits", async () => {
    const c = await makeChannel(), i = await makeItem(c.id);
    await saveScript(c.id, i.id, goodScript(["Start with one project.", "73% of freelancers undercharge. That is a lot."]), "Channel tone", "Rin");
    await factCheck(ctx(c.id, {}, i.id));
    await expect(approveScript(c.id, i.id, user)).rejects.toThrow("Resolve 1 open claim");
    await resolveClaim(c.id, i.id, 0, "https://example.com/study", "Rin");
    await approveScript(c.id, i.id, user);
    expect(await status(c.id, i.id)).toBe("script_approved");
    const s = (await latestScript(i.id))!;
    expect(s.content.sources).toHaveLength(1);
    // Choosing footage keeps the approval. Changing the words doesn't.
    s.content.scenes[0].footage = "New shot";
    await saveScript(c.id, i.id, s.content, s.style, "Rin");
    expect(await status(c.id, i.id)).toBe("script_approved");
    s.content.scenes[0].narration = "Something else.";
    await saveScript(c.id, i.id, s.content, s.style, "Rin");
    expect(await status(c.id, i.id)).toBe("script_draft");
    expect((await latestScript(i.id))!.version).toBe(2);
  });
  it("scans for claims", () => expect(scanClaims("Hello there. It costs 3.5 dollars. Studies show it works! Nice day.")).toEqual(["It costs 3.5 dollars.", "Studies show it works!"]));
});

describe("thumbnails and SEO", () => {
  it("draws every layout at YouTube's size, readable and under 2 MB", async () => {
    const c = await makeChannel(), i = await makeItem(c.id);
    for (const layout of ["split", "banner", "badge", "frame"] as const) {
      const t = await makeThumbnail(c.id, i.id, { layout, headline: "A rather long headline about <pricing> & more", kicker: "Guide", focal: "", rationale: "" }, "manual");
      const { readBuffer } = await import("@/lib/storage"), b = await readBuffer(t.storageKey), m = await sharp(b).metadata();
      expect([m.width, m.height, m.format]).toEqual([1280, 720, "jpeg"]);
      expect(b.length).toBeLessThan(2e6);
      expect(t.concept.contrast!).toBeGreaterThan(4.5);
    }
    expect(contrast("#000000", "#FFFFFF")).toBeCloseTo(21);
  });
  it("keeps tags inside the limit and keeps the creator's disclosure answers", async () => {
    expect(tagLength(cleanTags(Array.from({ length: 80 }, (_, i) => `long tag number ${i}`)))).toBeLessThanOrEqual(500);
    const { channel, item } = await readyItem();
    await saveMetadata(channel.id, item.id, { ...details, containsSyntheticMedia: true }, "Rin");
    await generateSeo(ctx(channel.id, {}, item.id));
    const [m] = await db.select().from(schema.metadata).where(eq(schema.metadata.itemId, item.id));
    expect(m).toMatchObject({ containsSyntheticMedia: true, provenance: "simulated" });
  });
});

describe("approval", () => {
  it("covers one exact version, needs acknowledged warnings, and can be withdrawn", async () => {
    const { channel, item } = await readyItem(), go = (o: object) => approvePublish(channel.id, item.id, { seenHash: "", acknowledged: true, note: "", ...o }, user);
    const { p, findings } = await evaluate(channel.id, item.id);
    expect(findings.filter((f) => f.level === "block")).toEqual([]);
    await expect(go({ seenHash: p.hash })).rejects.toThrow("Run the pre-publication check");
    await runCompliance(ctx(channel.id, {}, item.id));
    expect(await status(channel.id, item.id)).toBe("awaiting_review");
    await expect(go({ seenHash: "stale" })).rejects.toThrow("changed while you were reviewing");
    await expect(go({ seenHash: p.hash, acknowledged: false })).rejects.toThrow("Confirm that you have read");
    await go({ seenHash: p.hash });
    expect(await status(channel.id, item.id)).toBe("approved");
    await saveMetadata(channel.id, item.id, { ...details, title: "Another title" }, "Rin");
    await expect(exportPackage(channel.id, item.id)).rejects.toThrow("hasn't been approved");
    await sendBack(channel.id, item.id, "Wrong title", user);
    expect(await status(channel.id, item.id)).toBe("video_ready");
  });
  it.each<[string, (c: string, i: string) => Promise<unknown>, RegExp]>([
    ["an undisclosed sponsor", (c, i) => db.insert(schema.sponsors).values({ channelId: c, itemId: i, brand: "Acme", stage: "agreed" }), /Sponsorship not disclosed/],
    ["an undisclosed affiliate link", (c, i) => saveMetadata(c, i, { ...details, description: "Buy it: https://amzn.to/x" }, "Rin"), /Undisclosed affiliate link/],
    ["affiliate links that only work locally", async (c, i) => { const [l] = await db.insert(schema.affiliateLinks).values({ channelId: c, program: "P", product: "Tool", url: "https://x.test", slug: `s-${i}` }).returning(); await db.insert(schema.itemAffiliates).values({ itemId: i, linkId: l.id }); }, /point to this computer/],
    ["placeholder text", (c, i) => saveMetadata(c, i, { ...details, description: "[Write something]" }, "Rin"), /Placeholder text/],
    ["a script edited after rendering", (c, i) => saveScript(c, i, goodScript(["All new words here."]), "x", "Rin"), /doesn't match the current script/],
    ["undisclosed realistic AI", async (c, i) => { const [a] = await db.insert(schema.assets).values({ channelId: c, kind: "image", name: "Street", storageKey: "k", mime: "image/png", bytes: 1, source: "OpenAI Images", license: "Generated", aiGenerated: true, realisticAi: true }).returning(); await db.update(schema.renders).set({ usedAssetIds: [a.id] }).where(eq(schema.renders.itemId, i)); }, /Realistic AI content not disclosed/],
    ["a deleted asset", (_c, i) => db.update(schema.renders).set({ usedAssetIds: ["00000000-0000-4000-8000-000000000001"] }).where(eq(schema.renders.itemId, i)), /licence record is missing/],
    ["a near copy of another video", async (c) => { const [n] = await db.select().from(schema.niches).where(eq(schema.niches.channelId, c)); const [o] = await db.insert(schema.items).values({ channelId: c, nicheId: n.id, title: "Other", format: "long", provenance: "manual", brief: {} as never }).returning(); await db.insert(schema.scripts).values({ itemId: o.id, version: 1, style: "", content: goodScript(), provenance: "manual" }); }, /Too similar to another/],
  ])("is blocked by %s", async (_n, change, expected) => {
    const { channel, item } = await readyItem();
    await change(channel.id, item.id);
    const { findings } = await evaluate(channel.id, item.id);
    expect(findings.filter((f) => f.level === "block").map((f) => f.title).join()).toMatch(expected);
  });
  it("warns about promises, sensational packaging and topics that need care", async () => {
    const { channel, item } = await readyItem(["This gives you guaranteed income every month.", "Invest in crypto today."]);
    await saveMetadata(channel.id, item.id, { ...details, title: "SHOCKING FREELANCE SECRET" }, "Rin");
    const titles = (await evaluate(channel.id, item.id)).findings.filter((f) => f.level === "warn").map((f) => f.title).join();
    for (const t of [/earnings promise/, /sensational/, /money/, /Only built-in graphics/]) expect(titles).toMatch(t);
  });
});

describe("publishing", () => {
  const yt = (o: { failFinal?: number; vis?: string; publishAt?: string; thumb?: number } = {}) => {
    let received = 0, fails = o.failFinal ?? 0;
    return mockFetch((u, init) => {
      if (u.pathname.startsWith("/upload/youtube/v3/videos")) return { headers: { location: "https://up.test/session" } };
      if (u.host === "up.test") {
        const range = (init.headers as Record<string, string>)["content-range"];
        if (range.startsWith("bytes */")) return received >= 1000 ? { json: { id: "abcdefghijk" } } : { status: 308, headers: (received ? { range: `bytes=0-${received - 1}` } : {}) as Record<string, string> };
        if (fails-- > 0) { received = 400; return { status: 503, body: "busy" }; }
        received = 1000;
        return { json: { id: "abcdefghijk" } };
      }
      if (u.pathname.includes("thumbnails/set")) return { status: o.thumb ?? 200, json: {} };
      if (u.pathname.includes("captions")) return { json: {} };
      if (u.pathname.endsWith("/videos")) return { json: { items: [{ id: "abcdefghijk", snippet: { title: "T" }, status: { uploadStatus: "processed", privacyStatus: o.vis ?? "public", publishAt: o.publishAt } }] } };
    });
  };
  const start = async (channelId: string, itemId: string, o: object = {}) => {
    await requestPublish(channelId, itemId, { mode: "live", visibility: "public", publishAt: null, ...o }, user);
    const [p] = await db.select().from(schema.publications).where(and(eq(schema.publications.itemId, itemId), eq(schema.publications.mode, "live")));
    return ctx(channelId, { publicationId: p.id }, itemId);
  };
  const row = async (id: unknown) => (await db.select().from(schema.publications).where(eq(schema.publications.id, String(id))))[0];

  it("refuses without approval or a connection", async () => {
    const a = await readyItem();
    await expect(requestPublish(a.channel.id, a.item.id, { mode: "live", visibility: "public", publishAt: null }, user)).rejects.toThrow("hasn't been approved");
    const b = await approved();
    await expect(requestPublish(b.channel.id, b.item.id, { mode: "live", visibility: "public", publishAt: null }, user)).rejects.toThrow("Connect this channel");
  });
  it("a practice run sends nothing and leaves the video unpublished", async () => {
    const { channel, item } = await approved(), calls = mockFetch(() => undefined);
    const r = await requestPublish(channel.id, item.id, { mode: "simulated", visibility: "public", publishAt: null }, user);
    expect(r.message).toContain("Nothing was sent");
    expect(calls).toHaveLength(0);
    expect(await status(channel.id, item.id)).toBe("approved");
  });
  it("uploads with the approved details, and says published only after YouTube does", async () => {
    const { channel, item } = await approved();
    await connectYouTube(channel.id);
    const job = await start(channel.id, item.id);
    await expect(start(channel.id, item.id)).rejects.toThrow("already has an upload");
    const calls = yt();
    await upload(job);
    const sent = JSON.parse(String(calls[0].init.body));
    expect(sent).toMatchObject({ snippet: { title: details.title }, status: { privacyStatus: "public", containsSyntheticMedia: false, selfDeclaredMadeForKids: false } });
    expect(await row(job.job.payload.publicationId)).toMatchObject({ state: "processing", ytVideoId: "abcdefghijk", thumbnailState: "done", captionsState: "done" });
    expect(await status(channel.id, item.id)).not.toBe("published");
    await checkStatus(job);
    expect(await status(channel.id, item.id)).toBe("published");
    await expect(deleteItem(channel.id, item.id, "Rin")).rejects.toThrow("can't be deleted");
  });
  it("continues an interrupted upload instead of creating a second video", async () => {
    const { channel, item } = await approved();
    await connectYouTube(channel.id);
    const job = await start(channel.id, item.id), calls = yt({ failFinal: 1 });
    await expect(upload(job)).rejects.toBeInstanceOf(HttpError);
    await upload(job);
    expect(calls.filter((c) => c.url.pathname.startsWith("/upload/youtube/v3/videos"))).toHaveLength(1);
    expect(calls.filter((c) => c.url.host === "up.test").map((c) => (c.init.headers as Record<string, string>)["content-range"])).toEqual(["bytes */1000", "bytes 0-999/1000", "bytes */1000", "bytes 400-999/1000"]);
  });
  it("schedules as private with a date, and reports a video that YouTube locked", async () => {
    const { channel, item } = await approved();
    await connectYouTube(channel.id);
    const publishAt = new Date(Date.now() + 864e5), job = await start(channel.id, item.id, { publishAt });
    let calls = yt({ vis: "private", publishAt: publishAt.toISOString() });
    await upload(job);
    expect(JSON.parse(String(calls[0].init.body)).status).toMatchObject({ privacyStatus: "private", publishAt: publishAt.toISOString() });
    await checkStatus(job);
    expect((await row(job.job.payload.publicationId)).state).toBe("scheduled");
    calls = yt({ vis: "private" });
    await checkStatus(job);
    expect((await row(job.job.payload.publicationId)).error).toContain("kept this video private");
    void calls;
  });
  it("keeps the video when only the thumbnail fails", async () => {
    const { channel, item } = await approved();
    await connectYouTube(channel.id);
    const job = await start(channel.id, item.id);
    yt({ thumb: 400 });
    await upload(job);
    expect(await row(job.job.payload.publicationId)).toMatchObject({ ytVideoId: "abcdefghijk", thumbnailState: expect.stringContaining("failed") });
  });
  it("stops at upload time if the video changed after approval", async () => {
    const { channel, item } = await approved();
    await connectYouTube(channel.id);
    const job = await start(channel.id, item.id), calls = yt();
    await db.update(schema.metadata).set({ title: "Swapped" }).where(eq(schema.metadata.itemId, item.id));
    await expect(upload(job)).rejects.toThrow("hasn't been approved");
    expect(calls).toHaveLength(0);
  });
  it("exports a complete ZIP and records a manual upload", async () => {
    const { channel, item } = await approved();
    const { stream } = await exportPackage(channel.id, item.id), chunks: Buffer[] = [];
    for await (const c of stream) chunks.push(Buffer.from(c));
    const zip = Buffer.concat(chunks);
    expect(zip.subarray(0, 2).toString()).toBe("PK");
    for (const f of ["video.mp4", "thumbnail.jpg", "captions.en.srt", "description.txt", "metadata.json", "UPLOAD-STEPS.txt"]) expect(zip.includes(f)).toBe(true);
    await expect(markManual(channel.id, item.id, "https://evil.test/watch?v=abcdefghijk", user)).rejects.toThrow("Paste the video's YouTube link");
    expect(await markManual(channel.id, item.id, "https://youtu.be/abcdefghijk?si=1", user)).toContain("wasn't checked");
    expect(await status(channel.id, item.id)).toBe("published");
  });
  it("reads the usual link formats", () => {
    for (const u of ["https://www.youtube.com/watch?v=abcdefghijk", "youtube.com/shorts/abcdefghijk", "https://m.youtube.com/watch?t=1&v=abcdefghijk&x=1"]) expect(parseVideoId(u)).toBe("abcdefghijk");
    expect(parseVideoId("https://www.youtube.com/watch?v=short")).toBeNull();
  });
});

describe("full render", () => {
  it("goes from an approved script to a stored final video", async () => {
    const c = await makeChannel(), i = await makeItem(c.id), o = { aspect: "16:9", quality: "final", music: "none", introOutro: false };
    await saveScript(c.id, i.id, goodScript(["One short line."]), "Channel tone", "Rin");
    await expect(render(ctx(c.id, o, i.id))).rejects.toThrow("Approve the script");
    await factCheck(ctx(c.id, {}, i.id));
    await approveScript(c.id, i.id, user);
    await render(ctx(c.id, o, i.id));
    expect(await status(c.id, i.id)).toBe("video_ready");
    const [r] = await db.select().from(schema.renders).where(eq(schema.renders.itemId, i.id));
    expect(r).toMatchObject({ status: "ready", simulated: false });
    expect(r.sha256).toHaveLength(64);
  });
});

describe("limits and policies", () => {
  it("stops at the daily quota", async () => {
    await db.delete(schema.apiUsage);
    await saveSettings({ unitDailyLimit: 60 });
    await spend("units", 50);
    await expect(spend("units", 50)).rejects.toThrow("used up");
    await spend("units", 10);
    expect((await db.select().from(schema.apiUsage))[0].units).toBe(60);
    await saveSettings({ unitDailyLimit: 10_000 });
    expect(quotaDay(new Date("2026-01-02T07:59:00Z"))).toBe("2026-01-01");
  });
  it("notices a changed policy page, and an unreadable one", async () => {
    const page = (x: string) => `<html><nav>${Math.random()}</nav><article>${x} ${"policy words ".repeat(200)}</article></html>`;
    mockFetch(() => ({ body: page("v1") }));
    await checkPolicies(ctx(null as never));
    expect(await checkPolicies(ctx(null as never))).toContain("0 changed");
    mockFetch(() => ({ body: page("v2") }));
    expect(await checkPolicies(ctx(null as never))).toContain("4 changed");
    mockFetch(() => ({ body: "<html>Sign in</html>" }));
    await expect(checkPolicies(ctx(null as never))).rejects.toThrow("None of YouTube's policy pages");
  });
  it("refuses to simulate when that is switched off", async () => {
    await saveSettings({ allowSimulated: false });
    await expect(generate({ task: "t", schema: z.object({}), prompt: "", simulate: () => ({}) })).rejects.toThrow("Add an Anthropic API key");
    await saveSettings({ allowSimulated: true });
  });
});
