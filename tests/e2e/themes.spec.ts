import { expect, test } from "@playwright/test";
import { THEMES } from "../../src/shared/config";
import { problems, SIZES, signInAs } from "./helpers";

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
