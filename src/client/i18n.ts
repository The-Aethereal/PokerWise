import { useSyncExternalStore } from "react";
import { useScript } from "./fonts";
import { DEFAULT_LANGUAGE } from "../shared/config";
import english from "./languages/en.json";

export type TextKey = keyof typeof english;
type Texts = Partial<Record<TextKey, string>>;

// Every file in languages/ is a language. Adding one needs no other change.
const files = import.meta.glob<Texts>(["./languages/*.json", "!./languages/en.json"], { import: "default" });
const names = import.meta.glob<string>("./languages/*.json", { import: "languageName", eager: true });
const codeOf = (path: string) => path.slice("./languages/".length, -".json".length);

export const LANGUAGES = Object.entries(names).map(([path, name]) => ({ code: codeOf(path), name }));

let current: Texts = english;
let currentCode: string = DEFAULT_LANGUAGE;
const listeners = new Set<() => void>();

export async function setLanguage(code: string): Promise<void> {
  if (code === currentCode) return;
  const load = files[`./languages/${code}.json`];
  current = load ? await load() : english;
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

/** Whole numbers the way the reader's language writes them. */
export const chips = (n: number) => new Intl.NumberFormat(currentCode).format(n);
export const signed = (n: number) => new Intl.NumberFormat(currentCode, { signDisplay: "exceptZero" }).format(n);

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
