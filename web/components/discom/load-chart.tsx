"use client";

import { useMemo } from "react";
import { Plot, type Series } from "@/components/site/plot";
import { clockLabel, fmtInt, hourLabel } from "@/lib/format";
import { CLOCK_MAX } from "@/lib/use-fleet";
import { PEAK_FROM, PEAK_TO } from "@/lib/sim/fleet";

const STEP = 3; // plot every 3rd minute, plenty for a phone or tablet

interface Props {
  base: Float64Array;
  tg: Float64Array;
  tgNoStagger: Float64Array;
  stagger: boolean;
  eventDelta: Float64Array | null;
  eventFrom: number | null;
  clockIdx: number;
}

const highest = (a: number[], from: number, to: number) => {
  let at = from;
  for (let i = from; i <= to; i++) if (a[i] > a[at]) at = i;
  return at;
};

/** The evening as in the home page picture: what the feeder would carry, and what it carries with ThandaGrid. */
export function LoadChart({ base, tg, tgNoStagger, stagger, eventDelta, eventFrom, clockIdx }: Props) {
  const { xs, series, top } = useMemo(() => {
    const line = stagger ? tg : tgNoStagger;
    const xs = Array.from({ length: Math.floor(CLOCK_MAX / STEP) + 1 }, (_, k) => k * STEP);
    const was = xs.map((i) => base[i]);
    const now = xs.map((i) => line[i]);
    const p = [PEAK_FROM / STEP, PEAK_TO / STEP] as const;
    const wasAt = highest(was, ...p);
    // with every home back at once, the thing to see is the jump just after 11 PM
    const nowAt = stagger ? highest(now, ...p) : highest(now, p[1] + 2, p[1] + 20);
    const series: Series[] = [
      { name: "Without ThandaGrid", color: "var(--heat-edge)", fill: "var(--heat-area)", values: was, tag: { at: wasAt, big: `${fmtInt(was[wasAt])} kW`, text: "without ThandaGrid" } },
      {
        name: "With ThandaGrid",
        color: stagger ? "var(--chart-tg)" : "var(--chart-rebound)",
        fill: "var(--calm-area)",
        values: now,
        tag: { at: nowAt, below: true, big: `${fmtInt(now[nowAt])} kW`, text: stagger ? "with ThandaGrid" : "all homes back at once", ink: "#ffffff" },
      },
    ];
    if (eventDelta && eventFrom !== null)
      series.push({ name: "With the trial request", color: "var(--trial)", dash: "3 5", values: xs.map((i, k) => (i >= eventFrom - STEP ? now[k] + eventDelta[i] : null)) });
    return { xs, series, top: Math.ceil((was[wasAt] * 1.38) / 100) * 100 };
  }, [base, tg, tgNoStagger, stagger, eventDelta, eventFrom]);
  const gap = top > 600 ? 200 : 100;

  return (
    <figure className="m-0">
      <figcaption className="mb-3 flex flex-wrap items-baseline justify-between gap-x-6">
        <span className="text-xl font-semibold">AC load through the evening</span>
        <span className="text-ink-soft">9 minute average</span>
      </figcaption>
      <Plot
        label={`AC load through the simulated evening. ${series.map((s) => `${s.name}: ${s.tag?.big ?? "shown as a dotted line"}`).join(". ")}.`}
        className="h-80 md:h-[27rem]"
        xs={xs}
        series={series}
        range={[0, top]}
        grid={Array.from({ length: Math.floor(top / gap) }, (_, k) => (k + 1) * gap)}
        unit="kW"
        band={{ from: PEAK_FROM, to: PEAK_TO, label: "Grid peak" }}
        ticks={[0, 120, 240, 360, 480].map((x) => ({ x, label: hourLabel(x) }))}
        now={clockIdx}
        time={clockLabel}
        format={fmtInt}
      />
      {eventDelta && (
        <p className="m-0 flex items-center gap-2 text-ink-soft">
          <span aria-hidden className="w-6 border-t-[3px] border-dotted border-[var(--trial)]" /> With the trial request, if every family says yes
        </p>
      )}
    </figure>
  );
}
