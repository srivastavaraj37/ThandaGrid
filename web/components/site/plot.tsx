"use client";

import { useState } from "react";
import { cn } from "@/lib/format";

export interface Series {
  name: string;
  color: string;
  values: (number | null)[];
  /** Fills down to the bottom, like the evening on the home page. */
  fill?: string;
  /** Holds each value until the next reading, for sensor data. */
  step?: boolean;
  dash?: string;
  /** Name written on the chart itself, at this position in the data. Below a filled line it stands inside the fill. */
  tag?: { at: number; below?: boolean; text?: string; big?: string; ink?: string; align?: "left" | "right" };
}

const H = 1000;

/** A chart that names its own lines. All measures share one scale; move over it to read any time. */
export function Plot({
  xs,
  series,
  range: [lo, hi],
  grid,
  unit,
  ticks,
  band,
  now,
  time,
  format,
  label,
  className,
}: {
  xs: number[];
  series: Series[];
  range: [number, number];
  /** Values with a line across the chart. The top one also names the unit. */
  grid: number[];
  unit: string;
  /** A minor tick is left out on a phone. */
  ticks: { x: number; label: string; minor?: boolean }[];
  band?: { from: number; to: number; label: string };
  /** A time to point at while nobody hovers. */
  now?: number;
  time: (x: number) => string;
  format: (v: number) => string;
  label: string;
  className?: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const x0 = xs[0];
  const span = xs[xs.length - 1] - x0 || 1;
  const px = (x: number) => ((x - x0) / span) * 100;
  const py = (v: number) => ((v - lo) / (hi - lo)) * 100;
  const nearest = (x: number) => {
    let a = 0;
    let b = xs.length - 1;
    while (b - a > 1) {
      const m = (a + b) >> 1;
      if (xs[m] <= x) a = m;
      else b = m;
    }
    return x - xs[a] < xs[b] - x ? a : b;
  };
  const read = (e: React.PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    setHover(nearest(x0 + ((e.clientX - box.left) / box.width) * span));
  };
  const at = hover ?? (now === undefined ? null : nearest(now));

  const path = (s: Series, area: boolean) => {
    let d = "";
    let from: number | null = null;
    s.values.forEach((v, i) => {
      if (v === null) {
        if (area && from !== null) d += `V${H}H${from}Z`;
        from = null;
        return;
      }
      const x = px(xs[i]) * 10;
      const y = H - py(v) * 10;
      if (from === null) {
        d += `M${x.toFixed(1)} ${y.toFixed(1)}`;
        from = x;
      } else d += s.step ? `H${x.toFixed(1)}V${y.toFixed(1)}` : `L${x.toFixed(1)} ${y.toFixed(1)}`;
    });
    if (area && from !== null) d += `V${H}H${from}Z`;
    return d;
  };

  return (
    <div className="pl-12 md:pl-14">
      <div
        role="img"
        aria-label={label}
        onPointerMove={read}
        onPointerDown={read}
        onPointerLeave={() => setHover(null)}
        className={cn("relative cursor-crosshair touch-pan-y select-none", className)}
      >
        {band && (
          <div className="absolute inset-y-0 bg-[var(--chart-peak)]" style={{ left: `${px(band.from)}%`, width: `${px(band.to) - px(band.from)}%` }}>
            <span className="absolute top-2 left-3 font-semibold whitespace-nowrap text-ink-soft">{band.label}</span>
          </div>
        )}
        {grid.map((g, i) => (
          <div key={g} aria-hidden className="absolute right-0 -left-12 border-t border-line md:-left-14" style={{ bottom: `${py(g)}%` }}>
            <span className="absolute top-0.5 left-0 text-base text-ink-soft">
              {format(g)}
              {i === grid.length - 1 && ` ${unit}`}
            </span>
          </div>
        ))}
        <svg viewBox={`0 0 ${H} ${H}`} preserveAspectRatio="none" aria-hidden className="absolute inset-0 h-full w-full overflow-visible">
          {series.map((s) => (
            <g key={s.name}>
              {s.fill && <path d={path(s, true)} fill={s.fill} />}
              <path d={path(s, false)} fill="none" stroke={s.color} strokeWidth={3} strokeDasharray={s.dash} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
            </g>
          ))}
        </svg>
        {hover === null &&
          series.map((s) => {
            const v = s.tag && s.values[s.tag.at];
            if (!s.tag || v === null || v === undefined) return null;
            // a name never sits under the line that points at the time
            const line = at === null ? null : px(xs[at]);
            const near = line !== null && Math.abs(line - px(xs[s.tag.at])) < 14;
            return (
              <p
                key={s.name}
                aria-hidden
                className={cn(
                  "pointer-events-none absolute m-0 leading-tight whitespace-nowrap",
                  near ? "pl-3" : s.tag.align === "left" ? "" : s.tag.align === "right" ? "-translate-x-full text-right" : "-translate-x-1/2 text-center",
                )}
                style={{ left: `${near ? line : px(xs[s.tag.at])}%`, color: s.tag.ink, ...(s.tag.below && s.fill ? { bottom: `${py(v) * 0.42}%` } : s.tag.below ? { top: `calc(${100 - py(v)}% + 1rem)` } : { bottom: `calc(${py(v)}% + 0.5rem)` }) }}
              >
                {s.tag.big && <b className="block text-2xl font-semibold sm:text-3xl md:text-4xl">{s.tag.big}</b>}
                <span className={s.tag.big ? "text-base" : "font-semibold"}>{s.tag.text ?? s.name}</span>
              </p>
            );
          })}
        {at !== null && (
          <>
            <span aria-hidden className={cn("absolute inset-y-0 w-px bg-ink", hover === null && "opacity-45")} style={{ left: `${px(xs[at])}%` }} />
            {series.map((s) => {
              const v = s.values[at];
              return v === null ? null : (
                <span
                  key={s.name}
                  aria-hidden
                  className="absolute h-3.5 w-3.5 -translate-x-1/2 translate-y-1/2 rounded-full border-2 border-canvas"
                  style={{ left: `${px(xs[at])}%`, bottom: `${py(v)}%`, background: s.color }}
                />
              );
            })}
          </>
        )}
        {hover !== null && (
          <div
            className="pointer-events-none absolute top-0 z-10 rounded-md bg-ink px-3 py-2 leading-snug whitespace-nowrap text-canvas"
            style={px(xs[hover]) > 58 ? { right: `calc(${100 - px(xs[hover])}% + 12px)` } : { left: `calc(${px(xs[hover])}% + 12px)` }}
          >
            <b className="block font-semibold">{time(xs[hover])}</b>
            {series.map((s) => {
              const v = s.values[hover];
              return v === null ? null : (
                <span key={s.name} className="flex items-center gap-2">
                  <span aria-hidden className="h-2.5 w-2.5 rounded-full border border-canvas" style={{ background: s.color }} />
                  {s.name}: {format(v)} {unit}
                </span>
              );
            })}
          </div>
        )}
      </div>
      <div aria-hidden className="relative h-9 border-t-2 border-ink text-base text-ink-soft">
        {ticks.map((t) => {
          const p = px(t.x);
          return (
            <span key={t.x} className={cn("absolute top-1.5 whitespace-nowrap", t.minor && "max-sm:hidden", p > 97 ? "-translate-x-full" : p > 3 && "-translate-x-1/2")} style={{ left: `${p}%` }}>
              {t.label}
            </span>
          );
        })}
      </div>
    </div>
  );
}
