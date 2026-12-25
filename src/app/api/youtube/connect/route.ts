import { cookies } from "next/headers";
import { z } from "zod";
import { fail, guard } from "@/lib/api";
import { env } from "@/lib/env";
import { errorText, UserError } from "@/lib/errors";
import { authorizationUrl } from "@/providers/youtube";
import { getChannel } from "@/services/channels";

export const GET = (req: Request) => guard(req, "owner", async () => {
  const id = z.uuid().safeParse(new URL(req.url).searchParams.get("channel"));
  if (!id.success) return fail(400, "Unknown channel");
  const back = (m: string) => Response.redirect(`${env().APP_URL}/settings?error=${encodeURIComponent(m)}#youtube`, 303);
  if ((await getChannel(id.data)).isDemo) return back("The demo channel can't be connected to YouTube. Create your own channel first.");
  try {
    const { url, flow } = await authorizationUrl(id.data);
    (await cookies()).set("yta_oauth", flow, { httpOnly: true, sameSite: "lax", secure: env().APP_URL.startsWith("https"), path: "/api/youtube", maxAge: 600 });
    return new Response(null, { status: 303, headers: { location: url } });
  } catch (e) { if (e instanceof UserError) return back(errorText(e)); throw e; }
});
