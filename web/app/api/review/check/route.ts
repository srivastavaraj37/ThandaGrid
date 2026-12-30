// The page behind the link in the team's Telegram message: show a review on the website, or hide it.
import { SEEN } from "@/lib/review";
import { REVIEW_ID, reviewById, setReview } from "@/lib/server/reviews";
import { linkFits, safe, teamPage } from "@/lib/server/team-page";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const page = (body: string, status = 200) => teamPage("Check a review", body, status);
const NOW = { new: "Waiting for you. Not on the website yet.", shown: "On the website now.", hidden: "Hidden from the website." };

async function handle(req: Request) {
  const q = new URL(req.url).searchParams;
  const id = q.get("id") || "";
  if (!REVIEW_ID.test(id) || !linkFits("review", id, q.get("key") || "")) return page("<h1>This link does not work</h1><p>Open the link from the Telegram message again.</p>", 403);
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
