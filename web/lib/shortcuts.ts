// Keyboard shortcuts of the website. One guard for all of them, so typing in a field never triggers one.
import { useEffect, useRef } from "react";

export const SHORTCUTS_OPEN = "tg-shortcuts-open";
const OFF_KEY = "tg-shortcuts-off";

export const shortcutsOn = () => {
  try {
    return localStorage.getItem(OFF_KEY) !== "1";
  } catch {
    return true;
  }
};
export const setShortcutsOn = (on: boolean) => {
  try {
    if (on) localStorage.removeItem(OFF_KEY);
    else localStorage.setItem(OFF_KEY, "1");
  } catch {}
};

type KeyInfo = Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "altKey">;
type Focus = { tag: string; type?: string; editable?: boolean; chart?: boolean };

/** The key to act on, or null when the focused thing needs the key itself (a text field, a button's Space, a slider's arrows). */
export function shortcutKey(e: KeyInfo, at: Focus): string | null {
  if (e.ctrlKey || e.metaKey || e.altKey) return null;
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  const tag = at.tag.toUpperCase();
  const control = tag === "INPUT" && (at.type === "range" || at.type === "checkbox");
  if (at.editable || tag === "TEXTAREA" || tag === "SELECT" || (tag === "INPUT" && !control)) return null;
  if (key === " " && (control || tag === "BUTTON" || tag === "A" || tag === "SUMMARY")) return null;
  if (key.startsWith("Arrow") && (control || at.chart)) return null;
  return key;
}

export function focusOf(target: EventTarget | null): Focus {
  if (!(target instanceof HTMLElement || target instanceof SVGElement)) return { tag: "" };
  return {
    tag: target.tagName,
    type: target.getAttribute("type") ?? undefined,
    editable: target instanceof HTMLElement && target.isContentEditable,
    chart: !!target.closest(".recharts-wrapper"),
  };
}

/** Shortcuts of one page. They rest while a dialog is open. */
export function useShortcuts(keys: Record<string, () => void>) {
  const latest = useRef(keys);
  useEffect(() => {
    latest.current = keys;
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || !shortcutsOn() || document.querySelector("dialog[open]")) return;
      const key = shortcutKey(e, focusOf(e.target));
      const run = key === null || !Object.hasOwn(latest.current, key) ? undefined : latest.current[key];
      if (!run) return;
      e.preventDefault();
      run();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}
