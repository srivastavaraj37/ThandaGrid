// An order request. The form checks it while the person types; the server checks it again before saving.
export const MAX_PUCKS = 10;

export type Order = { name: string; phone: string; address: string; city: string; pin: string; ac: string; pucks: number };
export type OrderProblems = Partial<Record<keyof Order, string>>;

/** Longest text the form and the server accept. */
export const LIMITS = { name: 80, phone: 18, address: 300, city: 60, pin: 7, ac: 80 } as const;

/** The 10 digits of an Indian mobile number, or null. Accepts spaces, dashes, +91 and a leading 0. */
export function mobile(text: string): string | null {
  const digits = text.replace(/[\s()-]/g, "").replace(/^(\+?91|0)(?=\d{10}$)/, "");
  return /^[6-9]\d{9}$/.test(digits) ? digits : null;
}

export function checkOrder(o: Order): OrderProblems {
  const p: OrderProblems = {};
  if (o.name.trim().length < 2) p.name = "Enter your name.";
  if (!mobile(o.phone)) p.phone = "Enter a 10 digit Indian mobile number.";
  if (o.address.trim().length < 8) p.address = "Enter your house, street and area.";
  if (o.city.trim().length < 2) p.city = "Enter your city or town.";
  if (!/^[1-9]\d{5}$/.test(o.pin.replace(/\s/g, ""))) p.pin = "Enter a 6 digit PIN code.";
  return p;
}

const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();

/** A clean order from anything a browser sends, or null when it is not a complete, valid order. */
export function readOrder(body: unknown): Order | null {
  if (!body || typeof body !== "object") return null;
  const b = body as Record<string, unknown>;
  const text = {} as Record<keyof typeof LIMITS, string>;
  for (const key of Object.keys(LIMITS) as (keyof typeof LIMITS)[]) {
    const v = b[key];
    if (typeof v !== "string" || v.length > LIMITS[key]) return null;
    text[key] = oneLine(v);
  }
  const pucks = b.pucks;
  if (typeof pucks !== "number" || !Number.isInteger(pucks) || pucks < 1 || pucks > MAX_PUCKS) return null;
  const order = { ...text, pucks };
  if (Object.keys(checkOrder(order)).length) return null;
  return { ...order, phone: mobile(order.phone)!, pin: order.pin.replace(/\s/g, "") };
}

/** The short number people and the team use for an order. */
export const orderNumber = (id: string) => `TG-${id.replace(/-/g, "").slice(0, 6).toUpperCase()}`;
