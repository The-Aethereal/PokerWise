import { expect, test, type Browser, type Page } from "@playwright/test";
import { look, openSemester, SIZES, signInAs } from "./helpers";

test.describe.configure({ timeout: 120_000 });

async function seatSix(browser: Browser, first: number, mode: string): Promise<{ phones: Page[]; code: string; errors: string[] }> {
  const phones = await Promise.all(Array.from({ length: 6 }, async () => (await browser.newContext({ viewport: SIZES.phone })).newPage()));
  const errors: string[] = [];
  for (const p of phones) p.on("pageerror", (e) => errors.push(e.message));
  await openSemester(phones[0]!);
  await signInAs(phones[0]!, first);
  await phones[0]!.goto(`/new/table?mode=${mode}`);
  await phones[0]!.getByRole("button", { name: "Open the table" }).click();
  const code = (await phones[0]!.locator(".invite-code strong").textContent())!;
  for (const [i, phone] of phones.entries()) {
    if (i === 0) continue;
    await signInAs(phone, first + i);
    await phone.goto(`/join/${code}`);
    await phone.getByRole("button", { name: /Take a seat/ }).click();
    await expect(phone.getByRole("button", { name: "Leave the table" })).toBeVisible();
  }
  await expect(phones[0]!.locator(".order li")).toHaveCount(6);
  return { phones, code, errors };
}

const tap = async (phone: Page, button: string | RegExp) => {
  const answer = phone.waitForResponse((r) => r.url().endsWith("/commands"));
  await phone.getByRole("button", { name: button }).click();
  const response = await answer;
  expect(response.ok(), `${button}: ${await response.text()}`).toBe(true);
};
const turnOf = async (phones: Page[]) => {
  let who = -1;
  await expect
    .poll(async () => (who = (await Promise.all(phones.map((p) => p.getByText("Your turn", { exact: true }).isVisible()))).indexOf(true)), { timeout: 15_000 })
    .toBeGreaterThanOrEqual(0);
  return who;
};
const act = async (phones: Page[], button: RegExp) => {
  const who = await turnOf(phones);
  await tap(phones[who]!, button);
  await expect(phones[who]!.getByText("Your turn", { exact: true })).toHaveCount(0);
  return who;
};
const allIn = async (phones: Page[], button: "Raise" | "Call") => {
  const phone = phones[await turnOf(phones)]!;
  if (button === "Raise") {
    await phone.getByRole("button", { name: "Raise", exact: true }).click();
    await phone.getByRole("button", { name: "All-in", exact: true }).click();
    await phone.getByRole("button", { name: /^All-in \d/ }).click();
  } else await phone.getByRole("button", { name: /^Call/ }).click();
  await tap(phone, /^Yes, all-in/);
};
const finish = async (host: Page) => {
  await host.getByRole("button", { name: "Game menu" }).click();
  await host.getByRole("button", { name: "End the game" }).click();
  await tap(host, "End the game for everyone");
  await expect(host.getByRole("heading", { name: "Final result" })).toBeVisible();
  const net = await host.locator(".net tbody td:last-child").allTextContents();
  expect([net.length, net.reduce((sum, n) => sum + Number(n.replace(",", "")), 0)]).toEqual([6, 0]);
};

test("six phones finish an online game, and every phone proves every hand", async ({ browser }) => {
  const { phones, errors } = await seatSix(browser, 29, "online");
  const [host] = phones as [Page];
  await tap(host, "Start hand 1");
  for (const p of phones) {
    await expect(p.getByRole("button", { name: "Fair ✓" })).toBeVisible();
    await expect(p.locator(".my-hole .face")).toHaveCount(2);
    await expect(p.getByText(/^You have: /)).toBeVisible();
  }
  // Twelve different cards, and nobody's page holds anyone else's.
  const holes = await Promise.all(phones.map((p) => p.locator(".my-hole .face").evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")!))));
  expect(new Set(holes.flat()).size).toBe(12);
  const first = phones[await turnOf(phones)]!;
  await look(first, "online-turn");
  await first.getByRole("button", { name: "Raise", exact: true }).click();
  await look(first, "online-raise");
  await expect(first.getByRole("button", { name: "Raise to 40" })).toBeInViewport({ ratio: 1 });
  await first.getByRole("button", { name: "Back", exact: true }).click();

  // Hand 1 goes to a showdown with three players.
  for (let i = 0; i < 3; i++) await act(phones, /^Fold/);
  await act(phones, /^Call/);
  await act(phones, /^Call/);
  await act(phones, /^Check/);
  await expect(host.locator(".table .board .face")).toHaveCount(3);
  for (const p of phones) await expect(p.getByRole("button", { name: "Fair ✓" })).toBeVisible();
  const flop = phones[await turnOf(phones)]!;
  await look(flop, "online-flop");
  for (let i = 0; i < 9; i++) await act(phones, /^Check/);
  await expect(host.getByRole("button", { name: "Start hand 2" })).toBeVisible();
  await expect(host.locator(".won li").first()).toBeVisible();
  await look(host, "online-result");

  // The details, and the check anyone can run.
  await host.getByRole("button", { name: "Fair ✓" }).click();
  await expect(host.getByText(/^Yes. Your browser checked the shuffle/)).toBeVisible();
  await host.getByRole("button", { name: "Check it again now" }).click();
  await expect(host.getByRole("button", { name: "Checked. Check once more" })).toBeVisible();
  await expect(host.getByText(/^Yes. Your browser checked the shuffle/)).toBeVisible();
  await look(host, "fair");
  await host.getByRole("button", { name: "Close" }).click();

  // Hand 2: two all-in, the board runs out by itself, with chances. One player refreshes meanwhile.
  await tap(phones[4]!, "Start hand 2");
  await allIn(phones, "Raise");
  await allIn(phones, "Call");
  for (let i = 0; i < 4; i++) await act(phones, /^Fold/);
  await expect(host.getByText(/cards are face up/)).toBeVisible();
  await expect(host.locator(".plate-cards")).toHaveCount(2);
  await expect(host.locator(".plate-chance")).toHaveCount(2);
  const chances = (await host.locator(".plate-chance").allTextContents()).map((c) => parseInt(c));
  expect(Math.abs(chances[0]! + chances[1]! - 100)).toBeLessThanOrEqual(1);
  await host.screenshot({ path: "screenshots/phone-velvet-online-all-in.png" });
  await phones[2]!.reload();
  await expect(host.getByRole("button", { name: "Start hand 3" })).toBeVisible({ timeout: 20_000 });
  for (const p of phones) {
    await expect(p.locator(".table .board .face")).toHaveCount(5);
    await expect(p.getByRole("button", { name: "Fair ✓" })).toBeVisible();
  }

  // Hand 3: everyone folds, and the winner chooses to show.
  await tap(host, "Start hand 3");
  await expect(host.getByRole("heading", { name: "Hand 3" })).toBeVisible();
  const over = host.getByRole("button", { name: "Start hand 4" });
  while (!(await over.isVisible())) {
    const who = (await Promise.all(phones.map((p) => p.getByText("Your turn", { exact: true }).isVisible()))).indexOf(true);
    if (who >= 0) await tap(phones[who]!, "Fold");
  }
  for (const p of phones) {
    const show = p.getByRole("button", { name: "Show my cards" });
    if (await show.isVisible()) {
      await tap(p, "Show my cards");
      break;
    }
  }
  await expect(host.locator(".plate-cards")).toHaveCount(1);
  await finish(host);

  // Afterwards: the night, the hands again with one's own cards, and statistics.
  await expect(host.getByText("Biggest Pot", { exact: true })).toBeVisible();
  await look(host, "online-final");
  await host.getByRole("link", { name: "See it in the ledger" }).click();
  await host.getByRole("link", { name: "Look back at the hands" }).click();
  await expect(host.getByRole("heading", { name: "Hand 1" })).toBeVisible();
  await expect(host.locator(".plate-cards")).toHaveCount(1); // only the viewer's own, at first
  for (let i = 0; i < 4; i++) await host.getByRole("button", { name: "Next", exact: true }).click();
  await look(host, "replay");
  await host.getByLabel("Which hand?").selectOption({ label: "Hand 2" });
  while (await host.getByRole("button", { name: "Next", exact: true }).isVisible()) await host.getByRole("button", { name: "Next", exact: true }).click();
  await expect(host.locator(".replay .board .face")).toHaveCount(5);
  await host.goto("/ledger/player/test-player-29");
  await expect(host.getByText("Joins before the flop")).toBeVisible();
  await expect(host.getByText("Only you see this.")).toBeVisible();
  await look(host, "stats");
  await phones[1]!.goto("/ledger/player/test-player-29");
  await expect(phones[1]!.getByText("Net, all time")).toBeVisible();
  await expect(phones[1]!.getByText("Joins before the flop")).toHaveCount(0);
  await host.goto("/ledger/leaders");
  await look(host, "leaders");
  expect(errors).toEqual([]);
});

test("six phones and a table screen finish a game, and the screen never learns a hidden card", async ({ browser }) => {
  const { phones, errors } = await seatSix(browser, 35, "table-screen");
  const [host] = phones as [Page];
  // The laptop is not signed in. It shows a code, and a phone at the table scans it.
  const screen = await (await browser.newContext({ viewport: SIZES.laptop })).newPage();
  const sent: string[] = [];
  screen.on("websocket", (ws) => ws.on("framereceived", (f) => sent.push(String(f.payload))));
  screen.on("response", async (r) => r.url().includes("/api/") && sent.push(await r.text().catch(() => "")));
  await screen.goto("/screen");
  await expect(screen.getByRole("img", { name: "QR code that links this screen" })).toBeVisible();
  await screen.screenshot({ path: "screenshots/laptop-velvet-screen-link.png" });
  const token = await screen.evaluate(() => sessionStorage.getItem("pokerwise.screen"));
  await phones[1]!.goto(`/link/${token}`);
  await expect(phones[1]!.getByText("The screen now shows your table")).toBeVisible();
  await phones[1]!.getByRole("link", { name: "Open the table" }).click();
  await expect(screen.locator(".invite.big strong")).toBeVisible();
  await screen.screenshot({ path: "screenshots/laptop-velvet-screen-lobby.png" });

  await tap(host, "Start hand 1");
  await expect(screen.locator(".plate-backs")).toHaveCount(6);
  await expect(host.getByRole("button", { name: "Hold to peek" })).toBeVisible();
  await expect(host.locator(".peek .face[aria-label]")).toHaveCount(0); // face down until held
  const cards = host.locator(".peek-cards");
  await look(phones[await turnOf(phones)]!, "peek");
  await cards.hover();
  await host.mouse.down();
  await expect(host.locator(".peek .face[aria-label]")).toHaveCount(2);
  await host.screenshot({ path: "screenshots/phone-velvet-peek-open.png" });
  await host.mouse.up();
  await expect(host.locator(".peek .face[aria-label]")).toHaveCount(0);

  for (let i = 0; i < 5; i++) await act(phones, /^Call/);
  await act(phones, /^Check/);
  await expect(screen.locator(".board .face")).toHaveCount(3);
  await screen.reload(); // the link survives
  await expect(screen.locator(".board .face")).toHaveCount(3);
  await screen.screenshot({ path: "screenshots/laptop-velvet-screen-flop.png" });
  for (let i = 0; i < 18; i++) await act(phones, /^Check/);
  await expect(screen.locator(".won li").first()).toBeVisible();
  await screen.screenshot({ path: "screenshots/laptop-velvet-screen-result.png" });

  // Everything the screen received names no player's private cards.
  await expect.poll(() => sent.length).toBeGreaterThan(20);
  for (const text of sent) expect(text).not.toMatch(/"mine":\[/);
  for (const p of phones) await expect(p.getByRole("button", { name: "Fair ✓" })).toBeVisible();
  await finish(host);
  await expect(screen.getByRole("button", { name: "Link to another table" })).toBeVisible();
  expect(errors).toEqual([]);
});
