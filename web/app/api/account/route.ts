// Family app: the signed-in family's own data (pucks, settings, plan). GET returns it, POST replaces it.
// Every call carries the family's Firebase sign-in token; nobody can read or change another account.

import { ACCOUNT_MAX_BYTES, accountConfigured, accountFromRequest, loadAccount, saveAccount } from "@/lib/server/account";
import { acRows, saveAcInfo } from "@/lib/server/homes";
import { json, preflight, rateLimited, readText } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  if (!accountConfigured()) return json(req, { error: "account/not-configured" }, 503);
  if (rateLimited(req, "account-get", 60, 10 * 60_000)) return json(req, { error: "account/too-many-requests" }, 429);
  const uid = await accountFromRequest(req);
  if (!uid) return json(req, { error: "account/not-signed-in" }, 401);
  try {
    return json(req, { data: await loadAccount(uid) });
  } catch {
    return json(req, { error: "account/unavailable" }, 502);
  }
}

export async function POST(req: Request) {
  if (!accountConfigured()) return json(req, { error: "account/not-configured" }, 503);
  if (rateLimited(req, "account-save", 120, 10 * 60_000)) return json(req, { error: "account/too-many-requests" }, 429);
  const uid = await accountFromRequest(req);
  if (!uid) return json(req, { error: "account/not-signed-in" }, 401);
  const text = await readText(req, ACCOUNT_MAX_BYTES * 4);
  if (text === null || text.length > ACCOUNT_MAX_BYTES) return json(req, { error: "account/too-large" }, 413);
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return json(req, { error: "invalid JSON" }, 400);
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) return json(req, { error: "invalid JSON" }, 400);
  try {
    await Promise.all([saveAccount(uid, data), saveAcInfo(acRows(data))]);
    return json(req, { ok: true });
  } catch {
    return json(req, { error: "account/unavailable" }, 502);
  }
}

export const OPTIONS = preflight;
