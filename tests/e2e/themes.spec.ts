import { expect, test, type Page } from "@playwright/test";
import { THEMES } from "../../src/shared/config";
import { SIZES, signInAs } from "./helpers";

/**
 * Reads the colours the browser really drew. For each piece of text, finds the nearest painted
 * background behind it and returns any pair below WCAG AA.
 */
async function problems(page: Page): Promise<string[]> {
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
    if (checked < 4) found.push(`only ${checked} texts were checked`);

    if (document.documentElement.scrollWidth > innerWidth) found.push(`page is ${document.documentElement.scrollWidth}px wide`);
    for (const el of document.querySelectorAll("button, select, .button, .google-button, nav a, input, label.theme")) {
      const box = el.getBoundingClientRect();
      if (box.height < 44) found.push(`"${el.textContent}" is only ${box.height}px tall`);
      if (box.left < 0 || box.right > innerWidth) found.push(`"${el.textContent}" runs off the side`);
    }
    return found;
  });
}

for (const [size, viewport] of Object.entries(SIZES)) {
  for (const [i, theme] of THEMES.entries()) {
    test(`${theme} at ${viewport.width}px`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await page.goto("/");
      await page.evaluate((t) => localStorage.setItem("pokerwise.theme", t), theme);
      await page.goto("/?signin=not_iitr");
      await page.getByRole("alert").waitFor();
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
      await page.evaluate(() => document.fonts.ready);
      expect(await problems(page)).toEqual([]);
      await page.screenshot({ path: `screenshots/${size}-${theme}-refused.png`, fullPage: true });

      await signInAs(page, i + 1);
      const saved = await page.evaluate(
        async (body) => (await fetch("/api/me", { method: "PATCH", body: JSON.stringify(body) })).status,
        { theme, nickname: "Queen of Spades" },
      );
      expect(saved).toBe(200);
      for (const path of ["/", "/ledger", "/you", "/privacy"]) {
        await page.goto(path);
        await page.getByRole("heading", { level: 1 }).waitFor();
        await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
        await page.evaluate(() => document.fonts.ready);
        expect(await problems(page), path).toEqual([]);
        await page.screenshot({ path: `screenshots/${size}-${theme}-${path.slice(1) || "play"}.png`, fullPage: true });
      }
    });
  }
}
