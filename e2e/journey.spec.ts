import { expect, test, type Page } from "@playwright/test";
import { PASSWORD, STATE } from "./helpers";

/** One creator's path, from an empty installation to an approved and published video, without any API key. */
test.describe.configure({ mode: "serial" });
let page: Page;
const settled = (p = page) => expect(p.locator('form[aria-busy="true"]')).toHaveCount(0, { timeout: 90_000 });
const shot = (name: string) => page.screenshot({ path: `e2e/.shots/filled-${name}.png`, fullPage: true });
const itemId = () => new URL(page.url()).searchParams.get("item")!;

test.beforeAll(async ({ browser }) => { page = await browser.newPage({ storageState: STATE }); page.on("dialog", (d) => void d.accept()); });
test.afterAll(async () => { await page.close(); });

test("compares niches and approves one", async () => {
  await page.goto("/niches");
  await page.getByRole("main").getByLabel("Educational explainers").check(); await page.getByRole("main").getByLabel("Software and productivity").check();
  await page.getByRole("button", { name: "Research niches" }).click();
  await expect(page.getByRole("heading", { name: "How the score is made" })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("main").getByText("These scores come from a built-in template")).toBeVisible();
  await page.getByRole("button", { name: "Approve this niche" }).click();
  await expect(page.getByRole("button", { name: "Draft channel strategy" })).toBeVisible();
});
test("generates ideas and approves one", async () => {
  await page.goto("/ideas");
  await page.getByRole("main").getByLabel("How many").fill("3"); await page.getByRole("button", { name: "Generate", exact: true }).click();
  await page.getByRole("button", { name: "Approve this idea" }).click({ timeout: 60_000 });
  await page.getByRole("link", { name: "Open script" }).click();
  await expect(page).toHaveURL(/scripts\?item=/);
});
test("fills a calendar", async () => {
  const back = page.url();
  await page.goto("/calendar"); await page.getByRole("button", { name: /Plan 30/ }).click(); await page.getByRole("button", { name: "Fill the calendar" }).click();
  await settled(); await page.keyboard.press("Escape");
  await expect(page.locator('button:has-text("Video: ")').first()).toBeVisible();
  await page.goto(back);
});
test("needs a real, checked script before approval", async () => {
  await page.getByRole("button", { name: "Generate", exact: true }).click();
  const narration = page.getByRole("textbox", { name: "Narration" });
  await expect(narration.first()).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("button", { name: "Approve script" })).toBeDisabled();
  while ((await narration.count()) > 3) await page.getByRole("button", { name: "Delete scene" }).last().click();
  const lines = ["Let us sort one messy folder together, right now.", "Pick the files you opened this week and move them to one place.", "Leave the rest alone until you need it."];
  for (let i = 0; i < 3; i++) { await narration.nth(i).fill(lines[i]); await page.getByRole("main").getByLabel(`Heading of scene ${i + 1}`).fill(["Start", "Sort", "Finish"][i]); await page.getByRole("textbox", { name: /^On-screen text/ }).nth(i).fill(["One messy folder", "Files from this week", "Leave the rest"][i]); }
  for (const l of ["Opening hook", "What only you can say"]) await page.getByRole("textbox", { name: l }).fill("I timed this on my own laptop, and it took nine minutes.");
  await page.getByRole("button", { name: "Save script" }).click();
  await page.getByRole("button", { name: "Check the facts" }).click();
  await expect(page.getByRole("main").getByText("Not done for this version")).toHaveCount(0, { timeout: 60_000 }); await settled();
  while (await page.getByRole("button", { name: "I checked this" }).count()) { const n = await page.getByRole("button", { name: "I checked this" }).count(); await page.getByRole("button", { name: "I checked this" }).first().click(); await expect(page.getByRole("button", { name: "I checked this" })).toHaveCount(n - 1); }
  await shot("script");
  await page.getByRole("button", { name: "Approve script" }).click();
  await page.getByRole("link", { name: "Make the video" }).click();
});
test("directs the storyboard, edits the timeline and sets the look in the studio", async () => {
  const id = itemId(), main = page.getByRole("main"), go = (v: string) => page.goto(`/studio?item=${id}&view=${v}`), said = (t: string | RegExp) => expect(page.getByText(t).first()).toBeVisible({ timeout: 60_000 });
  await go("board"); await expect(main.getByRole("button", { name: "Approve storyboard" })).toBeDisabled();
  await main.getByRole("button", { name: "Direct all scenes" }).click();
  await expect(main.getByRole("button", { name: "Direct all again" })).toBeVisible({ timeout: 60_000 }); await settled();
  await main.getByLabel("What we see").fill("Hands sort loose papers into one folder on a desk"); await main.getByRole("combobox", { name: "Shot", exact: true }).selectOption("aerial"); await main.getByRole("button", { name: "Save direction" }).click();
  await expect(main.locator('a[aria-current="true"]')).toContainText("aerial");
  await main.getByRole("button", { name: "Approve storyboard" }).click(); await expect(main.getByText("You approved this version")).toBeVisible();
  await shot("studio-board");

  // The free, built-in generator makes a real clip and puts it in the scene.
  await page.goto(`/studio?item=${id}&view=board&scene=2`);
  await main.getByRole("combobox", { name: "Made by" }).selectOption("local:backdrop");
  await main.getByRole("button", { name: "Make clip" }).click(); await expect(main.locator('a[aria-current="true"]')).toContainText("Has footage", { timeout: 60_000 });
  await go("timeline"); const save = main.getByRole("button", { name: "Save timeline" }); await expect(save).toBeDisabled();
  await main.getByLabel("How it enters").selectOption("dip"); await main.getByRole("button", { name: "Add graphic" }).click(); await main.getByLabel("Graphic 1 text").fill("One folder"); await shot("studio-timeline");
  await save.click(); await said("Everything is saved"); await page.reload(); await expect(main.getByLabel("Graphic 1 text")).toHaveValue("One folder"); await expect(main.getByLabel("How it enters")).toHaveValue("dip");

  await go("sound"); await main.getByRole("listitem").filter({ hasText: "Documentary" }).getByRole("button", { name: "Apply" }).click(); await expect(main.getByText("In use")).toBeVisible({ timeout: 60_000 });
  await main.getByRole("combobox", { name: "Frames a second" }).selectOption("30"); await main.getByRole("button", { name: "Save look and sound" }).click(); await settled(); await page.reload(); await expect(main.getByRole("combobox", { name: "Frames a second" })).toHaveValue("30");
  await shot("studio-sound");
  await page.goto(`/production?item=${id}`);
});
test("uploads a visual with stated rights and renders the video", async () => {
  test.setTimeout(300_000); // A real 1080p render, which a small CI machine needs minutes for.
  await page.getByRole("button", { name: "Upload" }).first().click();
  const d = page.locator("dialog[open]");
  await d.locator('input[type="file"]').setInputFiles({ name: "folder.png", mimeType: "image/png", buffer: await page.screenshot() });
  await d.getByLabel("Your rights to this file").selectOption("own"); await d.getByRole("button", { name: "Upload" }).click();
  await expect(d.getByText("Uploaded folder.png")).toBeVisible(); await page.keyboard.press("Escape");
  await expect(page.getByRole("combobox", { name: "Visual" })).toHaveValue(/.{36}/);
  await page.getByRole("button", { name: "Render video" }).click();
  const video = page.locator('video[src*="/render/"]');
  await expect(video).toBeVisible({ timeout: 240_000 });
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.duration)).toBeGreaterThan(5);
  await expect.poll(async () => (await page.request.get((await video.getAttribute("src"))!, { headers: { range: "bytes=0-99" } })).status()).toBe(206);
  await shot("production");
});
test("measures the finished file", async () => {
  const id = itemId(), main = page.getByRole("main"); await page.goto(`/studio?item=${id}&view=quality`);
  await expect(main.getByRole("heading", { name: "Measured" })).toBeVisible(); await expect(main.getByText("Only a person can judge")).toBeVisible(); await shot("studio-quality");
  await page.goto(`/studio?item=${id}`); await expect(main.locator('video[src*="/render/"]')).toBeVisible(); await shot("studio-overview");
  for (const v of ["shorts", "story", "costs"]) { await page.goto(`/studio?item=${id}&view=${v}`); if (v === "shorts" && (await main.getByRole("button", { name: "Find parts" }).count())) { await main.getByRole("button", { name: "Find parts" }).click(); await settled(); } if (v === "story") { await main.getByRole("button", { name: "Write openings" }).click(); await expect(main.getByRole("button", { name: "Write new openings" })).toBeVisible({ timeout: 60_000 }); } await shot(`studio-${v}`); }
  await page.goto(`/production?item=${id}`);
});
test("makes a thumbnail and the details", async () => {
  const id = itemId();
  await page.goto(`/thumbnails?item=${id}`);
  await page.getByRole("textbox", { name: "Headline" }).fill("Nine minute tidy"); await page.getByRole("button", { name: "Make thumbnail" }).click();
  await page.getByRole("button", { name: "Choose this one" }).first().click();
  await expect(page.getByRole("heading", { name: "How it looks to viewers" })).toBeVisible();
  await shot("thumbnail");
  await page.goto(`/seo?item=${id}`);
  await page.getByRole("button", { name: "Write title and description" }).click();
  await page.getByRole("main").getByLabel("Title", { exact: false }).first().waitFor({ timeout: 60_000 });
  await page.getByRole("main").locator('input[name="title"]').fill("Sort a messy folder in nine minutes");
  await page.locator('textarea[name="description"]').fill("Follow along and sort one messy folder. I show the order I use, what I skip, and how long each part took on my own laptop. No extra software is needed.");
  await page.locator('textarea[name="pinnedComment"]').fill("Which folder will you sort first?"); await page.locator('textarea[name="endScreen"]').fill("Another short tidy-up");
  await page.getByRole("button", { name: "Save details" }).click();
  await expect(page.getByRole("main").getByText("Saved", { exact: true })).toBeVisible();
});
test("publishes only after an explicit approval of this version", async () => {
  const id = itemId(); await page.goto(`/publishing?item=${id}`);
  const channel = await page.locator('input[name="$channel"]').first().inputValue();
  expect((await page.request.get(`/api/export/${id}?channel=${channel}`)).status()).toBe(400);
  await expect(page.getByRole("button", { name: "Approve for publishing" })).toBeDisabled();
  await page.getByRole("button", { name: "Run the check" }).click();
  await expect(page.getByRole("button", { name: "Approve for publishing" })).toBeEnabled({ timeout: 60_000 });
  await page.getByRole("button", { name: "Approve for publishing" }).click();
  await expect(page.getByRole("main").getByText("Confirm that you have read the points")).toBeVisible();
  await page.getByRole("main").getByLabel(/I have read every point/).check(); await page.getByRole("button", { name: "Approve for publishing" }).click();
  await expect(page.getByRole("heading", { name: "Approved" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Upload to YouTube" })).toBeDisabled();
  await page.getByRole("button", { name: "Practice run" }).click();
  await expect(page.getByRole("main").getByText("Nothing was sent to YouTube, and")).toBeVisible();
  await shot("publishing");
  const zip = await page.request.get(`/api/export/${id}?channel=${channel}`);
  expect(zip.status()).toBe(200); expect((await zip.body()).subarray(0, 2).toString()).toBe("PK");

  // Any later change voids the approval.
  await page.goto(`/seo?item=${id}`); await page.getByRole("main").locator('input[name="title"]').fill("Sort one messy folder in nine minutes"); await page.getByRole("button", { name: "Save details" }).click(); await expect(page.getByRole("main").getByText("Saved", { exact: true })).toBeVisible();
  expect((await page.request.get(`/api/export/${id}?channel=${channel}`)).status()).toBe(400);
  await page.goto(`/publishing?item=${id}`); await page.getByRole("button", { name: "Run the check" }).click(); await expect(page.getByRole("button", { name: "Approve for publishing" })).toBeEnabled({ timeout: 60_000 });
  await page.getByRole("main").getByLabel(/I have read every point/).check(); await page.getByRole("button", { name: "Approve for publishing" }).click();
  await page.getByRole("main").getByLabel("Then paste the YouTube link").fill("https://example.com/video"); await page.getByRole("button", { name: "Mark as published" }).click();
  await expect(page.getByRole("main").getByText("Paste the video's YouTube link")).toBeVisible();
  await page.getByRole("main").getByLabel("Then paste the YouTube link").fill("https://youtu.be/abcdefghijk"); await page.getByRole("button", { name: "Mark as published" }).click();
  await expect(page.getByRole("main").getByText("Uploaded by hand")).toBeVisible();
  await page.goto("/automation?log=published"); await expect(page.getByRole("main").getByText("as published by hand").first()).toBeVisible();
});
test("keeps editors away from publishing, and visitors away from data", async ({ browser }) => {
  await page.goto("/settings"); await page.getByRole("button", { name: "Add person" }).click();
  const d = page.locator("dialog[open]");
  await d.getByLabel("Name").fill("Test Editor"); await d.getByLabel("Email").fill("editor@example.com"); await d.getByLabel("First password").fill(PASSWORD); await d.getByRole("button", { name: "Add", exact: true }).click();
  await expect(d.getByText("can sign in now")).toBeVisible();
  const ctx = await browser.newContext(), p = await ctx.newPage();
  for (const [url, code] of [["/api/jobs", 401], ["/api/health", 200], ["/go/nothing", 404], ["/l/nothing", 404]] as const) expect((await p.request.get(url)).status(), url).toBe(code);
  await p.goto("/login"); await p.getByLabel("Email").fill("editor@example.com"); await p.getByLabel("Password").fill("not the password"); await p.getByRole("button", { name: "Sign in" }).click();
  await expect(p.getByText("don't match")).toBeVisible();
  await p.getByLabel("Email").fill("editor@example.com"); await p.getByLabel("Password").fill(PASSWORD); await p.getByRole("button", { name: "Sign in" }).click();
  await expect(p.getByRole("heading", { name: "Overview" })).toBeVisible();
  await p.goto("/settings"); await expect(p.getByRole("button", { name: /Add key|Add person/ })).toHaveCount(0); await expect(p.getByText("owner@example.com")).toHaveCount(0);
  expect((await p.request.get("/api/youtube/connect?channel=x")).status()).toBe(403);
  expect((await p.request.post("/api/upload", { headers: { origin: "https://evil.example" }, data: "x" })).status()).toBe(403);
  await ctx.close();
});
