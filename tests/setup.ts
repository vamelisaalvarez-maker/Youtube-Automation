import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { TEST_DB } from "./global";

process.env.DATABASE_URL = TEST_DB;
process.env.ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
process.env.APP_URL = "http://localhost:3000";
process.env.STORAGE_DIR = mkdtempSync(path.join(os.tmpdir(), "yta-test-"));
// Tests must never reach a real account, whatever the developer's shell exports.
for (const k of ["ANTHROPIC_API_KEY", "YOUTUBE_API_KEY", "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "ELEVENLABS_API_KEY", "OPENAI_API_KEY", "PEXELS_API_KEY", "RUNWAYML_API_SECRET", "GEMINI_API_KEY", "KLING_API_KEY", "WEBHOOK_URL", "S3_BUCKET"]) delete process.env[k];
