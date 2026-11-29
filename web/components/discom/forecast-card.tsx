"use client";

import { CloudSun, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { SimBadge } from "@/components/ui/badges";
import { fmtInt } from "@/lib/format";
import type { FeederForecast } from "@/lib/sim/fleet";

const DELHI = { lat: 28.61, lon: 77.21 };

/** Tomorrow's evening AC load from the free Open-Meteo forecast for Delhi plus the room model. */
export function ForecastCard({
  feederId,
  feederName,
  forecast,
  onRun,
}: {
  feederId: string;
  feederName: string;
  forecast: { tmax: number; tmin: number; results: FeederForecast[] } | null;
  onRun: (tmax: number, tmin: number) => void;
}) {
  const [weather, setWeather] = useState<{ date: string; tmax: number; tmin: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${DELHI.lat}&longitude=${DELHI.lon}&daily=temperature_2m_max,temperature_2m_min&timezone=Asia%2FKolkata&forecast_days=2`;
      const res = await fetch(url);
      if (!res.ok) throw new Error(`Open-Meteo ${res.status}`);
      const d = await res.json();
      const w = { date: d.daily.time[1] as string, tmax: d.daily.temperature_2m_max[1] as number, tmin: d.daily.temperature_2m_min[1] as number };
      setWeather(w);
      onRun(w.tmax, w.tmin);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [onRun]);

  useEffect(() => {
    void load();
  }, [load]);

  const f = forecast?.results.find((r) => r.feederId === feederId);
  const rec = !f
    ? null
    : f.maxLoadTg >= 90
      ? { tone: "warm", text: `Plan a DISCOM help event: even with ThandaGrid, ${feederName} is expected to reach ${Math.round(f.maxLoadTg)}% loading.` }
      : f.maxLoadBase >= 90
        ? { tone: "ok", text: `No event needed: ThandaGrid keeps ${feederName} at ${Math.round(f.maxLoadTg)}% (it would be ${Math.round(f.maxLoadBase)}% without).` }
        : { tone: "ok", text: `No event needed: expected maximum loading ${Math.round(f.maxLoadTg)}%.` };

  const dateLabel = weather ? new Date(`${weather.date}T12:00:00+05:30`).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "short" }) : "";

  return (
    <section aria-labelledby="fc-title" className="flex flex-col gap-3 rounded-[24px] bg-surface p-4 md:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <CloudSun size={22} className="text-brand" aria-hidden />
          <h2 id="fc-title" className="m-0 text-lg font-extrabold">
            Peak forecast for tomorrow
          </h2>
        </div>
        <SimBadge label="FORECAST" />
      </div>
      {error ? (
        <div className="flex items-center justify-between gap-3 rounded-2xl bg-surface-2 px-4 py-3 text-sm text-ink-soft">
          Weather forecast unavailable ({error}).
          <button type="button" onClick={() => void load()} className="flex min-h-11 items-center gap-1.5 font-bold text-brand">
            <RefreshCw size={16} aria-hidden /> Retry
          </button>
        </div>
      ) : !weather ? (
        <p className="m-0 text-sm text-ink-soft">Loading the Delhi weather forecast…</p>
      ) : (
        <>
          <p className="m-0 text-[0.9375rem]">
            {dateLabel}, Delhi: <b>{weather.tmax.toFixed(1)} °C</b> max, <b>{weather.tmin.toFixed(1)} °C</b> min (Open-Meteo).
          </p>
          {f ? (
            <>
              <div className="grid grid-cols-2 gap-2.5">
                <div className="flex flex-col rounded-2xl bg-surface-2 px-3.5 py-3">
                  <span className="text-xs font-semibold text-ink-soft">Evening AC peak, {feederName}</span>
                  <span className="text-xl font-extrabold">{fmtInt(f.tgPeak)} kW</span>
                  <span className="text-xs text-ink-soft">{fmtInt(f.basePeak)} kW without ThandaGrid</span>
                </div>
                <div className="flex flex-col rounded-2xl bg-surface-2 px-3.5 py-3">
                  <span className="text-xs font-semibold text-ink-soft">Max loading</span>
                  <span className="text-xl font-extrabold">{Math.round(f.maxLoadTg)}%</span>
                  <span className="text-xs text-ink-soft">{Math.round(f.maxLoadBase)}% without</span>
                </div>
              </div>
              <p className={rec!.tone === "warm" ? "m-0 rounded-2xl bg-warm-soft px-4 py-3 text-[0.9375rem] font-semibold text-warm-ink" : "m-0 rounded-2xl bg-brand-soft px-4 py-3 text-[0.9375rem] font-semibold text-brand-ink"}>
                {rec!.text}
              </p>
            </>
          ) : (
            <p className="m-0 text-sm text-ink-soft">Running the room model on tomorrow&apos;s weather…</p>
          )}
          <p className="m-0 text-xs leading-relaxed text-ink-soft">
            Forecast: the same simulated homes and room model, driven by tomorrow&apos;s forecast maximum and minimum temperature
            instead of a typical May day.
          </p>
        </>
      )}
    </section>
  );
}
