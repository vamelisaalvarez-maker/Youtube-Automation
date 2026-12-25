import { asc } from "drizzle-orm";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import type { z } from "zod";
import { db, schema } from "@/db";
import { getChannel, type Channel } from "@/services/channels";
import { action } from "./action";
import { requireUser, type Role, type User } from "./auth";
import { UserError } from "./errors";

export const CHANNEL_COOKIE = "yta_channel";
export const listChannels = cache(() => db.select().from(schema.channels).orderBy(asc(schema.channels.createdAt)));
/** Every page starts here: a signed-in user and the channel they are working on. */
export const pageContext = cache(async () => {
  const user = await requireUser();
  const [channels, jar] = await Promise.all([listChannels(), cookies()]);
  if (!channels.length) redirect("/setup");
  const channel = channels.find((c) => c.id === jar.get(CHANNEL_COOKIE)?.value) ?? channels[0];
  return { user, channel, channels };
});
/** The form carries the channel it was drawn for, so switching channels in another tab can't redirect a change. */
export function channelAction<S extends z.ZodType>(role: Role, input: S, fn: (v: z.infer<S>, c: { user: User; channel: Channel }) => Promise<string | { message: string; jobId?: string }>) {
  return action(role, input, async (v, user, fd) => {
    const id = String(fd.get("$channel") ?? "");
    if (!/^[0-9a-f-]{36}$/.test(id)) throw new UserError("Choose a channel first, then try again.");
    return fn(v, { user, channel: await getChannel(id) });
  });
}
