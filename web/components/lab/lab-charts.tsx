"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  Label,
  Legend,
  Line,
  LineChart,
  ReferenceArea,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useCssColors } from "@/components/theme-toggle";
import { hourLabel } from "@/lib/format";

export default function LabCharts({
  city,
  habit,
  monthly,
  night,
}: {
  city: string;
  habit: number;
  monthly: { m: string; base: number; tg: number }[];
  night: { i: number; base: number; tg: number }[];
}) {
  const c = useCssColors(["chart-base", "chart-tg", "chart-peak", "ink-soft", "line", "surface", "ink"] as const);
  // round steps of 4 °C from 18 °C up to the hottest reading (a hot room at 5 PM can be above 37 °C)
  const hottest = night.reduce((m, p) => Math.max(m, p.base, p.tg), 18);
  const tempTop = 18 + 4 * Math.max(4, Math.ceil((hottest - 18) / 4));
  const tempTicks = Array.from({ length: (tempTop - 18) / 4 + 1 }, (_, k) => 18 + 4 * k);
  return (
        <div className="grid gap-4 lg:grid-cols-2">
          <section className="flex flex-col gap-3 rounded-[24px] bg-surface p-4 md:p-5">
            <figure className="m-0 flex flex-col gap-2">
              <figcaption className="flex flex-col">
                <span className="text-base font-bold">AC energy per month, {city}</span>
                <span className="text-[0.8125rem] text-ink-soft">kWh. Old habit {habit} °C without fan vs ThandaGrid.</span>
              </figcaption>
              <div className="h-[260px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={monthly} margin={{ top: 8, right: 8, bottom: 22, left: 0 }}>
                    <CartesianGrid stroke={c.line} vertical={false} />
                    <XAxis dataKey="m" tick={{ fill: c["ink-soft"], fontSize: 12 }} stroke={c.line}>
                      <Label value="Month" position="insideBottom" offset={-14} fill={c["ink-soft"]} fontSize={12} />
                    </XAxis>
                    <YAxis tick={{ fill: c["ink-soft"], fontSize: 12 }} stroke={c.line} width={44}>
                      <Label value="kWh" angle={-90} position="insideLeft" offset={12} fill={c["ink-soft"]} fontSize={12} />
                    </YAxis>
                    <Tooltip formatter={(v, n) => [`${v} kWh`, String(n)]} contentStyle={{ background: c.surface, border: `1px solid ${c.line}`, borderRadius: 12, color: c.ink }} />
                    <Legend wrapperStyle={{ fontSize: 13, paddingTop: 18 }} />
                    <Bar name={`Old habit ${habit} °C`} dataKey="base" fill={c["chart-base"]} radius={[6, 6, 0, 0]} isAnimationActive={false} />
                    <Bar name="ThandaGrid" dataKey="tg" fill={c["chart-tg"]} radius={[6, 6, 0, 0]} isAnimationActive={false} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </figure>
          </section>
          <section className="flex flex-col gap-3 rounded-[24px] bg-surface p-4 md:p-5">
            <figure className="m-0 flex flex-col gap-2">
              <figcaption className="flex flex-col">
                <span className="text-base font-bold">Room temperature, a May night in {city}</span>
                <span className="text-[0.8125rem] text-ink-soft">°C, 5 PM to 7 AM. Shaded: the 7 to 11 PM grid peak.</span>
              </figcaption>
              <div className="h-[260px]">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={night} margin={{ top: 8, right: 8, bottom: 22, left: 0 }}>
                    <CartesianGrid stroke={c.line} vertical={false} />
                    <ReferenceArea x1={120} x2={360} fill={c["chart-peak"]} fillOpacity={1} />
                    <XAxis dataKey="i" type="number" domain={[0, 840]} ticks={[0, 120, 240, 360, 480, 600, 720, 840]} tickFormatter={hourLabel} tick={{ fill: c["ink-soft"], fontSize: 12 }} stroke={c.line}>
                      <Label value="Time of day" position="insideBottom" offset={-14} fill={c["ink-soft"]} fontSize={12} />
                    </XAxis>
                    <YAxis domain={[18, tempTop]} ticks={tempTicks} tick={{ fill: c["ink-soft"], fontSize: 12 }} stroke={c.line} width={44}>
                      <Label value="°C" angle={-90} position="insideLeft" offset={12} fill={c["ink-soft"]} fontSize={12} />
                    </YAxis>
                    <Tooltip labelFormatter={(v) => hourLabel(Number(v))} formatter={(v, n) => [`${Number(v).toFixed(1)} °C`, String(n)]} contentStyle={{ background: c.surface, border: `1px solid ${c.line}`, borderRadius: 12, color: c.ink }} />
                    <Legend wrapperStyle={{ fontSize: 13, paddingTop: 18 }} />
                    <Line name={`Old habit ${habit} °C, no fan`} dataKey="base" stroke={c["chart-base"]} strokeWidth={2.2} strokeDasharray="6 4" dot={false} isAnimationActive={false} />
                    <Line name="ThandaGrid, 27 to 28 °C with fan" dataKey="tg" stroke={c["chart-tg"]} strokeWidth={2.6} dot={false} isAnimationActive={false} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </figure>
          </section>
        </div>
  );
}
