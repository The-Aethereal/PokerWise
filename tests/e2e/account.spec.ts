import { expect, test } from "@playwright/test";
import { SIZES, signInAs } from "./helpers";

test.use({ viewport: SIZES.phone });

test("a player sets a nickname and theme, and both survive a fresh browser", async ({ page, browser }) => {
  const errors: string[] = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text())); // includes blocked-by-CSP messages
  page.on("pageerror", (e) => errors.push(e.message));

  await page.goto("/");
  await page.screenshot({ path: "screenshots/phone-welcome.png", fullPage: true });
  await signInAs(page, 6);
  await page.getByRole("link", { name: "Change your nickname or theme" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "You" })).toBeVisible();

  const nickname = page.getByLabel("Nickname", { exact: true });
  await nickname.fill("a".repeat(21));
  await page.getByRole("button", { name: "Save nickname" }).click();
  await expect(page.getByText("That’s too long")).toBeVisible();
  const name = `River ${Date.now() % 1000}`;
  await nickname.fill(name);
  await nickname.press("Enter");
  await expect(page.getByText("Nickname saved")).toBeVisible();

  const saved = page.waitForResponse((r) => r.request().method() === "PATCH");
  await page.getByRole("radio", { name: "Deep ocean" }).check({ force: true });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "ocean");
  expect((await saved).ok()).toBe(true);

  const other = await (await browser.newContext()).newPage();
  await signInAs(other, 6);
  await expect(other.getByRole("heading", { level: 1 })).toContainText(name);
  await expect(other.locator("html")).toHaveAttribute("data-theme", "ocean");

  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("link", { name: "Sign in with Google" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("link", { name: "Sign in with Google" })).toBeVisible();
  expect(errors).toEqual([]);
});

test("a failed save says so and puts the theme back", async ({ page }) => {
  await signInAs(page, 6);
  await page.goto("/you");
  const before = await page.locator("html").getAttribute("data-theme");
  await page.route("**/api/me", (route) => route.abort());
  await page.locator("input[name=theme]:not(:checked)").first().check({ force: true, noWaitAfter: true }).catch(() => {});
  await expect(page.getByText("That wasn’t saved")).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-theme", before!);
});

test("without a connection there is a way to retry", async ({ page }) => {
  await page.route("**/api/me", (route) => route.abort());
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Can’t reach PokerWise" })).toBeVisible();
  await page.unroute("**/api/me");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("link", { name: "Sign in with Google" })).toBeVisible();
});

test("the live site's headers and addresses behave", async ({ page }) => {
  const home = await page.goto("/");
  expect(home!.headers()["content-security-policy"]).toContain("frame-ancestors 'none'");
  expect(await page.evaluate(async () => (await fetch("/api/nothing")).status)).toBe(404);
  // While a deploy spreads, a missing file is answered with the home page. A browser must never keep that.
  const kept = await page.evaluate(async () => (await fetch("/assets/from-another-version.js")).headers.get("cache-control"));
  expect(kept).toBe("public, max-age=0, must-revalidate");
  await signInAs(page, 6);
  await page.goto("/no-such-page");
  await expect(page.getByRole("heading", { name: "There’s nothing at this address" })).toBeVisible();
});

test("anyone can read the privacy page, even while the server is unreachable", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Privacy" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "What PokerWise knows about you" })).toBeVisible();
  await page.route("**/api/me", (route) => route.abort());
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "What PokerWise knows about you" })).toBeVisible();
  await page.unroute("**/api/me");
  await page.getByRole("link", { name: "Back to PokerWise" }).click();
  await signInAs(page, 6);
  await page.goto("/you");
  await page.getByRole("link", { name: "Privacy" }).click();
  await expect(page).toHaveURL(/\/privacy$/);
});
