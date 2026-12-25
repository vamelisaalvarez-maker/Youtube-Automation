import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";

export const TEST_DB = process.env.TEST_DATABASE_URL ?? "postgres://yta:yta@localhost:5432/yta_test";
export default async function setup() {
  if (!/test/.test(new URL(TEST_DB).pathname)) throw new Error("TEST_DATABASE_URL must name a database with 'test' in it, because it is wiped");
  const pool = new pg.Pool({ connectionString: TEST_DB });
  await pool.query("drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public");
  await migrate(drizzle(pool), { migrationsFolder: "drizzle" });
  await pool.end();
}
