import { eq } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { db, schema } from "@/db";
import { claim, enqueue, run } from "@/jobs/queue";
import { checkLogin, createSession, hasRole, userForToken } from "@/lib/auth";
import { getCredential, saveCredential } from "@/lib/credentials";
import { decrypt, encrypt, hashPassword, verifyPassword } from "@/lib/crypto";
import { PermanentError } from "@/lib/errors";
import { http } from "@/lib/http";
import { convert, toMinor } from "@/lib/money";
import { allow } from "@/lib/rate-limit";
import { storage } from "@/lib/storage";
import { phraseOverlap, similarity, topTerms } from "@/lib/text";
import { makeChannel, makeUser, mockFetch } from "./helpers";

afterEach(() => vi.unstubAllGlobals());

describe("security basics", () => {
  it("encrypts with a purpose, and detects tampering", () => {
    const c = encrypt("secret", "yt:1");
    expect(c).not.toContain("secret");
    expect(decrypt(c, "yt:1")).toBe("secret");
    expect(() => decrypt(c, "yt:2")).toThrow();
    expect(() => decrypt(c.slice(0, -4) + "AAAA", "yt:1")).toThrow();
  });
  it("hashes passwords with a random salt", async () => {
    const h = await hashPassword("pw");
    expect(h).not.toBe(await hashPassword("pw"));
    expect(await verifyPassword("pw", h)).toBe(true);
    expect(await verifyPassword("px", h)).toBe(false);
  });
  it("signs in, resolves sessions and rejects expired ones", async () => {
    const u = await makeUser("editor");
    expect((await checkLogin(u.email.toUpperCase(), "correct horse battery"))?.id).toBe(u.id);
    expect(await checkLogin(u.email, "wrong")).toBeNull();
    expect(await checkLogin("nobody@example.com", "x")).toBeNull();
    const t = await createSession(u.id), user = await userForToken(t);
    expect(user?.id).toBe(u.id);
    expect(user).not.toHaveProperty("passwordHash");
    expect([hasRole(user!, "viewer"), hasRole(user!, "editor"), hasRole(user!, "owner")]).toEqual([true, true, false]);
    await db.update(schema.sessions).set({ expiresAt: new Date(0) }).where(eq(schema.sessions.userId, u.id));
    expect(await userForToken(t)).toBeNull();
  });
  it("stores credentials encrypted", async () => {
    await saveCredential("PEXELS_API_KEY", "px-123");
    expect(await getCredential("PEXELS_API_KEY")).toBe("px-123");
    const [row] = await db.select().from(schema.credentials).where(eq(schema.credentials.provider, "PEXELS_API_KEY"));
    expect(row.secret).not.toContain("px-123");
    await saveCredential("PEXELS_API_KEY", "");
    expect(await getCredential("PEXELS_API_KEY")).toBeNull();
  });
  it("limits by window", async () => {
    expect([await allow("k", 2, 60), await allow("k", 2, 60), await allow("k", 2, 60)]).toEqual([true, true, false]);
  });
  it("keeps storage keys inside the storage folder", async () => {
    await expect(storage().put("../evil", Buffer.from("x"), "text/plain")).rejects.toThrow("Invalid storage key");
  });
});

describe("job queue", () => {
  const job = async (o: Partial<Parameters<typeof enqueue>[0]> = {}) => { await db.delete(schema.jobs); return enqueue({ type: "t", ...o }); };
  const read = async (id: string) => (await db.select().from(schema.jobs).where(eq(schema.jobs.id, id)))[0];
  it("adds one job per dedupe key while it is open", async () => {
    const a = await job({ dedupeKey: "d" });
    expect(await enqueue({ type: "t", dedupeKey: "d" })).toBe(a);
    await run((await claim())!, { t: async () => "ok" });
    expect(await enqueue({ type: "t", dedupeKey: "d" })).not.toBe(a);
  });
  it("gives a job to one worker only", async () => {
    await job();
    expect((await Promise.all([claim(), claim(), claim()])).filter(Boolean)).toHaveLength(1);
  });
  it("retries temporary errors with a delay, then gives up and reports", async () => {
    const id = await job({ maxAttempts: 2 }), failed = vi.fn(async () => {});
    const boom = { t: async () => { throw new Error("temporary"); } };
    await run((await claim())!, boom, failed);
    expect(await read(id)).toMatchObject({ status: "queued", error: "temporary" });
    expect(await claim()).toBeNull();
    await db.update(schema.jobs).set({ runAt: new Date() }).where(eq(schema.jobs.id, id));
    await run((await claim())!, boom, failed);
    expect(await read(id)).toMatchObject({ status: "failed", attempts: 2 });
    expect(failed).toHaveBeenCalledOnce();
  });
  it("doesn't retry permanent errors", async () => {
    const id = await job();
    await run((await claim())!, { t: async () => { throw new PermanentError("no key"); } });
    expect(await read(id)).toMatchObject({ status: "failed", attempts: 1, error: "no key" });
  });
  it("recovers a job whose worker died, and ignores the dead worker's late answer", async () => {
    const id = await job(), first = (await claim())!;
    await db.update(schema.jobs).set({ leaseUntil: new Date(Date.now() - 1000) }).where(eq(schema.jobs.id, id));
    const second = (await claim())!;
    expect(second.attempts).toBe(2);
    await run(first, { t: async () => "late" });
    expect((await read(id)).status).toBe("running");
    await run(second, { t: async () => "good" });
    expect(await read(id)).toMatchObject({ status: "succeeded", result: "good" });
  });
  it("fails a job that keeps killing its worker", async () => {
    const id = await job({ maxAttempts: 1 });
    await claim();
    await db.update(schema.jobs).set({ leaseUntil: new Date(0) }).where(eq(schema.jobs.id, id));
    expect(await claim()).toBeNull();
    expect((await read(id)).status).toBe("failed");
  });
  it("refuses channels that don't exist", async () => { await expect(enqueue({ type: "t", channelId: "00000000-0000-4000-8000-000000000000" })).rejects.toThrow(); await makeChannel(); });
});

describe("http", () => {
  it("retries reads after a server error, but not writes", async () => {
    let n = 0;
    mockFetch(() => ({ status: ++n < 2 ? 503 : 200, json: {} }));
    expect((await http("https://a.test/", { service: "A" })).status).toBe(200);
    n = 0;
    await expect(http("https://a.test/", { service: "A", method: "POST" })).rejects.toThrow("A answered 503");
    expect(n).toBe(1);
  });
  it("treats a rejected key as permanent", async () => {
    const calls = mockFetch(() => ({ status: 401, json: { error: { message: "bad key" } } }));
    await expect(http("https://a.test/", { service: "A" })).rejects.toBeInstanceOf(PermanentError);
    expect(calls).toHaveLength(1);
  });
});
describe("text and money", () => {
  it("compares titles and phrasing", () => {
    expect(similarity("How to price a project", "How do I price my project?")).toBe(1);
    expect(phraseOverlap("one two three four five", "one two three four six")).toBeCloseTo(2 / 3);
    expect(phraseOverlap("a b", "a b c")).toBe(0);
    expect(topTerms(["budget travel tips", "budget travel guide", "food guide"]).map((t) => t.term)).toEqual(["budget travel", "guide"]);
  });
  it("keeps exact minor units, also for currencies without decimals", () => {
    expect(toMinor("1,250.50", "PHP")).toBe(125050);
    expect(toMinor("1000", "JPY")).toBe(1000);
    expect(() => toMinor("-5", "USD")).toThrow();
    expect(convert(1000, "JPY", "USD", 0.0065)).toBe(650);
  });
});
