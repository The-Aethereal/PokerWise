import { expect, test } from "@playwright/test";
import { look, openSemester, SIZES } from "./helpers";

test.use({ viewport: SIZES.phone });
test.describe.configure({ timeout: 90_000 });

test("a complete beginner gets from the first sign-in to a finished hand", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await look(page, "welcome");
  await page.goto("/auth/test-login?player=41"); // never been here, so nothing is skipped
  for (const title of ["Poker night, sorted", "Your chips count all semester", "Rebuy whenever you like", "Everything is open"]) {
    await expect(page.getByRole("heading", { name: title })).toBeVisible();
    if (title === "Rebuy whenever you like") await look(page, "intro");
    await page.getByRole("button", { name: "Next" }).click();
  }
  await page.getByRole("link", { name: "Try a practice hand" }).click();

  await expect(page.getByRole("heading", { name: "You have two kings" })).toBeVisible();
  await look(page, "practice");
  await page.getByRole("button", { name: "blinds" }).click(); // a poker word explains itself
  await expect(page.getByText("Two bets made before the cards")).toBeVisible();
  await page.getByRole("button", { name: "Close" }).click();
  await page.getByRole("button", { name: "Fold" }).click(); // a wrong try is explained, not punished
  await expect(page.getByText("Folding gives up the hand")).toBeVisible();
  await page.getByRole("button", { name: "Raise to 60" }).click();
  await page.getByRole("button", { name: "Bet 80" }).click();
  await page.getByRole("button", { name: "Call 100" }).click();
  await page.getByRole("button", { name: "Bet 150" }).click();
  await expect(page.getByRole("heading", { name: "You win with three kings" })).toBeVisible();
  await expect(page.getByText("400 chips up")).toBeVisible();
  await look(page, "practice-done");

  await page.getByRole("button", { name: "Help" }).click();
  await expect(page.getByText("Royal flush")).toBeVisible();
  await look(page, "help-rankings");
  await page.getByRole("button", { name: "Rules", exact: true }).click();
  await expect(page.getByText("No burn cards")).toBeVisible();
  await look(page, "help-rules");
  await page.getByRole("button", { name: "Poker words" }).click();
  await expect(page.getByText("Giving up this hand.")).toBeVisible();
  await page.getByRole("button", { name: "Close" }).click();
  await page.getByRole("link", { name: "Start a game" }).click();
  await expect(page.getByRole("heading", { name: "Are you all in the same place?" })).toBeVisible();
  await page.goto("/"); // the welcome cards do not come back
  await expect(page.getByRole("heading", { name: /^Hello/ })).toBeVisible();
  expect(errors).toEqual([]);
});

test("the fairness page is open to everyone, and choices about playing are kept", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "How we keep it fair" }).click();
  await expect(page.getByRole("heading", { name: "What we can’t promise" })).toBeVisible();
  await look(page, "fair-page");
  await openSemester(page);
  await page.goto("/you");
  await page.getByRole("switch", { name: /Hints/ }).click({ force: true });
  const saved = page.waitForResponse((r) => r.request().method() === "PATCH");
  await page.getByRole("switch", { name: /Share my playing style/ }).click({ force: true });
  expect((await saved).ok()).toBe(true);
  await page.reload();
  await expect(page.getByRole("switch", { name: /Hints/ })).not.toBeChecked();
  await expect(page.getByRole("switch", { name: /Share my playing style/ })).toBeChecked();
  await look(page, "you");
});
