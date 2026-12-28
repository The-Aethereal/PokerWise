import { expect, test, type Page } from "@playwright/test";
import { THEMES } from "../../src/shared/config";
import { problems, SIZES, signInAs } from "./helpers";

// Whole games take many taps, so they get longer than the usual limit.
test.describe.configure({ timeout: 60_000 });

/** Signs each player in once, so they can be picked. The first one ends up holding the phone. */
async function gather(page: Page, players: number[]) {
  for (const n of [...players].reverse()) await signInAs(page, n);
}

/** Taps a button that sends an action, and waits for the server's answer. */
async function tap(page: Page, name: string | RegExp, exact = true) {
  const answer = page.waitForResponse((r) => r.url().endsWith("/commands"));
  await page.getByRole("button", { name, exact }).click();
  expect((await answer).ok(), String(name)).toBe(true);
  await expect(page.locator(".panel[aria-busy=true]")).toHaveCount(0); // the new state is on screen
}

const stack = (page: Page, name: string) => page.locator(".plate", { hasText: name }).locator(".plate-stack");
const turn = (page: Page) => page.locator(".turn-line .names-real");

async function seatPlayers(page: Page, names: string[]) {
  await expect(page.getByRole("heading", { name: "Who’s playing?" })).toBeVisible();
  for (const name of names) await page.getByRole("button", { name: new RegExp(`^${name}.*Add$`) }).click();
}

test("six players, one phone: rebuys, a three-way all-in and a chopped side pot", async ({ page }) => {
  await page.setViewportSize(SIZES.phone);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await gather(page, [7, 8, 9, 10, 11, 12]);

  await page.goto("/");
  await page.getByRole("link", { name: "Start a game" }).click();
  await page.getByRole("link", { name: /Yes, together/ }).click();
  await page.getByRole("button", { name: "Playing cards" }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("link", { name: /One phone runs everything/ }).click();
  await seatPlayers(page, ["Test Hema", "Test Jaya", "Test Imran", "Test Kabir", "Test Leela"]);
  await page.getByRole("button", { name: "Move Test Imran up" }).click();
  await expect(page.locator(".order .names-real")).toHaveText(["Test Gaurav", "Test Hema", "Test Imran", "Test Jaya", "Test Kabir", "Test Leela"]);
  await page.getByRole("button", { name: "Start with 6 players" }).click();

  // Hand 1: Jaya raises, Kabir calls, Jaya wins 430.
  await tap(page, "Start hand 1");
  await expect(page.getByText("Deal 2 cards to each player")).toBeVisible();
  await expect(turn(page)).toHaveText("Test Jaya");
  await page.getByRole("button", { name: "Raise", exact: true }).click();
  await page.getByLabel("Total bet").fill("30");
  await expect(page.getByRole("button", { name: "Raise to 30" })).toHaveAttribute("aria-disabled", "true");
  await page.getByLabel("Total bet").fill("200");
  await tap(page, "Raise to 200");
  await tap(page, "Call 200");
  for (let i = 0; i < 4; i++) await tap(page, "Fold");
  await expect(page.getByText("Deal 3 cards face up")).toBeVisible();
  for (let i = 0; i < 6; i++) await tap(page, "Check");
  await page.getByRole("button", { name: "Test Jaya" }).click();
  await tap(page, "Give 430 to Test Jaya");
  await expect(stack(page, "Jaya")).toHaveText("730");

  // Kabir has 300 left and rebuys without reaching zero.
  await page.getByRole("button", { name: "Players and rebuys" }).click();
  await page.getByRole("button", { name: "Rebuy for Test Kabir" }).click();
  await page.getByLabel("Chips to add").fill("100");
  await tap(page, "Add 100 chips");
  await expect(stack(page, "Kabir")).toHaveText("400");

  // Hand 2: Kabir, Leela and Gaurav are all-in for 400, 500 and 500.
  await tap(page, "Start hand 2");
  await expect(turn(page)).toHaveText("Test Kabir");
  await page.getByRole("button", { name: "Raise", exact: true }).click();
  await page.getByRole("button", { name: "All-in", exact: true }).click();
  await page.getByRole("button", { name: "All-in 400" }).click();
  await tap(page, "Yes, all-in 400");
  await page.getByRole("button", { name: "Raise", exact: true }).click();
  await page.getByRole("button", { name: "All-in", exact: true }).click();
  await page.getByRole("button", { name: "All-in 500" }).click();
  await tap(page, "Yes, all-in 500");
  await page.getByRole("button", { name: "Call 500" }).click();
  await tap(page, "Yes, all-in 500");
  for (let i = 0; i < 3; i++) await tap(page, "Fold");
  await expect(page.getByText("Cards still to deal in the middle: 5.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Main pot: who wins 1,230?" })).toBeVisible();
  await page.getByRole("button", { name: "Test Kabir" }).click();
  await tap(page, "Give 1,230 to Test Kabir");

  // The phone is refreshed in the middle of the showdown. Nothing is lost.
  await page.reload();
  await expect(page.getByRole("heading", { name: "Side pot 1: who wins 200?" })).toBeVisible();
  await expect(page.locator(".winner")).toHaveText(["Test Gaurav", "Test Leela"]);
  await page.getByRole("button", { name: "Test Leela" }).click();
  await tap(page, "Give 200 to Test Leela");
  await expect(stack(page, "Leela")).toHaveText("200");
  await tap(page, "Undo"); // it was a tie
  await page.getByRole("button", { name: "Chop pot" }).click();
  await page.getByRole("button", { name: "Test Leela" }).click();
  await page.getByRole("button", { name: "Test Gaurav" }).click();
  await tap(page, "Split 200 between 2 players");
  await expect(stack(page, "Gaurav")).toHaveText("100");
  await expect(stack(page, "Leela")).toHaveText("100");
  await expect(stack(page, "Kabir")).toHaveText("1,230");

  // Hand 3: the answer to one tap is lost. Trying again must not act twice.
  await tap(page, "Start hand 3");
  await page.route("**/commands", async (route) => {
    await route.fetch();
    await route.abort();
  }, { times: 1 });
  await page.getByRole("button", { name: "Fold", exact: true }).click();
  await expect(page.getByText("No answer from PokerWise")).toBeVisible();
  await tap(page, "Try again");
  await expect(page.locator(".plate.faded")).toHaveCount(1);
  while (await page.getByRole("button", { name: "Fold", exact: true }).isVisible()) await tap(page, "Fold");

  await page.getByRole("button", { name: "Game menu" }).click();
  await page.getByRole("button", { name: "Game log" }).click();
  await expect(page.getByText("Undone: Test Leela wins 200 (Side pot 1)")).toBeVisible();
  await page.getByRole("button", { name: "Close" }).click();
  await page.getByRole("button", { name: "Game menu" }).click();
  await page.getByRole("button", { name: "End the game" }).click();
  await tap(page, "End the game for everyone");
  await expect(page.getByRole("heading", { name: "Final result" })).toBeVisible();
  const net = await page.locator(".net tbody td:last-child").allTextContents();
  expect(net).toHaveLength(6);
  expect(net.reduce((sum, n) => sum + Number(n.replace(",", "")), 0)).toBe(0);
  await page.goto("/");
  await expect(page.getByRole("link", { name: "Start a game" })).toBeVisible();
  expect(errors).toEqual([]);
});

let shot = 0;
/** Checks and photographs the screen at both sizes in every theme. */
async function look(page: Page, name: string) {
  shot++;
  await page.locator("h1").first().waitFor();
  await page.evaluate(() => document.fonts.ready);
  for (const [size, viewport] of Object.entries(SIZES)) {
    await page.setViewportSize(viewport);
    for (const theme of THEMES) {
      await page.evaluate((t) => (document.documentElement.dataset.theme = t), theme);
      await page.evaluate(() => Promise.allSettled(document.getAnimations().map((a) => a.finished)));
      expect(await problems(page), `${name}, ${theme}, ${size}`).toEqual([]);
      if (theme === "velvet" || theme === THEMES[shot % THEMES.length]) await page.screenshot({ path: `screenshots/${size}-${theme}-${name}.png`, fullPage: true });
    }
  }
  await page.setViewportSize(SIZES.phone);
}

test("the questions and setup are readable at both sizes in every theme", async ({ page }) => {
  await page.setViewportSize(SIZES.phone);
  await gather(page, [1, 2, 3, 4, 5, 6]);
  await page.goto("/new");
  await look(page, "new-place");
  await page.goto("/new?place=together");
  await page.getByRole("button", { name: "Playing cards" }).click();
  await look(page, "new-have");
  await page.goto("/new?place=together&have=chips&screen=yes");
  await look(page, "new-not-yet");
  await page.goto("/new/setup");
  await seatPlayers(page, ["Bela", "Chirag", "Diya", "Eshan", "Farah"].map((n) => `Test ${n}`));
  await look(page, "setup");
});

test("a nine-player table is readable at both sizes in every theme", async ({ page, browser }) => {
  await page.setViewportSize(SIZES.phone);
  await gather(page, [13, 14, 15, 16, 17, 18, 19, 20, 21]);

  await page.goto("/new/setup");
  await seatPlayers(page, ["Nisha", "Omkar", "Priya", "Qasim", "Ritu", "Sahil", "Tara", "Uday"].map((n) => `Test ${n}`));
  await page.getByLabel("Ante").fill("5");
  await page.getByRole("button", { name: "Start with 9 players" }).click();
  await tap(page, "Start hand 1");
  await look(page, "betting");

  await page.getByRole("button", { name: "Raise", exact: true }).click();
  await look(page, "raise");
  for (const height of [740, 640]) {
    await page.setViewportSize({ width: 360, height });
    await expect(page.getByRole("button", { name: "Raise to 40" })).toBeInViewport({ ratio: 1 });
  }
  await page.getByRole("button", { name: "All-in", exact: true }).click();
  await page.getByRole("button", { name: "All-in 495" }).click();
  await look(page, "all-in");
  await page.getByRole("button", { name: "No, go back" }).click();
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await tap(page, "Fold");
  await tap(page, "Call 20");
  await page.getByRole("button", { name: "Game menu" }).click();
  await look(page, "menu");
  await page.getByRole("button", { name: "Players and rebuys" }).click();
  await look(page, "players");
  await page.getByRole("button", { name: "Rebuy for Test Priya" }).click();
  await tap(page, "Add 500 chips"); // folded or not yet dealt out, the sheet explains which
  while (await page.getByRole("button", { name: /^Call/ }).isVisible()) await tap(page, /^Call/, false);
  await tap(page, "Check");
  await page.getByRole("button", { name: "Bet", exact: true }).click();
  await page.getByRole("button", { name: "All-in", exact: true }).click();
  await page.getByRole("button", { name: /^All-in \d/ }).click();
  await tap(page, /^Yes, all-in/, false);
  await page.getByRole("button", { name: /^Call/ }).click();
  await tap(page, /^Yes, all-in/, false);
  while (await page.getByRole("button", { name: "Fold", exact: true }).isVisible()) await tap(page, "Fold");
  await page.locator(".winner").first().click();
  await look(page, "showdown");
  await tap(page, /^Give/, false);
  await look(page, "between");
  await page.getByRole("button", { name: "Game menu" }).click();
  await page.getByRole("button", { name: "Game log" }).click();
  await expect(page.locator(".log li").first()).toBeVisible();
  await look(page, "log");
  await page.getByRole("button", { name: "Close" }).click();

  // Another seated player opens the table on their own phone, and can take it over.
  const other = await (await browser.newContext({ viewport: SIZES.phone })).newPage();
  await signInAs(other, 14);
  await other.getByRole("link", { name: "Open the table" }).click();
  await expect(other.getByRole("heading", { name: "Test Mohan’s phone runs this game" })).toBeVisible();
  await expect(other.getByRole("button", { name: "Undo" })).toHaveCount(0);
  await other.screenshot({ path: "screenshots/phone-velvet-watching.png", fullPage: true });
  await other.getByRole("button", { name: "Run it from this phone" }).click();
  await expect(other.getByRole("button", { name: "Start hand 2" })).toBeVisible();
  await page.getByRole("button", { name: "Start hand 2" }).click();
  await expect(page.getByText("Another phone is running this game now.")).toBeVisible();

  await other.getByRole("button", { name: "Game menu" }).click();
  await other.getByRole("button", { name: "End the game" }).click();
  await tap(other, "End the game for everyone");
  await page.reload();
  await expect(page.getByRole("heading", { name: "Final result" })).toBeVisible();
  await look(page, "results");
});
