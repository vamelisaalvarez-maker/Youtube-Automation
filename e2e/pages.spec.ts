import AxeBuilder from "@axe-core/playwright";
import { devices, expect, test } from "@playwright/test";
import { STATE } from "./helpers";

const PAGES = ["/", "/launch", "/niches", "/competitors", "/ideas", "/calendar", "/scripts", "/studio", "/studio?view=story", "/studio?view=board", "/studio?view=timeline", "/studio?view=sound", "/studio?view=quality", "/studio?view=shorts", "/studio?view=costs", "/studio?view=references", "/production", "/thumbnails", "/seo", "/publishing", "/analytics", "/monetization", "/monetization?view=ypp", "/monetization?view=offers", "/affiliates", "/sponsors", "/automation", "/reports", "/settings"];
const SIZES = { desktop: { viewport: { width: 1440, height: 900 } }, tablet: { viewport: { width: 820, height: 1180 } }, mobile: { viewport: { width: 390, height: 844 }, userAgent: devices["iPhone 14"].userAgent, hasTouch: true } };

/** Every page, with demo data, at three sizes: loads, fits, has no script errors, and passes the automated accessibility rules. */
for (const [size, use] of Object.entries(SIZES)) test.describe(size, () => {
  test.use({ ...use, storageState: STATE });
  for (const url of PAGES) test(url, async ({ page }) => {
    const errors: string[] = [];
    page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); }); page.on("pageerror", (e) => errors.push(e.message));
    await page.goto("/");
    await page.getByRole("button", { name: /Night Desk|Demo: Simple/ }).first().click();
    await page.getByRole("button", { name: /Demo: Simple/ }).last().click();
    await expect(page.getByText("This is the demo channel.")).toBeVisible();
    await page.goto(url); await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    if (url.startsWith("/studio")) await expect(page.getByRole("main").getByText("Write the script first")).toHaveCount(0);
    await page.waitForLoadState("networkidle");
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), "sideways overflow").toBeLessThanOrEqual(0);
    await page.screenshot({ path: `e2e/.shots/${size}${url.replace(/\W+/g, "-") || "-"}.png`, fullPage: true });
    const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
    expect(violations.map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target + " " + (n.any[0]?.message ?? "")).join(" | ")}`)).toEqual([]);
    expect(errors).toEqual([]);
  });
});
