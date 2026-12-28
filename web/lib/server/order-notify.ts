// Orders: saved in our database first, then sent to the team's Telegram by our own bot.
// If Telegram is down or not set up the order is still safe, and it is sent again together with the next order.
import "server-only";
import { type Order, orderNumber } from "../order";
import { db } from "./discom";
import { tellTeam } from "./telegram";

export type SavedOrder = Order & { id: string };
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
export async function sendWaitingOrders(): Promise<void> {
  const waiting = await db<SavedOrder>(`orders?select=id,pucks,name,phone,address,city,pin,ac&notified_at=is.null&order=created_at.desc&limit=${RESEND}`);
  for (const o of waiting) {
    if (!(await tellTeam(orderMessage(o)))) return;
    await db(`orders?id=eq.${o.id}`, "PATCH", { notified_at: new Date().toISOString() });
  }
}
