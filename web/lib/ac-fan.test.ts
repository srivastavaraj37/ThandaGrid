import { describe, expect, it } from "vitest";
import { autoFan, canSendFan, fanPresses, fanTaught, minutesToCool } from "../../family-app/src/lib/acFan";
import type { Telemetry } from "../../family-app/src/lib/types";

const base = { temp: 28, humidity: 60, acOn: true, setTemp: 24, fan: "low", mode: "cool", overrideUntil: null, ts: 1, puckMode: "NORMAL", wish: 24 } as Telemetry;

describe("AC fan signals of a taught remote", () => {
  it("asks for the presses this home uses most, the one they tapped first and never twice", () => {
    expect(fanPresses(24)).toEqual([{ t: 24, f: 1 }, { t: 24, f: 3 }, { t: 26, f: 3 }, { t: 16, f: 3 }]);
    expect(fanPresses(24, { t: 25, f: 1 })).toHaveLength(5);
    expect(fanPresses(24, { t: 24, f: 3 }).map((p) => `${p.t}-${p.f}`)).toEqual(["24-3", "24-1", "26-3", "16-3"]);
  });
  it("a speed is offered only where the puck can really send it", () => {
    expect(canSendFan({ ...base, fanCtl: 2 }, 3)).toBe(true);
    expect(canSendFan({ ...base, fanCtl: 1, fanLow: [24] }, 1)).toBe(true);
    expect(canSendFan({ ...base, fanCtl: 1, fanLow: [24] }, 3)).toBe(false);
    expect(canSendFan({ ...base, fanCtl: 1, fanLow: [24], setTemp: 25 }, 1)).toBe(false);
    expect(canSendFan({ ...base, fanCtl: 1 }, 0)).toBe(true);
  });
  it("the demo puck chooses like the firmware", () => {
    expect(autoFan("COOL_FAST", 1, 80)).toBe(3);
    expect(autoFan("NORMAL", 0, 75)).toBe(1);
    expect(autoFan("PEAK", 0, 50)).toBe(2);
    expect(autoFan("USER_HOLD", 5, 80)).toBe(0);
  });
  it("low and high are kept apart", () => {
    const t = { ...base, fanLow: [24], fanHigh: [16] };
    expect(fanTaught(t, { t: 24, f: 1 })).toBe(true);
    expect(fanTaught(t, { t: 24, f: 3 })).toBe(false);
    expect(fanTaught(base, { t: 16, f: 3 })).toBe(false);
  });
});

describe("time to cool", () => {
  it("says nothing before the puck has measured the room, with the AC off, or in a test", () => {
    expect(minutesToCool(base)).toBeUndefined();
    expect(minutesToCool({ ...base, coolMin: 6, acOn: false })).toBeUndefined();
    expect(minutesToCool({ ...base, coolMin: 6, test: true })).toBeUndefined();
  });
  it("uses this room's own speed, and the family's temperature while cooling fast", () => {
    expect(minutesToCool({ ...base, coolMin: 6 })).toEqual({ minutes: 25, to: 24 });
    expect(minutesToCool({ ...base, coolMin: 6, puckMode: "COOL_FAST", setTemp: 16 })).toEqual({ minutes: 25, to: 24 });
    expect(minutesToCool({ ...base, coolMin: 6, temp: 24.5 })).toBeUndefined();
  });
});
