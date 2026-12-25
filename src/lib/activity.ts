import { db, schema } from "@/db";

type Entry = Omit<typeof schema.activity.$inferInsert, "id" | "createdAt">;
export const record = (e: Entry) => db.insert(schema.activity).values(e).then(() => undefined);
export const notify = (channelId: string | null, title: string, href = "/") =>
  db.insert(schema.notifications).values({ channelId, title, href }).then(() => undefined);
