import { readFileSync, readdirSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { openSemester, problems, SIZES, signInAs } from "./helpers";

test.describe.configure({ timeout: 90_000 });

const FOLDER = "src/client/languages";
const texts = (code: string) => JSON.parse(readFileSync(`${FOLDER}/${code}.json`, "utf8")) as Record<string, string>;
const CODES = readdirSync(FOLDER).map((file) => file.slice(0, -".json".length)).filter((code) => code !== "en");
const FIRST = 54;

/** Text that is cut off, spills out of its button or card, or leaves the screen. */
async function spills(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const found: string[] = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent!.trim();
      const parent = node.parentElement!;
      if (!text || !parent.checkVisibility({ opacityProperty: true, visibilityProperty: true }) || parent.closest("script, style, .plate-name, .names-real, .names-nick, option")) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      const words = range.getBoundingClientRect();
      if (words.width === 0 || words.left < -500) continue; // the skip link waits outside the screen
      const say = (what: string) => found.push(`"${text.slice(0, 50)}" ${what}`);
      let sideways = false;
      for (let el: Element | null = parent; el && el !== document.body; el = el.parentElement) {
        const style = getComputedStyle(el);
        const box = el.getBoundingClientRect();
        if (box.width <= 2 || style.clipPath !== "none") break; // only for screen readers
        if (style.overflowX === "auto" || style.overflowX === "scroll") sideways = true;
        const holds = el.matches("button, .button, select, .plate, .seat-chip, .badge") || style.overflowX === "hidden";
        if (holds && !sideways && (words.left < box.left - 1 || words.right > box.right + 1)) say(`is wider than its ${el.tagName.toLowerCase()}.${el.className}`);
        if (el.matches("button:not(.term), .button") && (words.top < box.top - 1 || words.bottom > box.bottom + 1)) say(`is taller than its button .${el.className}`);
      }
      if (!sideways && (words.left < -1 || words.right > innerWidth + 1)) say("runs off the screen");
    }
    return [...new Set(found)];
  });
}

for (const [i, code] of CODES.entries()) {
  test(`every main screen fits in ${code}`, async ({ page }) => {
    const words = texts(code);
    const crashes: string[] = [];
    page.on("pageerror", (e) => crashes.push(e.message));
    const seen: string[] = [];
    const check = async (name: string) => {
      await page.locator("h1").first().waitFor({ state: "attached" });
      for (const [size, viewport] of Object.entries(SIZES)) {
        await page.setViewportSize(viewport);
        await page.evaluate(() => document.fonts.ready);
        await page.evaluate(() => Promise.allSettled(document.getAnimations().map((a) => a.finished)));
        for (const problem of [...(await spills(page)), ...(await problems(page))]) seen.push(`${name}, ${size}: ${problem}`);
        await page.screenshot({ path: `screenshots/lang-${code}-${size}-${name}.png`, fullPage: true });
      }
      await page.setViewportSize(SIZES.phone);
    };

    await openSemester(page);
    const players = [0, 1, 2].map((n) => FIRST + i * 3 + n);
    for (const n of [...players].reverse()) await signInAs(page, n);
    const ids = players.map((n) => `test-player-${n}`);
    const send = (path: string, body: unknown, method = "POST") =>
      page.evaluate(
        async ([url, text, how]) => {
          const answer = await fetch(url!, { method: how!, body: text! });
          return answer.ok ? ((await answer.json().catch(() => null)) as never) : Promise.reject(new Error(`${url} ${answer.status} ${await answer.text()}`));
        },
        [path, JSON.stringify(body), method],
      );
    await send("/api/me", { language: code }, "PATCH");
    const uuid = crypto.randomUUID();
    await send("/api/ledger", { type: "record", game: uuid, place: "", players: ids.map((id, n) => ({ id, boughtIn: 1000, stack: [2500, 500, 0][n] })) });

    for (const [path, name] of [["/", "play"], ["/new", "new"], ["/new?place=together", "have"], ["/new/setup", "setup"], ["/new/table?mode=online", "open"], ["/new/record", "record"], ["/help", "help"], ["/you", "you"], ["/ledger", "ledger"], ["/ledger/debts", "debts"], ["/ledger/check", "check"], ["/ledger/history", "history"], ["/ledger/leaders", "leaders"], ["/practice", "practice"]] as const) {
      await page.goto(path);
      await check(name);
    }
    await expect(page.locator("html")).toHaveAttribute("lang", code);
    await expect(page.getByText(words["practice.preflop.title"]!).first()).toBeAttached();

    // A hand on one phone, with every sheet that has much text.
    const { game } = (await send("/api/games", { mode: "real-cards-one-phone", players: ids, firstDealer: ids[0], buyIn: 500, blinds: { smallBlind: 5, bigBlind: 10, ante: 0 }, place: "", tournament: null, straddles: false, twice: false, voice: false })) as { game: { id: string } };
    await page.goto(`/game/${game.id}`);
    await check("game");
    await page.getByRole("button", { name: words["between.deal"]!.replace("{number}", "1") }).click();
    await page.getByRole("button", { name: words["act.raise"]!, exact: true }).click();
    await check("raise");
    await page.getByRole("button", { name: words["act.fold"]!, exact: true }).or(page.getByRole("button", { name: words["back"]!, exact: true })).first().click();
    await page.getByRole("button", { name: words["game.menu"]! }).click();
    await check("menu");
    await page.goto(`/game/${game.id}`);
    await page.locator(".plate").first().waitFor();
    for (let n = 0; n < 2; n++) await page.getByRole("button", { name: words["act.fold"]!, exact: true }).click({ timeout: 3000 }).catch(() => {});

    // A finished game and its picture.
    await page.goto("/ledger/games");
    await page.locator("a[href^='/ledger/game/']").first().click();
    await page.locator("canvas").waitFor();
    await check("result");

    expect(crashes).toEqual([]);
    expect([...new Set(seen)]).toEqual([]);
  });
}

test("the last language chosen wins, even when an earlier one arrives later", async ({ page }) => {
  await signInAs(page, 85);
  await page.goto("/you");
  await page.route(/assets\/hi-.*\.js/, async (route) => {
    await new Promise((go) => setTimeout(go, 1500));
    await route.continue();
  });
  const late = page.waitForResponse(/assets\/hi-.*\.js/);
  const menu = page.locator("select").first();
  await menu.selectOption("hi");
  await menu.selectOption("en");
  await late;
  await expect.poll(() => page.evaluate(async () => ((await (await fetch("/api/me")).json()) as { user: { language: string } }).user.language)).toBe("en");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("You");
});

test("a language that cannot be fetched leaves the site working in English", async ({ page }) => {
  await signInAs(page, 86);
  await page.evaluate(() => fetch("/api/me", { method: "PATCH", body: JSON.stringify({ language: "fr" }) }));
  await page.route(/assets\/fr-.*\.js/, (route) => route.abort());
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /^Hello/ })).toBeVisible();
});
