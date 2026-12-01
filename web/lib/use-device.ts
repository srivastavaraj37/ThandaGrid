"use client";

// Live data from the one real ThandaPuck over MQTT (EMQX Cloud Serverless, WebSockets + TLS on port 8084).
// Never invents values: if there is no message, the UI shows "offline" with the last time seen.

import type { MqttClient } from "mqtt";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { config, mqttConfigured } from "./config";
import { type Command, type DeviceEvent, type DrMessage, isTelemetry, type Telemetry, topics } from "./contract";

export type Connection = "unconfigured" | "connecting" | "connected" | "error";

interface DeviceState {
  connection: Connection;
  telemetry: Telemetry | null;
  receivedAt: number | null; // ms, browser clock, when the last telemetry arrived
  status: "online" | "offline" | null; // retained status topic (last will = offline)
  events: DeviceEvent[];
  dr: DrMessage | null; // retained DISCOM message for the device's feeder
}

let state: DeviceState = { connection: "unconfigured", telemetry: null, receivedAt: null, status: null, events: [], dr: null };
const listeners = new Set<() => void>();
const set = (patch: Partial<DeviceState>) => {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
};

let client: MqttClient | null = null;
let starting = false;

async function start() {
  if (client || starting || !mqttConfigured()) return;
  starting = true;
  set({ connection: "connecting" });
  const mqtt = (await import("mqtt")).default;
  const id = config.deviceId;
  client = mqtt.connect(config.mqtt.url, {
    username: config.mqtt.username,
    password: config.mqtt.password,
    clientId: `tg-web-${Math.random().toString(16).slice(2, 10)}`,
    reconnectPeriod: 5000,
    connectTimeout: 15000,
    clean: true,
  });
  client.on("connect", () => {
    set({ connection: "connected" });
    client!.subscribe([topics.telemetry(id), topics.event(id), topics.status(id), topics.dr(config.deviceFeeder)], { qos: 1 });
  });
  client.on("error", () => set({ connection: "error" }));
  client.on("offline", () => set({ connection: "connecting" }));
  client.on("message", (topic, payload) => {
    const text = payload.toString();
    try {
      if (topic === topics.status(id)) {
        set({ status: text.trim().toLowerCase() === "offline" ? "offline" : "online" });
      } else if (topic === topics.telemetry(id)) {
        const t = JSON.parse(text);
        if (isTelemetry(t)) set({ telemetry: t, receivedAt: Date.now(), status: "online" });
      } else if (topic === topics.event(id)) {
        const e = JSON.parse(text) as DeviceEvent;
        if (e && typeof e.type === "string") set({ events: [e, ...state.events].slice(0, 50) });
      } else if (topic === topics.dr(config.deviceFeeder)) {
        set({ dr: text ? (JSON.parse(text) as DrMessage) : null });
      }
    } catch {
      // ignore malformed messages; never display them
    }
  });
  starting = false;
}

function subscribe(l: () => void) {
  listeners.add(l);
  void start();
  return () => listeners.delete(l);
}
const serverState: DeviceState = state;

/** Telemetry counts as fresh for 3 reporting intervals (60 s normally, 5 s in demo mode). */
export function isFresh(t: Telemetry | null, receivedAt: number | null, now: number): boolean {
  if (!t || !receivedAt) return false;
  const interval = t.demo ? 5_000 : 60_000;
  return now - receivedAt < interval * 3 + 5_000;
}

export function useDevice() {
  const s = useSyncExternalStore(subscribe, () => state, () => serverState);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 5000);
    return () => clearInterval(t);
  }, []);
  const online = s.status !== "offline" && isFresh(s.telemetry, s.receivedAt, now);

  const sendCommand = useCallback(async (cmd: Command) => {
    if (!client || state.connection !== "connected") return false;
    await client.publishAsync(topics.cmd(config.deviceId), JSON.stringify(cmd), { qos: 1 });
    return true;
  }, []);

  const publishDr = useCallback(async (feederId: string, msg: DrMessage | null) => {
    if (!client || state.connection !== "connected") return false;
    // retained, so devices that reconnect still see the request; an empty retained message clears it
    await client.publishAsync(topics.dr(feederId), msg ? JSON.stringify(msg) : "", { qos: 1, retain: true });
    return true;
  }, []);

  return { ...s, online, now, sendCommand, publishDr, configured: mqttConfigured() };
}

/** The DISCOM request is live for this device right now. */
export function drActive(dr: DrMessage | null, nowMs: number): boolean {
  if (!dr?.active) return false;
  const t = nowMs / 1000;
  return t >= dr.start - 60 && t < dr.end;
}
