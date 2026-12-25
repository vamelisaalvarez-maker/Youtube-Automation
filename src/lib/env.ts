import { z } from "zod";

const schema = z.object({
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  ENCRYPTION_KEY: z.string().refine((v) => Buffer.from(v, "base64").length === 32, "ENCRYPTION_KEY must be 32 bytes, base64 encoded (openssl rand -base64 32)"),
  APP_URL: z.url().default("http://localhost:3000").transform((u) => u.replace(/\/$/, "")),
  SETUP_TOKEN: z.string().optional(),
  STORAGE_DIR: z.string().default("./storage"),
  S3_BUCKET: z.string().optional(),
  S3_REGION: z.string().default("auto"),
  S3_ENDPOINT: z.string().optional(),
  S3_ACCESS_KEY_ID: z.string().optional(),
  S3_SECRET_ACCESS_KEY: z.string().optional(),
});
let cached: z.infer<typeof schema> | undefined;

export function env() {
  if (cached) return cached;
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    // `next build` imports server modules without runtime configuration.
    if (process.env.NEXT_PHASE === "phase-production-build") {
      return { DATABASE_URL: "postgres://build", ENCRYPTION_KEY: "", APP_URL: "http://localhost:3000", STORAGE_DIR: "./storage", S3_REGION: "auto" } as z.infer<typeof schema>;
    }
    throw new Error("Invalid configuration:\n" + parsed.error.issues.map((i) => `- ${i.message}`).join("\n"));
  }
  return (cached = parsed.data);
}
