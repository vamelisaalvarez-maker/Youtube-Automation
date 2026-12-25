import { randomUUID } from "node:crypto";
import { vi } from "vitest";
import { db, schema } from "@/db";
import { DEFAULT_BRAND, type ScriptContent } from "@/lib/types";
import type { JobContext } from "@/jobs/queue";
import { encrypt, hashPassword } from "@/lib/crypto";
import { createIdea } from "@/services/ideas";

export const ctx = (channelId: string, payload: Record<string, unknown> = {}, itemId: string | null = null): JobContext =>
  ({ job: { id: randomUUID(), type: "test", channelId, itemId, payload, attempts: 1, maxAttempts: 3 } as JobContext["job"], progress: async () => {} });
export async function makeUser(role: "owner" | "editor" | "viewer" = "owner") {
  const [u] = await db.insert(schema.users).values({ email: `${randomUUID()}@example.com`, name: "Rin", role, passwordHash: await hashPassword("correct horse battery") }).returning();
  return u;
}
export async function makeChannel(o: Partial<typeof schema.channels.$inferInsert> = {}) {
  const [c] = await db.insert(schema.channels).values({ name: "Test channel", brand: DEFAULT_BRAND, ...o }).returning();
  return c;
}
export async function makeNiche(channelId: string, status: "approved" | "candidate" = "approved") {
  const [n] = await db.insert(schema.niches).values({ channelId, name: "Freelance pricing", category: "Business education", status, scores: [], provenance: "manual", evidence: { sources: [], notes: "" }, profile: { audience: "Freelancers", problems: ["Undercharging"], landscape: "", demand: "", differentiation: "", topics: Array.from({ length: 30 }, (_, i) => `Topic number ${["alpha", "bravo", "charlie", "delta", "echo"][i % 5]} ${["pricing", "contracts", "invoices", "retainers", "scope", "buffers"][Math.floor(i / 5)]}`), affiliateProducts: [], sponsorCategories: [], digitalProducts: [], effort: "", risks: [], rpmNote: "" } }).returning();
  return n;
}
export async function makeItem(channelId: string, title = "How to price your first freelance project") {
  await makeNiche(channelId);
  return createIdea(channelId, { title, format: "long", primaryKeyword: "freelance pricing" }, "Rin");
}
export const goodScript = (lines = ["Most new freelancers pick a number that feels safe.", "Start with what a normal month costs you, then count the days you can really bill.", "Pick one past project and work out what it should have cost."]): ScriptContent => ({
  hook: lines[0], music: "", engagementPrompt: "", cta: "Subscribe", originalInsight: "I worked through my own first invoice on camera.", sources: [], needsFactCheck: true,
  scenes: lines.map((narration, i) => ({ heading: `Part ${i + 1}`, section: "Main", narration, onScreenText: ["Price your project"], visual: "title", footage: "", visualPrompt: "", sfx: "", editing: "", transition: "fade" })),
});
export async function connectYouTube(channelId: string) {
  await db.insert(schema.youtubeConnections).values({ channelId, ytChannelId: "UC" + "a".repeat(22), title: "Mine", refreshToken: encrypt("refresh", `yt:${channelId}`), accessToken: encrypt("access", `yt:${channelId}`), accessExpiresAt: new Date(Date.now() + 36e5), scopes: "", uploadsPlaylist: "UU1" });
}
type Reply = { status?: number; json?: unknown; body?: string; headers?: Record<string, string> };
/** Replaces fetch. A request that no rule answers fails the test, so nothing can reach the network. */
export function mockFetch(rule: (url: URL, init: RequestInit) => Reply | undefined | void) {
  const calls: { url: URL; init: RequestInit }[] = [];
  vi.stubGlobal("fetch", async (u: string | URL, init: RequestInit = {}) => {
    const url = new URL(u);
    calls.push({ url, init });
    const r = rule(url, init);
    if (!r) throw new Error(`Unexpected request to ${url}`);
    return new Response(r.json !== undefined ? JSON.stringify(r.json) : r.body ?? null, { status: r.status ?? 200, headers: r.headers });
  });
  return calls;
}
