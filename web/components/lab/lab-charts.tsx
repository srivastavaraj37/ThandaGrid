import { Plot } from "@/components/site/plot";
import { clockLabel, fmt1, fmtInt, hourLabel } from "@/lib/format";
import type { CityResult } from "@/lib/sim/room";

/** Six months as buildings: the solid part is what the AC still uses, the outlined floors are what ThandaGrid takes away. */
export function MonthTowers({ monthly, habit }: { monthly: { m: string; base: number; tg: number }[]; habit: number }) {
  const top = Math.max(...monthly.map((m) => m.base)) * 1.16;
  return (
    <figure className="m-0">
      <div className="grid h-72 grid-cols-6 items-end gap-2 sm:gap-4 md:h-[19rem]" aria-hidden>
        {monthly.map((m) => (
          <div key={m.m} className="group relative h-full">
            <div className="absolute inset-x-0 bottom-0 border-2 border-b-0 border-[var(--heat-line)] bg-[color-mix(in_srgb,var(--heat)_22%,transparent)] transition-[height] duration-500" style={{ height: `${(m.base / top) * 100}%` }}>
              <span className="absolute inset-x-0 -top-8 text-center text-lg font-semibold">{m.base}</span>
            </div>
            <div className="absolute inset-x-0 bottom-0 bg-[var(--calm)] text-center text-white transition-[height] duration-500" style={{ height: `${(m.tg / top) * 100}%` }}>
              <span className="block pt-2 text-lg font-semibold">{m.tg}</span>
            </div>
          </div>
        ))}
      </div>
      <table className="sr-only">
        <caption>AC electricity per month in kWh</caption>
        <thead>
          <tr>
            <th scope="col">Month</th>
            <th scope="col">{habit} °C, fan off</th>
            <th scope="col">ThandaGrid</th>
          </tr>
        </thead>
        <tbody>
          {monthly.map((m) => (
            <tr key={m.m}>
              <th scope="row">{m.m}</th>
              <td>{m.base}</td>
              <td>{m.tg}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}

const STEP = 5;
const HOURS = [0, 120, 240, 360, 480, 600, 720, 840];

export function NightChart({ city, habit, base, tg }: { city: string; habit: number; base: CityResult; tg: CityResult }) {
  const pick = (a: ArrayLike<number>) => Array.from(a).filter((_, i) => i % STEP === 0);
  const was = pick(base.mayNight.TA);
  const now = pick(tg.mayNight.TA);
  // from 16 °C up in steps of 4 to the hottest reading (a hot room at 5 PM can be above 37 °C)
  const steps = Math.max(5, Math.ceil((Math.max(...was, ...now) - 16) / 4));
  const at = 118; // 2:50 AM, where the two lines run flat
  return (
    <Plot
      label={`Room temperature on a simulated May night in ${city}, with ${habit} °C and no fan, and with ThandaGrid`}
      className="h-80 md:h-[27rem]"
      xs={was.map((_, i) => i * STEP)}
      range={[16, 16 + 4 * steps]}
      grid={Array.from({ length: steps }, (_, k) => 20 + 4 * k)}
      unit="°C"
      band={{ from: 120, to: 360, label: "Grid peak" }}
      ticks={HOURS.map((x, i) => ({ x, label: hourLabel(x), minor: i % 2 === 0 }))}
      time={clockLabel}
      format={(v) => (Number.isInteger(v) ? fmtInt(v) : fmt1(v))}
      series={[
        { name: `${habit} °C, no fan`, color: "var(--chart-base)", values: was, tag: { at, below: true } },
        { name: "ThandaGrid, fan on", color: "var(--chart-tg)", values: now, tag: { at } },
      ]}
    />
  );
}

/** Our model next to the field study, as one length each. */
export function StudyBars({ rows, study }: { rows: { name: string; kwh24: number; kwh28: number; saving: number }[]; study: number }) {
  const full = 50;
  return (
    <figure className="m-0">
      <div className="relative pt-12">
        <ul className="m-0 flex list-none flex-col gap-5 p-0">
          {rows.map((v) => (
            <li key={v.name}>
              <span className="text-lg font-semibold">{v.name}</span>
              <span className="text-ink-soft">
                , {fmtInt(v.kwh24)} to {fmtInt(v.kwh28)} kWh
              </span>
              <div className="mt-1.5 h-11 bg-surface-2">
                <div className="flex h-full items-center justify-end bg-[var(--calm)] pr-3 text-lg font-semibold text-white" style={{ width: `${(v.saving / full) * 100}%` }}>
                  {fmt1(v.saving)}%
                </div>
              </div>
            </li>
          ))}
        </ul>
        <div className="pointer-events-none absolute inset-y-0 border-l-[3px] border-[var(--heat-line)]" style={{ left: `${(study / full) * 100}%` }}>
          <span className="absolute top-0 right-3 leading-tight font-semibold whitespace-nowrap">Field study, {study}%</span>
        </div>
      </div>
    </figure>
  );
}
