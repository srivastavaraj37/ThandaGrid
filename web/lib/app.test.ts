import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { topics as appTopics, fromPuckTelemetry } from "../../family-app/src/lib/thandaContract";
import { asDemoReading, LIVE_READING_MAX_AGE_MS, puckView, usesLocalSession } from "../../family-app/src/lib/liveState";
import { authErrorKey } from "../../family-app/src/lib/authErrors";
import { topics } from "./contract";
import { unknownNumbers } from "./server/gemini";
import { isFresh } from "./use-device";
import { FEEDERS, forecastFeeder } from "./sim/fleet";
import { runCity } from "./sim/room";

describe("family app (family-app) shares the tested logic", () => {
  const read = (p: string) => readFileSync(resolve(__dirname, p), "utf8").replace(/\r/g, "");
  // the copies start with one or two comment lines saying where they come from
  const body = (src: string) =>
    src
      .split("\n")
      .filter((l) => !l.startsWith("// Copied from") && !l.startsWith("// Keep it identical"))
      .join("\n");
  it("comfort rules are an exact copy of lib/tg-logic.ts", () => {
    expect(body(read("../../family-app/src/lib/tg-logic.ts"))).toBe(read("tg-logic.ts"));
  });
  it("room model is an exact copy of lib/sim/room.ts", () => {
    expect(body(read("../../family-app/src/lib/sim/room.ts"))).toBe(read("sim/room.ts"));
  });
  it("uses the same MQTT topics as the website and firmware", () => {
    for (const k of ["telemetry", "event", "status", "cmd"] as const) {
      expect(appTopics[k]("tgpuck-01")).toBe(topics[k]("tgpuck-01"));
    }
    expect(appTopics.dr("f1")).toBe(topics.dr("f1"));
  });
});

describe("honesty guards", () => {
  it("flags numbers in AI text that are not in the facts", () => {
    expect(unknownNumbers("The peak fell from 746 kW to 509 kW.", '{"a":746,"b":509}')).toEqual([]);
    expect(unknownNumbers("About 1,200 homes saved 40%.", '{"homes":1000}')).toEqual(["1200", "40"]);
  });
  it("telemetry goes stale after 3 intervals, so the app shows offline", () => {
    const t = { ts: 0, roomC: 28, roomRH: 60, acOn: true, setC: 28, fan: 1, mode: "PEAK" as const, irSent: false, slot: 3, fw: "0.3.0", sensor: "DHT11" };
    expect(isFresh(t, 1_000_000, 1_000_000 + 60_000)).toBe(true);
    expect(isFresh(t, 1_000_000, 1_000_000 + 4 * 60_000)).toBe(false);
    expect(isFresh({ ...t, demo: true }, 1_000_000, 1_000_000 + 25_000)).toBe(false);
  });
});

describe("lab and forecast", () => {
  it("validation run: 28 °C with fan uses less than 24 °C without", () => {
    const a = runCity("Delhi", "base", { fixed: { set: 24, fan: false } });
    const b = runCity("Delhi", "base", { fixed: { set: 28, fan: true } });
    const saving = 1 - b.kwh / a.kwh;
    expect(saving).toBeGreaterThan(0.15);
    expect(saving).toBeLessThan(0.44);
  });
  it("a hotter forecast day gives a higher evening peak", () => {
    const cool = forecastFeeder(FEEDERS[2], 33, 24);
    const hot = forecastFeeder(FEEDERS[2], 44, 30);
    expect(hot.basePeak).toBeGreaterThan(cool.basePeak);
    expect(hot.tgPeak).toBeLessThan(hot.basePeak);
  });
});

describe("family app live mode: no sample readings, sign-in kept", () => {
  const sample = { temp: 26, humidity: 50, acOn: true, setTemp: 27, fan: "low" as const, mode: "cool" as const, overrideUntil: null, ts: 0, live: undefined as boolean | undefined }; // sample: no live flag
  const puck = { roomC: 28.1, roomRH: 61, acOn: true, setC: 28, fan: 1, mode: "PEAK" as const, ts: 1_780_000_000 };
  it("readings parsed from the real puck are marked live", () => {
    expect(fromPuckTelemetry(puck as never, null).live).toBe(true);
  });
  const now = 1_780_000_000_000;
  const real = { ...sample, live: true, receivedAt: now - 4_000 };
  it("live mode shows a temperature only for a recent reading from a connected puck", () => {
    expect(puckView(false, real, "online", now)).toBe("live");
    expect(puckView(false, sample, "online", now)).toBe("waiting"); // sample values are never shown as live
    expect(puckView(false, { ...real, receivedAt: undefined }, "online", now)).toBe("waiting");
  });
  it("an old reading or a lost connection hides the number", () => {
    expect(puckView(false, { ...real, receivedAt: now - LIVE_READING_MAX_AGE_MS - 1 }, "online", now)).toBe("waiting");
    expect(puckView(false, real, "offline", now)).toBe("offline");
    expect(puckView(false, real, "connecting", now)).toBe("connecting");
  });
  it("the demo puck is always reported as demo, whatever the connection", () => {
    expect(puckView(true, real, "online", now)).toBe("demo");
    expect(puckView(true, sample, "offline", now)).toBe("demo");
  });
  it("demo puck readings are never live, even when started from a cached real reading", () => {
    expect(asDemoReading({ ...sample, live: true }).live).toBe(false);
  });
  it("sign-in kept on the phone for demo and the website copy; the live app needs phone sign-in", () => {
    expect(usesLocalSession(false, false)).toBe(true); // website copy: no native phone sign-in
    expect(usesLocalSession(true, true)).toBe(true); // demo build
    expect(usesLocalSession(false, true, true)).toBe(true); // "Try the demo puck"
    expect(usesLocalSession(false, true)).toBe(false); // live Android app: only a phone sign-in counts
  });
  it("phone sign-in errors map to messages the family can act on", () => {
    expect(authErrorKey("auth/invalid-phone-number")).toBe("signIn.errorInvalidPhone");
    expect(authErrorKey("auth/too-many-requests")).toBe("signIn.errorTooMany");
    expect(authErrorKey("auth/quota-exceeded")).toBe("signIn.errorQuota");
    expect(authErrorKey("auth/operation-not-allowed")).toBe("signIn.errorNotAllowed");
    expect(authErrorKey("auth/app-not-authorized")).toBe("signIn.errorAppCheck");
    expect(authErrorKey("auth/invalid-verification-code")).toBe("signIn.errorCodeWrong");
    expect(authErrorKey("auth/session-expired")).toBe("signIn.errorCodeExpired");
    expect(authErrorKey("auth/network-request-failed")).toBe("signIn.errorCodeNetwork");
    expect(authErrorKey("something-else")).toBe("signIn.errorSend");
  });
  it("every sign-in message exists in English, Hindi and Tamil", () => {
    const keys = ["tryDemo", "tryDemoNote", "webOnlyTitle", "webOnlyBody", "resendIn", "autoReading", "errorInvalidPhone",
      "errorTooMany", "errorQuota", "errorNotAllowed", "errorAppCheck", "errorCodeWrong", "errorCodeExpired", "errorCodeNetwork", "errorSend"];
    for (const lang of ["en", "hi", "ta"]) {
      const src = readFileSync(resolve(__dirname, `../../family-app/src/i18n/${lang}.ts`), "utf8");
      const block = src.slice(src.indexOf("signIn: {"), src.indexOf("setup: {"));
      for (const k of keys) expect(block.includes(`    ${k}: '`), `${lang}.${k}`).toBe(true);
    }
  });
});
