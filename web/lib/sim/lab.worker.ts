// Runs the Simulation lab's season runs off the main thread, so the page stays responsive on phones.
import { CITIES, type CityName, runCity } from "./room";

export type LabRequest = { type: "run"; id: number; city: CityName; habit: number; scale: number } | { type: "validation" };

self.onmessage = (e: MessageEvent<LabRequest>) => {
  const m = e.data;
  if (m.type === "run") {
    const base = runCity(m.city, "base", { baseSet: m.habit, qMaxScale: m.scale });
    const tg = runCity(m.city, "tg", { qMaxScale: m.scale });
    self.postMessage({ type: "run", id: m.id, base, tg });
  } else {
    const rows = (Object.keys(CITIES) as CityName[]).map((name) => {
      const a = runCity(name, "base", { fixed: { set: 24, fan: false } });
      const b = runCity(name, "base", { fixed: { set: 28, fan: true } });
      return { name, kwh24: a.kwh, kwh28: b.kwh, saving: 100 * (1 - b.kwh / a.kwh) };
    });
    self.postMessage({ type: "validation", rows });
  }
};
