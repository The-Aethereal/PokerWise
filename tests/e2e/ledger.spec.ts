import { readFileSync } from "node:fs";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { FIRST_PREVIOUS_HASH, hashEntry } from "../../src/ledger/chain";
import type { LedgerResponse } from "../../src/shared/ledger-api";
import { look, SIZES, signInAs } from "./helpers";

test.describe.configure({ timeout: 90_000 });

const phoneFor = async (browser: Browser, player: number) => {
  const page = await (await browser.newContext({ viewport: SIZES.phone })).newPage();
  await signInAs(page, player);
  return page;
};
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const link = (page: Page, name: string) => page.getByRole("link", { name, exact: true });
async function addPlayer(page: Page, name: string) {
  await page.getByLabel("Add a player").selectOption(name);
  await button(page, "Add them").click();
}
/** Balances as shown on screen, which must add up to zero. */
async function balances(page: Page): Promise<Record<string, number>> {
  await page.goto("/ledger");
  await expect(page.locator(".ranked li").first()).toBeVisible();
  const rows = await page.locator(".ranked li").all();
  const shown: Record<string, number> = Object.fromEntries(await Promise.all(rows.map(async (r) => [await r.locator(".names-real").textContent(), Number((await r.locator(".amount").textContent())!.replace(",", ""))] as const)));
  expect(Object.values(shown).reduce((a, b) => a + b, 0)).toBe(0);
  return shown;
}

test("two semesters from start to archive, with an objection, a correction and tampering", async ({ browser }) => {
  // Everyone signs in once, so they can be chosen. Aarav is the admin.
  const [aarav, bela, chirag] = [await phoneFor(browser, 1), await phoneFor(browser, 2), await phoneFor(browser, 3)] as const;
  const errors: string[] = [];
  for (const p of [aarav, bela, chirag]) p.on("pageerror", (e) => errors.push(e.message));
  await aarav.reload();

  // Start the first semester and choose a backup admin.
  await link(aarav, "Admin page").click();
  await aarav.getByLabel("Name").fill("Autumn");
  await button(aarav, "Start it").click();
  await expect(aarav.getByRole("heading", { name: "Close Autumn" })).toBeVisible();
  await aarav.getByLabel("Choose someone who has signed in").selectOption("Test Bela");
  await button(aarav, "Make backup admin").click();
  await expect(aarav.locator("section", { hasText: "Backup admin" }).getByText("Test Bela", { exact: true }).first()).toBeVisible();

  // Record a night played with real cards and chips.
  await aarav.goto("/new?place=together");
  await button(aarav, "Playing cards").click();
  await button(aarav, "Poker chips").click();
  await button(aarav, "Continue").click();
  await aarav.getByLabel("Place (optional)").fill("Common room");
  await addPlayer(aarav, "Test Bela");
  await addPlayer(aarav, "Test Chirag");
  await button(aarav, "Rebuy +500 for Test Bela").click();
  await aarav.getByLabel("Final stack of Test Aarav").fill("900");
  await aarav.reload(); // a half-finished form survives
  await aarav.getByLabel("Final stack of Test Bela").fill("850");
  await aarav.getByLabel("Final stack of Test Chirag").fill("290");
  await expect(aarav.getByText("The final stacks are 40 more than the buy-ins.")).toBeVisible();
  await button(aarav, "Save to the ledger").click();
  await expect(aarav.getByText("don’t match, so nothing was saved")).toBeVisible();
  await look(aarav, "record");
  await aarav.getByLabel("Final stack of Test Chirag").fill("250");
  await button(aarav, "Save to the ledger").click();
  await expect(aarav.getByRole("heading", { name: /3 players, Common room/ })).toBeVisible();
  expect(await balances(aarav)).toEqual({ "Test Aarav": 400, "Test Bela": -150, "Test Chirag": -250 });

  // The picture is really drawn, and can be saved.
  await aarav.goto("/ledger/game/3");
  const [saved] = await Promise.all([aarav.waitForEvent("download"), button(aarav, "Download image").click()]);
  expect(saved.suggestedFilename()).toBe("PokerWise-3.png");
  const png = readFileSync(await saved.path());
  expect([png.subarray(1, 4).toString(), png.length > 20_000]).toEqual(["PNG", true]);
  await saved.saveAs("screenshots/result-image.png");

  // Chirag objects. The host sees it, and a correction needs both people it affects.
  await chirag.goto("/ledger/game/3");
  await button(chirag, "Object").click();
  await chirag.getByLabel("What’s wrong?").fill("I had 300, not 250");
  await button(chirag, "Raise the objection").click();
  await expect(chirag.getByRole("heading", { name: "Objection raised" })).toBeVisible();
  await aarav.goto("/");
  await aarav.getByRole("link", { name: /Someone objects to a game you ran/ }).click();
  await button(aarav, "Propose a correction").click();
  await aarav.getByLabel("Final stack of Test Aarav").fill("850");
  await aarav.getByLabel("Final stack of Test Chirag").fill("300");
  await aarav.getByLabel("Why?").fill("Miscounted a stack");
  await look(aarav, "correction");
  await button(aarav, "Ask them to agree").click();
  await expect(aarav.getByText("not yet")).toHaveCount(1);
  await expect(aarav.getByText("Bought 500 → 500, final 250 → 300")).toBeVisible();
  expect((await balances(bela))["Test Aarav"]).toBe(400);
  await chirag.goto("/");
  await chirag.getByRole("link", { name: /wants to correct a result/ }).click();
  await look(chirag, "approval");
  await button(chirag, "I agree").click();
  await expect(chirag.getByText(/corrected on/)).toBeVisible();
  await expect(chirag.getByRole("heading", { name: "Objection raised" })).toHaveCount(0);
  await look(chirag, "corrected-game");
  expect(await balances(chirag)).toEqual({ "Test Aarav": 350, "Test Bela": -150, "Test Chirag": -200 });
  await look(chirag, "balances");

  // Who owes whom, in both views, with the games behind a debt.
  await link(bela, "Who owes whom").click();
  await expect(bela.locator(".ledger-row")).toHaveText([/Test Chirag\s*owes\s*Test Aarav\s*200 chips/, /Test Bela\s*owes\s*Test Aarav\s*150 chips/]);
  await look(bela, "debts");
  await button(bela, "Detailed").click();
  await expect(bela.locator(".ledger-row")).toHaveCount(2);
  await bela.locator(".ledger-row").last().click();
  await expect(bela.getByRole("heading", { name: "Test Bela owes Test Aarav 150 chips" })).toBeVisible();
  await expect(bela.locator(".ledger-row")).toHaveCount(1);

  for (const again of [() => bela.reload(), () => bela.goto("/ledger/player/test-player-3")]) {
    await again(); // opened directly, not by tapping through
    await expect(bela.locator(".ledger-row").first()).toBeVisible();
  }

  await bela.goto("/ledger/games");
  const [csv] = await Promise.all([bela.waitForEvent("download"), button(bela, "Download as CSV").click()]);
  expect(readFileSync(await csv.path(), "utf8")).toMatch(/Test Aarav,500,850,350,Yes\r\n/);

  // Somebody edits an old entry behind the site's back.
  await bela.goto("/ledger/check");
  await expect(bela.getByRole("heading", { name: "All good" })).toBeVisible();
  await look(bela, "check");
  await bela.route("**/api/ledger", (route) => route.abort());
  await button(bela, "Check again").click();
  await expect(bela.getByText("so nothing was checked just now")).toBeVisible();
  await bela.unroute("**/api/ledger");
  const tamper = (change: (r: LedgerResponse) => Promise<void> | void) =>
    bela.route("**/api/ledger", async (route) => {
      const response = await route.fetch();
      const body = (await response.json()) as LedgerResponse;
      await change(body);
      await route.fulfill({ response, json: body });
    });
  const richer = (body: LedgerResponse) => {
    const result = body.entries[2]!.entry;
    if (result.type !== "result") throw new Error("entry 3 should be the result");
    result.players[0]!.stack += 100;
    result.players[1]!.stack -= 100;
  };
  await tamper(richer);
  await bela.goto("/ledger");
  await expect(bela.getByRole("heading", { name: "The ledger has been changed" })).toBeVisible();
  await expect(bela.getByText("Entry 3 doesn’t match its fingerprint")).toBeVisible();
  await look(bela, "tampered");
  await expect(bela.locator(".ranked")).toHaveCount(0); // figures nobody can trust are not shown
  // Clumsier damage must warn just as clearly, on every page and on a first visit.
  const damage: ((body: LedgerResponse) => void)[] = [
    (body) => void body.entries.shift(),
    (body) => void Object.assign(body.entries[2]!.entry, { players: null }),
    (body) => void Object.assign(body.entries[2]!, { entry: null }),
  ];
  for (const change of damage) {
    await bela.unroute("**/api/ledger");
    await tamper(change);
    for (const path of ["/ledger/debts", "/ledger/check", "/"]) {
      await bela.goto(path);
      await expect(bela.getByRole("heading", { name: "The ledger has been changed" }), path).toBeVisible();
    }
  }
  // Now they also rebuild every fingerprint, so the chain looks perfect.
  await bela.unroute("**/api/ledger");
  await tamper(async (body) => {
    richer(body);
    let previous = FIRST_PREVIOUS_HASH;
    for (const row of body.entries) previous = row.hash = await hashEntry(previous, row.entry);
  });
  await bela.goto("/ledger");
  await expect(bela.getByText("the history before it was rewritten")).toBeVisible();
  await bela.unroute("**/api/ledger");
  await bela.goto("/ledger");
  await expect(bela.locator(".ranked li")).toHaveCount(3);
  await expect(bela.getByRole("heading", { name: "The ledger has been changed" })).toHaveCount(0);

  // Close it. The name has to be typed, and nobody else can.
  await chirag.goto("/ledger/admin");
  await expect(chirag.getByRole("heading", { name: "Nothing here" })).toBeVisible();
  await bela.goto("/ledger/admin"); // the backup admin
  await bela.getByLabel("Type “Autumn” to confirm").fill("Autum");
  await expect(button(bela, "Close and archive")).toHaveAttribute("aria-disabled", "true");
  await bela.getByLabel("Type “Autumn” to confirm").fill("Autumn");
  await look(bela, "admin");
  await button(bela, "Close and archive").click();
  await bela.getByLabel("Name").fill("Spring");
  await button(bela, "Start it").click();
  await expect(bela.getByRole("heading", { name: "Close Spring" })).toBeVisible();

  // The second semester starts from zero.
  await bela.goto("/ledger");
  await expect(bela.getByRole("heading", { name: "No games recorded yet" })).toBeVisible();
  await bela.goto("/new/record");
  await addPlayer(bela, "Test Aarav");
  await bela.getByLabel("Final stack of Test Bela").fill("620");
  await bela.getByLabel("Final stack of Test Aarav").fill("380");
  await button(bela, "Save to the ledger").click();
  await expect(bela.getByRole("heading", { name: /2 players/ })).toBeVisible();
  expect(await balances(bela)).toEqual({ "Test Bela": 120, "Test Aarav": -120 });
  await bela.goto("/ledger/admin");
  await bela.getByLabel("Type “Spring” to confirm").fill("Spring");
  await button(bela, "Close and archive").click();
  await expect(bela.getByRole("heading", { name: "Start a semester" })).toBeVisible();

  // Both stay readable, and the archive can no longer change.
  await chirag.goto("/ledger");
  await chirag.getByLabel("Semester").selectOption("Autumn");
  await expect(chirag.getByText("Archived")).toBeVisible();
  await expect(chirag.locator(".ranked li").first()).toContainText("+350");
  await chirag.goto("/ledger/game/3");
  await expect(chirag.getByRole("heading", { name: /3 players/ })).toBeVisible();
  await expect(button(chirag, "Object")).toHaveCount(0);
  await chirag.goto("/ledger/history");
  await expect(chirag.locator(".history > li")).toHaveCount(9);
  await look(chirag, "history");
  await chirag.goto("/ledger/check");
  await expect(chirag.getByText("recalculated all 9 entries")).toBeVisible();
  expect(errors).toEqual([]);
});
