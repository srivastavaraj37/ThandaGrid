"use client";

import { useEffect, useRef, useState } from "react";
import { SiteFooter } from "@/components/site/site-footer";
import { SiteHeader } from "@/components/site/site-header";
import { cn, fmt1, fmtInt } from "@/lib/format";
import { CITIES, type CityName, type CityResult, FAST_MAX, MONTHS, NIGHTS, ownTemp, TARIFF, usualNight } from "@/lib/sim/room";
import type { LabRequest } from "@/lib/sim/lab.worker";
import { MonthTowers, NightChart, StudyBars } from "./lab-charts";

const SIZES = [
  { id: "1.0", label: "1 ton", scale: 2 / 3 },
  { id: "1.5", label: "1.5 ton", scale: 1 },
  { id: "2.0", label: "2 ton", scale: 4 / 3 },
] as const;
const HABITS = [18, 20, 22, 24, 26] as const;
const FIELD_STUDY_SAVING = 44; // %, Gokarakonda et al., Energies 2023

/** Choices on the coloured band: the chosen one is solid, the rest are outlines. */
function Seg<T extends string | number>({ label, value, options, onChange }: { label: string; value: T; options: { id: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <fieldset className="m-0 min-w-0 border-0 p-0">
      <legend className="mb-1.5 p-0 font-semibold">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => (
          <button
            key={String(o.id)}
            type="button"
            aria-pressed={value === o.id}
            onClick={() => onChange(o.id)}
            className={cn(
              "min-h-11 rounded-md border px-3.5 font-semibold transition-colors",
              value === o.id ? "border-dusk-ink bg-dusk-ink text-dusk" : "border-dusk-ink/45 hover:border-dusk-ink",
            )}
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
  const [habit, setHabit] = useState<(typeof HABITS)[number]>(24);

  const own = ownTemp(habit);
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
  const saved = base && tg ? base.kwh - tg.kwh : 0;
  const monthly = base && tg ? MONTHS.map((m, i) => ({ m, base: Math.round(base.monthlyKwh[i]), tg: Math.round(tg.monthlyKwh[i]) })) : [];

  return (
    <div className="min-h-dvh bg-canvas">
      <SiteHeader />
      <main>
        <section className="bg-dusk text-dusk-ink">
          <div className="wrap grid gap-x-20 gap-y-10 pt-10 md:pt-14 lg:grid-cols-[25rem_minmax(0,1fr)]">
            <div className="flex flex-col gap-6 lg:pb-14">
              <div>
                <h1 className="m-0 text-5xl leading-[1.02] font-semibold text-balance md:text-6xl">Try it on your own room</h1>
                <p className="mt-4 mb-0 text-lg">One bedroom, one AC, April to September. Simulated, before and after ThandaGrid.</p>
              </div>
              <Seg label="City" value={city} onChange={setCity} options={(Object.keys(CITIES) as CityName[]).map((n) => ({ id: n, label: n }))} />
              <Seg label="AC size, inverter split" value={size} onChange={setSize} options={SIZES.map((s) => ({ id: s.id, label: s.label }))} />
              <Seg label="What the family sets, all night" value={habit} onChange={setHabit} options={HABITS.map((h) => ({ id: h, label: `${h} °C` }))} />
            </div>

            <div aria-busy={!r} className="flex min-w-0 flex-col justify-between gap-10">
              <p className="m-0" aria-live="polite">
                <b className="block text-6xl leading-none font-semibold sm:text-7xl md:text-8xl">{base ? `Rs ${fmtInt(saved * TARIFF)}` : "…"}</b>
                <span className="mt-2 block text-lg">
                  {base ? `${saved >= 0 ? "saved" : "extra"} in one summer: ${fmt1(Math.abs(kwhCut))}% ${saved >= 0 ? "less" : "more"} AC electricity, at Rs ${TARIFF} a unit` : "Running the room model for one season"}
                </span>
              </p>
              <div>
                <p className="mt-0 mb-6 flex flex-wrap items-center gap-x-6 gap-y-1 text-lg">
                  <b className="font-semibold">kWh a month</b>
                  <span className="flex items-center gap-2">
                    <span aria-hidden className="h-5 w-4 border-2 border-[var(--heat-line)] bg-[color-mix(in_srgb,var(--heat)_22%,transparent)]" /> {habit} °C all night
                  </span>
                  <span className="flex items-center gap-2">
                    <span aria-hidden className="h-5 w-4 bg-[var(--calm)]" /> With ThandaGrid
                  </span>
                </p>
                {base ? <MonthTowers monthly={monthly} habit={habit} /> : <div className="h-72 md:h-[19rem]" aria-hidden />}
              </div>
            </div>
          </div>
          <div className="bg-[var(--axis)] text-white">
            <div className="wrap grid gap-x-20 py-3 lg:grid-cols-[25rem_minmax(0,1fr)]">
              <div className="grid grid-cols-6 gap-2 text-center sm:gap-4 lg:col-start-2" aria-hidden>
                {MONTHS.map((m) => (
                  <span key={m}>{m}</span>
                ))}
              </div>
            </div>
          </div>
        </section>

        <section aria-labelledby="night" className="wrap pt-16 md:pt-24">
          <h2 id="night" className={h2}>
            One May night in {city}
          </h2>
          <p className="mt-3 mb-8 max-w-2xl text-lg text-ink-soft">
            {habit <= FAST_MAX
              ? `Here the family sets ${habit} °C to cool the room fast and is happy at ${own} °C. ThandaGrid cools it fast, then goes back to ${own} °C.`
              : `The family sets ${own} °C.`}{" "}
            Once the puck knows them, it sets {fmt1(usualNight(own).evening)} °C on average from 7 to 11 PM and {fmt1(usualNight(own).late)} °C after 2 AM. Some families accept
            more, some nothing at all.
          </p>
          {base && tg ? <NightChart city={city} habit={habit} base={base} tg={tg} /> : <div className="h-80 bg-surface-2 md:h-[27rem]" aria-hidden />}
        </section>

        <section aria-labelledby="season" className="wrap pt-16 md:pt-24">
          <h2 id="season" className={h2}>
            The whole summer, side by side
          </h2>
          <table className="mt-8 w-full border-collapse text-left">
            <thead>
              <tr className="border-b-2 border-ink align-bottom">
                <td className="py-3" />
                <th scope="col" className="py-3 pr-3 font-semibold">{habit} °C all night</th>
                <th scope="col" className="py-3 pr-3 font-semibold">ThandaGrid</th>
                <th scope="col" className="py-3 font-semibold max-sm:hidden">Difference</th>
              </tr>
            </thead>
            <tbody>
              <Row title="AC electricity" unit="kWh, April to September" was={base && fmtInt(base.kwh)} now={tg && fmtInt(tg.kwh)} diff={`${fmt1(Math.abs(kwhCut))}% ${kwhCut >= 0 ? "less" : "more"}`} />
              <Row title="Evening draw" unit="kW on average, 7 to 11 PM in May" was={base?.peakKwMay.toFixed(2)} now={tg?.peakKwMay.toFixed(2)} diff={`${fmt1(Math.abs(peakCut))}% ${peakCut >= 0 ? "less" : "more"}`} />
              <Row title="Too cold" unit={`hours a night, more than 1.5 °C below ${own} °C`} was={base && night(base.coldHours)} now={tg && night(tg.coldHours)} diff={base && tg ? change(base.coldHours, tg.coldHours) : ""} />
              <Row title="A little warm" unit={`hours a night, more than 0.7 °C above ${own} °C`} was={base && night(base.warmHours)} now={tg && night(tg.warmHours)} diff={base && tg ? change(base.warmHours, tg.warmHours) : ""} />
            </tbody>
          </table>
          <p className="mt-5 mb-0 max-w-2xl text-ink-soft">
            This is the average of 20 simulated families who all like {own} °C and accept different amounts of extra warmth. The puck learned each of them from what
            they do with the remote. A little warm is measured against their usual number: most of them are still comfortable there.
          </p>
        </section>

        <section aria-labelledby="val-title" className="wrap grid gap-x-20 gap-y-10 pt-16 md:pt-24 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
          <div>
            <h2 id="val-title" className={h2}>
              Our room model agrees with real homes
            </h2>
            <p className="mt-4 mb-0 text-lg">
              A field study in Indian homes (Gokarakonda et al., Energies 2023) measured {FIELD_STUDY_SAVING}% less energy at
              28 °C than at 24 °C, with the ceiling fan on. By India&apos;s comfort model for homes, 28 °C stayed comfortable. We ran the
              same two settings in our room: 6 PM to 7 AM, 1.5 ton AC, whole season.
            </p>
            {validation.length > 0 && (
              <p className="mt-4 mb-0 text-lg">
                Our model gives <b className="font-semibold">{fmt1(avgSaving)}% on average, close to the study.</b>{" "}
                That is why we trust it for the savings on this page.
              </p>
            )}
            <p className="mt-4 mb-0 text-ink-soft">
              It is not a perfect match: the study measured 15 bedrooms in Visakhapatnam and Hyderabad, in the daytime. We tested 28 °C
              only to check the model. ThandaGrid itself does not go that high.
            </p>
          </div>
          {validation.length > 0 ? (
            <StudyBars rows={validation} study={FIELD_STUDY_SAVING} />
          ) : (
            <p className="m-0 text-ink-soft" role="status">Running the check for four cities…</p>
          )}
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}

const night = (seasonHours: number) => fmt1(seasonHours / NIGHTS);
const change = (was: number, now: number) => (Math.abs(was - now) / NIGHTS < 0.05 ? "The same" : `${night(Math.abs(was - now))} ${now < was ? "fewer" : "more"}`);

const h2 = "m-0 text-3xl leading-[1.1] font-semibold text-balance md:text-[2.75rem]";

function Row({ title, unit, was, now, diff }: { title: string; unit: string; was?: string; now?: string; diff: string }) {
  return (
    <tr className="border-b border-line align-baseline">
      <th scope="row" className="py-4 pr-4 font-normal">
        <span className="block text-lg font-semibold">{title}</span>
        <span className="text-ink-soft">{unit}</span>
      </th>
      <td className="py-4 pr-3 text-2xl md:text-4xl">{was ?? "…"}</td>
      <td className="py-4 pr-3 text-2xl font-semibold md:text-4xl">{now ?? "…"}</td>
      <td className="py-4 text-lg max-sm:hidden">{now ? diff : "…"}</td>
    </tr>
  );
}
