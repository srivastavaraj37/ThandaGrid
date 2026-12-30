// The page behind the link in the team's Telegram message: move an order to its next step. The customer sees it at once.
import { orderNumber } from "@/lib/order";
import { isStatus, STEP_KEYS, STEPS } from "@/lib/order-status";
import { ORDER_ID, orderById, setStatus } from "@/lib/server/order-notify";
import { linkFits, safe, teamPage } from "@/lib/server/team-page";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const page = (body: string, status = 200) => teamPage("Order status", body, status);

async function handle(req: Request) {
  const q = new URL(req.url).searchParams;
  const id = q.get("id") || "";
  if (!ORDER_ID.test(id) || !linkFits("order", id, q.get("key") || "")) return page("<h1>This link does not work</h1><p>Open the link from the Telegram message again.</p>", 403);
  if (req.method === "POST") {
    const status = (await req.formData()).get("status");
    if (!isStatus(status)) return page("<h1>Nothing was changed</h1>", 400);
    await setStatus(id, status);
  }
  const o = await orderById(id);
  if (!o) return page("<h1>This order was deleted</h1>", 404);
  const now = o.status === "cancelled" ? "Cancelled" : STEPS[o.status].label;
  const next = o.status === "cancelled" ? undefined : STEP_KEYS[STEP_KEYS.indexOf(o.status) + 1];
  const button = (s: string, label: string) => `<button${s === next ? ' class="main"' : ""} name="status" value="${s}"${s === o.status ? " disabled" : ""}>${label}</button>`;
  return page(
    `<h1>Order ${orderNumber(id)}</h1><p><b>${safe(o.name)}</b>, ${safe(o.city)}. ThandaPucks: ${o.pucks}</p><p>The customer sees now: <b>${now}</b></p>
<form method="post">${STEP_KEYS.map((s) => button(s, STEPS[s].label)).join("")}${button("cancelled", "Cancel the order")}</form>`,
  );
}

const guarded = (req: Request) =>
  handle(req).catch((err) => {
    console.error("order status:", (err as Error).message);
    return page("<h1>The database did not answer</h1><p>Wait a minute, then try again.</p>", 503);
  });
export { guarded as GET, guarded as POST };
