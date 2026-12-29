/**
 * Letters our two main fonts do not have. Each script is fetched only when someone chooses a language
 * that needs it, and Japanese only in the small pieces a page really uses.
 */
const SCRIPTS: Record<string, { family: string; load: () => Promise<unknown> }> = {
  Deva: { family: "Noto Sans Devanagari Variable", load: () => import("@fontsource-variable/noto-sans-devanagari") },
  Gujr: { family: "Noto Sans Gujarati Variable", load: () => import("@fontsource-variable/noto-sans-gujarati") },
  Beng: { family: "Noto Sans Bengali Variable", load: () => import("@fontsource-variable/noto-sans-bengali") },
  Guru: { family: "Noto Sans Gurmukhi Variable", load: () => import("@fontsource-variable/noto-sans-gurmukhi") },
  Jpan: { family: "Noto Sans JP Variable", load: () => import("@fontsource-variable/noto-sans-jp") },
};

const scriptOf = (language: string) => new Intl.Locale(language).maximize().script ?? "Latn";

export async function useScript(language: string): Promise<void> {
  const script = SCRIPTS[scriptOf(language)];
  document.documentElement.style.setProperty("--script", script ? `"${script.family}"` : "");
  document.documentElement.classList.toggle("tall-script", Boolean(script));
  await script?.load().catch(() => {}); // the phone's own font does the job until the next visit
}

/** For drawing on a canvas, which does not follow the page's styles. */
export const scriptFamily = () => getComputedStyle(document.documentElement).getPropertyValue("--script").trim();
