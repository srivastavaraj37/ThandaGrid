"use client";

import { useMemo } from "react";
import {
  CartesianGrid,
  ComposedChart,
  Label,
  Line,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useCssColors } from "@/components/theme-toggle";
import { clockLabel, fmtInt, hourLabel } from "@/lib/format";
import { CLOCK_MAX } from "@/lib/use-fleet";
import { PEAK_FROM, PEAK_TO } from "@/lib/sim/fleet";

const COLORS = ["chart-base", "chart-tg", "chart-rebound", "chart-event", "chart-peak", "ink-soft", "line", "ink", "surface"] as const;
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

export function LoadChart({ base, tg, tgNoStagger, stagger, eventDelta, eventFrom, clockIdx }: Props) {
  const c = useCssColors(COLORS);
  const data = useMemo(() => {
    const rows = [];
    for (let i = 0; i <= CLOCK_MAX; i += STEP) {
      const tgLine = stagger ? tg[i] : tgNoStagger[i];
      rows.push({
        i,
        base: base[i],
        tg: tgLine,
        event: eventDelta && eventFrom !== null && i >= eventFrom - STEP ? tgLine + eventDelta[i] : null,
      });
    }
    return rows;
  }, [base, tg, tgNoStagger, stagger, eventDelta, eventFrom]);

  const ticks = [0, 120, 240, 360, 480];
  const yMax = Math.ceil((Math.max(...base.subarray(0, CLOCK_MAX)) * 1.12) / 100) * 100;

  return (
    <figure className="m-0 flex flex-col gap-3">
      <figcaption className="flex flex-col gap-0.5">
        <span className="text-base font-bold">Feeder AC load, 5 PM to 2 AM</span>
        <span className="text-[13px] text-ink-soft">kW, 9 minute average. Shaded: the 7 to 11 PM grid peak.</span>
      </figcaption>
      <div className="h-[280px] w-full md:h-[320px]">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 8, right: 12, bottom: 22, left: 4 }}>
            <CartesianGrid stroke={c.line} vertical={false} />
            <ReferenceArea x1={PEAK_FROM} x2={PEAK_TO} fill={c["chart-peak"]} fillOpacity={1} ifOverflow="hidden" />
            <XAxis
              dataKey="i"
              type="number"
              domain={[0, CLOCK_MAX]}
              ticks={ticks}
              tickFormatter={hourLabel}
              tick={{ fill: c["ink-soft"], fontSize: 12 }}
              stroke={c.line}
            >
              <Label value="Time of day" position="insideBottom" offset={-14} fill={c["ink-soft"]} fontSize={12} />
            </XAxis>
            <YAxis
              domain={[0, yMax]}
              tick={{ fill: c["ink-soft"], fontSize: 12 }}
              stroke={c.line}
              width={52}
              tickFormatter={(v: number) => fmtInt(v)}
            >
              <Label value="AC load (kW)" angle={-90} position="insideLeft" offset={8} fill={c["ink-soft"]} fontSize={12} style={{ textAnchor: "middle" }} />
            </YAxis>
            <Tooltip
              labelFormatter={(i) => clockLabel(Number(i))}
              formatter={(v, name) => [`${fmtInt(Number(v))} kW`, String(name)]}
              contentStyle={{ background: c.surface, border: `1px solid ${c.line}`, borderRadius: 12, color: c.ink }}
            />
            <ReferenceLine x={clockIdx} stroke={c.ink} strokeWidth={1.5} strokeDasharray="3 3" ifOverflow="hidden" />
            <Line
              name="Without ThandaGrid"
              dataKey="base"
              stroke={c["chart-base"]}
              strokeWidth={2.5}
              strokeDasharray="6 4"
              dot={false}
              isAnimationActive={false}
            />
            <Line
              name={stagger ? "ThandaGrid" : "ThandaGrid, all homes return at 11 PM"}
              dataKey="tg"
              stroke={stagger ? c["chart-tg"] : c["chart-rebound"]}
              strokeWidth={3}
              dot={false}
              isAnimationActive={false}
            />
            <Line
              name="With grid help (28 °C held to midnight)"
              dataKey="event"
              stroke={c["chart-event"]}
              strokeWidth={3}
              strokeDasharray="2 4"
              strokeLinecap="round"
              dot={false}
              connectNulls={false}
              isAnimationActive={false}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <ul className="m-0 flex list-none flex-wrap gap-x-5 gap-y-2 p-0 text-[13px] text-ink-soft">
        <li className="flex items-center gap-2">
          <span aria-hidden className="w-5 border-t-[3px] border-dashed" style={{ borderColor: c["chart-base"] }} />
          Without ThandaGrid (each family on its own setting)
        </li>
        <li className="flex items-center gap-2">
          <span aria-hidden className="h-[3px] w-5 rounded" style={{ background: stagger ? c["chart-tg"] : c["chart-rebound"] }} />
          {stagger ? "ThandaGrid, return spread over 45 min" : "ThandaGrid, all homes return at 11 PM"}
        </li>
        {eventDelta && (
          <li className="flex items-center gap-2">
            <span aria-hidden className="w-5 border-t-[3px] border-dotted" style={{ borderColor: c["chart-event"] }} />
            With grid help (28 °C held to midnight)
          </li>
        )}
      </ul>
    </figure>
  );
}
