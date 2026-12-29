import { useSyncExternalStore } from "react";

const KEY = "pokerwise.hints";
const listeners = new Set<() => void>();
let on = read();

function read(): boolean {
  try {
    return localStorage.getItem(KEY) !== "off";
  } catch {
    return true;
  }
}

export function setHints(next: boolean): void {
  on = next;
  try {
    localStorage.setItem(KEY, next ? "on" : "off");
  } catch {
    // Storage is blocked. The choice lasts until the page closes.
  }
  for (const tell of listeners) tell();
}

/** Whether to explain what each button does. On until someone turns it off. */
export const useHints = () =>
  useSyncExternalStore(
    (tell) => {
      listeners.add(tell);
      return () => listeners.delete(tell);
    },
    () => on,
  );
