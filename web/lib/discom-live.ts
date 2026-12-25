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

export function useFeedersLive() {
  const [live, setLive] = useState<AllLive | null>(null);
  const [failed, setFailed] = useState(false);
  const newest = useRef(0);

  /** An answer that was asked for before a newer one is dropped, so an old state never comes back on screen. */
  const refresh = useCallback(async () => {
    const mine = ++newest.current;
    const r = await discomCall<{ feeders: AllLive }>("request");
    if (mine !== newest.current) return;
    setFailed(!r.ok);
    if (r.ok) setLive(r.data.feeders);
  }, []);

  useEffect(() => {
    void refresh();
    const tick = () => document.visibilityState === "visible" && void refresh();
    const t = setInterval(tick, EVERY_MS);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [refresh]);

  return { live, failed, refresh };
}
