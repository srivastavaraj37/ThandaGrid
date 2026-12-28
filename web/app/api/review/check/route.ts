// The page behind the link in the team's Telegram message: show a review on the website, or hide it.
// Opening the link changes nothing (chat apps open links by themselves); only the buttons do.
import { SEEN } from "@/lib/review";
import { keyFits, REVIEW_ID, reviewById, setReview } from "@/lib/server/reviews";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const safe = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const page = (body: string, status = 200) =>
  new Response(
    `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Check a review</title>
<style>body{font:18px/1.5 system-ui,sans-serif;max-width:34rem;margin:0 auto;padding:2rem 1.25rem;color:#17211d;background:#fff}h1{font-size:1.75rem;line-height:1.2;margin:0 0 1rem}form{display:flex;gap:.75rem;margin-top:1.5rem}button{font:600 1rem system-ui;padding:.8rem 1.2rem;border-radius:.375rem;border:1px solid #a9b1ac;background:#fff;color:#17211d;cursor:pointer}button.main{background:#0e5e45;border-color:#0e5e45;color:#fff}</style>${body}</html>`,
    { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'" } },
  );

const NOW = { new: "Waiting for you. Not on the website yet.", shown: "On the website now.", hidden: "Hidden from the website." };

async function handle(req: Request) {
  const q = new URL(req.url).searchParams;
  const id = q.get("id") || "";
  if (!REVIEW_ID.test(id) || !keyFits(id, q.get("key") || "")) return page("<h1>This link does not work</h1><p>Open the link from the Telegram message again.</p>", 403);
  if (req.method === "POST") {
    const status = (await req.formData()).get("status");
    if (status !== "shown" && status !== "hidden") return page("<h1>Nothing was changed</h1>", 400);
    await setReview(id, status);
  }
  const r = await reviewById(id);
  if (!r) return page("<h1>This review was deleted</h1>", 404);
  return page(
    `<h1>${r.stars} of 5 stars</h1><p>${safe(r.text)}</p><p><b>${safe(r.name)}</b>, ${SEEN[r.seen].tag.toLowerCase()}</p><p>${NOW[r.status]}</p>
<form method="post"><button class="main" name="status" value="shown">Show on the website</button><button name="status" value="hidden">Hide</button></form>`,
  );
}

const guarded = (req: Request) =>
  handle(req).catch((err) => {
    console.error("review check:", (err as Error).message);
    return page("<h1>The database did not answer</h1><p>Wait a minute, then try again.</p>", 503);
  });
export { guarded as GET, guarded as POST };
