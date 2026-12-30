// The steps of an order, as the customer and the team see them.
export const STEPS = {
  received: { label: "Order received", about: "We have your request." },
  confirmed: { label: "Confirmed", about: "We spoke to you and agreed on the delivery." },
  packed: { label: "Packed", about: "Your ThandaPuck is tested and packed." },
  sent: { label: "On the way", about: "It left us and is coming to you." },
  delivered: { label: "Delivered", about: "It is with you." },
} as const;
export type Step = keyof typeof STEPS;
export type OrderStatus = Step | "cancelled";
export const STEP_KEYS = Object.keys(STEPS) as Step[];
export const isStatus = (s: unknown): s is OrderStatus => typeof s === "string" && (s === "cancelled" || Object.hasOwn(STEPS, s));

/** What a customer sees after giving the order number and the mobile number. No name and no address. */
export type Tracked = { number: string; pucks: number; status: OrderStatus; times: Partial<Record<OrderStatus, string>> };

/** "tg 0c88a9" and "TG-0C88A9" are the same order. Gives the 6 letters and digits, or null. */
export function orderCode(text: string): string | null {
  const m = text.trim().toLowerCase().match(/^(?:tg)?[\s-]*([0-9a-f]{6})$/);
  return m ? m[1] : null;
}

/** The time of each step after the team chose a status: a step that was skipped gets no time, a step taken back loses it. */
export function timesFor(old: Tracked["times"], status: OrderStatus, now: string): Tracked["times"] {
  if (status === "cancelled") return { ...old, cancelled: now };
  const upTo = STEP_KEYS.indexOf(status);
  const kept = Object.fromEntries(STEP_KEYS.slice(0, upTo).flatMap((k) => (old[k] ? [[k, old[k]]] : [])));
  return { ...kept, [status]: old[status] ?? now };
}
