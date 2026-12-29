import { useSyncExternalStore } from "react";
import { useScript } from "./fonts";
import { DEFAULT_LANGUAGE } from "../shared/config";
import english from "./languages/en.json";

export type TextKey = keyof typeof english;
type Texts = Partial<Record<TextKey, string>>;

// Every file in languages/ is a language. Adding one needs no other change.
const files = import.meta.glob<Texts>(["./languages/*.json", "!./languages/en.json"], { import: "default" });
declare const __LANGUAGES__: { code: string; name: string }[];

export const LANGUAGES = __LANGUAGES__;

let current: Texts = english;
let currentCode: string = DEFAULT_LANGUAGE;
const listeners = new Set<() => void>();

let request = 0;

/** The latest choice wins, however slowly the files arrive. If one cannot be fetched, it is tried once more a little later. */
export async function setLanguage(code: string): Promise<void> {
  const mine = ++request;
  if (code === currentCode) return;
  const load = files[`./languages/${code}.json`];
  let texts: Texts = english;
  try {
    if (load) texts = await load();
  } catch (error) {
    setTimeout(() => mine === request && void setLanguage(code).catch(() => {}), 15_000);
    throw error;
  }
  if (mine !== request) return;
  current = texts;
  currentCode = load ? code : DEFAULT_LANGUAGE;
  document.documentElement.lang = currentCode;
  await useScript(currentCode);
  for (const tell of listeners) tell();
}

export function translate(key: TextKey, values: Record<string, string | number> = {}): string {
  const text = current[key] ?? english[key];
  return text.replace(/\{(\w+)\}/g, (whole, name: string) => {
    const value = values[name];
    return value === undefined ? whole : typeof value === "number" ? chips(value) : value;
  });
}

export const currentLanguage = () => currentCode;

/**
 * For numbers and dates. Browsers do not know Haryanvi, so it borrows Hindi, and every language uses the
 * digits printed on the chips and cards, because amounts are typed with those too.
 */
const locale = () => `${currentCode === "bgc" ? "hi" : currentCode}-u-nu-latn`;

/** Whole numbers the way the reader's language writes them. */
export const chips = (n: number) => new Intl.NumberFormat(locale()).format(n);
export const signed = (n: number) => new Intl.NumberFormat(locale(), { signDisplay: "exceptZero" }).format(n);

/** Dates and times. English here is written the Indian way: day before month. */
export const showDate = (at: number, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat(currentCode === "en" ? "en-IN" : locale(), options).format(at);

/** Re-renders the component when the language changes. */
export function useText(): typeof translate {
  useSyncExternalStore(
    (tell) => {
      listeners.add(tell);
      return () => listeners.delete(tell);
    },
    () => currentCode,
  );
  return translate;
}
