// The small pages behind the links in the team's Telegram messages.
// Opening a link changes nothing (chat apps open links by themselves); only the buttons do.
import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

/** The secret part of a link: it opens one review or one order, nothing else. */
export function linkKey(what: "review" | "order", id: string): string {
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret) throw new Error("team-page/not-configured");
  return createHmac("sha256", secret).update(`${what}:${id}`).digest("hex").slice(0, 40);
}
export function linkFits(what: "review" | "order", id: string, key: string): boolean {
  const right = Buffer.from(linkKey(what, id));
  const given = Buffer.from(key);
  return right.length === given.length && timingSafeEqual(right, given);
}

export const safe = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const teamPage = (title: string, body: string, status = 200) =>
  new Response(
    `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${title}</title>
<style>body{font:18px/1.5 system-ui,sans-serif;max-width:34rem;margin:0 auto;padding:2rem 1.25rem;color:#17211d;background:#fff}h1{font-size:1.75rem;line-height:1.2;margin:0 0 1rem}form{display:flex;flex-wrap:wrap;gap:.75rem;margin-top:1.5rem}button{font:600 1rem system-ui;min-height:2.75rem;padding:.6rem 1.2rem;border-radius:.375rem;border:1px solid #a9b1ac;background:#fff;color:#17211d;cursor:pointer}button.main{background:#0e5e45;border-color:#0e5e45;color:#fff}</style>${body}</html>`,
    { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'" } },
  );
