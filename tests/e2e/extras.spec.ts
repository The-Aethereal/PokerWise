import { expect, test, type Browser, type Page } from "@playwright/test";
import { look, openSemester, SIZES, signInAs } from "./helpers";

test.describe.configure({ timeout: 100_000 });

const tap = async (phone: Page, button: string | RegExp) => {
  const answer = phone.waitForResponse((r) => r.url().endsWith("/commands"));
  await phone.getByRole("button", { name: button, exact: typeof button === "string" }).click();
  const response = await answer;
  expect(response.ok(), `${button}: ${await response.text()}`).toBe(true);
};

async function sitDown(browser: Browser, first: number, count: number, setUp: (host: Page) => Promise<void>): Promise<{ phones: Page[]; errors: string[] }> {
  const phones = await Promise.all(Array.from({ length: count }, async () => (await browser.newContext({ viewport: SIZES.phone })).newPage()));
  const errors: string[] = [];
  for (const p of phones) p.on("pageerror", (e) => errors.push(e.message));
  const [host] = phones as [Page];
  await openSemester(host);
  await signInAs(host, first);
  await host.goto("/new/table?mode=online");
  await setUp(host);
  await host.getByRole("button", { name: "Open the table" }).click();
  const code = (await host.locator(".invite-code strong").textContent())!;
  for (const [i, phone] of phones.entries()) {
    if (i === 0) continue;
    await signInAs(phone, first + i);
    await phone.goto(`/join/${code}`);
    await phone.getByRole("button", { name: /Take a seat/ }).click();
    await expect(phone.getByRole("button", { name: "Leave the table" })).toBeVisible();
  }
  return { phones, errors };
}
/** Whoever's turn it is does the first of these that is possible. */
async function anyone(phones: Page[], ...moves: RegExp[]): Promise<boolean> {
  for (const p of phones) {
    if (!(await p.getByText("Your turn", { exact: true }).isVisible())) continue;
    for (const move of moves) {
      const button = p.getByRole("button", { name: move });
      if (!(await button.isVisible())) continue;
      await button.click();
      const free = p.getByRole("button", { name: "Fold anyway" });
      if (move.source.includes("Fold") && (await free.isVisible())) await free.click();
      await expect(p.getByText("Your turn", { exact: true })).toHaveCount(0);
      return true;
    }
  }
  return false;
}

test("straddle, bomb pot, seven-two bounty, throws and pictures at one table", async ({ browser }) => {
  const { phones, errors } = await sitDown(browser, 42, 3, async (host) => {
    await host.getByRole("switch", { name: /Allow straddles/ }).click({ force: true });
    await host.getByRole("switch", { name: /Offer to run it twice/ }).click({ force: true });
    await look(host, "open-table");
  });
  const [ann, ben, cai] = phones as [Page, Page, Page];

  // Three-handed, the dealer is also the first after the big blind.
  await expect(ann.getByRole("button", { name: "Start hand 1" })).toBeVisible();
  await tap(ann, "Start hand 1");
  await expect(ann.getByText("Small 10")).toBeVisible();
  await expect(ann.getByText("Big 20")).toBeVisible();
  for (let i = 0; i < 2; i++) await expect.poll(() => anyone(phones, /^Fold/)).toBe(true);
  await expect(ben.getByRole("button", { name: "Straddle the next hand for 40" })).toBeVisible();
  await tap(ben, "Straddle the next hand for 40");
  await expect(ann.getByRole("button", { name: "Show the cards that would have come" })).toBeVisible();
  await tap(ann, "Show the cards that would have come");
  await expect(cai.getByText("Would have come")).toBeVisible();
  await expect(cai.locator(".rabbit .face")).toHaveCount(5);
  await expect(cai.getByRole("button", { name: "Fair ✓" })).toBeVisible();
  await look(cai, "rabbit");
  await tap(cai, "Start hand 2");
  await expect(ann.locator(".plate-bet", { hasText: "40" })).toBeVisible();
  for (let i = 0; i < 2; i++) await expect.poll(() => anyone(phones, /^Fold/)).toBe(true);

  // Extras need everyone's yes.
  await ann.getByRole("button", { name: "Game menu" }).click();
  await ann.getByRole("button", { name: "Extras" }).click();
  await look(ann, "extras");
  await ann.getByRole("button", { name: "Ask the others" }).first().click();
  await expect(ben.getByRole("heading", { name: "Make the next hand a bomb pot?" })).toBeVisible();
  await look(ben, "offer");
  await tap(ben, "Yes");
  await tap(cai, "Yes");
  await expect(cai.getByText("The next hand is a bomb pot: 40 from everyone.")).toBeVisible();
  await tap(ben, "Start hand 3");
  await expect(ann.locator(".table .board .face")).toHaveCount(3);
  await expect(ann.locator(".middle-pot")).toHaveText("120");

  // Folding for free is questioned once.
  const free = phones[(await Promise.all(phones.map(async (p) => p.getByText("Your turn", { exact: true }).isVisible()))).indexOf(true)]!;
  await free.getByRole("button", { name: "Fold", exact: true }).click();
  await expect(free.getByRole("heading", { name: "You can stay in for free" })).toBeVisible();
  await free.getByRole("button", { name: "Close" }).click();

  // A tomato crosses the table.
  await cai.getByRole("button", { name: /Throw something at/ }).first().click();
  await look(cai, "throw");
  await cai.getByRole("button", { name: "Tomato" }).click();
  await expect(ann.locator(".flying")).toHaveCount(1);
  await expect(ann.locator(".flying")).toHaveCount(0);

  // Pictures and card backs are chosen on the You page and seen at the table.
  const you = await ben.context().newPage();
  await you.goto("/you");
  const saved = you.waitForResponse((r) => r.request().method() === "PATCH");
  await you.getByRole("radio", { name: "Owl" }).check({ force: true });
  await saved;
  await look(you, "pictures");
  await you.close();
  await ben.reload();
  await expect(ann.locator(".plate-face")).toHaveCount(1);
  await look(ann, "with-picture");
  expect(errors).toEqual([]);
});

test("a tournament is played to one winner and recorded as prizes", async ({ browser }) => {
  const { phones, errors } = await sitDown(browser, 45, 3, async (host) => {
    await host.getByRole("switch", { name: /^Tournament/ }).press("Space");
    await host.getByLabel("Minutes between blind levels").fill("5");
  });
  const [host] = phones as [Page];
  await tap(host, "Start hand 1");
  await expect(host.getByText(/Level 1, blinds 10\/20\. Up in 4:/)).toBeVisible();
  await look(host, "tournament");
  const over = host.getByText(/has all the chips and wins the tournament/);
  for (let step = 0; step < 120 && !(await over.isVisible()); step++) {
    const start = host.getByRole("button", { name: /^Start hand/ });
    if (await start.isVisible()) {
      await start.click().catch(() => {});
      continue;
    }
    const turn = (await Promise.all(phones.map((p) => p.getByText("Your turn", { exact: true }).isVisible()))).indexOf(true);
    if (turn < 0) {
      await host.waitForTimeout(150);
      continue;
    }
    const p = phones[turn]!;
    const raise = p.getByRole("button", { name: /^(Raise|Bet)$/ });
    if (await raise.isVisible()) {
      await raise.click();
      await p.getByRole("button", { name: "All-in", exact: true }).click();
      await p.getByRole("button", { name: /^All-in \d/ }).click();
      await p.getByRole("button", { name: /^Yes, all-in/ }).click();
    } else {
      await p.getByRole("button", { name: /^(Call|Check)/ }).click();
      const sure = p.getByRole("button", { name: /^Yes, all-in/ });
      if (await sure.isVisible()) await sure.click();
    }
    await expect(p.getByText("Your turn", { exact: true })).toHaveCount(0);
  }
  await expect(over).toBeVisible();
  await host.getByRole("button", { name: "Game menu" }).click();
  await expect(host.getByRole("button", { name: "Change blinds" })).toHaveCount(0);
  await host.getByRole("button", { name: "End the game" }).click();
  await tap(host, "End the game for everyone");
  await expect(host.getByRole("heading", { name: "Final result" })).toBeVisible();
  const net = (await host.locator(".net tbody td:last-child").allTextContents()).map((n) => Number(n.replace(",", "")));
  expect(net).toEqual([1000, -500, -500]);
  await host.getByRole("link", { name: "See it in the ledger" }).click();
  await expect(host.getByText(/Tournament: the final numbers are prizes/)).toBeVisible();
  expect(errors).toEqual([]);
});
