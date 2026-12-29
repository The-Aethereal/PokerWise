import { expect, type Page } from "@playwright/test";
import { THEMES } from "../../src/shared/config";

export const SIZES = { phone: { width: 360, height: 740 }, laptop: { width: 1440, height: 900 } } as const;

/** Forty invented players exist. Each test file uses its own, so tests can run side by side. */
export async function signInAs(page: Page, player: number): Promise<void> {
  // The welcome cards have a test of their own.
  await page.addInitScript(() => {
    if (location.protocol.startsWith("http")) localStorage.setItem("pokerwise.intro", "seen");
  });
  await page.goto(`/auth/test-login?player=${player}`);
  await page.getByRole("heading", { level: 1 }).waitFor();
}

/**
 * Reads the colours the browser really drew. For each piece of text, finds the nearest painted
 * background behind it and returns any pair below WCAG AA.
 * Also reports small buttons, sideways scrolling and seats that overlap.
 */
export async function problems(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const canvas = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
    const rgba = (css: string) => {
      canvas.clearRect(0, 0, 1, 1);
      canvas.fillStyle = css;
      canvas.fillRect(0, 0, 1, 1);
      return [...canvas.getImageData(0, 0, 1, 1).data];
    };
    const light = (c: number[]) => {
      const [r, g, b] = c.slice(0, 3).map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    const ratio = (a: number[], b: number[]) => (Math.max(light(a), light(b)) + 0.05) / (Math.min(light(a), light(b)) + 0.05);
    const behind = (start: Element | null): number[][] => {
      for (let el = start; el; el = el.parentElement) {
        const style = getComputedStyle(el);
        // Every stop of a gradient counts, so the worst place is checked.
        const stops = style.backgroundImage.match(/(?:oklab|oklch|rgba?|color)\([^)]*\)|#[0-9a-f]+/gi);
        if (stops) return stops.map(rgba);
        const colour = rgba(style.backgroundColor);
        if (colour[3] === 255) return [colour];
      }
      return [[0, 0, 0, 255]];
    };
    const found: string[] = [];
    let checked = 0;
    for (const el of document.querySelectorAll<HTMLElement>("body *:not(svg, svg *)")) {
      const text = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent!.trim()).join("");
      if (!text && !el.matches("input[id], select")) continue;
      const style = getComputedStyle(el);
      const large = parseFloat(style.fontSize) >= 24;
      const worst = Math.min(...behind(el).map((b) => ratio(rgba(style.color), b)));
      checked++;
      if (worst < (large ? 3 : 4.5)) found.push(`"${text}" has contrast ${worst.toFixed(2)}`);
      if (el.matches("input, select") && ratio(rgba(style.borderTopColor), behind(el.parentElement!)[0]!) < 3) found.push(`${el.id} border is too faint`);
    }
    for (const font of ["Instrument Sans Variable", "Young Serif"]) {
      if (![document.body, ...document.querySelectorAll("h1")].some((el) => getComputedStyle(el).fontFamily.includes(font))) found.push(`${font} is not in use`);
    }
    if (checked < 4) found.push(`only ${checked} texts were checked`);

    if (document.documentElement.scrollWidth > innerWidth) found.push(`page is ${document.documentElement.scrollWidth}px wide`);
    for (const el of document.querySelectorAll("button:not(.term), select, .button, .google-button, nav a, input:not([role=switch]), label.theme, label.toggle")) {
      const box = el.getBoundingClientRect();
      if (box.width === 0 && box.height === 0) continue; // not on screen right now
      if (box.height < 44) found.push(`"${el.textContent}" is only ${box.height}px tall`);
      if (box.left < 0 || box.right > innerWidth) found.push(`"${el.textContent}" runs off the side`);
    }
    const plates = [...document.querySelectorAll(".plate")].map((el) => ({ el, box: el.getBoundingClientRect() }));
    plates.forEach((a, i) => {
      for (const b of plates.slice(i + 1)) {
        if (a.box.left < b.box.right && b.box.left < a.box.right && a.box.top < b.box.bottom && b.box.top < a.box.bottom) found.push(`"${a.el.textContent}" overlaps "${b.el.textContent}"`);
      }
    });
    return found;
  });
}

/** Games need an open semester. Test player 1 is the admin; a refusal means one is open already. */
export async function openSemester(page: Page): Promise<void> {
  await signInAs(page, 1);
  await page.evaluate(() => fetch("/api/ledger", { method: "POST", body: JSON.stringify({ type: "startSemester", name: "Test term" }) }));
}

let shot = 0;
/** Checks and photographs the screen at both sizes in every theme. */
export async function look(page: Page, name: string) {
  shot++;
  await page.locator("h1").first().waitFor();
  await page.evaluate(() => document.fonts.ready);
  await expect(page.locator(".share [aria-disabled=true]")).toHaveCount(0); // the result image is drawn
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
