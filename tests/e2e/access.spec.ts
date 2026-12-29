import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { openSemester, SIZES, signInAs } from "./helpers";

test.describe.configure({ timeout: 60_000 });

/** Rules a machine can check. Contrast has its own test, which also understands gradients. */
async function audit(page: Page, name: string) {
  await page.locator("h1").first().waitFor();
  const { violations } = await new AxeBuilder({ page }).disableRules(["color-contrast"]).analyze();
  expect(violations.map((v) => `${name}: ${v.id}, ${v.nodes.map((n) => n.target.join(" ")).join("; ")}`)).toEqual([]);
}

for (const [size, viewport] of Object.entries(SIZES)) {
  test(`pages have no accessibility faults (${size})`, async ({ page }) => {
    await page.setViewportSize(viewport);
    for (const path of ["/", "/privacy", "/fair", "/screen", "/practice"]) {
      if (path === "/practice") await openSemester(page);
      await page.goto(path);
      await audit(page, path);
    }
    await signInAs(page, size === "phone" ? 51 : 52);
    for (const path of ["/", "/new", "/new?place=together", "/new/setup", "/new/table?mode=online", "/new/record", "/ledger", "/ledger/debts", "/ledger/check", "/ledger/history", "/help", "/you"]) {
      await page.goto(path);
      await audit(page, path);
    }
    await page.goto("/new/table?mode=online");
    await page.getByRole("button", { name: "Open the table" }).click();
    await audit(page, "lobby");
    await page.getByRole("button", { name: "Game menu" }).click();
    await audit(page, "menu");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.getByRole("button", { name: "Leave the table" }).click();
  });
}

test("a whole practice hand can be played with the keyboard alone", async ({ page }) => {
  await openSemester(page);
  await page.goto("/practice");
  for (const name of ["Raise to 60", "Bet 80", "Call 100", "Bet 150"]) {
    const button = page.getByRole("button", { name });
    for (let i = 0; i < 40 && !(await button.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press("Tab");
    await expect(button).toBeFocused();
    await page.keyboard.press("Enter");
  }
  await expect(page.getByRole("heading", { name: "You win with three kings" })).toBeVisible();
});
