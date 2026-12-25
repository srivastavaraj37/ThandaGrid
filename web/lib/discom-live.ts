"use client";

// The real state of each feeder for the dashboard, asked from the server every few seconds. It survives a reload and a new
// sign-in, and shows what a colleague started or ended.
import { useCallback, useEffect, useRef, useState } from "react";
import { discomCall } from "./discom-client";

export interface FeederLive {
  request: { start: number; end: number; by: string | null } | null; // unix seconds
  /** real homes with a puck on this feeder */
  homes: number;
  online: number;
  /** answers to the running request */
  yes: number;
  no: number;
}
export type AllLive = Record<string, FeederLive>;

const EVERY_MS = 10_000;

export function useFeedersLive(signedIn: boolean) {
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
    if (!signedIn) return;
    void refresh();
    const tick = () => document.visibilityState === "visible" && void refresh();
    const t = setInterval(tick, EVERY_MS);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [signedIn, refresh]);

  return { live, failed, refresh };
}
