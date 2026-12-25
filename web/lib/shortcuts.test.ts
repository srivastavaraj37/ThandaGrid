import { describe, expect, it } from "vitest";
import { shortcutKey } from "./shortcuts";

const press = (key: string, mod = {}) => ({ key, ctrlKey: false, metaKey: false, altKey: false, ...mod });

describe("website keyboard shortcuts", () => {
  it("works on the page, whatever the case", () => {
    expect(shortcutKey(press("G"), { tag: "BODY" })).toBe("g");
    expect(shortcutKey(press("?"), { tag: "BUTTON" })).toBe("?");
  });
  it("never takes a key from someone typing", () => {
    expect(shortcutKey(press("a"), { tag: "INPUT", type: "number" })).toBeNull();
    expect(shortcutKey(press("a"), { tag: "TEXTAREA" })).toBeNull();
    expect(shortcutKey(press("a"), { tag: "DIV", editable: true })).toBeNull();
  });
  it("leaves browser shortcuts, buttons, the slider and charts alone", () => {
    expect(shortcutKey(press("t", { ctrlKey: true }), { tag: "BODY" })).toBeNull();
    expect(shortcutKey(press(" "), { tag: "BUTTON" })).toBeNull();
    expect(shortcutKey(press("ArrowRight"), { tag: "INPUT", type: "range" })).toBeNull();
    expect(shortcutKey(press("ArrowRight"), { tag: "svg", chart: true })).toBeNull();
    expect(shortcutKey(press("1"), { tag: "INPUT", type: "range" })).toBe("1");
  });
});
