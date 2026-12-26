import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { decrypt, encrypt } from "./crypto";

export const CREDENTIALS = {
  ANTHROPIC_API_KEY: "Anthropic API key", YOUTUBE_API_KEY: "YouTube Data API key",
  GOOGLE_CLIENT_ID: "Google OAuth client ID", GOOGLE_CLIENT_SECRET: "Google OAuth client secret",
  ELEVENLABS_API_KEY: "ElevenLabs API key", OPENAI_API_KEY: "OpenAI API key",
  PEXELS_API_KEY: "Pexels API key", RUNWAYML_API_SECRET: "Runway API key", GEMINI_API_KEY: "Gemini API key (Veo)", KLING_API_KEY: "Kling API key", WEBHOOK_URL: "Webhook URL",
} as const;
export type CredentialName = keyof typeof CREDENTIALS;

/** Environment first, then the encrypted value saved in Settings. */
export async function getCredential(name: CredentialName): Promise<string | null> {
  if (process.env[name]) return process.env[name]!;
  const [row] = await db.select().from(schema.credentials).where(eq(schema.credentials.provider, name));
  return row?.secret ? decrypt(row.secret, name) : null;
}
export async function saveCredential(name: CredentialName, value: string) {
  const secret = value ? encrypt(value, name) : null;
  await db.insert(schema.credentials).values({ provider: name, secret })
    .onConflictDoUpdate({ target: schema.credentials.provider, set: { secret, lastTestAt: null, lastTestOk: null, lastError: null } });
}
