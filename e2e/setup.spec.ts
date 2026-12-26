import { expect, test } from "@playwright/test";
import { PASSWORD, STATE } from "./helpers";

test("protects a new installation and creates the owner", async ({ page }) => {
  for (const url of ["/", "/settings", "/publishing"]) { await page.goto(url); await expect(page).toHaveURL(/\/(setup|login)$/); }
  await page.goto("/login"); await expect(page).toHaveURL(/setup/);
  const fill = async (code: string) => { for (const [l, v] of [["Setup code", code], ["Your name", "Test Owner"], ["Email", "owner@example.com"], ["Password", PASSWORD], ["Channel name", "Night Desk"]]) await page.getByLabel(l).first().fill(v); await page.getByRole("button", { name: /Create account/ }).click(); };
  await fill("wrong");
  await expect(page.locator("form").getByRole("alert")).toContainText("setup code is wrong");
  await fill("e2e-setup-code");
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
  await expect(page.getByRole("main").getByText("AI writing isn't connected")).toBeVisible();
  await page.context().storageState({ path: STATE });
});
