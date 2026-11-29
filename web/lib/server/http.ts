// Small helpers for API routes. The Android app calls these from another origin, so CORS is allowed
// for the configured origins (Capacitor uses https://localhost).

const ALLOWED = ["https://localhost", "capacitor://localhost", "http://localhost:3000", "http://localhost:3100"];

export function corsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get("origin") || "";
  const extra = (process.env.CORS_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean);
  const ok = ALLOWED.includes(origin) || extra.includes(origin);
  return ok
    ? {
        "Access-Control-Allow-Origin": origin,
        "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type",
        Vary: "Origin",
      }
    : {};
}

export const json = (req: Request, body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...corsHeaders(req) } });

export const preflight = (req: Request) => new Response(null, { status: 204, headers: corsHeaders(req) });

/** Very small in-memory rate limit per IP (resets when the serverless instance restarts). */
const hits = new Map<string, number[]>();
export function rateLimited(req: Request, key: string, max: number, windowMs: number): boolean {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  const k = `${key}:${ip}`;
  const now = Date.now();
  const list = (hits.get(k) || []).filter((t) => now - t < windowMs);
  list.push(now);
  hits.set(k, list);
  return list.length > max;
}
