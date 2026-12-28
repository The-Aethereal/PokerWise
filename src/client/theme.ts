import type { Theme } from "../shared/config";

export function applyTheme(theme: Theme): void {
  const root = document.documentElement;
  root.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", getComputedStyle(root).getPropertyValue("--bg").trim());
  try {
    localStorage.setItem("pokerwise.theme", theme); // read by public/theme.js on the next visit
  } catch {
    // Storage is blocked. The choice is still saved to the account.
  }
}
