import { rm } from "node:fs/promises";
import { sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { db, pool } from "../src/db";

const name = new URL(process.env.DATABASE_URL!).pathname.slice(1);
if (!/e2e/.test(name)) throw new Error(`Refusing to wipe the database "${name}": its name must contain e2e.`);
await db.execute(sql`drop schema if exists public cascade`);
await db.execute(sql`drop schema if exists drizzle cascade`);
await db.execute(sql`create schema public`);
await migrate(db, { migrationsFolder: "drizzle" });
await rm("storage/e2e", { recursive: true, force: true });
const { seedDemo } = await import("../src/db/seed-demo");
await seedDemo();
await pool.end();
