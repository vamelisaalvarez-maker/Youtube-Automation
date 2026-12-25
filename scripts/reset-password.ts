// Resets a password from the server: npm run user:password -- you@example.com
import { randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import { db, pool, schema } from "../src/db";
import { hashPassword } from "../src/lib/crypto";

const email = process.argv[2]?.toLowerCase();
const [user] = email ? await db.select().from(schema.users).where(eq(schema.users.email, email)) : [];
if (!user) { console.error("Usage: npm run user:password -- <email of an existing account>"); process.exitCode = 1; }
else {
  const password = randomBytes(12).toString("base64url");
  await db.update(schema.users).set({ passwordHash: await hashPassword(password) }).where(eq(schema.users.id, user.id));
  await db.delete(schema.sessions).where(eq(schema.sessions.userId, user.id));
  console.log(`New password for ${user.email}: ${password}\nSign in, then change it under Settings.`);
}
await pool.end();
