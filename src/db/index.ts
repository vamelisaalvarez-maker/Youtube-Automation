import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";
import { env } from "@/lib/env";

const g = globalThis as unknown as { __pool?: Pool };
export const pool = (g.__pool ??= new Pool({ connectionString: env().DATABASE_URL, max: 10 }));
export const db = drizzle(pool, { schema });
export { schema };
export type Db = typeof db;
