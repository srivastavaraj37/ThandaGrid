"use client";

import { useEffect, useRef, useState } from "react";
import { SimBadge } from "@/components/ui/badges";
import dynamic from "next/dynamic";
import { SiteFooter } from "@/components/site/site-footer";
import { SiteHeader } from "@/components/site/site-header";
import { cn, fmt1, fmtInt } from "@/lib/format";
import { CITIES, type CityName, type CityResult, MONTHS, TARIFF } from "@/lib/sim/room";
import type { LabRequest } from "@/lib/sim/lab.worker";

const SIZES = [
  { id: "1.0", label: "1 ton", scale: 2 / 3 },
  { id: "1.5", label: "1.5 ton", scale: 1 },
  { id: "2.0", label: "2 ton", scale: 4 / 3 },
] as const;
const HABITS = [18, 20, 22, 24] as const;
// charts load after the page is shown, so the first paint stays light on phones
const LabCharts = dynamic(() => import("./lab-charts"), {
  ssr: false,
  loading: () => <div className="h-[340px] rounded-md bg-surface-2" aria-hidden />,
});

const FIELD_STUDY_SAVING = 44; // %, Gokarakonda et al., Energies 2023

function Seg<T extends string | number>({ label, value, options, onChange }: { label: string; value: T; options: { id: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <fieldset className="m-0 flex min-w-0 flex-col gap-1.5 border-0 p-0">
      <legend className="mb-1.5 p-0 text-base font-semibold">{label}</legend>
      <div className="grid rounded-md bg-surface-2 p-1" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
        {options.map((o) => (
          <button
            key={String(o.id)}
            type="button"
            aria-pressed={value === o.id}
            onClick={() => onChange(o.id)}
            className={cn("min-h-11 rounded-md px-1 text-base", value === o.id ? "bg-surface font-semibold dark:bg-[#2c3236] shadow-sm" : "font-semibold text-ink-soft")}
          >
            {o.label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

export function LabApp() {
  const [city, setCity] = useState<CityName>("Delhi");
  const [size, setSize] = useState<(typeof SIZES)[number]["id"]>("1.5");
  const [habit, setHabit] = useState<(typeof HABITS)[number]>(22);

  const scale = SIZES.find((s) => s.id === size)!.scale;
  const [r, setR] = useState<{ base: CityResult; tg: CityResult } | null>(null);
  const [validation, setValidation] = useState<{ name: string; kwh24: number; kwh28: number; saving: number }[]>([]);
  const workerRef = useRef<Worker | null>(null);
  const reqId = useRef(0);

  useEffect(() => {
    const w = new Worker(new URL("../../lib/sim/lab.worker.ts", import.meta.url));
    workerRef.current = w;
    w.onmessage = (e) => {
      if (e.data.type === "run" && e.data.id === reqId.current) setR({ base: e.data.base, tg: e.data.tg });
      if (e.data.type === "validation") setValidation(e.data.rows);
    };
    w.postMessage({ type: "validation" } satisfies LabRequest);
    return () => w.terminate();
  }, []);
  useEffect(() => {
    const id = ++reqId.current;
    const send = () => workerRef.current?.postMessage({ type: "run", id, city, habit, scale } satisfies LabRequest);
    if (workerRef.current) send();
    else setTimeout(send, 0);
  }, [city, habit, scale]);

  const avgSaving = validation.length ? validation.reduce((s, v) => s + v.saving, 0) / validation.length : 0;

  // results arrive from the worker; until then the header and controls render and results show placeholders
  const base = r?.base;
  const tg = r?.tg;
  const kwhCut = base && tg ? 100 * (1 - tg.kwh / base.kwh) : 0;
  const peakCut = base && tg ? 100 * (1 - tg.peakKwMay / base.peakKwMay) : 0;
  const monthly = base && tg ? MONTHS.map((m, i) => ({ m, base: Math.round(base.monthlyKwh[i]), tg: Math.round(tg.monthlyKwh[i]) })) : [];
  const night =
    base && tg ? base.mayNight.TA.map((_, i) => ({ i, base: base.mayNight.TA[i], tg: tg.mayNight.TA[i] })).filter((_, i) => i % 5 === 0) : [];

  return (
    <div className="min-h-dvh bg-canvas">
      <SiteHeader />
      <main className="wrap flex flex-col gap-10 pt-10">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl">
            <h1 className="m-0 text-4xl leading-tight font-semibold">Try it on your own room</h1>
            <p className="m-0 mt-2 text-lg text-ink-soft">
              Pick a city, an AC size and the temperature you usually set. We simulate one bedroom from April to September, before and
              after ThandaGrid.
            </p>
          </div>
          <SimBadge />
        </div>
        <section className="grid gap-6 border-y border-line py-6 lg:grid-cols-3">
          <Seg label="City" value={city} onChange={setCity} options={(Object.keys(CITIES) as CityName[]).map((n) => ({ id: n, label: n }))} />
          <Seg label="AC size, inverter split" value={size} onChange={setSize} options={SIZES.map((s) => ({ id: s.id, label: s.label }))} />
          <Seg label="Usual setting, fan off" value={habit} onChange={setHabit} options={HABITS.map((h) => ({ id: h, label: `${h} °C` }))} />
        </section>

        {!base || !tg ? (
          <section aria-label="Results" className="grid grid-cols-2 gap-x-8 gap-y-8 lg:grid-cols-4">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="h-[156px] rounded-md bg-surface-2" />
            ))}
            <span role="status" className="sr-only">Running the room model for one season</span>
          </section>
        ) : (
        <section aria-label="Results" className="grid grid-cols-2 gap-x-8 gap-y-8 lg:grid-cols-4">
          <Kpi title="Season AC energy" unit="kWh, April to September" base={fmtInt(base.kwh)} tg={fmtInt(tg.kwh)} delta={`${fmt1(kwhCut)}% less`} good={kwhCut > 0} />
          <Kpi title="Evening peak, May" unit="kW average, 7 to 11 PM" base={base.peakKwMay.toFixed(2)} tg={tg.peakKwMay.toFixed(2)} delta={`${fmt1(peakCut)}% less`} good={peakCut > 0} />
          <Kpi title="Hours too warm" unit="per season, family at home" base={fmt1(base.uncHours)} tg={fmt1(tg.uncHours)} delta={tg.uncHours < base.uncHours ? "fewer" : tg.uncHours === base.uncHours ? "the same" : "more"} good={tg.uncHours <= base.uncHours} />
          <Kpi title="Bill saved" unit={`Rs per season at Rs ${TARIFF} per kWh`} base="" tg={`Rs ${fmtInt((base.kwh - tg.kwh) * TARIFF)}`} delta={`${fmtInt(base.kwh - tg.kwh)} kWh`} good={base.kwh > tg.kwh} single />
        </section>
        )}

        {base && tg ? <LabCharts city={city} habit={habit} monthly={monthly} night={night} /> : <div className="h-[340px] rounded-md bg-surface-2" aria-hidden />}

        <section aria-labelledby="val-title" className="flex flex-col gap-4 border-t border-line pt-8">
          <div className="flex flex-wrap items-center gap-2">
            <h2 id="val-title" className="m-0 text-2xl font-semibold">
              Checked against a field study
            </h2>
          </div>
          <p className="m-0 max-w-3xl text-base leading-relaxed text-ink-soft">
            The field study in Indian homes (Gokarakonda et al., Energies 2023) reports that 28 °C with a ceiling fan uses about{" "}
            <b className="text-ink">{FIELD_STUDY_SAVING}% less</b> power than 24 °C without a fan, for the same comfort. We ran our room
            model the same way: one fixed setting for all AC hours (6 PM to 7 AM), 1.5 ton AC, whole season.
          </p>
          <div className="overflow-x-auto rounded-md border border-line">
            <table className="w-full border-collapse">
              <caption className="sr-only">Season AC energy at 24 °C without fan and 28 °C with fan, per city</caption>
              <thead className="bg-surface-2">
                <tr>
                  <th scope="col" className="px-3 py-2.5 text-left font-semibold text-ink-soft">City</th>
                  <th scope="col" className="px-3 py-2.5 text-right font-semibold text-ink-soft">24 °C, no fan (kWh)</th>
                  <th scope="col" className="px-3 py-2.5 text-right font-semibold text-ink-soft">28 °C + fan (kWh)</th>
                  <th scope="col" className="px-3 py-2.5 text-right font-semibold text-ink-soft">Our model</th>
                  <th scope="col" className="px-3 py-2.5 text-right font-semibold text-ink-soft">Field study</th>
                </tr>
              </thead>
              <tbody>
                {validation.map((v) => (
                  <tr key={v.name} className="border-t border-line">
                    <th scope="row" className="px-3 py-2.5 text-left font-semibold">{v.name}</th>
                    <td className="px-3 py-2.5 text-right">{fmtInt(v.kwh24)}</td>
                    <td className="px-3 py-2.5 text-right">{fmtInt(v.kwh28)}</td>
                    <td className="px-3 py-2.5 text-right font-semibold text-brand-ink">{fmt1(v.saving)}% less</td>
                    <td className="px-3 py-2.5 text-right">{FIELD_STUDY_SAVING}% less</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {validation.length === 0 && <p className="m-0 text-base text-ink-soft" role="status">Running the validation for four cities…</p>}
          <div className={cn("rounded-md bg-surface-2 px-4 py-3.5 text-base leading-relaxed", validation.length === 0 && "hidden")}>
            <b>Our model gives {fmt1(avgSaving)}% on average, about {fmtInt(FIELD_STUDY_SAVING - avgSaving)} points below the study.</b> We
            report this as it is. Likely reasons: our model keeps a fixed moisture-removal load that does not fall with a warmer
            setting, it adds 60 W for the fan all night, and our room is a leaky middle-floor flat with a west window; the study
            measured real homes in other cities and conditions. So our savings figures are on the cautious side of the field
            evidence.
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}

function Kpi({ title, unit, base, tg, delta, good, single }: { title: string; unit: string; base: string; tg: string; delta: string; good: boolean; single?: boolean }) {
  return (
    <div className="flex flex-col">
      <span className="font-semibold">{title}</span>
      <span className="text-ink-soft">{unit}</span>
      <span className="mt-2 text-4xl leading-tight font-semibold">{tg}</span>
      <span className={good ? "font-semibold text-brand-ink" : "font-semibold text-warm-ink"}>{delta}</span>
      {!single && <span className="text-ink-soft">{base} before</span>}
    </div>
  );
}
