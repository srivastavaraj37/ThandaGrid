"use client";

import { useEffect, useRef } from "react";

const GAP = 32; // pixels between two dots
const REACH = 190; // how far the cursor bends the grid

/**
 * A quiet grid of dots behind a dark section. It swells softly around the cursor, a little behind it, and a "ripple"
 * event (detail: x and y on the page) sends one wave through it. Without a mouse, or with less motion, it stands still.
 */
export function DotField() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const cv = ref.current!;
    const host = cv.parentElement!;
    const ctx = cv.getContext("2d")!;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const at = { x: 0, y: 0, on: 0 };
    const aim = { x: 0, y: 0, on: 0 };
    let waves: { x: number; y: number; t: number }[] = [];
    let W = 0;
    let H = 0;
    let frame = 0;

    const paint = (t: number) => {
      frame = 0;
      at.x += (aim.x - at.x) * 0.11;
      at.y += (aim.y - at.y) * 0.11;
      at.on += (aim.on - at.on) * 0.07;
      waves = waves.filter((w) => t - w.t < 1700);
      ctx.clearRect(0, 0, W, H);
      if (at.on > 0.01) {
        const light = ctx.createRadialGradient(at.x, at.y, 0, at.x, at.y, 420);
        light.addColorStop(0, `rgba(64,190,140,${0.17 * at.on})`);
        light.addColorStop(1, "rgba(64,190,140,0)");
        ctx.fillStyle = light;
        ctx.fillRect(at.x - 420, at.y - 420, 840, 840);
      }
      const off = { x: (W % GAP) / 2, y: (H % GAP) / 2 };
      for (let y = off.y; y <= H; y += GAP)
        for (let x = off.x; x <= W; x += GAP) {
          const dx = x - at.x;
          const dy = y - at.y;
          const d = Math.hypot(dx, dy);
          let k = d < REACH ? (1 - d / REACH) ** 2 * (3 - 2 * (1 - d / REACH)) * at.on : 0;
          let px = d ? (dx / d) * k * 13 : 0;
          let py = d ? (dy / d) * k * 13 : 0;
          for (const w of waves) {
            const age = (t - w.t) / 1700;
            const wd = Math.hypot(x - w.x, y - w.y) || 1;
            const ring = Math.exp(-(((wd - age * 1150) / 85) ** 2)) * (1 - age) ** 1.5;
            k = Math.min(1, k + ring);
            px += ((x - w.x) / wd) * ring * 12;
            py += ((y - w.y) / wd) * ring * 12;
          }
          ctx.fillStyle = `rgba(${Math.round(255 - 105 * k)},255,${Math.round(255 - 45 * k)},${0.1 + k * 0.6})`;
          ctx.beginPath();
          ctx.arc(x + px, y + py, 1 + k * 1.9, 0, Math.PI * 2);
          ctx.fill();
        }
      const busy = Math.abs(aim.x - at.x) + Math.abs(aim.y - at.y) > 0.4 || Math.abs(aim.on - at.on) > 0.01;
      if (busy || waves.length) go();
    };
    const go = () => {
      if (!frame) frame = requestAnimationFrame(paint);
    };
    const size = () => {
      const dpr = Math.min(1.5, devicePixelRatio || 1);
      W = host.clientWidth;
      H = host.clientHeight;
      cv.width = Math.round(W * dpr);
      cv.height = Math.round(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      go();
    };
    const move = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      const b = host.getBoundingClientRect();
      aim.x = e.clientX - b.left;
      aim.y = e.clientY - b.top;
      if (at.on < 0.02) Object.assign(at, { x: aim.x, y: aim.y });
      aim.on = 1;
      go();
    };
    const leave = () => {
      aim.on = 0;
      go();
    };
    const ripple = (e: Event) => {
      const { x, y } = (e as CustomEvent<{ x: number; y: number }>).detail;
      const b = host.getBoundingClientRect();
      waves.push({ x: x - b.left, y: y - b.top, t: performance.now() });
      go();
    };

    const resize = new ResizeObserver(size);
    resize.observe(host);
    if (!still) {
      host.addEventListener("pointermove", move);
      host.addEventListener("pointerleave", leave);
      host.addEventListener("ripple", ripple);
    }
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      host.removeEventListener("pointermove", move);
      host.removeEventListener("pointerleave", leave);
      host.removeEventListener("ripple", ripple);
    };
  }, []);

  return <canvas ref={ref} aria-hidden className="pointer-events-none absolute inset-0 h-full w-full" />;
}
