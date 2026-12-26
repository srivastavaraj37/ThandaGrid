"use client";

// The real state of each feeder for the dashboard, asked from the server every few seconds. It survives a reload and a new
// sign-in, and shows what a colleague started or ended.
import { useCallback, useEffect, useRef, useState } from "react";
import { discomCall } from "./discom-client";

/** One grid help request, in unix seconds. */
export interface HelpRequest {
  start: number;
  /** when it stopped, or will stop by itself */
  end: number;
  running: boolean;
  by: string | null;
  /** null when it ran to its end */
  endedBy: string | null;
  /** how many homes answered */
  yes: number;
  no: number;
}
export interface FeederLive {
  /** real homes with a puck on this feeder */
  homes: number;
  online: number;
  request: HelpRequest | null;
  /** newest first */
  past: HelpRequest[];
}
export type AllLive = Record<string, FeederLive>;

const EVERY_MS = 10_000;
/** While homes can still answer: often at first, when most answers come, then a little slower. */
const ANSWERS_MS = 1500;
const LATE_ANSWERS_MS = 4000;
const FRESH_S = 15 * 60;

export function nextLook(live: AllLive | null, now: number): number {
  const waiting = Object.values(live ?? {}).flatMap((f) => (f.request && f.request.yes + f.request.no < f.homes ? [f.request] : []));
  if (!waiting.length) return EVERY_MS;
  return waiting.some((r) => now - r.start < FRESH_S) ? ANSWERS_MS : LATE_ANSWERS_MS;
}

export function useFeedersLive() {
  const [live, setLive] = useState<AllLive | null>(null);
  const [failed, setFailed] = useState(false);
  const [every, setEvery] = useState(EVERY_MS);
  const newest = useRef(0);
  const asking = useRef(false);

  /** An answer that was asked for before a newer one is dropped, so an old state never comes back on screen. */
  const refresh = useCallback(async () => {
    asking.current = true;
    const mine = ++newest.current;
    const r = await discomCall<{ feeders: AllLive }>("request");
    if (mine !== newest.current) return;
    asking.current = false;
    setFailed(!r.ok);
    if (!r.ok) return setEvery(EVERY_MS);
    setLive(r.data.feeders);
    setEvery(nextLook(r.data.feeders, Date.now() / 1000));
  }, []);

  useEffect(() => void refresh(), [refresh]);

  useEffect(() => {
    // a slow answer is waited for, not asked for again
    const tick = () => document.visibilityState === "visible" && !asking.current && void refresh();
    const t = setInterval(tick, every);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [refresh, every]);

  return { live, failed, refresh };
}
