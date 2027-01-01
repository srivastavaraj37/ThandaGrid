import { describe, expect, it } from "vitest";
import { isCompleteReply, parseAction, parseSaathiReply, timeFromWords } from "./saathi-action";

describe("Saathi actions: only the fixed list gets through", () => {
  it("keeps valid actions", () => {
    expect(parseAction({ kind: "set_temp", setC: 24 })).toEqual({ kind: "set_temp", setC: 24 });
    expect(parseAction({ kind: "feel", dir: -1 })).toEqual({ kind: "feel", dir: -1 });
    expect(parseAction({ kind: "ac", on: false })).toEqual({ kind: "ac", on: false });
    expect(parseAction({ kind: "plan" })).toEqual({ kind: "plan" });
    expect(parseAction({ kind: "timer", on: false, at: "19:50" })).toEqual({ kind: "timer", on: false, at: "19:50" });
    expect(parseAction({ kind: "timer", on: false, at: "7:05" })).toEqual({ kind: "timer", on: false, at: "07:05" });
    expect(parseAction({ kind: "timer", on: true, inMinutes: 30 })).toEqual({ kind: "timer", on: true, inMinutes: 30 });
    expect(parseAction({ kind: "cancel_timer" })).toEqual({ kind: "cancel_timer" });
  });

  it("on from 5 to 7 is two timers in one action, whole or not at all", () => {
    const list = [{ on: true, at: "5:00" }, { on: false, at: "07:00" }];
    expect(parseAction({ kind: "timers", list })).toEqual({ kind: "timers", list: [{ on: true, at: "05:00" }, { on: false, at: "07:00" }] });
    expect(parseAction({ kind: "timers", list: [list[0]] })).toEqual({ kind: "timer", on: true, at: "05:00" });
    expect(parseAction({ kind: "timers", list: [list[0], { on: false }] })).toBeNull();
    expect(parseAction({ kind: "timers", list: [list[0], null] })).toBeNull();
    expect(parseAction({ kind: "timers", list: [] })).toBeNull();
    expect(parseAction({ kind: "timers", list: Array(9).fill(list[0]) })).toBeNull();
  });

  it("cancels all timers, or only the ones named", () => {
    expect(parseAction({ kind: "cancel_timer", times: [] })).toEqual({ kind: "cancel_timer" });
    expect(parseAction({ kind: "cancel_timer", times: ["5:00", "07:00"] })).toEqual({ kind: "cancel_timer", times: ["05:00", "07:00"] });
    expect(parseAction({ kind: "cancel_timer", times: ["5:00", "soon"] })).toBeNull();
  });

  it("drops anything out of range or unknown", () => {
    expect(parseAction({ kind: "none" })).toBeNull();
    expect(parseAction({ kind: "set_temp", setC: 12 })).toBeNull();
    expect(parseAction({ kind: "set_temp", setC: 35 })).toBeNull();
    expect(parseAction({ kind: "feel", dir: 3 })).toBeNull();
    expect(parseAction({ kind: "ac" })).toBeNull();
    expect(parseAction({ kind: "timer", on: false, at: "25:00" })).toBeNull();
    expect(parseAction({ kind: "timer", on: false, inMinutes: 0 })).toBeNull();
    expect(parseAction({ kind: "timer", on: false, inMinutes: 5000 })).toBeNull();
    expect(parseAction({ kind: "timer", at: "19:50" })).toBeNull();
    expect(parseAction({ kind: "delete_everything" })).toBeNull();
    expect(parseAction("ac off")).toBeNull();
    expect(parseAction(null)).toBeNull();
  });

  it("reads the model's JSON reply, and keeps a plain answer as it is", () => {
    expect(parseSaathiReply('{"answer":"Tap Yes and the AC goes off at 7:50 PM.","action":{"kind":"timer","on":false,"at":"19:50"}}')).toEqual({
      answer: "Tap Yes and the AC goes off at 7:50 PM.",
      action: { kind: "timer", on: false, at: "19:50" },
    });
    expect(parseSaathiReply('```json\n{"answer":"Hello","action":{"kind":"none"}}\n```')).toEqual({ answer: "Hello", action: null });
    expect(parseSaathiReply("The room is 27 C.")).toEqual({ answer: "The room is 27 C.", action: null });
    expect(isCompleteReply('{"answer":"Hello","action":{"kind":"none"}}')).toBe(true);
    expect(isCompleteReply('{"answer":"I can set a tim')).toBe(false); // cut short
    expect(isCompleteReply("The room is 27 C.")).toBe(false);
  });

  it("a timer the model left without a time takes it from the family's words", () => {
    expect(timeFromWords("Turn off the AC at 7:50 pm")).toEqual({ at: "19:50" });
    expect(timeFromWords("ac on at 9 am")).toEqual({ at: "09:00" });
    expect(timeFromWords("12:30 am band karo")).toEqual({ at: "00:30" });
    expect(timeFromWords("switch off after 30 minutes")).toEqual({ inMinutes: 30 });
    expect(timeFromWords("2 घंटे बाद बंद करो")).toEqual({ inMinutes: 120 });
    expect(timeFromWords("turn off at 7:50")).toBeNull();
    expect(timeFromWords("रात 11 बजे एसी बंद कर देना")).toEqual({ at: "23:00" });
    expect(timeFromWords("रात 2 बजे बंद करो")).toEqual({ at: "02:00" });
    expect(timeFromWords("सुबह 6 बजे चालू करो")).toEqual({ at: "06:00" });
    expect(timeFromWords("switch it off at 10:30 at night")).toEqual({ at: "22:30" });
    expect(timeFromWords("evening 7 baje on karo")).toEqual({ at: "19:00" });
    const raw = '{"answer":"Tap Yes to switch it off at 7:50 PM.","action":{"kind":"timer","on":false,"setC":26}}';
    expect(parseSaathiReply(raw, "Turn off the AC at 7:50 pm").action).toEqual({ kind: "timer", on: false, at: "19:50" });
    const unclear = parseSaathiReply(raw, "turn it off later");
    expect(unclear.action).toBeNull();
    expect(unclear.answer).not.toMatch(/Yes/);
  });

  it("never says tap Yes when the action did not pass the checks", () => {
    const r = parseSaathiReply('{"answer":"Tap Yes for 12 C.","action":{"kind":"set_temp","setC":12}}', "make it 12");
    expect(r.action).toBeNull();
    expect(r.answer).not.toMatch(/Yes/);
  });
});
