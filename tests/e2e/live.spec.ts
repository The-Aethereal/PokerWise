import { expect, test, type Page } from "@playwright/test";
import type { LogEntry } from "../../src/shared/games";
import { look, openSemester, SIZES, signInAs } from "./helpers";

test.describe.configure({ timeout: 120_000 });

const NAMES = ["Vani", "Wasim", "Yash", "Zoya", "Anil", "Bina"].map((n) => `Test ${n}`);
const FIRST = 22;

test("six phones finish a game while some refresh, vanish and return, with nothing lost or repeated", async ({ browser }) => {
  const newPhone = async () => (await browser.newContext({ viewport: SIZES.phone })).newPage();
  const phones = await Promise.all(NAMES.map(newPhone));
  const [host] = phones as [Page];
  const errors: string[] = [];
  for (const p of phones) p.on("pageerror", (e) => errors.push(e.message));
  await openSemester(host);
  await signInAs(host, FIRST);

  // The host opens a table by answering the questions.
  await host.goto("/new?place=together");
  await host.getByRole("button", { name: "Playing cards" }).click();
  await host.getByRole("button", { name: "Continue" }).click();
  await host.getByRole("link", { name: /Everyone uses their own phone/ }).click();
  await host.getByRole("button", { name: "Open the table" }).click();
  const code = (await host.locator(".invite-code strong").textContent())!;
  expect(code).toMatch(/^[A-Z2-9]{6}$/);
  await expect(host.getByRole("img", { name: "QR code that opens this table" })).toBeVisible();

  // One follows the link before ever signing in, one types the code, the rest use the link.
  for (const [i, phone] of phones.entries()) {
    if (i === 0) continue;
    if (i === 1) {
      await phone.goto(`/join/${code}`);
      await expect(phone.getByRole("link", { name: "Sign in with Google" })).toBeVisible();
      await phone.goto(`/auth/test-login?player=${FIRST + i}`); // comes back to the first page, like Google does
    } else {
      await signInAs(phone, FIRST + i);
      if (i === 2) {
        await phone.getByLabel("Have a code?").fill(code.toLowerCase());
        await phone.getByRole("button", { name: "Join", exact: true }).click();
      } else await phone.goto(`/join/${code}`);
    }
    await phone.getByRole("button", { name: /Take a seat with 500 chips/ }).click();
    await expect(phone.getByRole("button", { name: "Leave the table" })).toBeVisible();
  }
  await expect(host.locator(".order li")).toHaveCount(6);
  await expect(host.locator(".order .names-real")).toHaveText(NAMES);
  await look(host, "lobby");
  const id = new URL(host.url()).pathname.split("/").at(-1)!;

  /** Everything the players tapped, to compare with the table's own log. */
  const tapped: string[] = [];
  const turnOf = async () => {
    let who = -1;
    await expect
      .poll(async () => {
        const mine = await Promise.all(phones.map((p) => p.getByText("Your turn", { exact: true }).isVisible().catch(() => false)));
        who = mine.filter(Boolean).length === 1 ? mine.indexOf(true) : -1; // never two at once
        return who;
      }, { timeout: 15_000 })
      .toBeGreaterThanOrEqual(0);
    return who;
  };
  const tap = async (phone: Page, button: string | RegExp) => {
    const answer = phone.waitForResponse((r) => r.url().endsWith("/commands"));
    await phone.getByRole("button", { name: button }).click();
    const response = await answer;
    expect(response.ok(), `${button}: ${await response.text()}`).toBe(true);
    await expect(phone.locator(".panel[aria-busy=true]")).toHaveCount(0);
  };
  const act = async (button: "Fold" | "Check" | "Call") => {
    const who = await turnOf();
    await tap(phones[who]!, new RegExp(`^${button}`));
    tapped.push(`${button.toLowerCase()} ${NAMES[who]}`);
    return who;
  };

  // Hand 1. Dealer Vani, blinds Wasim and Yash, Zoya first.
  await tap(host, "Start hand 1");
  expect(await turnOf()).toBe(3);
  await look(phones[3]!, "your-turn");
  await look(phones[0]!, "waiting");
  await act("Call");
  await Promise.all([phones[1]!.reload(), phones[4]!.reload()]); // one of them is next
  await act("Call");

  // Bina's phone loses its signal exactly when the answer to a tap is on its way.
  expect(await turnOf()).toBe(5);
  await phones[5]!.route("**/commands", async (route) => {
    await route.fetch();
    await route.abort();
  }, { times: 1 });
  await phones[5]!.getByRole("button", { name: /^Call/ }).click();
  tapped.push(`call ${NAMES[5]}`);
  await phones[5]!.goto("about:blank"); // and then goes dark
  await expect(host.locator(".plate", { hasText: "Test Bina" })).toContainText("No signal");
  await act("Call");
  await act("Call");
  await phones[5]!.goto(`/game/${id}`); // back in the middle of the hand
  await expect(phones[5]!.locator(".plate", { hasText: "You" })).toContainText("480");
  await act("Check"); // Yash, the big blind
  await expect(phones[5]!.getByText("Deal 3 cards face up")).toBeVisible();

  // The flop: one bets, and everyone but two folds while the host refreshes.
  const bettor = await turnOf();
  expect(bettor).toBe(1);
  await phones[1]!.getByRole("button", { name: "Bet", exact: true }).click();
  await phones[1]!.getByLabel("Total bet").fill("100");
  await tap(phones[1]!, "Bet 100");
  tapped.push(`bet ${NAMES[1]}`);
  await act("Call");
  await host.reload();
  for (let i = 0; i < 4; i++) await act("Fold");
  for (let i = 0; i < 4; i++) await act("Check");

  // The two still in say who won. They disagree first.
  const [wasim, yash] = [phones[1]!, phones[2]!];
  await expect(wasim.getByText("Test Wasim shows first")).toBeVisible();
  await look(wasim, "claim");
  await wasim.getByRole("button", { name: "Test Wasim", exact: true }).click();
  await tap(wasim, "Test Wasim wins 320");
  await expect(wasim.getByText("to say who won")).toBeVisible();
  await yash.getByRole("button", { name: "Test Yash", exact: true }).click();
  await tap(yash, "Test Yash wins 320");
  for (const p of [wasim, yash]) {
    await expect(p.getByText("There can be only one winner. Please choose again.")).toBeVisible();
    await p.getByRole("button", { name: "Choose again" }).click();
    await p.getByRole("button", { name: "Test Yash", exact: true }).click();
  }
  await tap(wasim, "Test Yash wins 320");
  await yash.reload(); // an answer already given by the other player survives
  await yash.getByRole("button", { name: "Test Yash", exact: true }).click();
  await tap(yash, "Test Yash wins 320");
  await expect(host.getByText("Test Yash wins 320")).toBeVisible();
  await expect(host.locator(".plate", { hasText: "Test Yash" })).toContainText("700");

  // Chat, seen by someone who only watches.
  const watcher = await newPhone();
  await signInAs(watcher, FIRST + 6);
  await watcher.goto(`/join/${code}`);
  await expect(watcher.getByText("You’re watching, and not seated yet.")).toBeVisible();
  await wasim.getByRole("button", { name: "Chat", exact: true }).click();
  await wasim.getByLabel("Your message").fill("Well played!");
  await tap(wasim, "Send");
  await look(wasim, "chat");
  await wasim.getByRole("button", { name: "Close" }).click();
  await expect(watcher.locator(".toast")).toContainText("Well played!");
  await watcher.getByRole("button", { name: /^Chat/ }).click();
  await expect(watcher.getByLabel("Your message")).toHaveCount(0);

  // Hand 2, started by the next dealer. Anil vanishes on their turn, and the others vote.
  await tap(wasim, "Start hand 2");
  expect(await turnOf()).toBe(4);
  await phones[4]!.goto("about:blank");
  await expect(host.getByText(/Test Anil has no signal. You can vote/)).toBeVisible();
  await expect(host.getByRole("button", { name: /Vote to check or fold/ })).toBeVisible({ timeout: 25_000 });
  await tap(host, /Vote to check or fold/);
  await look(wasim, "vote");
  await tap(wasim, "Yes");
  await tap(yash, "Yes");
  tapped.push(`fold ${NAMES[4]}`); // done for them
  expect(await turnOf()).toBe(5);
  await phones[4]!.goto(`/game/${id}`);
  await tap(phones[4]!, "I’m back");
  await act("Fold");
  for (let i = 0; i < 3; i++) await act("Fold");
  await expect(host.getByRole("button", { name: "Start hand 3" })).toBeVisible();
  await expect(phones[4]!.getByText("You’re marked away")).toHaveCount(0);

  // Everything tapped is in the log exactly once, in order.
  const entries = await host.evaluate(async (game) => ((await (await fetch(`/api/games/${game}/log`)).json()) as { entries: unknown[] }).entries, id);
  const moves = (entries as LogEntry[]).reverse().flatMap((e) => e.events.flatMap((x) => (["fold", "check", "call", "bet", "raise"].includes(x.type) && "player" in x ? [`${x.type} ${NAMES[Number(x.player.split("-").at(-1)) - FIRST]}`] : [])));
  expect(moves).toEqual(tapped);

  await host.getByRole("button", { name: "Game menu" }).click();
  await host.getByRole("button", { name: "Players and rebuys" }).click();
  await look(host, "live-players");
  await host.getByRole("button", { name: "Close" }).click();
  await host.getByRole("button", { name: "Game menu" }).click();
  await host.getByRole("button", { name: "End the game" }).click();
  await tap(host, "End the game for everyone");
  for (const p of [...phones, watcher]) await expect(p.getByRole("heading", { name: "Final result" })).toBeVisible();
  const net = await host.locator(".net tbody td:last-child").allTextContents();
  expect([net.length, net.reduce((sum, n) => sum + Number(n.replace(",", "")), 0)]).toEqual([6, 0]);
  await expect(host.getByRole("link", { name: "See it in the ledger" })).toBeVisible();
  expect(errors).toEqual([]);
});
