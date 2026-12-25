"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { CartesianGrid, Label, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { LiveBadge, OfflineBadge } from "@/components/ui/badges";
import { SiteFooter } from "@/components/site/site-footer";
import { SiteHeader } from "@/components/site/site-header";
import { useCssColors } from "@/components/theme-toggle";
import { config } from "@/lib/config";
import type { DeviceEvent, DeviceMode } from "@/lib/contract";
import { cn } from "@/lib/format";
import type { EventRow, TelemetryRow } from "@/lib/supabase";
import { useDevice } from "@/lib/use-device";

const MODE_LABEL: Record<DeviceMode, string> = {
  OFF: "AC off",
  NORMAL: "Normal 27 °C",
  PRE_COOL: "Pre-cool",
  PEAK: "Peak save",
  EVENT: "Grid help",
  COMFORT_GUARD: "Comfort guard",
  USER_HOLD: "Family setting",
};
const MODE_BG: Record<DeviceMode, string> = {
  OFF: "var(--mode-off)",
  NORMAL: "var(--mode-normal)",
  PRE_COOL: "var(--cool)",
  PEAK: "var(--mode-peak)",
  EVENT: "var(--mode-event)",
  COMFORT_GUARD: "var(--mode-guard)",
  USER_HOLD: "var(--mode-hold)",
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

export function DeviceApp() {
  const dev = useDevice();
  const colors = useCssColors(["chart-tg", "chart-base", "ink-soft", "line", "surface", "ink"] as const);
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
  const span = chart.length > 1 ? chart[chart.length - 1].t - chart[0].t : 0;

  return (
    <div className="min-h-dvh bg-canvas">
      <SiteHeader />
      <main className="wrap flex flex-col gap-10 pt-10">
        <div className="max-w-2xl">
          <h1 className="m-0 text-4xl leading-tight font-semibold">The real ThandaPuck</h1>
          <p className="m-0 mt-2 text-lg text-ink-soft">
            This is our breadboard prototype, {config.deviceId}, in a real room. Everything here comes from the device itself.
          </p>
        </div>
        <section className="flex flex-col gap-5 border-t border-line pt-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            {tel ? <LiveBadge /> : <OfflineBadge />}
            <span className="text-base text-ink-soft">
              {tel
                ? `Reading from ${fmtTime(dev.receivedAt!)}, updates ${dev.via === "saved" ? "about once a minute" : "every few seconds"}`
                : !dev.configured
                  ? "Live connection (MQTT) is not set up on this build"
                  : lastSeen
                    ? `Device offline, last seen at ${fmtTime(lastSeen, true)}`
                    : "Device offline, no reading received yet"}
            </span>
          </div>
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
          {latest ? (
            <div className="grid grid-cols-2 gap-x-8 gap-y-6 md:grid-cols-4">
              <Value label="Room temperature" value={`${latest.roomC} °C`} sub={latest.sensor === "DHT11" ? "DHT11, 1 °C steps" : latest.sensor} />
              <Value label="Humidity" value={`${Math.round(latest.roomRH)}%`} sub={latest.roomRH >= 70 ? "humid: setting 1 °C lower" : "relative humidity"} />
              <Value label="AC" value={latest.acOn ? `${latest.setC} °C` : "Off"} sub={latest.irSent && dev.via === "mqtt" ? "IR command just sent" : "set temperature"} />
              <Value label="Fan" value={["Off", "Low", "Medium"][latest.fan] ?? String(latest.fan)} sub={`Mode: ${MODE_LABEL[latest.mode]}`} />
            </div>
          ) : (
            <p className="m-0 rounded-md bg-surface-2 px-4 py-5">
              The device is offline, so there are no live values to show. We never fill the gap with an estimate.
            </p>
          )}
          <dl className="m-0 grid grid-cols-2 gap-x-6 gap-y-2 text-base md:grid-cols-4">
            <Info label="Firmware" value={dev.telemetry?.fw ?? rows.at(-1)?.fw ?? "–"} />
            <Info label="Sensor" value={dev.telemetry?.sensor ?? rows.at(-1)?.sensor ?? "–"} />
            <Info label="11 PM return slot" value={dev.telemetry ? `+${dev.telemetry.slot} min` : "–"} />
            <Info label="Feeder" value="Feeder 1 (simulated)" />
          </dl>
        </section>

        <section className="flex flex-col gap-5 border-t border-line pt-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-col">
              <h2 className="m-0 text-2xl font-semibold">Room and AC history</h2>
              <span className="text-base text-ink-soft">Real readings, saved once a minute. Not smoothed.</span>
            </div>
            <div role="radiogroup" aria-label="Time range" className={cn("flex rounded-md bg-surface-2 p-1", state === "private" && "hidden")}>
              {RANGES.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  role="radio"
                  aria-checked={range === r.id}
                  onClick={() => setRange(r.id)}
                  className={cn("min-h-10 rounded-lg px-3 text-base", range === r.id ? "bg-surface font-semibold dark:bg-[#2c3236] shadow-sm" : "font-semibold text-ink-soft")}
                >
                  {r.label}
                </button>
              ))}
            </div>
          </div>
          {state === "private" ? (
            <p className="m-0 max-w-2xl">
              A room&apos;s history shows when people are home, so it is private. Reviewers can see it for our own test device after they{" "}
              <Link href="/discom/login" className="link">
                sign in
              </Link>
              .
            </p>
          ) : state === "error" ? (
            <Empty text="The history could not be loaded. Reload the page to try again." />
          ) : chart.length < 2 ? (
            <Empty text={state === "loading" ? "Loading history…" : "No readings in this time range."} />
          ) : (
            <figure className="m-0 flex flex-col gap-2">
              <figcaption className="text-base font-semibold">Room temperature and AC setting (°C)</figcaption>
              <div className="h-80">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={chart} margin={{ top: 8, right: 12, bottom: 22, left: 0 }}>
                    <CartesianGrid stroke={colors.line} vertical={false} />
                    <XAxis
                      dataKey="t"
                      type="number"
                      domain={["dataMin", "dataMax"]}
                      tickFormatter={(v: number) => fmtTime(v, span > 36 * 3600_000)}
                      tick={{ fill: colors["ink-soft"], fontSize: 14 }}
                      stroke={colors.line}
                    >
                      <Label value="Time (IST)" position="insideBottom" offset={-14} fill={colors["ink-soft"]} fontSize={14} />
                    </XAxis>
                    <YAxis domain={["dataMin - 1", "dataMax + 1"]} tick={{ fill: colors["ink-soft"], fontSize: 14 }} stroke={colors.line} width={44} allowDecimals={false}>
                      <Label value="°C" angle={-90} position="insideLeft" offset={12} fill={colors["ink-soft"]} fontSize={14} />
                    </YAxis>
                    <Tooltip
                      labelFormatter={(v) => fmtTime(Number(v), true)}
                      formatter={(v, n) => [`${v} °C`, String(n)]}
                      contentStyle={{ background: colors.surface, border: `1px solid ${colors.line}`, borderRadius: 6, color: colors.ink }}
                    />
                    <Legend wrapperStyle={{ fontSize: 15, paddingTop: 18 }} />
                    <Line name="Room (sensor)" dataKey="room" type="stepAfter" stroke={colors["chart-tg"]} strokeWidth={2.5} dot={false} isAnimationActive={false} />
                    <Line name="AC set" dataKey="set" type="stepAfter" stroke={colors["chart-base"]} strokeWidth={2} strokeDasharray="5 4" dot={false} connectNulls={false} isAnimationActive={false} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
              <span className="mt-3 text-base font-semibold">Mode</span>
              <div className="flex h-5 overflow-hidden rounded-md" role="img" aria-label="Device mode over time">
                {modeStrip.map((s, i) => (
                  <div key={i} title={`${MODE_LABEL[s.mode]}, ${fmtTime(s.from)} to ${fmtTime(s.to)}`} style={{ flex: Math.max(1, s.to - s.from), background: MODE_BG[s.mode] }} />
                ))}
              </div>
              <ul className="m-0 flex list-none flex-wrap gap-x-4 gap-y-1 p-0 text-base text-ink-soft">
                {[...new Set(modeStrip.map((s) => s.mode))].map((m) => (
                  <li key={m} className="flex items-center gap-1.5">
                    <span className="h-3 w-3 rounded-sm" style={{ background: MODE_BG[m] }} /> {MODE_LABEL[m]}
                  </li>
                ))}
              </ul>
            </figure>
          )}
        </section>

        <section className={cn("flex flex-col gap-3 border-t border-line pt-6", state !== "open" && "hidden")}>
          <h2 className="m-0 text-2xl font-semibold">Event log</h2>
          {allEvents.length === 0 ? (
            <Empty text="No events yet. IR commands, family overrides, comfort guard and DISCOM events appear here." />
          ) : (
            <ol className="m-0 flex list-none flex-col p-0">
              {allEvents.slice(0, allShown ? undefined : 10).map((e, i) => (
                <li key={i} className="flex items-start gap-3 border-b border-line py-2.5 last:border-0">
                  <div className="flex min-w-0 flex-col">
                    <span className="text-base font-semibold">{e.type.replaceAll("_", " ").toLowerCase().replace(/^ir\b/, "IR").replace(/^\w/, (c) => c.toUpperCase())}</span>
                    {e.detail && <span className="text-base break-words text-ink-soft">{e.detail.replace(/\s*\[y=[^\]]*\]/, "")}</span>}
                  </div>
                  <span className="ml-auto shrink-0 text-base text-ink-soft">{fmtTime(e.ms, true)}</span>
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

function Value({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="flex flex-col">
      <span className="text-ink-soft">{label}</span>
      <span className="text-4xl leading-tight font-semibold">{value}</span>
      {sub && <span className="text-ink-soft">{sub}</span>}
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
