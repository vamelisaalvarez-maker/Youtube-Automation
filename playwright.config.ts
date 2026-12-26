import { defineConfig, devices } from "@playwright/test";

const PORT = 3100, url = `http://localhost:${PORT}`;
// A separate database and folder, wiped at the start of every run. Never point this at real data.
export const E2E_ENV = {
  DATABASE_URL: process.env.E2E_DATABASE_URL ?? "postgres://yta:yta@localhost:5432/yta_e2e", ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
  APP_URL: url, STORAGE_DIR: "./storage/e2e", SETUP_TOKEN: "e2e-setup-code", PORT: String(PORT), LOG_LEVEL: "error",
  ANTHROPIC_API_KEY: "", YOUTUBE_API_KEY: "", GOOGLE_CLIENT_ID: "", GOOGLE_CLIENT_SECRET: "", ELEVENLABS_API_KEY: "", OPENAI_API_KEY: "", PEXELS_API_KEY: "", RUNWAYML_API_SECRET: "", GEMINI_API_KEY: "", KLING_API_KEY: "", WEBHOOK_URL: "",
};
export default defineConfig({
  testDir: "e2e", timeout: 120_000, expect: { timeout: 30_000 }, workers: 3, retries: 0, reporter: "list",
  use: { baseURL: url, ...devices["Desktop Chrome"], trace: "retain-on-failure", actionTimeout: 15_000 },
  webServer: { command: "tsx e2e/reset.ts && npm run start:all", url: `${url}/api/health`, env: E2E_ENV, timeout: 60_000, stdout: "ignore", reuseExistingServer: false },
  projects: [
    { name: "setup", testMatch: /setup/ },
    ...["journey", "business", "pages"].map((name) => ({ name, testMatch: new RegExp(name), dependencies: ["setup"], fullyParallel: name !== "journey" })),
  ],
});
