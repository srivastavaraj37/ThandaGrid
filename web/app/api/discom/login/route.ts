import { after } from "next/server";
import { alertTeam } from "@/lib/server/alert";
import { reply, sameSite, signIn } from "@/lib/server/discom";
import { isLogin } from "@/lib/server/discom-password";
import { rateLimited, readJson } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (!sameSite(req)) return reply({ error: "wrong-site" }, 403);
  if (rateLimited(req, "discom-login", 15, 60_000)) return reply({ error: "wait" }, 429);
  const body = (await readJson(req).catch(() => null)) as { login?: unknown; password?: unknown } | null;
  const login = typeof body?.login === "string" ? body.login.trim().toLowerCase() : "";
  if (!isLogin(login) || typeof body?.password !== "string" || !body.password || body.password.length > 128) return reply({ error: "wrong" }, 401);
  try {
    const r = await signIn(req, login, body.password);
    if (r === "wait") return reply({ error: "wait" }, 429);
    if (r === "wrong") return reply({ error: "wrong" }, 401);
    return reply({ user: r.user }, 200, { "Set-Cookie": r.cookie });
  } catch (err) {
    console.error("discom sign-in:", (err as Error).message);
    after(() => alertTeam("staff sign-in"));
    return reply({ error: "unavailable" }, 503);
  }
}
