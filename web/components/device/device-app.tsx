"use client";

import { ArrowLeft, Cpu, Droplet, Fan, Radio, Snowflake, Thermometer, WifiOff } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { CartesianGrid, Label, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { LiveBadge, OfflineBadge } from "@/components/ui/badges";
import { ThemeToggle, useCssColors } from "@/components/theme-toggle";
import { config, supabaseConfigured, isDiscomApp } from "@/lib/config";
import type { DeviceEvent, DeviceMode } from "@/lib/contract";
import { cn } from "@/lib/format";
import { type EventRow, fetchEvents, fetchTelemetry, type TelemetryRow } from "@/lib/supabase";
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
  OFF: "#9aa3a0",
  NORMAL: "#5fae8a",
  PRE_COOL: "#7cc3e8",
  PEAK: "#0e5e45",
  EVENT: "#c2410c",
  COMFORT_GUARD: "#0b6e99",
  USER_HOLD: "#d97706",
};
const RANGES = [
  { id: "6h", label: "6 hours", ms: 6 * 3600_000 },
  { id: "24h", label: "24 hours", ms: 24 * 3600_000 },
  { id: "7d", label: "7 days", ms: 7 * 24 * 3600_000 },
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
  const [dbError, setDbError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const tel = dev.online ? dev.telemetry : null;
  const gotLive = dev.receivedAt !== null; // reload history once the first live reading arrives

  useEffect(() => {
    if (!supabaseConfigured()) return;
    const ms = RANGES.find((r) => r.id === range)!.ms;
    setLoading(true);
    Promise.all([fetchTelemetry(config.deviceId, new Date(Date.now() - ms).toISOString()), fetchEvents(config.deviceId)])
      .then(([t, e]) => {
        setRows(t.reverse());
        setEvents(e);
        setDbError(null);
      })
      .catch((err: Error) => setDbError(err.message))
      .finally(() => setLoading(false));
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
    <div className="min-h-dvh bg-canvas pb-10">
      <header className="sticky top-0 z-10 border-b border-line bg-canvas/90 backdrop-blur">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-2">
            <Link href={isDiscomApp ? "/" : "/home"} aria-label={isDiscomApp ? "Back to the dashboard" : "Back to the family app"} className="flex h-11 w-11 items-center justify-center rounded-full hover:bg-surface">
              <ArrowLeft size={22} aria-hidden />
            </Link>
            <div className="flex flex-col">
              <span className="text-xs font-bold tracking-widest text-brand">THANDAGRID · REAL DEVICE</span>
              <span className="text-xl font-extrabold tracking-tight">ThandaPuck {config.deviceId}</span>
            </div>
          </div>
          <ThemeToggle />
        </div>
      </header>

      <main className="mx-auto flex max-w-5xl flex-col gap-4 px-4 pt-4">
        <section className="flex flex-col gap-4 rounded-[24px] bg-surface p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            {tel ? <LiveBadge /> : <OfflineBadge />}
            <span className="text-sm text-ink-soft">
              {tel
                ? `Last reading ${fmtTime(dev.receivedAt!)}`
                : !dev.configured
                  ? "Live connection (MQTT) is not set up on this build"
                  : lastSeen
                    ? `Device offline, last seen at ${fmtTime(lastSeen, true)}`
                    : "Device offline, no reading received yet"}
            </span>
          </div>
          {tel?.test && (
            <div className="rounded-2xl bg-amber/15 px-4 py-2.5 text-[0.9375rem] font-semibold text-amber-ink">
              TEST{typeof tel.minute === "number" ? `, test clock ${String(Math.floor(tel.minute / 60)).padStart(2, "0")}:${String(tel.minute % 60).padStart(2, "0")}` : ""}: the family is
              running a fast day on this device (one real minute is one hour). Mode and set temperature follow the test clock.
              {typeof tel.simC === "number" ? ` The rules use a SIMULATED room of ${tel.simC} °C; the room reading shown is real.` : " Sensor readings are real."} Nothing from a test is stored.
            </div>
          )}
          {tel?.demo && (
            <div className="rounded-2xl bg-amber/15 px-4 py-2.5 text-[0.9375rem] font-semibold text-amber-ink">
              Demo time{typeof tel.minute === "number" ? ` ${String(Math.floor(tel.minute / 60)).padStart(2, "0")}:${String(tel.minute % 60).padStart(2, "0")}` : ""}: the device is running
              its simulated evening clock (DEMO_MODE). Sensor readings are still real.
            </div>
          )}
          {latest ? (
            <div className="grid grid-cols-2 gap-2.5 md:grid-cols-4">
              <Value icon={Thermometer} label="Room temperature" value={`${latest.roomC} °C`} sub={latest.sensor === "DHT11" ? "DHT11, 1 °C steps" : latest.sensor} />
              <Value icon={Droplet} label="Humidity" value={`${Math.round(latest.roomRH)}%`} sub={latest.roomRH >= 70 ? "humid: setting 1 °C lower" : "relative humidity"} />
              <Value icon={Snowflake} label="AC" value={latest.acOn ? `${latest.setC} °C` : "Off"} sub={latest.irSent ? "IR command just sent" : "set temperature"} />
              <Value icon={Fan} label="Fan" value={["Off", "Low", "Medium"][latest.fan] ?? String(latest.fan)} sub={`Mode: ${MODE_LABEL[latest.mode]}`} />
            </div>
          ) : (
            <div className="flex items-center gap-3 rounded-2xl bg-surface-2 px-4 py-5 text-ink-soft">
              <WifiOff size={24} aria-hidden /> No live values are shown while the device is offline. Nothing on this page is
              estimated.
            </div>
          )}
          <dl className="m-0 grid grid-cols-2 gap-x-6 gap-y-2 text-[0.9375rem] md:grid-cols-4">
            <Info label="Firmware" value={dev.telemetry?.fw ?? rows.at(-1)?.fw ?? "–"} />
            <Info label="Sensor" value={dev.telemetry?.sensor ?? rows.at(-1)?.sensor ?? "–"} />
            <Info label="11 PM return slot" value={dev.telemetry ? `+${dev.telemetry.slot} min` : "–"} />
            <Info label="Feeder" value="Feeder 1 (simulated)" />
          </dl>
        </section>

        <section className="flex flex-col gap-4 rounded-[24px] bg-surface p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-col">
              <h2 className="m-0 text-lg font-extrabold">Room and AC history</h2>
              <span className="text-[0.8125rem] text-ink-soft">Real readings stored once a minute (Supabase). Not smoothed.</span>
            </div>
            <div role="radiogroup" aria-label="Time range" className="flex rounded-xl bg-surface-2 p-1">
              {RANGES.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  role="radio"
                  aria-checked={range === r.id}
                  onClick={() => setRange(r.id)}
                  className={cn("min-h-10 rounded-lg px-3 text-sm", range === r.id ? "bg-surface font-bold shadow-sm" : "font-semibold text-ink-soft")}
                >
                  {r.label}
                </button>
              ))}
            </div>
          </div>
          {!supabaseConfigured() ? (
            <Empty text="The history database is not connected on this build, so no history is shown." />
          ) : dbError ? (
            <Empty text={`Could not load history: ${dbError}`} />
          ) : chart.length < 2 ? (
            <Empty text={loading ? "Loading history…" : "No readings in this time range."} />
          ) : (
            <figure className="m-0 flex flex-col gap-2">
              <figcaption className="text-sm font-bold">Room temperature and AC setting (°C)</figcaption>
              <div className="h-[260px]">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={chart} margin={{ top: 8, right: 12, bottom: 22, left: 0 }}>
                    <CartesianGrid stroke={colors.line} vertical={false} />
                    <XAxis
                      dataKey="t"
                      type="number"
                      domain={["dataMin", "dataMax"]}
                      tickFormatter={(v: number) => fmtTime(v, span > 36 * 3600_000)}
                      tick={{ fill: colors["ink-soft"], fontSize: 12 }}
                      stroke={colors.line}
                    >
                      <Label value="Time (IST)" position="insideBottom" offset={-14} fill={colors["ink-soft"]} fontSize={12} />
                    </XAxis>
                    <YAxis domain={["dataMin - 1", "dataMax + 1"]} tick={{ fill: colors["ink-soft"], fontSize: 12 }} stroke={colors.line} width={44} allowDecimals={false}>
                      <Label value="°C" angle={-90} position="insideLeft" offset={12} fill={colors["ink-soft"]} fontSize={12} />
                    </YAxis>
                    <Tooltip
                      labelFormatter={(v) => fmtTime(Number(v), true)}
                      formatter={(v, n) => [`${v} °C`, String(n)]}
                      contentStyle={{ background: colors.surface, border: `1px solid ${colors.line}`, borderRadius: 12, color: colors.ink }}
                    />
                    <Legend wrapperStyle={{ fontSize: 13, paddingTop: 18 }} />
                    <Line name="Room (sensor)" dataKey="room" type="stepAfter" stroke={colors["chart-tg"]} strokeWidth={2.5} dot={false} isAnimationActive={false} />
                    <Line name="AC set" dataKey="set" type="stepAfter" stroke={colors["chart-base"]} strokeWidth={2} strokeDasharray="5 4" dot={false} connectNulls={false} isAnimationActive={false} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
              <span className="mt-3 text-sm font-bold">Mode</span>
              <div className="flex h-5 overflow-hidden rounded-md" role="img" aria-label="Device mode over time">
                {modeStrip.map((s, i) => (
                  <div key={i} title={`${MODE_LABEL[s.mode]}, ${fmtTime(s.from)} to ${fmtTime(s.to)}`} style={{ flex: Math.max(1, s.to - s.from), background: MODE_BG[s.mode] }} />
                ))}
              </div>
              <ul className="m-0 flex list-none flex-wrap gap-x-4 gap-y-1 p-0 text-xs text-ink-soft">
                {[...new Set(modeStrip.map((s) => s.mode))].map((m) => (
                  <li key={m} className="flex items-center gap-1.5">
                    <span className="h-3 w-3 rounded-sm" style={{ background: MODE_BG[m] }} /> {MODE_LABEL[m]}
                  </li>
                ))}
              </ul>
            </figure>
          )}
        </section>

        <section className="flex flex-col gap-3 rounded-[24px] bg-surface p-5">
          <h2 className="m-0 text-lg font-extrabold">Event log</h2>
          {allEvents.length === 0 ? (
            <Empty text="No events yet. IR commands, family overrides, comfort guard and DISCOM events appear here." />
          ) : (
            <ol className="m-0 flex list-none flex-col p-0">
              {allEvents.map((e, i) => (
                <li key={i} className="flex items-start gap-3 border-b border-line py-2.5 last:border-0">
                  <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-surface-2">
                    {e.type === "IR_SENT" ? <Radio size={16} aria-hidden /> : <Cpu size={16} aria-hidden />}
                  </span>
                  <div className="flex min-w-0 flex-col">
                    <span className="text-[0.9375rem] font-bold">{e.type.replaceAll("_", " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase())}</span>
                    {e.detail && <span className="text-sm break-words text-ink-soft">{e.detail}</span>}
                  </div>
                  <span className="ml-auto shrink-0 text-xs text-ink-soft">{fmtTime(e.ms, true)}</span>
                </li>
              ))}
            </ol>
          )}
        </section>
      </main>
    </div>
  );
}

function Value({ icon: Icon, label, value, sub }: { icon: typeof Fan; label: string; value: string; sub?: string }) {
  return (
    <div className="flex flex-col gap-1 rounded-2xl bg-surface-2 px-4 py-3.5">
      <span className="flex items-center gap-1.5 text-[0.8125rem] font-semibold text-ink-soft">
        <Icon size={16} aria-hidden /> {label}
      </span>
      <span className="text-[1.75rem] leading-tight font-extrabold tracking-tight">{value}</span>
      {sub && <span className="text-xs text-ink-soft">{sub}</span>}
    </div>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col">
      <dt className="text-xs text-ink-soft">{label}</dt>
      <dd className="m-0 font-semibold">{value}</dd>
    </div>
  );
}

function Empty({ text }: { text: string }) {
  return <p className="m-0 rounded-2xl bg-surface-2 px-4 py-6 text-center text-[0.9375rem] text-ink-soft">{text}</p>;
}
