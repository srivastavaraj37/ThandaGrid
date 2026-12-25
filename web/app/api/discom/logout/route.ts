import { endedCookie, reply, sameSite, signOut } from "@/lib/server/discom";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (!sameSite(req)) return reply({ error: "wrong-site" }, 403);
  try {
    await signOut(req);
  } catch {
    return reply({ error: "unavailable" }, 503); // still signed in: the page says so
  }
  return reply({ ok: true }, 200, { "Set-Cookie": endedCookie() });
}
