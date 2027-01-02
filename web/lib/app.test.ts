import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { topics as appTopics, fromPuckTelemetry } from "../../family-app/src/lib/thandaContract";
import { asDemoReading, FIRST_READING_GRACE_MS, LIVE_READING_MAX_AGE_MS, puckView, SAVED_READING_MAX_AGE_MS, usesLocalSession, withFamilyRequest } from "../../family-app/src/lib/liveState";
import { authErrorKey } from "../../family-app/src/lib/authErrors";
import { topics } from "./contract";
import { unknownNumbers } from "./server/gemini";
import { savedRoom } from "./supabase";
import { currentReading, isFresh } from "./use-device";
import { FEEDERS, forecastFeeder } from "./sim/fleet";
import { runCity } from "./sim/room";
import { savingsEstimate } from "../../family-app/src/lib/savingsModel";
import { translate, type Language } from "../../family-app/src/i18n/translate";

describe("Grid help request", () => {
  const say = (l: Language) => (["message", "yes", "no"] as const).map((k) => translate(l, `gridAsk.${k}`));
  it("is written in the family's own language, with the same 6:30, 3 °C and 27 °C", () => {
    for (const l of ["hindi", "tamil"] as const) {
      say(l).forEach((text, i) => expect(text).not.toBe(say("english")[i]));
      expect(say(l)[0]).toMatch(/6:30/);
      expect(say(l)[0]).toMatch(/3 °C/);
      expect(say(l)[0]).toMatch(/27 °C/);
    }
  });
  it("shows the English text the request carries word for word", () => {
    expect(readFileSync(resolve(__dirname, "../../family-app/src/data/mock.ts"), "utf8")).toContain(say("english")[0]);
  });
});

describe("Savings, one week of real weather", () => {
  const est = savingsEstimate();
  it("has seven days, Monday to Sunday, that add up to the total shown", () => {
    expect(est.week.map((d) => new Date(d.date).getUTCDay())).toEqual([1, 2, 3, 4, 5, 6, 0]);
    expect(est.week.reduce((s, d) => s + d.rs, 0)).toBe(est.weekRs);
  });
  it("follows the weather: the hot start saves more than the cooler end", () => {
    expect(est.week.map((d) => d.rs)).toEqual([6, 6, 6, 5, 5, 4, 4]);
  });
  it("season estimate for a home at 24 °C all night", () => {
    expect(est.seasonRs).toBe(845);
    expect(est.monthlyRs).toEqual([124, 152, 153, 144, 141, 131]);
  });
});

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
    // MQTT blocked, but the puck saves a reading each minute: online, with the time of that reading
    const none = { telemetry: null, receivedAt: null, status: "offline" as const };
    const saved = { ...t, ts: 1_000 };
    expect(currentReading({ ...none, saved }, 1_000_000 + 150_000)).toMatchObject({ online: true, via: "saved", at: 1_000_000 });
    expect(currentReading({ ...none, saved }, 1_000_000 + 5 * 60_000).online).toBe(false);
    expect(currentReading({ ...none, saved: null }, 1_000_000)).toMatchObject({ online: false, telemetry: null });
    // a fresh MQTT reading wins
    expect(currentReading({ telemetry: t, receivedAt: 1_100_000, status: "online", saved }, 1_101_000).via).toBe("mqtt");
  });
});

describe("lab and forecast", () => {
  it("validation run: 28 °C uses less than 24 °C", () => {
    const a = runCity("Delhi", "base", { fixed: 24 });
    const b = runCity("Delhi", "base", { fixed: 28 });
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
    // just came online, first reading still on the way: keep saying "connecting", never flash "no reading"
    expect(puckView(false, sample, "online", now, now - 3_000)).toBe("connecting");
    expect(puckView(false, sample, "online", now, now - FIRST_READING_GRACE_MS)).toBe("waiting");
    expect(puckView(false, real, "online", now, now - 1_000)).toBe("live");
    // back from the background: an older reading is the last one, never "live", until a new one lands
    const old = { ...real, receivedAt: now - 5 * 60_000 };
    expect(puckView(false, old, "online", now, now - 2_000)).toBe("connecting");
    expect(puckView(false, old, "online", now, now - FIRST_READING_GRACE_MS)).toBe("waiting");
    // just set up: the puck is joining Wi-Fi, so it reads "connecting", not "not connected"
    expect(puckView(false, real, "offline", now, null, now + 60_000)).toBe("connecting");
    expect(puckView(false, real, "offline", now, null, now - 1)).toBe("offline");
  });
  it("the website copy shows the puck as online from its saved readings, but only while they are recent", () => {
    const saved = { ...real, receivedAt: now - 60_000, saved: true };
    expect(puckView(false, saved, "offline", now)).toBe("saved");
    expect(puckView(false, saved, "connecting", now)).toBe("saved");
    expect(puckView(false, { ...saved, receivedAt: now - SAVED_READING_MAX_AGE_MS - 1 }, "offline", now)).toBe("offline");
    expect(puckView(false, { ...real, receivedAt: now - 60_000 }, "offline", now)).toBe("offline"); // phone app: unchanged
    expect(puckView(true, saved, "offline", now)).toBe("demo");
  });
  it("reads the puck's room from its own events", () => {
    expect(savedRoom(["room 2 in use: its own remote", "new room 1 set up: x"])).toBe(2);
    expect(savedRoom(["ignored: no such room", "new room 1 set up: x"])).toBe(1);
    expect(savedRoom([])).toBeNull();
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

describe("family app: a choice stays on screen until the puck applies it", () => {
  const at = 1_800_000_000_000;
  const reading = { temp: 25.6, humidity: 65, acOn: true, setTemp: 27, fan: "low" as const, mode: "cool" as const, overrideUntil: null, ts: at, puckMode: "NORMAL" as const, live: true };
  const hot = { setC: 25, acOn: true, at };
  it("a reading from before the puck's minute step does not undo it", () => {
    const { next, done } = withFamilyRequest(reading, hot, at + 5_000);
    expect(done).toBe(false);
    expect(next).toMatchObject({ temp: 25.6, humidity: 65, setTemp: 27, pendingSet: 25, puckMode: "USER_HOLD" });
  });
  it("ends when the AC has it, or when the puck did not take it", () => {
    expect(withFamilyRequest({ ...reading, setTemp: 25, puckMode: "USER_HOLD" }, hot, at + 60_000).done).toBe(true);
    expect(withFamilyRequest({ ...reading, puckMode: "USER_HOLD" }, hot, at + 200_000).next.pendingSet).toBe(25);
    // quick taps down and up again pass the same number twice: only the puck's answer to the newest tap ends the wait
    const newest = { ...hot, confirmed: false };
    expect(withFamilyRequest({ ...reading, setTemp: 25 }, newest, at + 1_000).done).toBe(false);
    expect(withFamilyRequest({ ...reading, setTemp: 24 }, newest, at + 1_200).next.pendingSet).toBe(25);
    expect(withFamilyRequest({ ...reading, setTemp: 25 }, { ...newest, confirmed: true }, at + 1_500).done).toBe(true);
    expect(withFamilyRequest({ ...reading, setTemp: 25, acOn: true }, newest, at + 21_000).done).toBe(true);
    expect(withFamilyRequest(reading, hot, at + 200_000)).toEqual({ next: reading, done: true });
    expect(withFamilyRequest(reading, { ...hot, setC: 27 }, at + 5_000)).toEqual({ next: reading, done: true });
  });
  it("16 to 20 °C may become fast cooling: no 2 hours are promised, and the puck's answer ends the wait", () => {
    const low = { setC: 16, acOn: true, at };
    expect(withFamilyRequest(reading, low, at + 1_000).next).toMatchObject({ pendingSet: 16, overrideUntil: null });
    expect(withFamilyRequest({ ...reading, setTemp: 16, puckMode: "COOL_FAST" }, low, at + 2_000).done).toBe(true);
  });
  it("AC on and off work the same way", () => {
    expect(withFamilyRequest(reading, { acOn: false, at }, at + 5_000).next.acOn).toBe(false);
    expect(withFamilyRequest(reading, { acOn: false, at }, at + 130_000).next.acOn).toBe(true);
    expect(withFamilyRequest({ ...reading, acOn: false }, { acOn: false, at }, at + 5_000).done).toBe(true);
  });
});


describe("puck reading: direct link address and remote presses", () => {
  const base = { ts: 1_800_000_000, roomC: 27, roomRH: 60, acOn: true, setC: 24, fan: 1, mode: "NORMAL" as const, irSent: false, slot: 3 };
  it("keeps a real local address and drops a blank one", () => {
    expect(fromPuckTelemetry({ ...base, ip: "192.168.43.120" }, null).ip).toBe("192.168.43.120");
    expect(fromPuckTelemetry({ ...base, ip: "0.0.0.0" }, null).ip).toBeUndefined();
    expect(fromPuckTelemetry({ ...base, ip: "not an ip" }, null).ip).toBeUndefined();
  });
  it("reports what the IR receiver heard, and whether the brand is supported", () => {
    expect(fromPuckTelemetry({ ...base, irHeard: "VOLTAS", irKnown: true }, null).irHeard).toEqual({ proto: "VOLTAS", known: true });
    expect(fromPuckTelemetry({ ...base, irHeard: "UNKNOWN", irKnown: false }, null).irHeard).toEqual({ proto: "UNKNOWN", known: false });
    expect(fromPuckTelemetry(base, null).irHeard).toBeUndefined();
  });
});
