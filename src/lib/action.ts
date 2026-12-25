import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { currentUser, hasRole, type Role, type User } from "./auth";
import { UserError, errorText } from "./errors";
import { log } from "./log";

export type ActionState = { ok: boolean; message: string; jobId?: string } | null;

/** FormData -> object. Repeated names become arrays; names ending in [] are always arrays. */
export function formObject(fd: FormData) {
  const out: Record<string, unknown> = {};
  for (const key of new Set(fd.keys())) {
    if (key.startsWith("$")) continue;
    const all = fd.getAll(key);
    if (key.endsWith("[]")) out[key.slice(0, -2)] = all;
    else out[key] = all.length > 1 ? all : all[0];
  }
  return out;
}

/** Every mutation goes through here: authenticate, authorize, validate, run, report. */
export function action<S extends z.ZodType>(
  role: Role, schema: S, fn: (input: z.infer<S>, user: User, fd: FormData) => Promise<string | { message: string; jobId?: string }>,
) {
  return async (_prev: ActionState, fd: FormData): Promise<ActionState> => {
    const user = await currentUser();
    if (!user) return { ok: false, message: "Your session has ended. Sign in again." };
    if (!hasRole(user, role)) return { ok: false, message: `This needs the ${role} role. You are signed in as ${user.role}.` };
    const parsed = schema.safeParse(formObject(fd));
    if (!parsed.success) {
      const i = parsed.error.issues[0];
      return { ok: false, message: `${i.path.join(".") || "Form"}: ${i.message}` };
    }
    try {
      const r = await fn(parsed.data, user, fd);
      revalidatePath("/", "layout");
      return { ok: true, ...(typeof r === "string" ? { message: r } : r) };
    } catch (e) {
      unstable_rethrow(e);
      if (e instanceof UserError) return { ok: false, message: e.message };
      log.error("action failed", { error: errorText(e), stack: e instanceof Error ? e.stack : undefined });
      return { ok: false, message: "Something went wrong on the server. The details are in the server log." };
    }
  };
}
export const zId = z.uuid();
export const zBool = z.preprocess((v) => v === "on" || v === "true" || v === true, z.boolean());
export const zLines = z.string().default("").transform((s) => s.split(/\r?\n/).map((x) => x.trim()).filter(Boolean));
export const zCommas = z.string().default("").transform((s) => s.split(/[,\n]/).map((x) => x.trim()).filter(Boolean));
export const zOptional = <T extends z.ZodType>(s: T) => z.preprocess((v) => (v === "" || v == null ? undefined : v), s.optional());
