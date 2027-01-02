"use client";

import { useState } from "react";
import curve from "@/lib/site/evening-curve.json";
import { clockLabel, cn } from "@/lib/format";

const N = curve.without.kw.length;
const END = (N - 1) * curve.step;
const TOP = 800; // kW at the top edge of the picture
const pct = (minute: number) => (minute / END) * 100;
const up = (kw: number) => (kw / TOP) * 100;

const line = (kw: number[]) => kw.map((v, i) => `${i ? "L" : "M"}${i} ${TOP - v}`).join("");
const area = (kw: number[]) => `${line(kw)}L${N - 1} ${TOP}L0 ${TOP}Z`;

/** One hot evening on Feeder 1, with and without ThandaGrid. Move over it to read any time. */
export function EveningChart({ plot = "h-[min(62vw,27rem)] min-h-56 md:min-h-64" }: { plot?: string }) {
  const [at, setAt] = useState<number | null>(null);
  const { without, with: tg, help } = curve;

  const read = (e: React.PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    setAt(Math.min(N - 1, Math.max(0, Math.round(((e.clientX - box.left) / box.width) * (N - 1)))));
  };

  return (
    <div className="pt-12 text-dusk-ink md:pt-14 lg:pt-0">
      <div
        role="img"
        aria-label={`AC load of 1,000 simulated homes from 5 PM to 2 AM. Without ThandaGrid it peaks at ${without.peak.kw} kilowatts at ${clockLabel(without.peak.at)}. With ThandaGrid it peaks at ${tg.peak.kw} kilowatts, and at ${help.peak.kw} if every home helps.`}
        onPointerMove={read}
        onPointerDown={read}
        onPointerLeave={() => setAt(null)}
        className={cn("relative mx-[1.125rem] cursor-crosshair touch-pan-y select-none md:mx-0", plot)}
      >
        <svg viewBox={`0 0 ${N - 1} ${TOP}`} preserveAspectRatio="none" className="chart-draw absolute inset-0 h-full w-full" aria-hidden>
          <defs>
            {(["heat", "calm"] as const).map((c) => (
              <linearGradient key={c} id={`fill-${c}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor={`var(--${c}-top)`} />
                <stop offset="1" stopColor={`var(--${c}-low)`} />
              </linearGradient>
            ))}
          </defs>
          <path d={area(without.kw)} fill="url(#fill-heat)" />
          <path d={line(without.kw)} fill="none" stroke="var(--heat-edge)" strokeWidth={2.5} vectorEffect="non-scaling-stroke" />
          <path d={area(tg.kw)} fill="var(--dusk)" />
          <path d={area(tg.kw)} fill="url(#fill-calm)" />
          <path d={line(tg.kw)} fill="none" stroke="var(--calm-edge)" strokeWidth={2.5} vectorEffect="non-scaling-stroke" />
          <path d={line(help.kw)} fill="none" stroke="#fff" strokeOpacity={0.85} strokeWidth={2} strokeDasharray="7 7" vectorEffect="non-scaling-stroke" />
        </svg>

        {at === null ? (
          <>
            <p className="chart-label absolute m-0 leading-tight whitespace-nowrap max-md:-translate-x-1/2 max-md:text-center md:pl-3" style={{ left: `${pct(without.peak.at)}%`, bottom: `${up(without.peak.kw) + 1}%` }}>
              <b className="block text-3xl font-semibold sm:text-4xl">{without.peak.kw} kW</b>
              <span className="text-base">without ThandaGrid</span>
            </p>
            <div className="chart-label absolute -translate-x-1/2 pt-10 text-center md:pt-8 leading-tight text-white" style={{ left: `${pct(tg.peak.at)}%`, top: `${100 - up(help.kw[Math.round(tg.peak.at / curve.step)])}%` }}>
              <p className="m-0">
                <b className="block text-3xl font-semibold sm:text-4xl">{tg.peak.kw} kW</b>
                <span className="text-base">with ThandaGrid</span>
              </p>
              <p className="m-0 mt-3 text-base whitespace-nowrap max-md:mt-2">
                <span aria-hidden className="mr-2 inline-block w-6 border-t-2 border-dashed border-white align-middle" />
                <b className="font-semibold">{help.peak.kw} kW</b> if every home helps
              </p>
            </div>
          </>
        ) : (
          <>
            <span aria-hidden className="chart-beam" style={{ left: `${pct(at * curve.step)}%` }} />
            {[without.kw[at], tg.kw[at]].map((kw, i) => (
              <span key={i} aria-hidden className="absolute h-3 w-3 -translate-x-1/2 translate-y-1/2 rounded-full border-2 border-dusk bg-dusk-ink" style={{ left: `${pct(at * curve.step)}%`, bottom: `${up(kw)}%` }} />
            ))}
            <div
              className="absolute top-0 rounded-md bg-dusk-ink px-3 py-2 leading-snug whitespace-nowrap text-dusk"
              style={at > N * 0.6 ? { right: `calc(${100 - pct(at * curve.step)}% + 10px)` } : { left: `calc(${pct(at * curve.step)}% + 10px)` }}
            >
              <b className="block font-semibold">{clockLabel(at * curve.step)}</b>
              <span className="block">Without: {without.kw[at]} kW</span>
              <span className="block">With ThandaGrid: {tg.kw[at]} kW</span>
              <span className="block">Every home helps: {help.kw[at]} kW</span>
            </div>
          </>
        )}
      </div>

      <div className="bg-[var(--axis)] text-white" aria-hidden>
        <div className="relative mx-[1.125rem] h-14 md:mx-0">
        {/* on a phone the whole evening sits inside the page, so its two ends are named */}
        <span className="absolute top-3 left-0 text-base md:hidden">5 PM</span>
        <span className="absolute top-3 right-0 text-base md:hidden">{clockLabel(END).replace(":00", "")}</span>
        <span className="absolute top-0 h-1 bg-dusk dark:bg-dusk-ink" style={{ left: `${pct(120)}%`, width: `${pct(240)}%` }} />
        {[120, 360].map((m) => (
          <span key={m} className="absolute top-3 -translate-x-1/2 text-base" style={{ left: `${pct(m)}%` }}>
            {clockLabel(m).replace(":00", "")}
          </span>
        ))}
        <span className="absolute top-3 -translate-x-1/2 text-base font-semibold whitespace-nowrap" style={{ left: `${pct(240)}%` }}>
          Grid peak
        </span>
        </div>
      </div>
    </div>
  );
}
