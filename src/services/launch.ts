import { and, asc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { UserError } from "@/lib/errors";
import { addDays } from "@/lib/format";

type Task = [title: string, detail: string, href: string, hours: number];
const PHASES: { name: string; days: number; tasks: (o: LaunchOptions) => Task[] }[] = [
  { name: "Research", days: 3, tasks: () => [
    ["Compare niches", "Research at least three and read why each one scored as it did.", "/niches", 2], ["Add five competitors", "Pick channels your audience already watches.", "/competitors", 1],
    ["Approve one niche", "Everything after this builds on it.", "/niches", 0.5], ["Describe your audience in one paragraph", "Write it from what you learned, in Settings.", "/settings", 0.5]] },
  { name: "Channel setup", days: 3, tasks: () => [
    ["Draft the channel strategy", "Concept, audience, pillars and tone. Edit until it sounds like you.", "/settings", 1], ["Set brand colours and voice", "They are used in videos and thumbnails.", "/settings", 0.5],
    ["Add the profile picture and banner", "Make them in any design tool, then upload them in YouTube Studio.", "", 1.5], ["Turn on 2-step verification for Google", "YouTube requires it for monetization.", "", 0.25], ["Connect YouTube, or decide to upload by hand", "Both work.", "/settings", 0.75]] },
  { name: "Content preparation", days: 4, tasks: (o) => [
    ["Plan the first 30 days", `${o.videos} videos and ${o.shorts} Shorts.`, "/calendar", 1], ["Write and approve the first script", "Add your own example, then run the fact check.", "/scripts", 3],
    ["Record or choose footage", o.budget === "low" ? "Screen recordings and your phone are enough to start." : "Mix your own recordings with licensed footage.", "/production", 3], ["Render the first video", "Watch it once with sound and once without.", "/production", 1], ["Make three thumbnail options", "Look at them at phone size.", "/thumbnails", 1]] },
  { name: "Publishing", days: 10, tasks: (o) => [
    ...Array.from({ length: Math.max(1, Math.round(o.videos * 0.75)) }, (_, i): Task => [`Publish video ${i + 1}`, "Write, check, approve, publish.", "/publishing", o.hoursPerVideo]),
    ...(o.shorts ? [[`Publish ${o.shorts} Shorts`, "Each with one point of its own, not cut-up repeats.", "/publishing", o.shorts] as Task] : []), ["Reply to every comment yourself", "Real replies only.", "", 1.5], ["Check early numbers", "Look for problems. It's too early to draw conclusions.", "/analytics", 0.5]] },
  { name: "Optimization", days: 5, tasks: (o) => [
    ["Read the retention curves", "Find where people leave in each video.", "/analytics", 1], ["Try a new title or thumbnail on the weakest video", "Change one thing at a time.", "/thumbnails", 1], ["Improve your script outline", "Shorten what people skip.", "/scripts", 1],
    ...(o.videos > 1 ? [["Publish the next video", "Use what you just learned.", "/publishing", o.hoursPerVideo] as Task] : [])] },
  { name: "Monetization preparation", days: 5, tasks: () => [
    ["Join two relevant affiliate programs", "Only for products you would recommend anyway.", "/affiliates", 1.5], ["List ten possible sponsors", "Start with brands your competitors mention.", "/sponsors", 1.5], ["Outline one digital product", "Solve the question viewers ask most.", "/monetization", 1.5],
    ["Check partner program progress", "Most new channels need longer than 30 days.", "/monetization", 0.25], ["Review the month and plan the next one", "Create the monthly report.", "/reports", 1]] },
];
export type LaunchOptions = { start: string; hoursPerWeek: number; hoursPerVideo: number; budget: "low" | "medium" | "high"; videos: number; shorts: number };
/** Fits output to the hours available. Fewer good videos beat a schedule nobody can keep. */
export function planLaunch(p: Omit<LaunchOptions, "videos" | "shorts">) {
  const spare = Math.max(0, p.hoursPerWeek * 4.3 - 26);
  const videos = Math.min(8, Math.max(1, Math.floor((spare * 0.8) / p.hoursPerVideo))), shorts = Math.min(8, Math.floor(spare * 0.2));
  const o: LaunchOptions = { ...p, videos, shorts };
  let day = 0, position = 0;
  const tasks = PHASES.flatMap((ph) => {
    const list = ph.tasks(o), first = day;
    day += ph.days;
    return list.map(([title, detail, href, hours], i) => ({ phase: ph.name, title, detail, href, hours, position: position++, dueOn: addDays(p.start, first + Math.min(ph.days - 1, Math.floor(((i + 1) * ph.days) / list.length))) }));
  });
  const total = tasks.reduce((n, t) => n + t.hours, 0);
  return { tasks, videos, shorts, total, tight: total > p.hoursPerWeek * 4.3 * 1.1 };
}
const t = schema.launchTasks;
export async function startLaunch(channelId: string, p: Omit<LaunchOptions, "videos" | "shorts">) {
  const plan = planLaunch(p);
  await db.transaction(async (tx) => { await tx.delete(t).where(eq(t.channelId, channelId)); await tx.insert(t).values(plan.tasks.map((x) => ({ channelId, ...x }))); });
  return plan;
}
export const launchTasks = (channelId: string) => db.select().from(t).where(eq(t.channelId, channelId)).orderBy(asc(t.position));
export async function toggleTask(channelId: string, id: string, done: boolean) {
  const r = await db.update(t).set({ doneAt: done ? new Date() : null }).where(and(eq(t.id, id), eq(t.channelId, channelId))).returning();
  if (!r.length) throw new UserError("That task no longer exists.");
}
export async function moveTask(channelId: string, id: string, dueOn: string) { await db.update(t).set({ dueOn }).where(and(eq(t.id, id), eq(t.channelId, channelId))); }
export const PHASE_NAMES = PHASES.map((p) => p.name);
