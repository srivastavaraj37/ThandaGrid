import { beforeEach, describe, expect, it, vi } from "vitest";
const store = new Map<string, string>();
vi.mock("../../family-app/node_modules/@react-native-async-storage/async-storage", () => ({ default: { getItem: async (k: string) => store.get(k) ?? null, setItem: async (k: string, v: string) => void store.set(k, v) } }));
const A = "a".repeat(32), B = "b".repeat(32);
interface Keys { savePuckKey(id: string, key: string): Promise<void>; hasPuckKey(id: string): boolean; lineTopicFor(id: string): string | null }
// the path is a plain string: the website's own build must not follow it into the app's files
const KEYS: string = "../../family-app/src/services/puckKeys";
const fresh = async () => { vi.resetModules(); return (await import(/* @vite-ignore */ KEYS)) as Keys; };

describe("pairing keys: one key, one puck", () => {
  beforeEach(() => store.clear());
  it("two pucks keep their own keys", async () => {
    const k = await fresh();
    await k.savePuckKey("TGPUCK-01", A); await k.savePuckKey("tgpuck-02", B);
    expect(k.hasPuckKey("tgpuck-01") && k.hasPuckKey("TGPUCK-02")).toBe(true);
    expect(k.lineTopicFor("tgpuck-01")).not.toBe(k.lineTopicFor("tgpuck-02"));
  });
  it("a board with a new name is no longer reached under the old one", async () => {
    const k = await fresh();
    await k.savePuckKey("tgpuck-01", A); await k.savePuckKey("tgpuck-02", A);
    expect(k.hasPuckKey("tgpuck-01")).toBe(false);
    expect(k.hasPuckKey("tgpuck-02")).toBe(true);
  });
  it("a phone that already holds the key twice is put right at the next setup", async () => {
    store.set("tg.puckKeys.v1", JSON.stringify({ "tgpuck-01": A, "tgpuck-02": A, "tgpuck-03": B }));
    const k = await fresh();
    await k.savePuckKey("tgpuck-02", A);
    expect(k.hasPuckKey("tgpuck-01")).toBe(false);
    expect(k.hasPuckKey("tgpuck-03")).toBe(true);
    expect(JSON.parse(store.get("tg.puckKeys.v1")!)).toEqual({ "tgpuck-02": A, "tgpuck-03": B });
  });
});
