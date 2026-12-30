// Orders: saved in our database first, then sent to the team's Telegram by our own bot.
// If Telegram is down or not set up the order is still safe, and it is sent again together with the next order.
import "server-only";
import { type Order, orderNumber } from "../order";
import { type OrderStatus, timesFor, type Tracked } from "../order-status";
import { db } from "./discom";
import { linkKey } from "./team-page";
import { tellTeam } from "./telegram";

export type SavedOrder = Order & { id: string };
export const ORDER_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const RESEND = 5;

/** false when this order was saved before (the person tapped twice, or the first answer got lost). */
export async function saveOrder(order: SavedOrder): Promise<boolean> {
  try {
    await db("orders", "POST", order);
    return true;
  } catch (err) {
    if ((err as Error).message === "discom/db-409") return false;
    throw err;
  }
}

export const ordersSince = async (ms: number, max: number) =>
  (await db<{ id: string }>(`orders?select=id&created_at=gt.${encodeURIComponent(new Date(Date.now() - ms).toISOString())}&limit=${max}`)).length;

export const orderMessage = (o: SavedOrder) =>
  [
    `New ThandaPuck order ${orderNumber(o.id)}`,
    "",
    `Pucks: ${o.pucks}`,
    `Name: ${o.name}`,
    `Phone: +91${o.phone}`,
    `Address: ${o.address}`,
    `City: ${o.city}`,
    `PIN code: ${o.pin}`,
    `AC: ${o.ac || "Not given"}`,
  ].join("\n");

/** Sends every order the team has not received yet, newest first. */
export async function sendWaitingOrders(site: string): Promise<void> {
  const waiting = await db<SavedOrder>(`orders?select=id,pucks,name,phone,address,city,pin,ac&notified_at=is.null&order=created_at.desc&limit=${RESEND}`);
  for (const o of waiting) {
    if (!(await tellTeam(`${orderMessage(o)}\n\nTell the customer where it is:\n${site}/api/order/status?id=${o.id}&key=${linkKey("order", o.id)}`))) return;
    await db(`orders?id=eq.${o.id}`, "PATCH", { notified_at: new Date().toISOString() });
  }
}

type StatusRow = { id: string; name: string; city: string; pucks: number; created_at: string; status: OrderStatus; status_times: Tracked["times"] };
const STATUS_ROW = "id,name,city,pucks,created_at,status,status_times";

export const orderById = async (id: string) => (await db<StatusRow>(`orders?select=${STATUS_ROW}&id=eq.${id}`))[0];

export async function setStatus(id: string, status: OrderStatus) {
  const o = await orderById(id);
  if (o) await db(`orders?id=eq.${id}`, "PATCH", { status, status_times: timesFor(o.status_times, status, new Date().toISOString()) });
}

/** The order with this short number and this mobile number, or null. */
export async function trackOrder(code: string, phone: string): Promise<Tracked | null> {
  const [o] = await db<StatusRow>(
    `orders?select=${STATUS_ROW}&id=gte.${code}00-0000-0000-0000-000000000000&id=lte.${code}ff-ffff-ffff-ffff-ffffffffffff&phone=eq.${phone}&order=created_at.desc&limit=1`,
  );
  return o ? { number: orderNumber(o.id), pucks: o.pucks, status: o.status, times: { ...o.status_times, received: o.created_at } } : null;
}
