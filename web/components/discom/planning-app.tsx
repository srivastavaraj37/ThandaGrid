"use client";

import { AlertTriangle, Pause, Play } from "lucide-react";
import { useMemo, useState } from "react";
import { AppRuntime } from "@/components/app-runtime";
import { SimBadge } from "@/components/ui/badges";
import { SiteFooter } from "@/components/site/site-footer";
import { SiteHeader } from "@/components/site/site-header";
import { isDiscomApp } from "@/lib/config";
import type { DiscomUser } from "@/lib/discom-roles";
import { useShortcuts } from "@/lib/shortcuts";
import { BriefCard } from "./brief-card";
import { ForecastCard } from "./forecast-card";
import { clockLabel, cn, fmt1, fmtInt } from "@/lib/format";
import { ASK_UNTIL, EVENT_FROM, EVENT_TO, FEEDERS, type FeederResult, loadingPct, PEAK_FROM, PEAK_TO } from "@/lib/sim/fleet";
import { CLOCK_MAX, type FeederEvent, useFleet, useSimClock } from "@/lib/use-fleet";
import { AccountMenu } from "./account-menu";
import { DiscomTabs } from "./discom-tabs";
import { FeederCard } from "./feeder-card";
import { LoadChart } from "./load-chart";
import { SavingsTable } from "./savings-table";

/** AC load (kW) the feeder carries at index i, given the stagger setting and any active event. */
function acNow(r: FeederResult, i: number, stagger: boolean, ev?: FeederEvent): number {
  const tg = stagger ? r.tg[i] : r.tgNoStagger[i];
  return tg + (ev?.delta && i >= ev.startIdx ? ev.delta[i] : 0);
}

function maxLoading(r: FeederResult, series: Float64Array): number {
  let m = 0;
  for (let i = PEAK_FROM; i < PEAK_TO + 60; i++) m = Math.max(m, loadingPct(r.def, series[i], i));
  return m;
}

export function PlanningApp({ user }: { user: DiscomUser | null }) {
  const { feeders, ready, events, startEvent, endEvent, forecast, runForecast } = useFleet("f2");
  const clock = useSimClock();
  const [selectedId, setSelectedId] = useState("f2");
  const [stagger, setStagger] = useState(true);

  const idx = clock.index;
  const sel = feeders[selectedId];
  const selDef = FEEDERS.find((f) => f.id === selectedId)!;
  const selEvent = events[selectedId];
  const inWindow = idx >= EVENT_FROM && idx < ASK_UNTIL;

  const alerts = useMemo(() => {
    const list: { id: string; tone: "warm" | "info"; text: string }[] = [];
    for (const def of FEEDERS) {
      const r = feeders[def.id];
      if (!r) continue;
      const now = loadingPct(def, acNow(r, idx, stagger, events[def.id]), idx);
      if (now >= 90) list.push({ id: `${def.id}-hot`, tone: "warm", text: `${def.name} above 90% loading (${Math.round(now)}%)` });
      const without = maxLoading(r, r.base);
      if (without >= 90)
        list.push({
          id: `${def.id}-saved`,
          tone: "info",
          text: `${def.name} would reach ${Math.round(without)}% tonight without ThandaGrid. With it: ${Math.round(maxLoading(r, stagger ? r.tg : r.tgNoStagger))}%.`,
        });
      if (events[def.id]) list.push({ id: `${def.id}-ev`, tone: "info", text: `Trial request on ${def.name} until ${clockLabel(events[def.id].endIdx)}` });
    }
    return list;
  }, [feeders, idx, stagger, events]);

  const briefNumbers = useMemo(() => {
    if (!sel) return null;
    const ev = events[selectedId];
    return {
      data: "simulated fleet, one hot May evening in Delhi",
      feeder: selDef.name,
      ac_homes: selDef.homes,
      transformers: selDef.transformers,
      evening_peak_without_thandagrid_kW: Math.round(sel.stats.basePeak),
      evening_peak_with_thandagrid_kW: Math.round(sel.stats.tgPeak),
      peak_cut_percent: Number(sel.stats.cutPct.toFixed(1)),
      max_loading_tonight_percent: Math.round(maxLoading(sel, stagger ? sel.tg : sel.tgNoStagger)),
      max_loading_without_thandagrid_percent: Math.round(maxLoading(sel, sel.base)),
      staggered_return: stagger ? "on, spread over 45 minutes" : "off",
      eleven_pm_to_midnight_peak_kW: Math.round(stagger ? sel.stats.reboundStagger : sel.stats.reboundNoStagger),
      average_evening_setting_C: Number(sel.eveningSet.tg.toFixed(1)),
      average_evening_setting_without_thandagrid_C: Number(sel.eveningSet.own.toFixed(1)),
      discom_help_event: ev ? `trial on, from ${clockLabel(ev.startIdx)} to ${clockLabel(ev.endIdx)}` : "none",
      event_highest_extra_load_kW: ev?.delta ? Math.round(Math.max(...ev.delta)) : 0,
      homes_opted_out: "not modelled in the simulation",
      simulated_time_now: clockLabel(idx),
    };
  }, [sel, selDef, events, selectedId, stagger, idx]);

  const cannotTry = !sel ? "Loading" : !inWindow ? "Move the time to between 6:30 PM and midnight" : null;
  const trial = { on: !!selEvent, cannotTry, onTry: () => startEvent(selectedId, idx, EVENT_TO), onClear: () => endEvent(selectedId) };

  const moveTime = (minutes: number) => clock.setIndex(Math.min(CLOCK_MAX, Math.max(0, idx + minutes)));
  useShortcuts({
    " ": () => clock.setPlaying(!clock.playing),
    ArrowLeft: () => moveTime(-10),
    ArrowRight: () => moveTime(10),
    ...Object.fromEntries(FEEDERS.map((f, i) => [String(i + 1), () => setSelectedId(f.id)])),
  });

  return (
    <div className="min-h-dvh bg-canvas pb-32 lg:pb-0">
      <AppRuntime role="discom" />
      <SiteHeader account={user && <AccountMenu user={user} />} />

      {!isDiscomApp && <DiscomTabs current="planning" role={user?.role} />}

      {/* The simulated clock drives everything on the page, so it stays in view */}
      <section aria-label="Simulated time" className="sticky top-16 z-20 border-b border-line bg-surface-2">
        <div className="wrap flex items-center gap-3 py-2 md:gap-5">
          <button
            type="button"
            onClick={() => clock.setPlaying(!clock.playing)}
            aria-label={clock.playing ? "Pause the evening" : "Play the evening"}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md bg-brand text-on-brand hover:bg-brand-hover"
          >
            {clock.playing ? <Pause size={20} aria-hidden /> : <Play size={20} aria-hidden />}
          </button>
          <span className="w-[5.6rem] shrink-0 text-xl font-semibold whitespace-nowrap" aria-live="polite">
            {clockLabel(idx)}
          </span>
          <label className="flex min-w-0 flex-1 flex-col">
            <span className="sr-only">Time of evening</span>
            <input
              type="range"
              min={0}
              max={CLOCK_MAX}
              value={idx}
              onChange={(e) => clock.setIndex(Number(e.target.value))}
              className="slider"
              style={{ "--at": `${(idx / CLOCK_MAX) * 100}%` } as React.CSSProperties}
            />
            <span className="relative mx-2 h-5 text-base leading-5 text-ink-soft" aria-hidden>
              {[0, 120, 360, CLOCK_MAX].map((m, i) => (
                <span
                  key={m}
                  className={cn("absolute whitespace-nowrap", i === 3 ? "right-0" : i > 0 && "-translate-x-1/2", (i === 0 || i === 3) && "max-sm:hidden")}
                  style={i === 3 ? undefined : { left: `${(m / CLOCK_MAX) * 100}%` }}
                >
                  {clockLabel(m).replace(":00", "")}
                </span>
              ))}
            </span>
          </label>
          <SimBadge label="Simulated evening in May" className="hidden md:inline-flex" />
        </div>
      </section>

      <main className="wrap grid grid-cols-[minmax(0,1fr)] gap-x-12 gap-y-8 pt-6 lg:grid-cols-[21rem_minmax(0,1fr)]">
        {/* Left: feeders, alerts */}
        <div className="flex flex-col gap-5 lg:sticky lg:top-44 lg:self-start">
          <div>
            <h1 className="m-0 text-2xl font-semibold">Simulated feeders</h1>
            <p className="m-0 text-ink-soft">Transformer loading at {clockLabel(idx).replace(" ", "\u00a0")}</p>
          </div>
          <div className="border-t border-line">
            {FEEDERS.map((def) => {
              const r = feeders[def.id];
              return (
                <FeederCard
                  key={def.id}
                  name={def.name}
                  homes={def.homes}
                  transformers={def.transformers}
                  loadingNow={r ? loadingPct(def, acNow(r, idx, stagger, events[def.id]), idx) : null}
                  loadingWithout={r ? loadingPct(def, r.base[idx], idx) : null}
                  eventActive={!!events[def.id]}
                  selected={def.id === selectedId}
                  onSelect={() => setSelectedId(def.id)}
                />
              );
            })}
          </div>
          {!ready && <p className="m-0 text-ink-soft">Simulating {fmtInt(FEEDERS.reduce((s, f) => s + f.homes, 0))} homes…</p>}

          {alerts.length > 0 && (
            <section aria-labelledby="notices" className="flex flex-col gap-2">
              <h2 id="notices" className="m-0 font-semibold">
                Tonight
              </h2>
              <ul className="m-0 flex list-none flex-col gap-2 p-0">
                {alerts.map((a) => (
                  <li
                    key={a.id}
                    role={a.tone === "warm" ? "alert" : undefined}
                    className={cn("flex items-start gap-2 leading-snug", a.tone === "warm" ? "rounded-md bg-warm-soft p-3 font-semibold text-warm-ink" : "text-ink-soft")}
                  >
                    {a.tone === "warm" && <AlertTriangle size={18} className="mt-0.5 shrink-0" aria-hidden />}
                    {a.text}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>

        {/* Right: selected feeder */}
        <div className="flex min-w-0 flex-col">
          <section aria-labelledby="sel-title" className="flex flex-col gap-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 id="sel-title" className="m-0 text-xl font-semibold">
                  {selDef.name}
                  <span className="font-normal text-ink-soft">
                    , {fmtInt(selDef.homes)} homes with an AC, {selDef.transformers}
                  </span>
                </h2>
                <p className="m-0 mt-1 text-4xl leading-[1.08] font-semibold text-balance md:text-5xl">{sel ? `${fmt1(sel.stats.cutPct)}% lower evening peak` : "Simulating…"}</p>
              </div>
              <TrialButton className="hidden lg:flex" {...trial} />
            </div>

            {sel ? (
              <>
                {selEvent && (
                  <div className="rounded-md bg-surface-2 px-4 py-3">
                    <b className="font-semibold">
                      Trial request, {clockLabel(selEvent.startIdx)} to {clockLabel(selEvent.endIdx)}.
                    </b>{" "}
                    Homes go 3 °C above their own temperature, 27 °C at most, until midnight. Every family is taken to say yes.{" "}
                    {selEvent.delta ? eventEffect(selEvent.delta, selEvent.startIdx) : "Simulating homes…"}
                  </div>
                )}

                <LoadChart
                  base={sel.base}
                  tg={sel.tg}
                  tgNoStagger={sel.tgNoStagger}
                  stagger={stagger}
                  eventDelta={selEvent?.delta ?? null}
                  eventFrom={selEvent?.startIdx ?? null}
                  clockIdx={idx}
                />

                <label className="flex cursor-pointer items-center justify-between gap-4 border-y border-line py-3">
                  <span className="flex flex-col">
                    <span className="font-semibold">Homes change in turns</span>
                    <span className="text-ink-soft">
                      {stagger ? "On: each change of setting is spread over 45 minutes." : "Off: every home changes in the same minute."}
                    </span>
                  </span>
                  <input
                    type="checkbox"
                    role="switch"
                    checked={stagger}
                    onChange={(e) => setStagger(e.target.checked)}
                    className="switch"
                  />
                </label>

                <dl className="m-0 grid grid-cols-1 gap-x-8 gap-y-5 sm:grid-cols-3">
                  <Stat
                    label="Highest loading tonight"
                    value={`${Math.round(maxLoading(sel, stagger ? sel.tg : sel.tgNoStagger))}%`}
                    sub={`${Math.round(maxLoading(sel, sel.base))}% without ThandaGrid`}
                  />
                  <Stat
                    label="Peak from 11 PM to midnight"
                    value={`${fmtInt(stagger ? sel.stats.reboundStagger : sel.stats.reboundNoStagger)} kW`}
                    sub={stagger ? "homes change in turns" : "all homes change at once"}
                  />
                  <Stat label="Average setting, 7 to 11 PM" value={`${fmt1(sel.eveningSet.tg)} °C`} sub={`${fmt1(sel.eveningSet.own)} °C without ThandaGrid`} />
                </dl>
              </>
            ) : (
              <div className="flex h-96 items-center justify-center rounded-md bg-surface-2 text-ink-soft">Simulating {fmtInt(selDef.homes)} homes…</div>
            )}
          </section>

          <ForecastCard feederId={selectedId} feederName={selDef.name} forecast={forecast} onRun={runForecast} />
          {briefNumbers && <BriefCard numbers={briefNumbers} />}
          {sel && (
            <SavingsTable
              key={selectedId}
              feederName={selDef.name}
              basePeakKwh={sel.basePeakKwh}
              tgPeakKwh={sel.tgPeakKwh}
            />
          )}

          <p className="mt-10 mb-0 max-w-3xl border-t border-line pt-5 text-ink-soft">
            All feeders and homes in Planning are simulated, on a hot May day in Delhi. Our room model is calibrated to a BEE 3 star
            1.5 ton inverter AC. Each home has its own usual temperature, spread as in a survey of 975 Indian homes with an AC (AEEE, 2018). Loading includes normal house load at
            power factor 0.95.
          </p>
        </div>
      </main>
      <SiteFooter />

      {/* Phone: thumb-reach action bar */}
      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-surface px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] lg:hidden">
        <TrialButton className="w-full" {...trial} />
      </div>

    </div>
  );
}

/** Simulated effect of grid help, compared with the same evening without a request. */
function eventEffect(delta: Float64Array, from: number): string {
  const mean = (a: number, b: number) => {
    let sum = 0;
    for (let i = a; i < b; i++) sum += delta[i];
    return b > a ? sum / (b - a) : 0;
  };
  const say = (kw: number) => (Math.abs(kw) < 5 ? "about the same" : `${fmtInt(Math.abs(kw))} kW ${kw > 0 ? "higher" : "lower"}`);
  const peak = from < PEAK_TO ? `${say(mean(Math.max(from, PEAK_FROM), PEAK_TO))} on average from 7 to 11 PM and ` : "";
  return `Simulated: the load is ${peak}${say(mean(Math.max(from, PEAK_TO), PEAK_TO + 60))} from 11 PM to midnight.`;
}

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div>
      <dt className="text-ink-soft">{label}</dt>
      <dd className="m-0">
        <span className="block text-2xl leading-tight font-semibold">{value}</span>
        {sub && <span className="text-ink-soft">{sub}</span>}
      </dd>
    </div>
  );
}

/** A request on the simulated feeder only. It never leaves this screen; real requests are sent from Live. */
function TrialButton({ on, cannotTry, onTry, onClear, className }: { on: boolean; cannotTry: string | null; onTry: () => void; onClear: () => void; className?: string }) {
  return (
    <div className={cn("flex flex-col items-stretch gap-1", className)}>
      <button type="button" onClick={on ? onClear : onTry} disabled={!on && !!cannotTry} className="btn h-12 disabled:cursor-not-allowed disabled:opacity-60">
        {on ? "Clear the trial" : "Try a help request"}
      </button>
      <span className="text-center text-ink-soft">{on ? "Nothing was sent to any home" : (cannotTry ?? "Simulation only, nothing is sent")}</span>
    </div>
  );
}
