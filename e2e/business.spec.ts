import { expect, test } from "@playwright/test";
import { STATE } from "./helpers";

test.use({ storageState: STATE });
test.describe.configure({ mode: "parallel" });

test("records money, an affiliate link and a sponsor", async ({ page }) => {
  await page.goto("/monetization");
  await page.getByRole("main").getByLabel("Amount").fill("1250.50"); await page.getByRole("main").getByLabel("Currency").selectOption("PHP"); await page.getByRole("main").getByLabel("USD for 1 PHP").fill("0.0175"); await page.getByRole("button", { name: "Record", exact: true }).click();
  await expect(page.getByRole("cell", { name: "$21.88" })).toBeVisible();
  await page.goto("/affiliates"); await page.getByRole("button", { name: "Add link" }).click();
  const d = page.locator("dialog[open]"); await d.getByRole("textbox", { name: "Program", exact: true }).fill("Example"); await d.getByRole("textbox", { name: "Product", exact: true }).fill("Label maker"); await d.getByLabel("Your affiliate link").fill("https://example.com/buy?tag=me"); await d.getByRole("button", { name: "Save link" }).click();
  await expect(d.getByText("Saved")).toBeVisible(); await page.keyboard.press("Escape");
  const link = await page.getByRole("main").getByText(/localhost:3100\/go\//).innerText(), r = await page.request.get(link, { maxRedirects: 0, headers: { "user-agent": "Mozilla/5.0" } });
  expect(r.status()).toBe(302); expect(r.headers().location).toBe("https://example.com/buy?tag=me");
  await page.reload(); await expect(page.getByRole("main").getByText("clicks, 30 days").locator("..")).toContainText("1");
  await page.goto("/sponsors"); await page.getByRole("button", { name: "Add sponsor" }).click(); await page.locator("dialog[open]").getByLabel("Brand").fill("Example Pens"); await page.locator("dialog[open]").getByRole("button", { name: "Add", exact: true }).click(); await page.keyboard.press("Escape");
  await page.getByRole("main").getByLabel("Stage").selectOption("contacted"); await page.getByRole("button", { name: "Save sponsor" }).click(); await expect(page.getByRole("region", { name: "Contacted" }).getByText("Example Pens")).toBeVisible();
});
test("takes a message through a public offer page", async ({ page, browser }) => {
  await page.goto("/monetization?view=offers"); await page.getByRole("button", { name: "Add offer" }).click();
  const d = page.locator("dialog[open]"); await d.getByLabel("Name").fill("Folder checklist"); await d.getByLabel("Status").selectOption("live"); await d.getByRole("button", { name: "Save" }).click(); await expect(d.getByText("Saved")).toBeVisible(); await page.keyboard.press("Escape");
  const href = (await page.getByRole("link", { name: "View page" }).getAttribute("href"))!, p = await (await browser.newContext()).newPage();
  await p.goto(href); await p.getByLabel("Name").fill("Visitor"); await p.getByLabel("Email").fill("visitor@example.com"); await p.getByRole("button", { name: "Send" }).click(); await expect(p.getByText("Tick the box")).toBeVisible();
  await p.getByLabel(/may use these details/).check(); await p.getByRole("button", { name: "Send" }).click(); await expect(p.getByText("Your message was sent")).toBeVisible(); await p.context().close();
  await page.reload(); await expect(page.getByRole("main").getByText("visitor@example.com").first()).toBeVisible();
});
test("plans the launch and runs a schedule", async ({ page }) => {
  await page.goto("/launch"); await page.getByRole("button", { name: "Make the plan" }).click(); await page.getByRole("button", { name: "Done", exact: true }).first().click(); await expect(page.getByRole("main").getByText(/^1 of \d+ done$/)).toBeVisible();
  await page.goto("/automation"); await expect(page.getByRole("main").getByText("worker isn't running")).toHaveCount(0);
  const row = page.locator("li", { has: page.getByRole("heading", { name: "Production reminders" }) }); await row.getByLabel("Time zone").selectOption("Asia/Manila"); await row.getByLabel("On", { exact: true }).check(); await row.getByRole("button", { name: "Save" }).click(); await expect(row.getByText(/^Next/)).toBeVisible();
});
test("saves the app's assumptions", async ({ page }) => {
  await page.goto("/settings"); await expect(page.getByRole("main").getByText("AI writing this month:")).toBeVisible();
  await page.getByRole("main").getByText("App settings and assumptions").click();
  await page.getByRole("main").getByLabel("AI price, output").fill("21.5"); await page.getByRole("button", { name: "Save app settings" }).click();
  await expect(page.getByRole("main").getByText("Saved", { exact: true })).toBeVisible();
  await page.reload(); await page.getByRole("main").getByText("App settings and assumptions").click(); await expect(page.getByRole("main").getByLabel("AI price, output")).toHaveValue("21.5");
});

test("the partner program follows the channel's status", async ({ page }) => {
  const status = async (label: string) => {
    await page.goto("/settings"); await page.getByRole("main").getByLabel("YouTube Partner Program").selectOption({ label });
    await page.getByRole("button", { name: "Save channel" }).click(); await expect(page.getByRole("main").getByText("Saved", { exact: true })).toBeVisible();
    await page.goto("/monetization?view=ypp");
  };
  await status("In the full program, with ads");
  await expect(page.getByRole("main").getByText("You're in", { exact: true })).toHaveCount(2);
  await status("Not in it yet");
  await expect(page.getByRole("main").getByText("You're in", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("main").getByText("and one of these two")).toHaveCount(2);
});
