import type { Page } from "@playwright/test";

export const SIZES = { phone: { width: 360, height: 740 }, laptop: { width: 1440, height: 900 } } as const;

/** Six invented players exist. Each test file uses its own, so tests can run side by side. */
export async function signInAs(page: Page, player: number): Promise<void> {
  await page.goto(`/auth/test-login?player=${player}`);
  await page.getByRole("heading", { level: 1 }).waitFor();
}
