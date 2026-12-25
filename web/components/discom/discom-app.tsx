"use client";

import { AlertTriangle, Pause, Play } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { AppRuntime } from "@/components/app-runtime";
import { SimBadge } from "@/components/ui/badges";
import { SiteFooter } from "@/components/site/site-footer";
import { SiteHeader } from "@/components/site/site-header";
import { apiUrl, config } from "@/lib/config";
import { discomCall } from "@/lib/discom-client";
import { canAsk, type DiscomUser } from "@/lib/discom-roles";
import { useShortcuts } from "@/lib/shortcuts";
import { type FeederLive, useFeedersLive } from "@/lib/discom-live";
import { BriefCard } from "./brief-card";
import { ForecastCard } from "./forecast-card";
import { clockLabel, cn, fmtInt } from "@/lib/format";
import { ASK_UNTIL, EVENT_FROM, EVENT_TO, FEEDERS, type FeederResult, loadingPct, PEAK_FROM, PEAK_TO } from "@/lib/sim/fleet";
import { CLOCK_MAX, type FeederEvent, useFleet, useSimClock } from "@/lib/use-fleet";
import { AccountMenu } from "./account-menu";
import { AskHelpSheet } from "./ask-help-sheet";
import { FeederCard } from "./feeder-card";
import { LoadChart } from "./load-chart";
import { PeakBars } from "./peak-bars";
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

/** What to say when the server did not take a request. */
function whyNot(status: number): string {
  if (status === 401) return "You were signed out. Sign in again.";
  if (status === 403) return "Your account may not send requests.";
  if (status === 429) return "Too many requests. Wait a minute.";
  if (status === 502) return "The request did not reach the homes. Try again.";
  return "Could not reach the server. Nothing was sent. Check the internet and try again.";
}

export function DiscomApp({ user }: { user: DiscomUser | null }) {
  const { feeders, ready, events, startEvent, endEvent, forecast, runForecast } = useFleet("f2");
  const { live, failed, refresh } = useFeedersLive(!!user);
  const clock = useSimClock();
  const [selectedId, setSelectedId] = useState("f2");
  const [stagger, setStagger] = useState(true);
  const [askOpen, setAskOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [sendProblem, setSendProblem] = useState<string | null>(null);

  // a push notification opens /discom?feeder=f2
  useEffect(() => {
    const f = new URLSearchParams(window.location.search).get("feeder");
    if (f && FEEDERS.some((d) => d.id === f)) setSelectedId(f);
  }, []);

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
      if (events[def.id]) list.push({ id: `${def.id}-ev`, tone: "info", text: `Grid help on ${def.name} until ${clockLabel(events[def.id].endIdx)}` });
    }
    return list;
  }, [feeders, idx, stagger, events]);

  const mayAsk = !!user && canAsk(user.role);
  const running = live?.[selectedId]?.request ?? null;

  // The simulated homes follow the request that is really running, also after a reload or when a colleague ends it.
  const shown = useRef<Record<string, number>>({});
  useEffect(() => {
    if (!live || !ready) return;
    for (const { id } of FEEDERS) {
      const req = live[id]?.request;
      if ((shown.current[id] ?? 0) === (req?.start ?? 0)) continue;
      shown.current[id] = req?.start ?? 0;
      // a request lasts until 12:45 AM of the evening on the slider, so its length says when it began there
      if (req) startEvent(id, Math.min(EVENT_TO - 1, Math.max(EVENT_FROM, EVENT_TO - Math.round((req.end - req.start) / 60))), EVENT_TO);
      else endEvent(id);
    }
  }, [live, ready, startEvent, endEvent]);

  const confirmAsk = async () => {
    if (sending) return;
    const feederId = selectedId;
    const from = idx;
    const now = Math.floor(Date.now() / 1000);
    setSending(true);
    setSendProblem(null);
    // the server checks who is signed in, writes it down and passes it to the pucks and phones on this feeder
    const r = await discomCall("request", { feeder: feederId, active: true, start: now, end: now + (EVENT_TO - from) * 60 });
    setSending(false);
    if (!r.ok) return setSendProblem(whyNot(r.status));
    await refresh();
    setAskOpen(false);
  };

  const stopEvent = async (feederId: string) => {
    if (sending) return;
    const now = Math.floor(Date.now() / 1000);
    setSending(true);
    setSendProblem(null);
    const r = await discomCall("request", { feeder: feederId, active: false, start: now, end: now });
    setSending(false);
    if (!r.ok) return setSendProblem(whyNot(r.status));
    await refresh();
  };

  // push "Feeder N above 90% loading" to DISCOM phones, once per feeder per session
  const alerted = useRef(new Set<string>());
  useEffect(() => {
    if (!mayAsk) return;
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
  }, [feeders, idx, stagger, events, mayAsk]);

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

  const askDisabledReason = !mayAsk ? (user ? "Your account can only view" : "Sign in on the website to ask for help") : !sel || !live ? "Loading" : !inWindow ? "Grid help can be asked from 6:30 PM to midnight" : null;

  const openAsk = () => {
    setSendProblem(null);
    setAskOpen(true);
  };
  const moveTime = (minutes: number) => clock.setIndex(Math.min(CLOCK_MAX, Math.max(0, idx + minutes)));
  useShortcuts({
    " ": () => clock.setPlaying(!clock.playing),
    ArrowLeft: () => moveTime(-10),
    ArrowRight: () => moveTime(10),
    ...Object.fromEntries(FEEDERS.map((f, i) => [String(i + 1), () => setSelectedId(f.id)])),
    // opens the question only; the request is sent by its own button
    a: () => !askDisabledReason && !running && openAsk(),
  });

  return (
    <div className="min-h-dvh bg-canvas pb-32 lg:pb-0">
      <AppRuntime role="discom" />
      <SiteHeader account={user && <AccountMenu user={user} />} />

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
              className="h-7 w-full cursor-pointer accent-[var(--brand)]"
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
        <div className="flex flex-col gap-5">
          <div>
            <h1 className="m-0 text-2xl font-semibold">Feeders in Delhi</h1>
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
                  hasLiveDevice={def.hasLiveDevice}
                  eventActive={!!live?.[def.id]?.request}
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
                <h2 id="sel-title" className="m-0 text-3xl leading-tight font-semibold">
                  {selDef.name}
                </h2>
                <span className="text-ink-soft">
                  {fmtInt(selDef.homes)} homes with an AC, {selDef.transformers}
                  {selDef.hasLiveDevice ? ". The real ThandaPuck is on this feeder." : ""}
                </span>
              </div>
              <AskButton
                className="hidden lg:flex"
                eventActive={!!running}
                disabledReason={askDisabledReason}
                onAsk={openAsk}
                onEnd={() => void stopEvent(selectedId)}
                canEnd={mayAsk && !sending}
              />
            </div>

            {running && <RunningRequest request={running} live={live![selectedId]} />}
            {failed && (
              <p role="alert" className="m-0 rounded-md bg-warm-soft px-4 py-3 text-warm-ink">
                Connection lost. A running request may not be shown. Trying again…
              </p>
            )}
            {sendProblem && !askOpen && (
              <p role="alert" className="m-0 rounded-md bg-warm-soft px-4 py-3 text-warm-ink">
                {sendProblem}
              </p>
            )}
            {sel ? (
              <>
                {selEvent && (
                  <div className="rounded-md bg-surface-2 px-4 py-3">
                    <b className="font-semibold">
                      In the simulation, {clockLabel(selEvent.startIdx)} to {clockLabel(selEvent.endIdx)}.
                    </b>{" "}
                    Homes hold 28 °C to midnight with the fan turned up.{" "}
                    {selEvent.delta ? eventEffect(selEvent.delta, selEvent.startIdx) : "Simulating homes…"}
                  </div>
                )}

                <PeakBars basePeak={sel.stats.basePeak} tgPeak={sel.stats.tgPeak} cutPct={sel.stats.cutPct} />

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
                    <span className="font-semibold">Bring homes back in turns after 11 PM</span>
                    <span className="text-ink-soft">
                      {stagger ? "On: homes return over 45 minutes, so there is no 11 PM spike." : "Off: every home returns at 11 PM together. See the spike on the chart."}
                    </span>
                  </span>
                  <input
                    type="checkbox"
                    role="switch"
                    checked={stagger}
                    onChange={(e) => setStagger(e.target.checked)}
                    className="h-7 w-12 shrink-0 cursor-pointer appearance-none rounded-full bg-line-strong transition-colors before:block before:h-6 before:w-6 before:translate-x-0.5 before:translate-y-0.5 before:rounded-full before:bg-white before:transition-transform checked:bg-brand checked:before:translate-x-[22px]"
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
                    sub={stagger ? "homes return in turns" : "all homes return at once"}
                  />
                  <Stat label="Homes that got too warm" value={fmtInt(sel.comfortGuardHomes)} sub="and needed extra cooling, 7 to 11 PM" />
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
              device={selDef.hasLiveDevice && live ? { online: live[selectedId].online > 0, id: config.deviceId } : null}
            />
          )}

          <p className="mt-10 mb-0 max-w-3xl border-t border-line pt-5 text-ink-soft">
            All feeders and homes on this page are simulated, on a hot May day in Delhi. Our room model is calibrated to a BEE 3 star
            1.5 ton inverter AC. Feeder 1 is the same 1,000 home feeder we checked in OpenDSS. Loading includes normal house load at
            power factor 0.95.
          </p>
        </div>
      </main>
      <SiteFooter />

      {/* Phone: thumb-reach action bar */}
      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-surface px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] lg:hidden">
        <AskButton
          className="w-full"
          eventActive={!!running}
          disabledReason={askDisabledReason}
          onAsk={openAsk}
          onEnd={() => void stopEvent(selectedId)}
          canEnd={mayAsk && !sending}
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
        sending={sending}
        problem={sendProblem}
        onConfirm={() => void confirmAsk()}
        onClose={() => setAskOpen(false)}
      />
    </div>
  );
}

const clock = new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
const at = (unix: number) => clock.format(new Date(unix * 1000)).toUpperCase();

/** The request that is really out, in real time, with the answers of real homes. */
function RunningRequest({ request, live }: { request: NonNullable<FeederLive["request"]>; live: FeederLive }) {
  const waiting = live.homes - live.yes - live.no;
  return (
    <div role="status" className="rounded-md bg-warm-soft px-4 py-3 text-warm-ink">
      <b className="font-semibold">Request running since {at(request.start)}.</b> {request.by ? `Sent by ${request.by}. ` : ""}It stops by itself at {at(request.end)}.
      <span className="mt-1 block">
        {live.homes === 0
          ? "No real home is on this feeder, so no family app got it."
          : `${live.homes} real ${live.homes === 1 ? "home" : "homes"}, ${live.online} online now. Answered yes: ${live.yes}. Said no: ${live.no}. No answer yet: ${waiting}.`}
      </span>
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
    <div>
      <dt className="text-ink-soft">{label}</dt>
      <dd className="m-0">
        <span className="block text-2xl leading-tight font-semibold">{value}</span>
        {sub && <span className="text-ink-soft">{sub}</span>}
      </dd>
    </div>
  );
}

function AskButton({
  eventActive,
  disabledReason,
  onAsk,
  onEnd,
  canEnd,
  className,
  label = "Ask for help",
}: {
  eventActive: boolean;
  disabledReason: string | null;
  onAsk: () => void;
  onEnd: () => void;
  canEnd: boolean;
  className?: string;
  label?: string;
}) {
  if (eventActive)
    return (
      <button
        type="button"
        onClick={onEnd}
        disabled={!canEnd}
        className={cn("disabled:opacity-60 flex h-12 items-center justify-center rounded-md border border-warm px-5 font-semibold text-warm hover:bg-warm-soft", className)}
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
        className="flex h-12 items-center justify-center rounded-md bg-warm px-5 font-semibold text-white hover:brightness-90 disabled:cursor-not-allowed disabled:bg-surface-2 disabled:text-ink-soft disabled:hover:brightness-100 dark:disabled:text-ink-soft dark:text-[#2a1205]"
      >
        {label}
      </button>
      {disabledReason && <span className="text-center text-base text-ink-soft">{disabledReason}</span>}
    </div>
  );
}
