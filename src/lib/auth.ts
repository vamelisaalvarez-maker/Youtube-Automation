import { SESSION_COOKIE } from "./session-cookie";
import { and, eq, gt, lt } from "drizzle-orm";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { db, schema } from "@/db";
import { hashPassword, sha256, token, verifyPassword } from "./crypto";
import { env } from "./env";

const DAYS = 14;
export type User = Omit<typeof schema.users.$inferSelect, "passwordHash">;
export type Role = User["role"];
const RANK: Record<Role, number> = { viewer: 0, editor: 1, owner: 2 };
export const hasRole = (u: User, role: Role) => RANK[u.role] >= RANK[role];

export async function createSession(userId: string) {
  const t = token();
  await db.delete(schema.sessions).where(lt(schema.sessions.expiresAt, new Date()));
  await db.insert(schema.sessions).values({ tokenHash: sha256(t), userId, expiresAt: new Date(Date.now() + DAYS * 864e5) });
  return t;
}
export async function userForToken(t: string): Promise<User | null> {
  const [row] = await db.select({ u: schema.users }).from(schema.sessions)
    .innerJoin(schema.users, eq(schema.users.id, schema.sessions.userId))
    .where(and(eq(schema.sessions.tokenHash, sha256(t)), gt(schema.sessions.expiresAt, new Date())));
  if (!row) return null;
  const { passwordHash: _, ...user } = row.u;
  void _;
  return user;
}

let decoy: Promise<string> | undefined;
/** Does the same work for unknown emails, so timing doesn't reveal which accounts exist. */
export async function checkLogin(email: string, password: string) {
  const [u] = await db.select().from(schema.users).where(eq(schema.users.email, email.toLowerCase()));
  const ok = await verifyPassword(password, u?.passwordHash ?? (await (decoy ??= hashPassword("decoy"))));
  return u && ok ? u : null;
}

export async function setSessionCookie(t: string) {
  (await cookies()).set(SESSION_COOKIE, t, { httpOnly: true, sameSite: "lax", secure: env().APP_URL.startsWith("https"), path: "/", maxAge: DAYS * 86400 });
}
export async function endSession() {
  const jar = await cookies();
  const t = jar.get(SESSION_COOKIE)?.value;
  if (t) await db.delete(schema.sessions).where(eq(schema.sessions.tokenHash, sha256(t)));
  jar.delete(SESSION_COOKIE);
}
export const currentUser = cache(async () => {
  const t = (await cookies()).get(SESSION_COOKIE)?.value;
  return t ? userForToken(t) : null;
});
export async function requireUser(role: Role = "viewer") {
  const u = await currentUser();
  if (!u) redirect("/login");
  if (!hasRole(u, role)) redirect("/?denied=1");
  return u;
}
