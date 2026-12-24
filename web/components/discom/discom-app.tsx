"use client";

import { AlertTriangle, ChartLine, Info, Pause, Play, Zap } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppRuntime } from "@/components/app-runtime";
import { SimBadge } from "@/components/ui/badges";
import { apiUrl, config, isDiscomApp } from "@/lib/config";
import type { DrMessage } from "@/lib/contract";
import { useDevice } from "@/lib/use-device";
import { BriefCard } from "./brief-card";
import { ForecastCard } from "./forecast-card";
import { ThemeToggle } from "@/components/theme-toggle";
import { clockLabel, cn, fmtInt } from "@/lib/format";
import { ASK_UNTIL, EVENT_FROM, EVENT_TO, FEEDERS, type FeederResult, loadingPct, PEAK_FROM, PEAK_TO } from "@/lib/sim/fleet";
import { CLOCK_MAX, type FeederEvent, useFleet, useSimClock } from "@/lib/use-fleet";
import { AskHelpSheet } from "./ask-help-sheet";
import { FeederCard } from "./feeder-card";
import { LoadChart } from "./load-chart";
import { PeakCells } from "./peak-cells";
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

/** The grid help request saved on the website too, read over HTTPS by pucks and phones without MQTT. */
function postDr(feeder: string, msg: DrMessage): Promise<boolean> {
  return fetch(apiUrl("/api/dr"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ feeder, ...msg }),
  }).then(
    (r) => r.ok,
    () => false,
  );
}

export function DiscomApp() {
  const { feeders, ready, events, startEvent, endEvent, forecast, runForecast } = useFleet("f2");
  const device = useDevice();
  const clock = useSimClock();
  const [selectedId, setSelectedId] = useState("f2");
  const [stagger, setStagger] = useState(true);
  const [askOpen, setAskOpen] = useState(false);
  const [liveSend, setLiveSend] = useState<"sent" | "failed" | null>(null);
  const [showChartOnPhone, setShowChartOnPhone] = useState(false);

  // a push notification opens /discom?feeder=f2
  useEffect(() => {
    const f = new URLSearchParams(window.location.search).get("feeder");
    if (f && FEEDERS.some((d) => d.id === f)) setSelectedId(f);
  }, []);

  const idx = clock.index;
  const sel = feeders[selectedId];
  const selDef = FEEDERS.find((f) => f.id === selectedId)!;
  const selEvent = events[selectedId];
  const canAsk = idx >= EVENT_FROM && idx < ASK_UNTIL;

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
      if (events[def.id]) list.push({ id: `${def.id}-ev`, tone: "info", text: `Grid help on ${def.name} until ${clockLabel(events[def.id].endIdx)}` });
    }
    return list;
  }, [feeders, idx, stagger, events]);

  const confirmAsk = () => {
    startEvent(selectedId, idx, EVENT_TO);
    setAskOpen(false);
    // real devices on this feeder get the retained DR message (only Feeder 1 has the real puck)
    const now = Math.floor(Date.now() / 1000);
    const msg = {
      active: true,
      start: now,
      end: now + (EVENT_TO - idx) * 60,
      reason: `${selDef.name}: DISCOM asks for help in the evening peak`,
    };
    // two ways: MQTT (instant) and the website (HTTPS, for pucks and phones whose network blocks the MQTT ports)
    const viaMqtt = device.publishDr(selectedId, msg).catch(() => false);
    const viaWeb = postDr(selectedId, msg);
    // say plainly when the request for the real puck reached neither (it is never shown as sent)
    if (selDef.hasLiveDevice) {
      setLiveSend(null);
      void Promise.all([viaMqtt, viaWeb]).then(([a, b]) => setLiveSend(a || b ? "sent" : "failed"));
    }
    void fetch(apiUrl("/api/notify"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type: "dr-request", feeder: selectedId, start: now }),
    }).catch(() => {});
  };

  const { publishDr } = device;
  const stopEvent = useCallback(
    (feederId: string) => {
      endEvent(feederId);
      const now = Math.floor(Date.now() / 1000);
      const msg = { active: false, start: now, end: now, reason: "ended by DISCOM" };
      void publishDr(feederId, msg).catch(() => false);
      void postDr(feederId, msg);
    },
    [endEvent, publishDr],
  );

  // push "Feeder N above 90% loading" to DISCOM phones, once per feeder per session
  const alerted = useRef(new Set<string>());
  useEffect(() => {
    for (const def of FEEDERS) {
      const r = feeders[def.id];
      if (!r || alerted.current.has(def.id)) continue;
      const pct = loadingPct(def, acNow(r, idx, stagger, events[def.id]), idx);
      if (pct >= 90) {
        alerted.current.add(def.id);
        void fetch(apiUrl("/api/notify"), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ type: "feeder-alert", feeder: def.id, loading: pct }),
        }).catch(() => {});
      }
    }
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
      homes_needing_comfort_guard: sel.comfortGuardHomes,
      discom_help_event: ev ? `on from ${clockLabel(ev.startIdx)} to ${clockLabel(ev.endIdx)}` : "none",
      event_extra_fan_load_kW: ev?.delta ? Math.round(Math.max(...ev.delta)) : 0,
      homes_opted_out: "not modelled in the simulation",
      simulated_time_now: clockLabel(idx),
    };
  }, [sel, selDef, events, selectedId, stagger, idx]);

  const askDisabledReason = !sel ? "Simulation is loading" : !canAsk ? "Grid help can be asked from 6:30 PM to midnight" : null;

  return (
    <div className="min-h-dvh bg-canvas pb-32 lg:pb-10">
      <AppRuntime role="discom" />
      <header className="sticky top-0 z-20 border-b border-line bg-canvas/90 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3 md:px-6">
          <Link href="/" className="flex min-w-0 flex-col no-underline">
            <span className="text-xs font-bold tracking-widest text-brand">THANDAGRID · DISCOM</span>
            <span className="text-[22px] leading-tight font-extrabold tracking-tight text-ink">Feeders, Delhi</span>
          </Link>
          <div className="flex items-center gap-2">
            <SimBadge label="SIMULATED FLEET" className="hidden sm:inline-flex" />
            {isDiscomApp && (
              <Link href="/about-data" aria-label="About ThandaGrid and its data" className="flex h-11 w-11 items-center justify-center rounded-full text-ink hover:bg-surface">
                <Info size={22} aria-hidden />
              </Link>
            )}
            <ThemeToggle />
          </div>
        </div>
      </header>

      <main className="mx-auto grid max-w-7xl gap-5 px-4 pt-4 md:px-6 grid-cols-[minmax(0,1fr)] lg:grid-cols-[380px_minmax(0,1fr)]">
        {/* Left: clock, alerts, feeders */}
        <div className="flex flex-col gap-3">
          <SimBadge label="SIMULATED FLEET" className="self-start sm:hidden" />
          <section aria-label="Simulated time" className="flex flex-col gap-3 rounded-[22px] bg-surface p-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex flex-col">
                <span className="text-xs font-bold tracking-wider text-ink-soft">SIMULATED TIME · A HOT MAY EVENING</span>
                <span className="text-[30px] leading-tight font-extrabold tracking-tight" aria-live="polite">
                  {clockLabel(idx)}
                </span>
              </div>
              <button
                type="button"
                onClick={() => clock.setPlaying(!clock.playing)}
                aria-label={clock.playing ? "Pause the evening" : "Play the evening"}
                className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-brand text-on-brand hover:bg-brand-hover"
              >
                {clock.playing ? <Pause size={24} aria-hidden /> : <Play size={24} className="ml-0.5" aria-hidden />}
              </button>
            </div>
            <label className="flex flex-col gap-1">
              <span className="sr-only">Time of evening</span>
              <input
                type="range"
                min={0}
                max={CLOCK_MAX}
                value={idx}
                onChange={(e) => clock.setIndex(Number(e.target.value))}
                className="h-11 w-full accent-[var(--brand)]"
              />
              <span className="flex justify-between text-xs text-ink-soft" aria-hidden>
                <span>5 PM</span>
                <span>7 PM</span>
                <span>11 PM</span>
                <span>2 AM</span>
              </span>
            </label>
          </section>

          {alerts.length > 0 && (
            <ul aria-label="Alerts" className="m-0 flex list-none flex-col gap-2 p-0">
              {alerts.map((a) => (
                <li
                  key={a.id}
                  role={a.tone === "warm" ? "alert" : undefined}
                  className={cn(
                    "flex items-start gap-2.5 rounded-2xl border px-3.5 py-3 text-[15px]",
                    a.tone === "warm" ? "border-warm/40 bg-warm-soft text-warm-ink" : "border-line bg-surface text-ink",
                  )}
                >
                  {a.tone === "warm" ? (
                    <AlertTriangle size={19} className="mt-0.5 shrink-0" aria-hidden />
                  ) : (
                    <Info size={19} className="mt-0.5 shrink-0 text-ink-soft" aria-hidden />
                  )}
                  {a.text}
                </li>
              ))}
            </ul>
          )}

          <h2 className="m-0 mt-1 text-sm font-bold tracking-wider text-ink-soft">FEEDERS</h2>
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
                hasLiveDevice={def.hasLiveDevice}
                eventActive={!!events[def.id]}
                selected={def.id === selectedId}
                onSelect={() => setSelectedId(def.id)}
              />
            );
          })}
          {!ready && <p className="m-0 text-sm text-ink-soft">Simulating {fmtInt(FEEDERS.reduce((s, f) => s + f.homes, 0))} homes…</p>}
        </div>

        {/* Right: selected feeder */}
        <div className="flex min-w-0 flex-col gap-4">
          <section aria-labelledby="sel-title" className="flex flex-col gap-4 rounded-[24px] bg-surface p-4 md:p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-col">
                <h2 id="sel-title" className="m-0 text-[22px] font-extrabold tracking-tight">
                  {selDef.name}
                </h2>
                <span className="text-[13px] text-ink-soft">
                  {fmtInt(selDef.homes)} AC homes · {selDef.transformers}
                  {selDef.hasLiveDevice ? " · the real ThandaPuck is on this feeder" : ""}
                </span>
              </div>
              <AskButton
                className="hidden lg:flex"
                eventActive={!!selEvent}
                disabledReason={askDisabledReason}
                onAsk={() => setAskOpen(true)}
                onEnd={() => stopEvent(selectedId)}
              />
            </div>

            {sel ? (
              <>
                <PeakCells
                  basePeak={sel.stats.basePeak}
                  tgPeak={sel.stats.tgPeak}
                  cutPct={sel.stats.cutPct}
                  staggerOk={stagger}
                  staggerNote={
                    stagger
                      ? "No 11 PM spike: homes return over 45 min"
                      : "Spread is off: every home returns at 11 PM together"
                  }
                />

                <div className="grid grid-cols-2 gap-2.5 md:grid-cols-4">
                  <Stat label="Peak cut" value={`${fmtInt(sel.stats.basePeak - sel.stats.tgPeak)} kW`} />
                  <Stat
                    label="Max loading tonight"
                    value={`${Math.round(maxLoading(sel, stagger ? sel.tg : sel.tgNoStagger))}%`}
                    sub={`${Math.round(maxLoading(sel, sel.base))}% without`}
                  />
                  <Stat
                    label="11 PM to midnight peak"
                    value={`${fmtInt(stagger ? sel.stats.reboundStagger : sel.stats.reboundNoStagger)} kW`}
                    sub={stagger ? "return spread over 45 min" : "all homes return at once"}
                  />
                  <Stat label="Homes too warm" value={fmtInt(sel.comfortGuardHomes)} sub="comfort guard needed, 7 to 11 PM" />
                </div>

                <label className="flex min-h-12 cursor-pointer items-center justify-between gap-4 rounded-2xl bg-surface-2 px-4 py-2">
                  <span className="flex flex-col">
                    <span className="text-[15px] font-bold">Staggered return</span>
                    <span className="text-[13px] text-ink-soft">Turn off to see the 11 PM rebound it prevents</span>
                  </span>
                  <input
                    type="checkbox"
                    role="switch"
                    checked={stagger}
                    onChange={(e) => setStagger(e.target.checked)}
                    className="h-7 w-12 shrink-0 cursor-pointer appearance-none rounded-full bg-line-strong transition-colors before:block before:h-6 before:w-6 before:translate-x-0.5 before:rounded-full before:bg-white before:shadow before:transition-transform checked:bg-brand checked:before:translate-x-[22px]"
                  />
                </label>

                {selEvent && (
                  <div className="flex items-start gap-2.5 rounded-2xl border border-warm/40 bg-warm-soft px-4 py-3 text-warm-ink">
                    <Zap size={19} className="mt-0.5 shrink-0" aria-hidden />
                    <span className="text-[15px]">
                      Grid help on, {clockLabel(selEvent.startIdx)} to {clockLabel(selEvent.endIdx)}. Homes hold 28 °C to
                      midnight, fan turned up.{" "}
                      {selEvent.delta ? eventEffect(selEvent.delta, selEvent.startIdx) : "Simulating homes…"}
                      {!selDef.hasLiveDevice && (
                        <span className="mt-1 block">
                          Simulated homes only: the real ThandaPuck is on Feeder 1, so no family app got this request.
                        </span>
                      )}
                      {selDef.hasLiveDevice && (
                        <span className="mt-1 block">
                          Real ThandaPuck:{" "}
                          {liveSend === "failed"
                            ? "the request did not reach the cloud. Check the internet and send it again."
                            : device.online && device.telemetry
                            ? `mode ${device.telemetry.mode.replace("_", " ").toLowerCase()}, fan ${["off", "low", "medium"][device.telemetry.fan]}, AC ${device.telemetry.setC} °C.`
                            : device.configured
                              ? "request sent; the device is offline right now."
                              : "live connection not set up on this build."}
                        </span>
                      )}
                    </span>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => setShowChartOnPhone((v) => !v)}
                  aria-expanded={showChartOnPhone}
                  className="flex h-12 items-center justify-center gap-2 rounded-[14px] border-2 border-line-strong text-sm font-bold md:hidden"
                >
                  <ChartLine size={18} aria-hidden /> {showChartOnPhone ? "Hide detailed chart" : "Show detailed chart"}
                </button>
                <div className={cn(showChartOnPhone ? "block" : "hidden", "md:block")}>
                  <LoadChart
                    base={sel.base}
                    tg={sel.tg}
                    tgNoStagger={sel.tgNoStagger}
                    stagger={stagger}
                    eventDelta={selEvent?.delta ?? null}
                    eventFrom={selEvent?.startIdx ?? null}
                    clockIdx={idx}
                  />
                </div>
              </>
            ) : (
              <div className="flex h-64 items-center justify-center rounded-[20px] bg-surface-2 text-ink-soft">
                Simulating {fmtInt(selDef.homes)} homes…
              </div>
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
              device={selDef.hasLiveDevice ? { online: device.online, telemetry: device.telemetry, configured: device.configured, id: config.deviceId } : null}
            />
          )}

          <p className="m-0 px-1 text-[13px] leading-relaxed text-ink-soft">
            All feeders and homes on this page are simulated with our room model (calibrated to a BEE 3 star 1.5 ton inverter AC)
            on a hot May day in Delhi. Feeder 1 is the same 1,000 home feeder checked in OpenDSS. Loading includes normal house
            load at power factor 0.95.
          </p>
        </div>
      </main>

      {/* Phone: thumb-reach action bar */}
      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-surface px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] lg:hidden">
        <AskButton
          className="w-full"
          eventActive={!!selEvent}
          disabledReason={askDisabledReason}
          onAsk={() => setAskOpen(true)}
          onEnd={() => stopEvent(selectedId)}
          label={`Ask ${selDef.name} for help`}
        />
      </div>

      <AskHelpSheet
        open={askOpen}
        feederName={selDef.name}
        homes={selDef.homes}
        fromIdx={idx}
        toIdx={EVENT_TO}
        liveDevice={selDef.hasLiveDevice}
        onConfirm={confirmAsk}
        onClose={() => setAskOpen(false)}
      />
    </div>
  );
}

/** Simulated effect of grid help, compared with the same evening without a request. */
function eventEffect(delta: Float64Array, from: number): string {
  let low = 0;
  let peakMax = 0;
  for (let i = from; i < delta.length; i++) {
    low = Math.min(low, delta[i]);
    if (i >= PEAK_FROM && i < PEAK_TO) peakMax = Math.max(peakMax, Math.abs(delta[i]));
  }
  return `Simulated: up to ${fmtInt(-low)} kW lower outside 7 to 11 PM, about ${fmtInt(peakMax)} kW change inside it.`;
}

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="flex flex-col gap-0.5 rounded-2xl bg-surface-2 px-3.5 py-3">
      <span className="text-xs font-semibold text-ink-soft">{label}</span>
      <span className="text-xl font-extrabold tracking-tight">{value}</span>
      {sub && <span className="text-xs text-ink-soft">{sub}</span>}
    </div>
  );
}

function AskButton({
  eventActive,
  disabledReason,
  onAsk,
  onEnd,
  className,
  label = "Ask for help",
}: {
  eventActive: boolean;
  disabledReason: string | null;
  onAsk: () => void;
  onEnd: () => void;
  className?: string;
  label?: string;
}) {
  if (eventActive)
    return (
      <button
        type="button"
        onClick={onEnd}
        className={cn("h-14 items-center justify-center gap-2 rounded-[18px] border-2 border-warm px-5 text-[17px] font-bold text-warm flex", className)}
      >
        End grid help
      </button>
    );
  return (
    <div className={cn("flex flex-col items-stretch gap-1", className)}>
      <button
        type="button"
        onClick={onAsk}
        disabled={!!disabledReason}
        className="flex h-14 items-center justify-center gap-2 rounded-[18px] bg-warm px-5 text-[17px] font-extrabold text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45 dark:text-[#2a1205]"
      >
        <Zap size={20} aria-hidden /> {label}
      </button>
      {disabledReason && <span className="text-center text-xs text-ink-soft">{disabledReason}</span>}
    </div>
  );
}
