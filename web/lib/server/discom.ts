// DISCOM accounts: sign-in, sessions and the activity log. SERVER ONLY.
// The cookie holds a random token; the database holds only its hash. Every API route asks the database who is signed in,
// so switching an account off works at once.
import "server-only";
import { createHash, createHmac, randomBytes } from "node:crypto";
import { type DiscomRole, type DiscomUser } from "../discom-roles";
import { supabaseHeaders } from "../supabase";
import { checkPassword, hashPassword } from "./discom-password";

export const SESSION_COOKIE = "__Host-tg_discom";
const SESSION_HOURS = 12; // one working shift
const WINDOW_MIN = 15;
const MAX_WRONG_SAME_ID = 6;
const MAX_WRONG_ANY_ID = 20;

interface UserRow {
  id: string;
  login: string;
  name: string;
  role: DiscomRole;
  pass_hash: string;
  must_change: boolean;
  active: boolean;
  created_at: string;
}
export interface LogRow {
  id?: number;
  ts: string;
  login: string;
  name: string;
  action: string;
  feeder: string | null;
  detail: string | null;
}

/** One request to the database, server side. Throws when the database cannot answer: that must never look like "signed in". */
export async function db<T>(path: string, method = "GET", body?: object): Promise<T[]> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("discom/not-configured");
  const res = await fetch(`${url}/rest/v1/${path}`, {
    method,
    headers: { ...supabaseHeaders(key), "Content-Type": "application/json", Prefer: "return=representation" },
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`discom/db-${res.status}`);
  return res.status === 204 ? [] : res.json();
}

const e = encodeURIComponent;
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const toUser = (r: UserRow): DiscomUser => ({ id: r.id, login: r.login, name: r.name, role: r.role, mustChange: r.must_change });

function ipHash(req: Request): string {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  return createHmac("sha256", process.env.SUPABASE_SERVICE_ROLE_KEY || "").update(ip).digest("hex").slice(0, 32);
}

export const log = (who: { login: string; name?: string }, action: string, more: { feeder?: string; detail?: string; ip_hash?: string } = {}) =>
  db("discom_log", "POST", { login: who.login, name: who.name ?? "", action, ...more });

/** The signed-in account for a cookie value, or null. */
export async function userForToken(token: string | undefined): Promise<DiscomUser | null> {
  if (!token || token.length > 100) return null;
  const rows = await db<{ discom_users: UserRow | null }>(
    `discom_sessions?select=discom_users(*)&token_hash=eq.${sha(token)}&expires_at=gt.${e(new Date().toISOString())}&limit=1`,
  );
  const u = rows[0]?.discom_users;
  return u?.active ? toUser(u) : null;
}

export const tokenFrom = (req: Request) =>
  (req.headers.get("cookie") || "")
    .split(/;\s*/)
    .find((c) => c.startsWith(`${SESSION_COOKIE}=`))
    ?.slice(SESSION_COOKIE.length + 1);

const cookie = (value: string, maxAge: number) => `${SESSION_COOKIE}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`;
export const endedCookie = () => cookie("", 0);

const reply = (body: object, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...headers } });
export { reply };

/** A change may only come from our own pages, not from another website open in the same browser. */
export function sameSite(req: Request): boolean {
  try {
    return new URL(req.headers.get("origin") || "").host === req.headers.get("host");
  } catch {
    return false;
  }
}

/**
 * The gate every DISCOM route goes through: right website, signed in, allowed. Returns the account, or the refusal to send.
 * An account with a temporary password may only change it (`allowTemporary`).
 */
export async function gate(req: Request, allowed: (r: DiscomRole) => boolean = () => true, allowTemporary = false): Promise<DiscomUser | Response> {
  if (req.method !== "GET" && !sameSite(req)) return reply({ error: "wrong-site" }, 403);
  let user: DiscomUser | null;
  try {
    user = await userForToken(tokenFrom(req));
  } catch {
    return reply({ error: "unavailable" }, 503);
  }
  if (!user) return reply({ error: "signed-out" }, 401);
  if (user.mustChange && !allowTemporary) return reply({ error: "change-password" }, 403);
  return allowed(user.role) ? user : reply({ error: "not-allowed" }, 403);
}

let nobody: Promise<string> | null = null; // checked when the ID does not exist, so both answers take equally long

export async function signIn(req: Request, login: string, password: string): Promise<{ user: DiscomUser; cookie: string } | "wrong" | "wait"> {
  const ip_hash = ipHash(req);
  const since = new Date(Date.now() - WINDOW_MIN * 60_000).toISOString();
  const wrong = await db<{ login: string }>(
    `discom_log?select=login&action=eq.sign_in_failed&ip_hash=eq.${ip_hash}&ts=gt.${e(since)}&limit=${MAX_WRONG_ANY_ID}`,
  );
  if (wrong.length >= MAX_WRONG_ANY_ID || wrong.filter((w) => w.login === login).length >= MAX_WRONG_SAME_ID) return "wait";

  const row = (await db<UserRow>(`discom_users?login=eq.${e(login)}&limit=1`))[0];
  const right = await checkPassword(password, row?.pass_hash ?? (await (nobody ??= hashPassword(randomBytes(12).toString("hex")))));
  if (!row || !right || !row.active) {
    await log({ login }, "sign_in_failed", { ip_hash });
    return "wrong";
  }
  const token = randomBytes(32).toString("base64url");
  await db(`discom_sessions?expires_at=lt.${e(new Date().toISOString())}`, "DELETE");
  await db("discom_sessions", "POST", {
    token_hash: sha(token),
    user_id: row.id,
    expires_at: new Date(Date.now() + SESSION_HOURS * 3600_000).toISOString(),
  });
  await log(row, "sign_in");
  return { user: toUser(row), cookie: cookie(token, SESSION_HOURS * 3600) };
}

export async function signOut(req: Request) {
  const token = tokenFrom(req);
  if (token) await db(`discom_sessions?token_hash=eq.${sha(token)}`, "DELETE");
}

export const signOutEverywhere = (userId: string) => db(`discom_sessions?user_id=eq.${e(userId)}`, "DELETE");

/** false when the current password is wrong or was tried too often. Signs every device out, this one too. */
export async function changePassword(req: Request, user: DiscomUser, current: string, next: string): Promise<boolean> {
  const row = (await db<UserRow>(`discom_users?id=eq.${e(user.id)}&limit=1`))[0];
  if (!row || !(await checkPassword(current, row.pass_hash))) return false;
  await db(`discom_users?id=eq.${e(user.id)}`, "PATCH", { pass_hash: await hashPassword(next), must_change: false });
  await signOutEverywhere(user.id);
  await log(user, "password_changed");
  return true;
}

export interface StaffRow extends DiscomUser {
  active: boolean;
  createdAt: string;
}
const toStaff = (r: UserRow): StaffRow => ({ ...toUser(r), active: r.active, createdAt: r.created_at });
export const listStaff = async () => (await db<UserRow>("discom_users?select=*&order=created_at.asc&limit=500")).map(toStaff);
export const findStaff = async (id: string) => (await db<UserRow>(`discom_users?id=eq.${e(id)}&limit=1`)).map(toStaff)[0] ?? null;
export const listLog = () =>
  db<LogRow>("discom_log?select=id,ts,login,name,action,feeder,detail&order=ts.desc&limit=100");
export const loginTaken = async (login: string) => (await db(`discom_users?select=id&login=eq.${e(login)}&limit=1`)).length > 0;

export const addStaff = async (row: { login: string; name: string; role: DiscomRole; password: string }) =>
  db("discom_users", "POST", { login: row.login, name: row.name, role: row.role, pass_hash: await hashPassword(row.password), must_change: true });

export async function updateStaff(id: string, patch: { role?: DiscomRole; active?: boolean; password?: string; mustChange?: boolean }) {
  await db(`discom_users?id=eq.${e(id)}`, "PATCH", {
    ...(patch.role ? { role: patch.role } : {}),
    ...(patch.active === undefined ? {} : { active: patch.active }),
    ...(patch.password ? { pass_hash: await hashPassword(patch.password), must_change: patch.mustChange ?? true } : {}),
  });
  if (patch.password || patch.active === false) await signOutEverywhere(id);
}
