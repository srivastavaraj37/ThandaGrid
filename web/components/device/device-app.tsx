"use client";

import { useEffect, useMemo, useState } from "react";
import { SiteFooter } from "@/components/site/site-footer";
import { SiteHeader } from "@/components/site/site-header";
import { Plot } from "@/components/site/plot";
import { AccountMenu } from "@/components/discom/account-menu";
import { DiscomTabs } from "@/components/discom/discom-tabs";
import type { DiscomUser } from "@/lib/discom-roles";
import { config } from "@/lib/config";
import type { DeviceEvent, DeviceMode } from "@/lib/contract";
import { cn } from "@/lib/format";
import type { EventRow, TelemetryRow } from "@/lib/supabase";
import { useDevice } from "@/lib/use-device";
import { RoomDial } from "./room-dial";

const MODE_LABEL: Record<DeviceMode, string> = {
  OFF: "AC off",
  NORMAL: "Normal",
  PRE_COOL: "Pre-cool",
  PEAK: "Peak save",
  EVENT: "Grid help",
  COMFORT_GUARD: "Comfort guard",
  USER_HOLD: "Family setting",
  COOL_FAST: "Cooling fast",
};
const MODE_BG: Record<DeviceMode, string> = {
  OFF: "var(--mode-off)",
  NORMAL: "var(--mode-normal)",
  PRE_COOL: "var(--cool)",
  PEAK: "var(--mode-peak)",
  EVENT: "var(--mode-event)",
  COMFORT_GUARD: "var(--mode-guard)",
  USER_HOLD: "var(--mode-hold)",
  COOL_FAST: "var(--cool)",
};
const RANGES = [
  { id: "6h", label: "6 hours" },
  { id: "24h", label: "24 hours" },
  { id: "7d", label: "7 days" },
] as const;

const fmtTime = (ms: number, withDay = false) =>
  new Date(ms).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "numeric",
    minute: "2-digit",
    ...(withDay ? { day: "numeric", month: "short" } : {}),
  });

export function DeviceApp({ user }: { user: DiscomUser }) {
  const dev = useDevice();
  const [range, setRange] = useState<(typeof RANGES)[number]["id"]>("24h");
  const [rows, setRows] = useState<TelemetryRow[]>([]);
  const [events, setEvents] = useState<EventRow[]>([]);
  const [state, setState] = useState<"loading" | "open" | "private" | "error">("loading");
  const [allShown, setAllShown] = useState(false);
  const tel = dev.online ? dev.telemetry : null;
  const gotLive = dev.receivedAt !== null; // reload history once the first live reading arrives

  useEffect(() => {
    let old = false;
    void fetch(`/api/discom/history?range=${range}`, { cache: "no-store" })
      .then(async (r) => {
        const body = r.ok ? ((await r.json()) as { rows: TelemetryRow[]; events: EventRow[] }) : null;
        if (old) return;
        if (body) {
          setRows(body.rows.reverse());
          setEvents(body.events);
        }
        setState(body ? "open" : r.status === 401 || r.status === 403 ? "private" : "error");
      })
      .catch(() => !old && setState("error"));
    return () => {
      old = true;
    };
  }, [range, gotLive]);

  const chart = useMemo(
    () => rows.map((r) => ({ t: new Date(r.ts).getTime(), room: r.room_c, set: r.ac_on ? r.set_c : null, rh: r.room_rh, mode: r.mode })),
    [rows],
  );
  const modeStrip = useMemo(() => {
    const segs: { mode: DeviceMode; from: number; to: number }[] = [];
    for (const p of chart) {
      const last = segs[segs.length - 1];
      if (last && last.mode === p.mode) last.to = p.t;
      else segs.push({ mode: p.mode, from: p.t, to: p.t });
    }
    return segs;
  }, [chart]);

  const liveEvents: (DeviceEvent & { live: true })[] = dev.events.map((e) => ({ ...e, live: true }));
  const allEvents = [
    ...liveEvents.map((e) => ({ ms: (e.ts > 1e12 ? e.ts : e.ts * 1000) || Date.now(), type: e.type, detail: e.detail })),
    ...events.map((e) => ({ ms: new Date(e.ts).getTime(), type: e.type, detail: e.detail ?? "" })),
  ]
    .sort((a, b) => b.ms - a.ms)
    .filter((e, i, a) => i === 0 || !(a[i - 1].ms === e.ms && a[i - 1].type === e.type))
    .slice(0, 40);

  const lastSeen = dev.receivedAt ?? (rows.length ? new Date(rows[rows.length - 1].ts).getTime() : null);
  const latest = tel ?? null;
  const sensor = dev.telemetry?.sensor ?? rows.at(-1)?.sensor;

  return (
    <div className="min-h-dvh bg-canvas">
      <SiteHeader account={<AccountMenu user={user} />} />
      <DiscomTabs current="prototype" role={user.role} />
      <main>
        <section className={cn("device-band", tel && "device-live")}>
          <div className={cn("wrap grid items-center gap-x-16 gap-y-10 py-10 md:py-14", latest ? "lg:grid-cols-[minmax(0,1fr)_25rem_minmax(0,15rem)]" : "lg:grid-cols-[minmax(0,1fr)_25rem] lg:pr-28")}>
            <div className="flex flex-col gap-5">
              <h1 className="m-0 text-5xl leading-[1.02] font-semibold text-balance md:text-6xl">The real ThandaPuck</h1>
              <p className="m-0 max-w-md text-lg">
                Our working prototype, {config.deviceId}, in a real room. Everything here comes from the device itself.
              </p>
              <p className="m-0 flex items-start gap-2.5" role="status">
                <span aria-hidden className={cn("mt-1.5 h-3 w-3 shrink-0 rounded-full", tel ? "bg-[var(--dial)]" : "border-2 border-current")} />
                <span>
                  {tel
                    ? `Live device. Reading from ${fmtTime(dev.receivedAt!)}, updates ${dev.via === "saved" ? "about once a minute" : "every few seconds"}.`
                    : !dev.configured
                      ? "The live connection (MQTT) is not set up on this build."
                      : lastSeen
                        ? `Last seen at ${fmtTime(lastSeen, true)}.`
                        : "No reading received yet."}
                </span>
              </p>
            </div>
            <RoomDial
              roomC={latest?.roomC ?? null}
              setC={latest?.acOn ? latest.setC : null}
              note={latest ? "in the room now" : "We never fill the gap with an estimate."}
            />
            {latest && (
              <dl className="m-0 grid grid-cols-2 gap-x-8 gap-y-6 sm:grid-cols-3 lg:grid-cols-1">
                <Value label="AC is set to" value={latest.acOn ? `${latest.setC} °C` : "Off"} sub={latest.irSent && dev.via === "mqtt" ? "command just sent" : MODE_LABEL[latest.mode]} />
                {latest.wish !== undefined && <Value label="Family’s own temperature" value={`${latest.wish} °C`} sub={latest.learnN ? `learned from ${latest.learnN} ${latest.learnN === 1 ? "choice" : "choices"}` : "the start for a new home"} />}
                <Value label="Humidity" value={`${Math.round(latest.roomRH)}%`} sub={latest.roomRH >= 80 ? "very humid: setting 1 °C lower" : undefined} />
              </dl>
            )}
          </div>
        </section>

        <div className="wrap flex flex-col gap-4 pt-6">
          {tel?.test && (
            <div className="rounded-md bg-amber/15 px-4 py-2.5 text-base font-semibold text-amber-ink">
              TEST{typeof tel.minute === "number" ? `, test clock ${String(Math.floor(tel.minute / 60)).padStart(2, "0")}:${String(tel.minute % 60).padStart(2, "0")}` : ""}: the family is
              running a fast day on this device (one real minute is one hour). Mode and set temperature follow the test clock.
              {typeof tel.simC === "number" ? ` The rules use a SIMULATED room of ${tel.simC} °C; the room reading shown is real.` : " Sensor readings are real."} Nothing from a test is stored.
            </div>
          )}
          {tel?.demo && (
            <div className="rounded-md bg-amber/15 px-4 py-2.5 text-base font-semibold text-amber-ink">
              Demo time{typeof tel.minute === "number" ? ` ${String(Math.floor(tel.minute / 60)).padStart(2, "0")}:${String(tel.minute % 60).padStart(2, "0")}` : ""}: the device is running
              its simulated evening clock (DEMO_MODE). Sensor readings are still real.
            </div>
          )}
          <dl className="m-0 grid grid-cols-2 gap-x-6 gap-y-4 border-b border-line pb-6 md:grid-cols-4">
            <Info label="Firmware" value={dev.telemetry?.fw ?? rows.at(-1)?.fw ?? "–"} />
            <Info label="Sensor" value={sensor === "DHT11" ? "DHT11, within 2 °C" : (sensor ?? "–")} />
            <Info label="11 PM return slot" value={dev.telemetry ? `+${dev.telemetry.slot} min` : "–"} />
            <Info label="Feeder" value="Feeder 1 (simulated)" />
          </dl>
        </div>

        <section className="wrap flex flex-col gap-6 pt-14 md:pt-20">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-col">
              <h2 className="m-0 text-3xl leading-[1.1] font-semibold md:text-[2.75rem]">Room and AC history</h2>
              <span className="mt-2 text-lg text-ink-soft">Real readings, saved once a minute. Not smoothed.</span>
            </div>
            <div role="radiogroup" aria-label="Time range" className={cn("flex rounded-md bg-surface-2 p-1", state === "private" && "hidden")}>
              {RANGES.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  role="radio"
                  aria-checked={range === r.id}
                  onClick={() => setRange(r.id)}
                  className={cn("min-h-10 rounded-lg px-3 text-base", range === r.id ? "bg-surface font-semibold dark:bg-[#434c51] shadow-sm" : "font-semibold text-ink-soft")}
                >
                  {r.label}
                </button>
              ))}
            </div>
          </div>
          {state === "private" ? (
            <div className="flex flex-col items-start gap-5 bg-surface-2 p-6 md:flex-row md:items-center md:justify-between md:p-8">
              <p className="m-0 max-w-2xl text-lg">You were signed out. Sign in again to see the history.</p>
              <a href="/discom/login" className="btn btn-main btn-go shrink-0">
                Sign in
              </a>
            </div>
          ) : state === "error" ? (
            <Empty text="The history could not be loaded. Reload the page to try again." />
          ) : chart.length < 2 ? (
            <Empty text={state === "loading" ? "Loading history…" : "No readings in this time range."} />
          ) : (
            <figure className="m-0 flex flex-col gap-3">
              <History chart={chart} modes={modeStrip} />
              <ul className="m-0 flex list-none flex-wrap gap-x-4 gap-y-1 p-0 pl-12 text-ink-soft md:pl-14">
                {[...new Set(modeStrip.map((s) => s.mode))].map((m) => (
                  <li key={m} className="flex items-center gap-1.5">
                    <span className="h-3 w-3 rounded-sm" style={{ background: MODE_BG[m] }} /> {MODE_LABEL[m]}
                  </li>
                ))}
              </ul>
            </figure>
          )}
        </section>

        <section className={cn("wrap flex flex-col gap-5 pt-14 md:pt-20", state !== "open" && "hidden")}>
          <h2 className="m-0 text-3xl leading-[1.1] font-semibold md:text-[2.75rem]">What the puck did</h2>
          {allEvents.length === 0 ? (
            <Empty text="No events yet. IR commands, family overrides, comfort guard and DISCOM events appear here." />
          ) : (
            <ol className="m-0 flex list-none flex-col p-0">
              {allEvents.slice(0, allShown ? undefined : 10).map((e, i) => (
                <li key={i} className="grid gap-x-8 gap-y-0.5 border-b border-line py-3.5 md:grid-cols-[11rem_15rem_minmax(0,1fr)]">
                  <span className="text-ink-soft">{fmtTime(e.ms, true)}</span>
                  <span className="text-lg font-semibold">{e.type.replaceAll("_", " ").toLowerCase().replace(/^ir\b/, "IR").replace(/^\w/, (c) => c.toUpperCase())}</span>
                  <span className="break-words">{e.detail?.replace(/\s*\[y=[^\]]*\]/, "")}</span>
                </li>
              ))}
            </ol>
          )}
          {allEvents.length > 10 && !allShown && (
            <button type="button" onClick={() => setAllShown(true)} className="btn self-start">
              Show {allEvents.length - 10} more
            </button>
          )}
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}

type Reading = { t: number; room: number; set: number | null };

function History({ chart, modes }: { chart: Reading[]; modes: { mode: DeviceMode; from: number; to: number }[] }) {
  const from = chart[0].t;
  const span = chart[chart.length - 1].t - from;
  const temps = chart.flatMap((p) => (p.set === null ? [p.room] : [p.room, p.set]));
  const lo = Math.floor(Math.min(...temps)) - 2;
  const hi = Math.ceil(Math.max(...temps)) + 2;
  const step = hi - lo > 12 ? 4 : 2;
  const grid = Array.from({ length: hi - lo }, (_, i) => lo + 1 + i).filter((v) => v % step === 0);
  const setAt = chart.findLastIndex((p) => p.set !== null);
  const roomAt = Math.floor(chart.length * 0.12);
  return (
    <>
      <Plot
        label="Room temperature and AC setting over time"
        className="h-80 md:h-[27rem]"
        xs={chart.map((p) => p.t)}
        range={[lo, hi]}
        grid={grid}
        unit="°C"
        ticks={[0, 0.25, 0.5, 0.75, 1].filter((k) => span > 0 || k === 0).map((k) => ({ x: from + k * span, label: k % 0.5 === 0 ? fmtTime(from + k * span, span > 36 * 3600_000) : "" }))}
        time={(t) => fmtTime(t, true)}
        format={String}
        series={[
          { name: "Room", color: "var(--chart-tg)", fill: "var(--room-area)", step: true, values: chart.map((p) => p.room), tag: { at: roomAt, text: "Room (sensor)", align: "left" } },
          { name: "AC set", color: "var(--chart-base)", dash: "7 5", step: true, values: chart.map((p) => p.set), tag: setAt < 0 ? undefined : { at: setAt, text: "AC set", align: "right", below: true } },
        ]}
      />
      <div className="ml-12 flex h-6 md:ml-14" role="img" aria-label="Device mode over time">
        {modes.map((s, i) => (
          <div key={i} title={`${MODE_LABEL[s.mode]}, ${fmtTime(s.from)} to ${fmtTime(s.to)}`} style={{ flex: Math.max(1, s.to - s.from), background: MODE_BG[s.mode] }} />
        ))}
      </div>
    </>
  );
}

function Value({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd className="m-0">
        <span className="block text-4xl leading-tight font-semibold">{value}</span>
        {sub && <span>{sub}</span>}
      </dd>
    </div>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col">
      <dt className=" text-ink-soft">{label}</dt>
      <dd className="m-0 font-semibold">{value}</dd>
    </div>
  );
}

function Empty({ text }: { text: string }) {
  return <p className="m-0 rounded-md bg-surface-2 px-4 py-6 text-center text-base text-ink-soft">{text}</p>;
}
