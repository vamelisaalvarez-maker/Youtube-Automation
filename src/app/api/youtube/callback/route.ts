import { cookies } from "next/headers";
import { record } from "@/lib/activity";
import { guard } from "@/lib/api";
import { env } from "@/lib/env";
import { UserError, errorText } from "@/lib/errors";
import { log } from "@/lib/log";
import { connect } from "@/providers/youtube";

export const GET = (req: Request) => guard(req, "owner", async (user) => {
  const q = new URL(req.url).searchParams, jar = await cookies(), raw = jar.get("yta_oauth")?.value;
  const back = (k: "error" | "ok", m: string) => new Response(null, { status: 303, headers: { location: `${env().APP_URL}/settings?${k}=${encodeURIComponent(m)}#youtube` } });
  jar.set("yta_oauth", "", { path: "/api/youtube", maxAge: 0 });
  if (q.get("error")) return back("error", q.get("error") === "access_denied" ? "You cancelled the Google sign-in. Nothing was connected." : `Google reported: ${q.get("error")!.slice(0, 100)}`);
  try {
    const flow = raw ? (JSON.parse(raw) as { nonce: string; verifier: string; channelId: string }) : null;
    if (!flow || !q.get("state") || q.get("state") !== flow.nonce) return back("error", "The sign-in expired or was started in another window. Start again.");
    const title = await connect(flow.channelId, q.get("code") ?? "", flow.verifier);
    await record({ channelId: flow.channelId, userId: user.id, actor: user.name, action: "connected", summary: `Connected the YouTube channel "${title}"` });
    return back("ok", `Connected to ${title}`);
  } catch (e) {
    log.error("oauth callback failed", { error: errorText(e) });
    return back("error", e instanceof UserError ? e.message : "Google sign-in failed. Check the client ID, the secret and the redirect address, then try again.");
  }
});
