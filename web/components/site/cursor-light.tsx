"use client";

import { useEffect } from "react";

/** Tells `.lit` and `.tilt` elements where the cursor is, so CSS can light the spot under it. Mouse only. */
export function CursorLight() {
  useEffect(() => {
    if (!window.matchMedia("(hover: hover) and (pointer: fine)").matches) return;
    const move = (e: PointerEvent) => {
      const el = e.target instanceof Element ? e.target.closest<HTMLElement>(".lit, .tilt") : null;
      if (!el) return;
      const b = el.getBoundingClientRect();
      const x = (e.clientX - b.left) / b.width;
      const y = (e.clientY - b.top) / b.height;
      el.style.setProperty("--mx", `${x * 100}%`);
      el.style.setProperty("--my", `${y * 100}%`);
      el.style.setProperty("--tx", String(x * 2 - 1));
      el.style.setProperty("--ty", String(y * 2 - 1));
    };
    document.addEventListener("pointermove", move, { passive: true });
    return () => document.removeEventListener("pointermove", move);
  }, []);
  return null;
}
