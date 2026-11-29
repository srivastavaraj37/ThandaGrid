"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { FeederForecast, FeederResult } from "./sim/fleet";
import type { WorkerRequest } from "./sim/fleet.worker";

export interface FeederEvent {
  startIdx: number;
  endIdx: number;
  delta: Float64Array | null; // null while the simulation is running
}

/** Runs the simulated fleet in a Web Worker and keeps DISCOM events per feeder. */
export function useFleet(first?: string) {
  const workerRef = useRef<Worker | null>(null);
  const [feeders, setFeeders] = useState<Record<string, FeederResult>>({});
  const [ready, setReady] = useState(false);
  const [events, setEvents] = useState<Record<string, FeederEvent>>({});
  const [forecast, setForecast] = useState<{ tmax: number; tmin: number; results: FeederForecast[] } | null>(null);

  useEffect(() => {
    const w = new Worker(new URL("./sim/fleet.worker.ts", import.meta.url));
    workerRef.current = w;
    w.onmessage = (e) => {
      const m = e.data;
      if (m.type === "feeder") setFeeders((f) => ({ ...f, [m.result.def.id]: m.result }));
      else if (m.type === "fleet-done") setReady(true);
      else if (m.type === "forecast") setForecast({ tmax: m.tmax, tmin: m.tmin, results: m.results });
      else if (m.type === "event")
        setEvents((ev) => {
          const cur = ev[m.feederId];
          if (!cur || cur.startIdx !== m.startIdx) return ev; // cancelled or replaced meanwhile
          return { ...ev, [m.feederId]: { ...cur, delta: m.delta } };
        });
    };
    w.postMessage({ type: "fleet", first } satisfies WorkerRequest);
    return () => w.terminate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const startEvent = useCallback((feederId: string, startIdx: number, endIdx: number) => {
    setEvents((ev) => ({ ...ev, [feederId]: { startIdx, endIdx, delta: null } }));
    workerRef.current?.postMessage({ type: "event", feederId, startIdx, endIdx } satisfies WorkerRequest);
  }, []);

  const endEvent = useCallback((feederId: string) => {
    setEvents((ev) => {
      const next = { ...ev };
      delete next[feederId];
      return next;
    });
  }, []);

  const runForecast = useCallback((tmax: number, tmin: number) => {
    workerRef.current?.postMessage({ type: "forecast", tmax, tmin } satisfies WorkerRequest);
  }, []);

  return { feeders, ready, events, startEvent, endEvent, forecast, runForecast };
}

/** Simulated evening clock. Index 0 = 5 PM, one step per minute, runs to 2 AM (540). */
export const CLOCK_MAX = 540;

function initialIndex(): number {
  const ist = new Date(Date.now() + 5.5 * 3600_000);
  const mins = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  const idx = (mins - 17 * 60 + 1440) % 1440;
  return idx <= CLOCK_MAX ? idx : 210; // outside the evening, start the demo at 8:30 PM
}

export function useSimClock() {
  const [index, setIndex] = useState(210);
  const [playing, setPlaying] = useState(false);
  useEffect(() => setIndex(initialIndex()), []);
  useEffect(() => {
    if (!playing) return;
    const t = setInterval(() => setIndex((i) => (i >= CLOCK_MAX ? 0 : i + 1)), 120);
    return () => clearInterval(t);
  }, [playing]);
  return { index, setIndex, playing, setPlaying };
}
