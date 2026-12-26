"use client";

// The evening of 1,000 simulated homes, drawn as a city. A building is as tall as the AC load at its time with
// ThandaGrid; the outlined floors on top are the load without it. Windows come on as the evening passes.
import { useEffect, useRef, useState } from "react";
import { clockLabel } from "@/lib/format";
import curve from "@/lib/site/evening-curve.json";

const WITHOUT = curve.without.kw;
const WITH = curve.with.kw;
const N = WITHOUT.length;
const END = (N - 1) * curve.step;
const TOP = 760; // kW at the top edge
const GROUND = 34; // px under the houses, for the street and the times
const LOW = 26; // px, the ground floor every house has

const DAY = { body: "#16382d", side: "#0f2a21", far: "rgb(120 52 38 / 0.28)", far2: "rgb(120 52 38 / 0.16)", street: "#0c211a", ghost: "#9c3413", ghostFill: "rgb(178 58 20 / 0.2)" };
const NIGHT = { body: "#1b2b28", side: "#121d1c", far: "rgb(130 165 175 / 0.13)", far2: "rgb(130 165 175 / 0.07)", street: "#060a0a", ghost: "rgb(255 122 69 / 0.9)", ghostFill: "rgb(255 122 69 / 0.09)" };
const LIGHTS = ["#ffd79a", "#ffc471", "#ffe6bd", "#bfe3f7"];

/** On a wide screen the evening starts to the right of the sign-in card's left edge, so the card never hides the saving.
 * The houses before 5 PM are only part of the picture, and the last hour runs off the edge. */
const startAt = (w: number) => (w >= 1024 ? w * 0.15 : 0);

/** The same city on every visit. */
function seeded(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface House {
  x: number;
  w: number;
  h: number;
  /** height without ThandaGrid */
  tall: number;
  at: number;
  roof: number;
  cols: number;
  rows: number;
  /** a colour per window, or -1 while dark */
  lit: number[];
}

function plan(w: number, h: number): House[] {
  const rnd = seeded(7);
  const houses: House[] = [];
  const unit = w / (N - 1);
  const full = h - GROUND - LOW;
  const wide = Math.max(2, Math.round(34 / unit));
  const start = startAt(w);
  for (let i = -Math.ceil(start / unit); i < N - 1 && start + i * unit < w; ) {
    const n = Math.min(i < 0 ? -i : N - 1 - i, Math.max(2, wide + Math.floor(rnd() * 3) - 1));
    const at = i < 0 ? -1 : Math.min(N - 1, i + Math.floor(n / 2));
    const height = LOW + (at < 0 ? rnd() * 46 : (WITH[at] / TOP) * full);
    const width = n * unit - 2;
    const cols = Math.max(1, Math.floor((width - 6) / 11));
    const rows = Math.max(1, Math.floor((height - 12) / 15));
    houses.push({
      x: start + i * unit + 1,
      w: width,
      h: height,
      tall: at < 0 ? 0 : LOW + (WITHOUT[at] / TOP) * full,
      at,
      roof: Math.floor(rnd() * 5),
      cols,
      rows,
      lit: Array.from({ length: cols * rows }, () => (rnd() < 0.5 ? Math.floor(rnd() * LIGHTS.length) : -1)),
    });
    i += n;
  }
  return houses;
}

function far(c: CanvasRenderingContext2D, w: number, base: number, seed: number, tallest: number, shift: number) {
  const rnd = seeded(seed);
  for (let x = -40 + shift; x < w + 40; ) {
    const bw = 26 + rnd() * 58;
    const bh = tallest * (0.35 + rnd() * 0.65);
    c.fillRect(x, base - bh, bw, bh);
    x += bw + (rnd() < 0.25 ? 10 : 0);
  }
}

export function EveningCity() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const over = useRef<number | null>(null);
  const [read, setRead] = useState<{ x: number; y: number; at: number; right: boolean } | null>(null);
  const houses = useRef<House[]>([]);
  const [peak, setPeak] = useState<{ x: number; y: number } | null>(null);
  const [low, setLow] = useState<{ x: number; to: number; y: number } | null>(null);
  const [left, setLeft] = useState({ start: 0, w: 0 });
  const redraw = useRef<() => void>(() => {});

  useEffect(() => {
    const el = canvas.current!;
    const c = el.getContext("2d")!;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let w = 0;
    let h = 0;
    let frame = 0;
    let shift = 0;
    const born = performance.now();

    const paint = (now: number) => {
      frame = 0;
      const k = document.documentElement.classList.contains("dark") ? NIGHT : DAY;
      const past = still ? 1 : Math.min(1, (now - born) / 2600);
      const eased = 1 - (1 - past) ** 2;
      const base = h - GROUND;
      c.clearRect(0, 0, w, h);

      c.fillStyle = k.far2;
      far(c, w, base, 21, h * 0.46, shift * 5);
      c.fillStyle = k.far;
      far(c, w, base, 5, h * 0.3, shift * 10);

      for (const b of houses.current) {
        const on = b.at >= 0 && over.current === b.at;
        const y = base - b.h;
        // the floors the grid no longer has to carry
        if (b.tall > b.h + 4 && b.x / w < eased) {
          c.globalAlpha = Math.min(1, (eased - b.x / w) * 6) * (on ? 1 : 0.8);
          c.fillStyle = k.ghostFill;
          c.fillRect(b.x, base - b.tall, b.w, b.tall - b.h);
          c.strokeStyle = k.ghost;
          c.lineWidth = on ? 2 : 1;
          c.strokeRect(b.x + 0.5, base - b.tall + 0.5, b.w - 1, b.tall - b.h);
          c.globalAlpha = 1;
        }
        c.fillStyle = k.body;
        c.fillRect(b.x, y, b.w, b.h);
        c.fillStyle = k.side;
        c.fillRect(b.x + b.w - 4, y, 4, b.h);
        // roofs: a water tank, a stair room or an aerial
        c.fillStyle = k.body;
        if (b.roof === 0 && b.w > 18) {
          c.beginPath();
          c.roundRect(b.x + 5, y - 10, 11, 9, [4, 4, 1, 1]);
          c.fill();
          c.fillRect(b.x + 6, y - 2, 2, 2);
          c.fillRect(b.x + 13, y - 2, 2, 2);
        } else if (b.roof === 1) c.fillRect(b.x + b.w * 0.5, y - 7, b.w * 0.34, 7);
        else if (b.roof === 2) {
          c.fillRect(b.x + b.w * 0.6, y - 13, 1.5, 13);
          c.fillRect(b.x + b.w * 0.6 - 4, y - 11, 9.5, 1.5);
        }
        const gap = (b.w - 4) / b.cols;
        for (let i = 0; i < b.lit.length; i++) {
          const col = i % b.cols;
          const wx = b.x + gap * (col + 0.5) - 2.5;
          const colour = on && b.lit[i] < 0 ? 0 : b.lit[i];
          if (colour < 0 || wx / w > eased - ((i * 37) % 11) / 90) continue;
          c.globalAlpha = on ? 1 : 0.86;
          c.fillStyle = LIGHTS[colour];
          c.fillRect(wx, y + 9 + Math.floor(i / b.cols) * 15, 5, 7);
        }
        c.globalAlpha = 1;
      }
      c.fillStyle = k.street;
      c.fillRect(0, base, w, GROUND);
      if (past < 1) ask();
    };
    const ask = () => {
      if (!frame) frame = requestAnimationFrame(paint);
    };
    redraw.current = ask;

    const size = () => {
      const r = el.getBoundingClientRect();
      if (!r.width) return;
      const d = Math.min(2, window.devicePixelRatio || 1);
      w = r.width;
      h = r.height;
      el.width = Math.round(w * d);
      el.height = Math.round(h * d);
      c.setTransform(d, 0, 0, d, 0, 0);
      houses.current = plan(w, h);
      const top = houses.current.reduce((m, b) => (b.tall > m.tall ? b : m));
      setPeak({ x: top.x + top.w / 2, y: top.tall + GROUND + 10 });
      // the tallest house with ThandaGrid, and where the outlines first rise above it: its number stands left of them
      const real = houses.current.filter((b) => b.at >= 0);
      const roof = real.reduce((m, b) => (b.h > m.h ? b : m));
      setLow({ x: real.find((b) => b.tall > roof.h)!.x, to: roof.x + roof.w, y: roof.h + GROUND });
      setLeft({ start: startAt(w), w });
      ask();
    };
    const sized = new ResizeObserver(size);
    sized.observe(el);
    const theme = new MutationObserver(ask);
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });

    // now and then somebody comes home or goes to bed
    const life = still
      ? undefined
      : setInterval(() => {
          const b = houses.current[Math.floor(Math.random() * houses.current.length)];
          if (!b || document.hidden) return;
          const i = Math.floor(Math.random() * b.lit.length);
          b.lit[i] = b.lit[i] < 0 ? Math.floor(Math.random() * LIGHTS.length) : -1;
          ask();
        }, 260);
    const drift = (e: PointerEvent) => {
      if (still || e.pointerType !== "mouse") return;
      shift = 0.5 - e.clientX / window.innerWidth;
      ask();
    };
    window.addEventListener("pointermove", drift, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      clearInterval(life);
      sized.disconnect();
      theme.disconnect();
      window.removeEventListener("pointermove", drift);
    };
  }, []);

  const leave = () => {
    over.current = null;
    setRead(null);
    redraw.current();
  };
  const point = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - r.left;
    const b = houses.current.find((o) => x < o.x + o.w + 1);
    if (!b || b.at < 0) return leave();
    if (b.at === over.current) return;
    over.current = b.at;
    setRead({ x: b.x + b.w / 2, y: Math.max(b.tall, b.h) + GROUND + 14, at: b.at, right: b.x > r.width * 0.8 });
    redraw.current();
  };
  return (
    <div className="relative h-full w-full">
      <canvas
        ref={canvas}
        role="img"
        aria-label={`A city drawn from the AC load of 1,000 simulated homes from 5 PM to 2 AM. The tallest building with ThandaGrid stands for ${curve.with.peak.kw} kilowatts, and without it ${curve.without.peak.kw} kilowatts.`}
        onPointerMove={point}
        onPointerDown={point}
        onPointerLeave={leave}
        className="block h-full w-full touch-pan-y"
      />
      <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-1.5 h-6 text-base leading-6 text-white/85">
        {(left.w ? [120, 240, 360] : []).map((m) => (
          <span key={m} className="absolute -translate-x-1/2 whitespace-nowrap" style={{ left: left.start + (m / END) * left.w }}>
            {clockLabel(m).replace(":00", "")}
          </span>
        ))}
      </div>
      {peak && !read && (
        <p aria-hidden className="pointer-events-none absolute m-0 -translate-x-1/2 text-center leading-tight whitespace-nowrap max-xl:hidden" style={{ left: peak.x, bottom: peak.y }}>
          <b className="block text-3xl font-semibold">{curve.without.peak.kw} kW</b>
          <span className="text-lg">without ThandaGrid</span>
        </p>
      )}
      {low && !read && (
        <p
          aria-hidden
          className="pointer-events-none absolute m-0 border-b-2 border-dashed border-current pb-1.5 leading-tight whitespace-nowrap max-xl:hidden"
          style={{ left: low.x - 160, width: low.to - low.x + 160, bottom: low.y }}
        >
          <b className="block text-3xl font-semibold">{curve.with.peak.kw} kW</b>
          <span className="text-lg">with ThandaGrid</span>
        </p>
      )}
      {read && (
        <div
          className="pointer-events-none absolute rounded-lg bg-[#0b1213] px-3.5 py-2.5 leading-snug whitespace-nowrap text-white shadow-lg"
          style={{ left: read.x, bottom: read.y, transform: `translateX(${read.right ? "-88%" : "-50%"})` }}
        >
          <b className="block font-semibold">{clockLabel(read.at * curve.step)}</b>
          <span className="block">Without: {WITHOUT[read.at]} kW</span>
          <span className="block">With ThandaGrid: {WITH[read.at]} kW</span>
        </div>
      )}
    </div>
  );
}
