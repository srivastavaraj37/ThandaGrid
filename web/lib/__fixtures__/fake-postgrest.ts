// A tiny stand-in for Supabase's REST API, for tests: only the few filters the DISCOM code uses.
import { randomUUID } from "node:crypto";

type Row = Record<string, unknown>;
export function fakePostgrest() {
  const tables: Record<string, Row[]> = { discom_users: [], discom_sessions: [], discom_log: [], events: [], push_tokens: [], telemetry: [] };
  let n = 0;
  const handle = (method: string, path: string, body: unknown): { status: number; body: unknown } => {
    const url = new URL(path, "http://x");
    const name = url.pathname.split("/").pop()!;
    const table = tables[name];
    if (!table) return { status: 404, body: { message: "no such table" } };
    const special = ["select", "order", "limit", "on_conflict"];
    const match = (r: Row) =>
      [...url.searchParams].every(([k, v]) => {
        if (special.includes(k)) return true;
        const op = v.slice(0, v.indexOf(".")), want = v.slice(v.indexOf(".") + 1), got = String(r[k]);
        if (op === "eq") return got === want;
        if (op === "in") return want.slice(1, -1).split(",").includes(got);
        if (op === "gt" || op === "lt") return op === "gt" ? Date.parse(got) > Date.parse(want) : Date.parse(got) < Date.parse(want);
        throw new Error(`filter ${op}`);
      });
    if (method === "POST") {
      const rows = (Array.isArray(body) ? body : [body]).map((r: Row) => ({
        id: name === "discom_users" ? randomUUID() : ++n,
        ts: new Date().toISOString(),
        created_at: new Date().toISOString(),
        ...(name === "discom_users" ? { active: true, must_change: false } : {}),
        ...(name === "discom_log" ? { feeder: null, detail: null } : {}),
        ...r,
      }));
      table.push(...rows);
      return { status: 201, body: rows };
    }
    const found = table.filter(match);
    if (method === "PATCH") found.forEach((r) => Object.assign(r, body));
    if (method === "DELETE") {
      tables[name] = table.filter((r) => !found.includes(r));
      if (name === "discom_users") tables.discom_sessions = tables.discom_sessions.filter((s) => !found.some((u) => u.id === s.user_id));
    }
    const order = url.searchParams.get("order");
    const out = [...found];
    if (order) {
      const [col, dir] = order.split(".");
      out.sort((a, b) => (String(a[col]) < String(b[col]) ? -1 : 1) * (dir === "desc" ? -1 : 1));
    }
    const joined = url.searchParams.get("select") === "discom_users(*)" ? out.map((s) => ({ discom_users: tables.discom_users.find((u) => u.id === s.user_id) ?? null })) : out;
    return { status: 200, body: joined.slice(0, Number(url.searchParams.get("limit") ?? 1000)) };
  };
  return { tables: () => tables, handle };
}
