import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakePostgrest } from "../__fixtures__/fake-postgrest";
import type { DiscomRole } from "../discom-roles";
import { requestsOf } from "./discom-live";
import { checkPassword, hashPassword, passwordProblem, temporaryPassword } from "./discom-password";

vi.mock("server-only", () => ({}));
vi.mock("next/server", () => ({ after: (f: () => void) => f() }));
const sent = vi.hoisted(() => ({ dr: [] as unknown[], ok: true }));
vi.mock("./dr-publish", () => ({
  publishDr: async (feeder: string, dr: object) => {
    if (sent.ok) sent.dr.push({ feeder, ...dr });
    return sent.ok;
  },
}));

import { POST as brief } from "@/app/api/brief/route";
import * as drRoute from "@/app/api/dr/route";
import { POST as login } from "@/app/api/discom/login/route";
import { POST as logout } from "@/app/api/discom/logout/route";
import { POST as password } from "@/app/api/discom/password/route";
import { ownsPuck } from "./account";
import { GET as history } from "@/app/api/discom/history/route";
import { GET as running, POST as request } from "@/app/api/discom/request/route";
import { GET as staffList, POST as staff } from "@/app/api/discom/staff/route";
import * as telemetry from "@/app/api/telemetry/route";
import { POST as register } from "@/app/api/push/register/route";

type Route = (req: Request) => Promise<Response>;
const PASS = "correct horse battery";
let db = fakePostgrest();
let down = false;
let ip = 0;
const hash = hashPassword(PASS); // slow on purpose, so made once

beforeEach(() => {
  db = fakePostgrest();
  down = false;
  sent.ok = true;
  sent.dr.length = 0;
  ip++;
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://db.test");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "sb_secret_test");
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (down) throw new Error("no network");
    const r = db.handle(init?.method ?? "GET", url, init?.body ? JSON.parse(String(init.body)) : null);
    return new Response(JSON.stringify(r.body), { status: r.status });
  });
});

const call = (route: Route, body: unknown, cookie = "", headers: Record<string, string> = {}) =>
  route(
    new Request("https://grid.test/api", {
      method: body === undefined ? "GET" : "POST",
      headers: { host: "grid.test", origin: "https://grid.test", cookie, "x-forwarded-for": `10.0.0.${ip}`, ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  );
const make = async (id: string, role: DiscomRole, more: object = {}) =>
  db.handle("POST", "discom_users", { login: id, name: id.toUpperCase(), role, pass_hash: await hash, ...more });
const cookieOf = (r: Response) => (r.headers.get("set-cookie") ?? "").split(";")[0];
const enter = async (id: string, role: DiscomRole) => {
  await make(id, role);
  return cookieOf(await call(login, { login: id, password: PASS }));
};
const ask = (feeder = "f1", active = true) => ({ feeder, active });
const actions = () => db.tables().discom_log.map((l) => l.action);

describe("DISCOM passwords", () => {
  it("are stored as a salted hash and checked", async () => {
    const h = await hash;
    expect(h).not.toContain(PASS);
    expect(await checkPassword(PASS, h)).toBe(true);
    expect(await checkPassword(PASS + "x", h)).toBe(false);
  });
  it("must be long, and not the user ID", () => {
    expect(passwordProblem("short", "asha")).toBeTruthy();
    expect(passwordProblem("aaaaaaaaaaaaaaa", "asha")).toBeTruthy();
    expect(passwordProblem("Asha.is.the.best", "asha")).toBeTruthy();
    expect(passwordProblem(PASS, "asha")).toBeNull();
    expect(passwordProblem(temporaryPassword(), "asha")).toBeNull();
  });
});

describe("DISCOM sign-in", () => {
  it("lets the right person in with a locked-down cookie, and keeps no token or password in the database", async () => {
    await make("asha", "operator");
    const r = await call(login, { login: " Asha ", password: PASS });
    expect(r.status).toBe(200);
    const set = r.headers.get("set-cookie")!;
    for (const part of ["HttpOnly", "Secure", "SameSite=Lax", "__Host-"]) expect(set).toContain(part);
    const token = cookieOf(r).split("=")[1];
    expect(JSON.stringify(db.tables())).not.toContain(token);
    expect(JSON.stringify(db.tables())).not.toContain(PASS);
    expect(await r.text()).not.toContain("pass_hash");
  });
  it("gives the same answer for a wrong password, an unknown ID and an account that is off", async () => {
    await make("asha", "operator");
    await make("off", "operator", { active: false });
    const all = await Promise.all([
      call(login, { login: "asha", password: "wrong password 1" }),
      call(login, { login: "nobody", password: PASS }),
      call(login, { login: "off", password: PASS }),
    ]);
    expect(all.map((r) => r.status)).toEqual([401, 401, 401]);
    expect(new Set(await Promise.all(all.map((r) => r.text()))).size).toBe(1);
  });
  it("stops password guessing, but only for the guesser", async () => {
    await make("asha", "operator");
    for (let i = 0; i < 6; i++) expect((await call(login, { login: "asha", password: `wrong password ${i}` })).status).toBe(401);
    expect((await call(login, { login: "asha", password: PASS })).status).toBe(429);
    ip += 100;
    expect((await call(login, { login: "asha", password: PASS })).status).toBe(200);
  }, 20_000);
  it("is refused from another website, and when the database is down", async () => {
    await make("asha", "operator");
    expect((await call(login, { login: "asha", password: PASS }, "", { origin: "https://evil.test" })).status).toBe(403);
    down = true;
    expect((await call(login, { login: "asha", password: PASS })).status).toBe(503);
  });
  it("ends at sign out: the old cookie opens nothing", async () => {
    const c = await enter("asha", "admin");
    expect((await call(staffList, undefined, c)).status).toBe(200);
    expect((await call(logout, {}, c)).status).toBe(200);
    expect((await call(staffList, undefined, c)).status).toBe(401);
  });
  it("ends by itself after a shift", async () => {
    const c = await enter("asha", "admin");
    db.tables().discom_sessions[0].expires_at = new Date(Date.now() - 1000).toISOString();
    expect((await call(staffList, undefined, c)).status).toBe(401);
  });
});

describe("asking homes for help", () => {
  it("cannot be done without signing in, by any route", async () => {
    expect((await call(request, ask())).status).toBe(401);
    expect((await call(request, ask(), "__Host-tg_discom=made-up")).status).toBe(401);
    expect((await call(register, { token: "a".repeat(30), role: "discom" })).status).toBe(401);
    vi.stubEnv("GEMINI_API_KEY", "x");
    expect((await call(brief, { numbers: {} })).status).toBe(401);
    expect("POST" in drRoute).toBe(false);
    expect(sent.dr).toEqual([]);
    expect(db.tables().events).toEqual([]);
  });
  it.each([
    ["admin", 200],
    ["operator", 200],
    ["master", 200],
    ["viewer", 403],
  ] as const)("%s gets %i", async (role, status) => {
    const c = await enter("asha", role);
    expect((await call(request, ask(), c)).status).toBe(status);
    expect(sent.dr.length).toBe(status === 200 ? 1 : 0);
  });
  it("reaches the family app's own route, and is written down with the name", async () => {
    const c = await enter("asha", "operator");
    await call(request, ask(), c);
    const seen = await (await drRoute.GET(new Request("https://grid.test/api/dr?feeder=f1"))).json();
    expect(seen.dr.active).toBe(true);
    expect(JSON.stringify(seen)).not.toMatch(/asha/i);
    expect(db.tables().discom_log.at(-1)).toMatchObject({ login: "asha", action: "ask", feeder: "f1" });
    await call(request, ask("f1", false), c);
    expect(actions().at(-1)).toBe("end");
  });
  it("is refused from another website, even with the cookie", async () => {
    const c = await enter("asha", "operator");
    expect((await call(request, ask(), c, { origin: "https://evil.test" })).status).toBe(403);
    expect(sent.dr).toEqual([]);
  });
  it("never leaves for a simulated feeder, and the times come from the server", async () => {
    const c = await enter("asha", "admin");
    expect((await call(request, ask("f2"), c)).status).toBe(400);
    expect((await call(request, { feeder: "../x", active: true }, c)).status).toBe(400);
    expect(sent.dr).toEqual([]);
    await call(request, { ...ask(), start: 5, end: 9e9 }, c);
    const dr = sent.dr[0] as { start: number; end: number };
    expect(Math.abs(dr.start - Date.now() / 1000)).toBeLessThan(5);
    expect(dr.end - dr.start).toBeLessThanOrEqual(12 * 3600);
  });
  it("says when live delivery failed", async () => {
    const c = await enter("asha", "operator");
    sent.ok = false;
    expect(await (await call(request, ask(), c)).json()).toMatchObject({ live: false, saved: true });
  });
});

describe("what is running on a feeder", () => {
  const see = async (c: string) => (await (await call(running, undefined, c)).json()).feeders.f1;
  const puck = (type: string, detail: string) => db.handle("POST", "events", { device_id: "tgpuck-01", ts: new Date().toISOString(), type, detail });

  it("is still there after signing in again, with the name, and a colleague can end it", async () => {
    await call(request, ask(), await enter("asha", "operator"));
    const other = await enter("ravi", "operator");
    expect(await see(other)).toMatchObject({ request: { by: "ASHA", yes: 0, no: 0 }, homes: 1, past: [] });
    await call(request, ask("f1", false), other);
    expect(await see(other)).toMatchObject({ request: null, past: [{ by: "ASHA", endedBy: "RAVI" }] });
  });
  it("counts the families' answers, the newest one of each home, and only since this request", async () => {
    const c = await enter("asha", "operator");
    db.handle("POST", "events", { device_id: "tgpuck-01", ts: new Date(Date.now() - 3600_000).toISOString(), type: "EVENT_REPLY", detail: "family accepted the DISCOM request" });
    await call(request, ask(), c);
    expect((await see(c)).request).toMatchObject({ yes: 0, no: 0 });
    puck("EVENT_REPLY", "family said not today");
    expect((await see(c)).request).toMatchObject({ yes: 0, no: 1 });
  });
  it("keeps each past request with its own answers, also when it ran to its end or was replaced", () => {
    const t = (s: number) => new Date(s * 1000).toISOString();
    const dr = (s: number, end: number, active = true) => ({ ts: t(s), detail: JSON.stringify({ active, start: s, end, reason: "" }) });
    const no = { ts: t(5200), detail: "family said not today" }, yes = { ts: t(1100), detail: "family accepted the DISCOM request" };
    const log = [{ ts: t(6000), name: "B", action: "end" }, { ts: t(5000), name: "A", action: "ask" }, { ts: t(1000), name: "A", action: "ask" }];
    expect(requestsOf([dr(6000, 6000, false), dr(5000, 9000), dr(4000, 8000), dr(1000, 2000)], log, [[no, yes]], 7000)).toEqual([
      { start: 5000, end: 6000, running: false, by: "A", endedBy: "B", yes: 0, no: 1 },
      { start: 4000, end: 5000, running: false, by: null, endedBy: null, yes: 0, no: 0 },
      { start: 1000, end: 2000, running: false, by: "A", endedBy: null, yes: 1, no: 0 },
    ]);
  });
  it("never gives staff a room reading", async () => {
    db.handle("POST", "telemetry", { device_id: "tgpuck-01", ts: new Date().toISOString(), room_c: 31.7, set_c: 24, mode: "PEAK" });
    const text = await (await call(running, undefined, await enter("asha", "admin"))).text();
    expect(text).toContain('"online":1');
    expect(text).not.toMatch(/31\.7|room|PEAK/);
  });
  it("is refused without signing in, and says so when the database is down", async () => {
    expect((await call(running, undefined)).status).toBe(401);
    const c = await enter("asha", "admin");
    down = true;
    expect((await call(running, undefined, c)).status).toBe(503);
  });
});

describe("home readings", () => {
  const get = (route: Route, path: string, cookie = "") => route(new Request(`https://grid.test${path}`, { headers: { cookie, "x-forwarded-for": `10.1.0.${ip}` } }));
  it("the history opens for the master account only", async () => {
    const path = "/api/discom/history?range=24h";
    expect((await get(history, path)).status).toBe(401);
    const got: Record<string, number> = {};
    for (const role of ["admin", "operator", "viewer", "master"] as const) got[role] = (await get(history, path, await enter(role, role))).status;
    expect(got).toEqual({ admin: 403, operator: 403, viewer: 403, master: 200 });
  });
  it("the latest reading is private: reviewers see our test puck only, staff and the public see none", async () => {
    const ours = "/api/telemetry?device=tgpuck-01", other = "/api/telemetry?device=tgpuck-02";
    expect((await get(telemetry.GET, ours)).status).toBe(401);
    expect((await get(telemetry.GET, ours, await enter("asha", "admin"))).status).toBe(403);
    const master = await enter("judge2", "master");
    expect((await get(telemetry.GET, ours, master)).status).toBe(200);
    expect((await get(telemetry.GET, other, master)).status).toBe(403);
  });
  it("a family sees only a puck saved in its own account", () => {
    const account = { devices: [{ id: "a1", puckId: "TGPUCK-01" }] };
    expect(ownsPuck(account, "tgpuck-01")).toBe(true);
    expect(ownsPuck(account, "tgpuck-02")).toBe(false);
    for (const empty of [null, {}, { devices: "x" }, { devices: [null] }]) expect(ownsPuck(empty, "tgpuck-01")).toBe(false);
  });
});

describe("staff accounts", () => {
  it("only an admin can change them; master can look; the others see nothing", async () => {
    const add = { action: "add", name: "Ravi", login: "ravi", role: "operator" };
    const got: Record<string, number[]> = {};
    for (const role of ["admin", "master", "operator", "viewer"] as const) {
      const c = await enter(role, role);
      got[role] = [(await call(staffList, undefined, c)).status, (await call(staff, { ...add, login: `ravi-${role}` }, c)).status];
    }
    expect(got).toEqual({ admin: [200, 200], master: [200, 403], operator: [403, 403], viewer: [403, 403] });
  });
  it("never sends password hashes to the browser", async () => {
    const c = await enter("boss", "admin");
    expect(await (await call(staffList, undefined, c)).text()).not.toMatch(/scrypt|pass_hash|ip_hash/);
  });
  it("a new person can do nothing until they choose their own password", async () => {
    const boss = await enter("boss", "admin");
    const { password: temp } = await (await call(staff, { action: "add", name: "Ravi", login: "Ravi", role: "operator" }, boss)).json();
    const c = cookieOf(await call(login, { login: "ravi", password: temp }));
    expect((await call(request, ask(), c)).status).toBe(403);
    expect((await call(password, { current: temp, next: "short" }, c)).status).toBe(400);
    expect((await call(password, { current: "not it at all", next: "a new long secret" }, c)).status).toBe(400);
    expect((await call(password, { current: temp, next: "a new long secret" }, c)).status).toBe(200);
    expect((await call(request, ask(), c)).status).toBe(401); // signed out everywhere
    const again = cookieOf(await call(login, { login: "ravi", password: "a new long secret" }));
    expect((await call(request, ask(), again)).status).toBe(200);
  });
  it("switching someone off works at once", async () => {
    const boss = await enter("boss", "admin");
    const c = await enter("ravi", "operator");
    const id = db.tables().discom_users.find((u) => u.login === "ravi")!.id;
    expect((await call(staff, { action: "active", id, active: false }, boss)).status).toBe(200);
    expect((await call(request, ask(), c)).status).toBe(401);
  });
  it("admins cannot shut themselves out, make a master, or reuse a user ID", async () => {
    const boss = await enter("boss", "admin");
    const id = db.tables().discom_users[0].id;
    expect((await call(staff, { action: "active", id, active: false }, boss)).status).toBe(400);
    expect((await call(staff, { action: "role", id, role: "viewer" }, boss)).status).toBe(400);
    expect((await call(staff, { action: "add", name: "X", login: "xxx", role: "master" }, boss)).status).toBe(400);
    expect((await call(staff, { action: "add", name: "X", login: "BOSS", role: "viewer" }, boss)).status).toBe(409);
  });
  it("the shared master account cannot change its password", async () => {
    const c = await enter("review", "master");
    expect((await call(password, { current: PASS, next: "a new long secret" }, c)).status).toBe(403);
  });
});
