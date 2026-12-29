import { describe, expect, it } from "vitest";
import { autoFan, canSendFan, FAN_SPEEDS, fanChoices, fanTaught, minutesToCool } from "../../family-app/src/lib/acFan";
import type { Telemetry } from "../../family-app/src/lib/types";

const base = { temp: 28, humidity: 60, acOn: true, setTemp: 24, fan: "low", mode: "cool", overrideUntil: null, ts: 1, puckMode: "NORMAL", wish: 24 } as Telemetry;

describe("AC fan signals of a taught remote", () => {
  it("asks for three presses only: auto, medium, high", () => {
    expect(FAN_SPEEDS).toEqual([0, 2, 3]);
    const some = { ...base, fanCtl: 1, fanSaved: 0b0101 };
    expect(FAN_SPEEDS.map((f) => fanTaught(some, f))).toEqual([true, true, false]);
    expect(FAN_SPEEDS.some((f) => fanTaught(base, f))).toBe(false);
  });
  it("a speed taught once works at every temperature, and low is shown only when the puck has it", () => {
    const all = { ...base, fanCtl: 1, fanSaved: 0b1101, fanReady: 0b1101 };
    for (const setTemp of [16, 21, 30]) expect(canSendFan({ ...all, setTemp }, 2) && canSendFan({ ...all, setTemp }, 3)).toBe(true);
    expect(canSendFan({ ...all, fanReady: 0 }, 2)).toBe(false); // heard, but this remote cannot be combined
    expect(fanChoices(all)).toEqual([0, 2, 3]);
    expect(fanChoices({ ...all, fanReady: 0b1111 })).toEqual([0, 1, 2, 3]);
    expect(fanChoices({ ...base, fanCtl: 2 })).toEqual([0, 1, 2, 3]);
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
