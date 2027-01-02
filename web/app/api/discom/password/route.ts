import { canChangePassword } from "@/lib/discom-roles";
import { changePassword, endedCookie, gate, reply } from "@/lib/server/discom";
import { passwordProblem } from "@/lib/server/discom-password";
import { rateLimited, readJson } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (rateLimited(req, "discom-password", 5, 60_000)) return reply({ error: "Too many tries. Wait a minute." }, 429);
  const user = await gate(req, canChangePassword, true);
  if (user instanceof Response) return user;
  const body = (await readJson(req).catch(() => null)) as { current?: unknown; next?: unknown } | null;
  if (typeof body?.current !== "string" || body.current.length > 128) return reply({ error: "Enter your current password." }, 400);
  const problem = passwordProblem(body.next, user.login) ?? (body.next === body.current ? "Choose a password you have not used here." : null);
  if (problem) return reply({ error: problem }, 400);
  try {
    if (!(await changePassword(req, user, body.current, body.next as string))) return reply({ error: "The current password is not right." }, 400);
    return reply({ ok: true }, 200, { "Set-Cookie": endedCookie() });
  } catch {
    return reply({ error: "The server could not save it. Try again." }, 503);
  }
}
