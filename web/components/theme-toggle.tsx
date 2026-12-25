"use client";

import { Moon, Sun } from "lucide-react";
import { useEffect, useState } from "react";

/** Switches the theme and remembers it. Buttons on screen follow by watching the class. */
export function toggleTheme() {
  const next = !document.documentElement.classList.contains("dark");
  document.documentElement.classList.toggle("dark", next);
  try {
    localStorage.setItem("tg-theme", next ? "dark" : "light");
  } catch {}
}

export function ThemeToggle() {
  const [dark, setDark] = useState(false);
  useEffect(() => {
    const read = () => setDark(document.documentElement.classList.contains("dark"));
    read();
    const obs = new MutationObserver(read);
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => obs.disconnect();
  }, []);

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={dark ? "Switch to light theme" : "Switch to dark theme"}
      className="flex h-11 w-11 items-center justify-center rounded-md text-ink transition-colors hover:bg-surface-2"
    >
      {dark ? <Sun size={20} aria-hidden /> : <Moon size={20} aria-hidden />}
    </button>
  );
}

/** Reads chart colours from CSS variables and updates when the theme changes. */
export function useCssColors<T extends string>(names: readonly T[]): Record<T, string> {
  const read = () =>
    Object.fromEntries(
      names.map((n) => [
        n,
        typeof window === "undefined" ? "#888" : getComputedStyle(document.documentElement).getPropertyValue(`--${n}`).trim(),
      ]),
    ) as Record<T, string>;
  const [colors, setColors] = useState<Record<T, string>>(() => Object.fromEntries(names.map((n) => [n, "#888"])) as Record<T, string>);
  useEffect(() => {
    setColors(read());
    const obs = new MutationObserver(() => setColors(read()));
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => obs.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return colors;
}
