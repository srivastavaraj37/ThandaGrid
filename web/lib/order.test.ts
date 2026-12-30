import { describe, expect, it, vi } from "vitest";
import { checkOrder, mobile, type Order, orderNumber, readOrder } from "./order";

vi.mock("server-only", () => ({}));

const good: Order = { name: "Asha Rao", phone: "+91 90214 73861", address: "12 Lake Road & Park\nNear the school", city: "Pune", pin: "411 001", ac: "", pucks: 2 };

describe("order request", () => {
  it("reads Indian mobile numbers the way people type them", () => {
    for (const t of ["9021473861", "90214-73861", "+91 90214 73861", "919021473861", "09021473861"]) expect(mobile(t)).toBe("9021473861");
    for (const t of ["", "12345", "1902147386", "90214738612", "call me"]) expect(mobile(t)).toBeNull();
    expect(mobile("9190214738")).toBe("9190214738");
  });
  it("names every field that is missing or wrong", () => {
    expect(checkOrder(good)).toEqual({});
    expect(Object.keys(checkOrder({ ...good, name: " ", phone: "1", address: "", city: "", pin: "011001" }))).toEqual(["name", "phone", "address", "city", "pin"]);
  });
  it("the server cleans a good order and refuses a bad one", () => {
    expect(readOrder({ ...good, extra: "x" })).toEqual({ ...good, phone: "9021473861", address: "12 Lake Road & Park Near the school", pin: "411001" });
    for (const bad of [null, "x", {}, { ...good, pucks: 0 }, { ...good, pucks: 1.5 }, { ...good, pucks: 11 }, { ...good, pucks: "2" }, { ...good, name: 5 }, { ...good, address: "a".repeat(301) }, { ...good, phone: "123" }])
      expect(readOrder(bad)).toBeNull();
  });
  it("makes a short order number", () => {
    expect(orderNumber("a1b2c3d4-0000-4000-8000-000000000000")).toBe("TG-A1B2C3");
  });
  it("writes the Telegram message with every value", async () => {
    const { orderMessage } = await import("./server/order-notify");
    expect(orderMessage({ ...readOrder(good)!, id: "a1b2c3d4-0000-4000-8000-000000000000" }).split("\n")).toEqual([
      "New ThandaPuck order TG-A1B2C3",
      "",
      "Pucks: 2",
      "Name: Asha Rao",
      "Phone: +919021473861",
      "Address: 12 Lake Road & Park Near the school",
      "City: Pune",
      "PIN code: 411001",
      "AC: Not given",
    ]);
  });
  it("marks an order as sent only when Telegram accepted it", async () => {
    vi.stubEnv("TELEGRAM_BOT_TOKEN", "test");
    vi.stubEnv("TELEGRAM_CHAT_ID", "1");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://db.test");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test");
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { sendWaitingOrders } = await import("./server/order-notify");
    for (const ok of [true, false]) {
      const calls: string[] = [];
      vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
        calls.push(`${init?.method ?? "GET"} ${new URL(url).host}`);
        if (url.includes("telegram")) return new Response("{}", { status: ok ? 200 : 401 });
        return Response.json([{ ...readOrder(good)!, id: "a1b2c3d4-0000-4000-8000-000000000000" }]);
      });
      await sendWaitingOrders("https://site.test");
      expect(calls.filter((c) => c.startsWith("PATCH"))).toHaveLength(ok ? 1 : 0);
      expect(calls).toContain("POST api.telegram.org");
    }
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });
});
