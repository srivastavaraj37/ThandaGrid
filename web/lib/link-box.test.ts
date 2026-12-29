import { describe, expect, it } from "vitest";
import { accountMark, linkText, lockKeys, openKeys, parseLink } from "../../family-app/src/lib/linkBox";
import { linkBoxOk } from "./server/account";

const secret = "0f".repeat(16);
const keys = { "puck-a": "00112233445566778899aabbccddeeff", "puck-b": "ffeeddccbbaa99887766554433221100", "puck-c": "a1".repeat(16) };

describe("linking a browser", () => {
  it("the code on the screen says which browser, which account, and the secret", () => {
    const code = { id: "ab".repeat(8), secret, account: accountMark("someone") };
    expect(parseLink(linkText(code))).toEqual(code);
    expect(accountMark("someone")).not.toBe(accountMark("someone else"));
    for (const other of ["", "thandagrid://puck?id=TGPUCK-01", "https://example.com", linkText(code) + "0"]) expect(parseLink(other)).toBeNull();
  });
  it("only the screen that showed the code can open the keys", () => {
    const box = lockKeys(secret, "1a2b3c", keys);
    expect(linkBoxOk({ id: "ab".repeat(8), box })).toBe(true);
    expect(openKeys(secret, box)).toEqual(keys);
    for (const k of Object.values(keys)) expect(box).not.toContain(k);
    expect(openKeys("1f" + secret.slice(2), box)).toBeNull();
  });
  it("a box that was changed on the way is refused", () => {
    const box = lockKeys(secret, "1a2b3c", keys);
    expect(openKeys(secret, box.replace(/\.(.)/, (_, c) => "." + (c === "0" ? "1" : "0")))).toBeNull();
    expect(openKeys(secret, "")).toBeNull();
    expect(linkBoxOk({ id: "x", box })).toBe(false);
    expect(linkBoxOk({ id: "ab".repeat(8), box: "hello" })).toBe(false);
  });
});
