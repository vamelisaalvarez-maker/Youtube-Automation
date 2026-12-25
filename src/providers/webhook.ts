import { getCredential } from "@/lib/credentials";
import { errorText } from "@/lib/errors";
import { http } from "@/lib/http";
import { log } from "@/lib/log";

/** Optional outgoing events, for an email marketing tool, Zapier, Make or similar. */
export async function sendEvent(event: string, data: Record<string, unknown>) {
  const url = await getCredential("WEBHOOK_URL");
  if (!url) return;
  await http(url, { service: "Webhook", method: "POST", timeoutMs: 10_000, retries: 2, headers: { "content-type": "application/json" }, body: JSON.stringify({ event, at: new Date().toISOString(), data }) })
    .catch((e) => log.warn("webhook failed", { event, error: errorText(e) }));
}
