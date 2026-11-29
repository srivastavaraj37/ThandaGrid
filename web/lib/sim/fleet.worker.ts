// Runs the fleet simulation off the main thread so the page stays smooth on phones.
import { eventDelta, FEEDERS, forecastFeeder, simulateFeeder } from "./fleet";

export type WorkerRequest = { type: "fleet"; first?: string } | { type: "event"; feederId: string; startIdx: number; endIdx: number }
  | { type: "forecast"; tmax: number; tmin: number };

self.onmessage = (e: MessageEvent<WorkerRequest>) => {
  const msg = e.data;
  if (msg.type === "fleet") {
    // the feeder on screen first, so the page fills in quickly
    const order = [...FEEDERS].sort((a, b) => Number(b.id === msg.first) - Number(a.id === msg.first));
    for (const def of order) {
      const r = simulateFeeder(def);
      self.postMessage({ type: "feeder", result: r });
    }
    self.postMessage({ type: "fleet-done" });
  } else if (msg.type === "forecast") {
    const results = FEEDERS.map((def) => forecastFeeder(def, msg.tmax, msg.tmin));
    self.postMessage({ type: "forecast", tmax: msg.tmax, tmin: msg.tmin, results });
  } else if (msg.type === "event") {
    const def = FEEDERS.find((f) => f.id === msg.feederId);
    if (!def) return;
    const delta = eventDelta(def, msg.startIdx, msg.endIdx);
    self.postMessage({ type: "event", feederId: msg.feederId, startIdx: msg.startIdx, endIdx: msg.endIdx, delta });
  }
};
