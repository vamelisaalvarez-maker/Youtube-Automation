import { currentUser, hasRole, type Role } from "./auth";
import { env } from "./env";
import { UserError, errorText } from "./errors";
import { log } from "./log";

export const fail = (status: number, message: string) => Response.json({ error: message }, { status });
/** Route handlers get no automatic protection, so each one goes through here. Writes must come from this site. */
export async function guard(req: Request, role: Role, fn: (user: NonNullable<Awaited<ReturnType<typeof currentUser>>>) => Promise<Response>) {
  const user = await currentUser();
  if (!user) return fail(401, "Sign in first.");
  if (!hasRole(user, role)) return fail(403, `This needs the ${role} role.`);
  if (req.method !== "GET" && req.headers.get("origin") !== new URL(env().APP_URL).origin) return fail(403, "This request came from another address than APP_URL.");
  try { return await fn(user); } catch (e) {
    if (e instanceof UserError) return fail(400, e.message);
    log.error("request failed", { url: new URL(req.url).pathname, error: errorText(e) });
    return fail(500, "Something went wrong on the server.");
  }
}
