// A problem with an order or a ThandaPuck, written on the order page.
import { mobile } from "./order";
import { orderCode } from "./order-status";

export type Trouble = { phone: string; order: string; text: string };
export type TroubleProblems = Partial<Record<keyof Trouble, string>>;
export const TROUBLE_LIMITS = { phone: 18, order: 12, text: 800 } as const;

export function checkTrouble(t: Trouble): TroubleProblems {
  const p: TroubleProblems = {};
  if (t.text.trim().length < 10) p.text = "Tell us what happened, in a few words.";
  if (!mobile(t.phone)) p.phone = "Enter a 10 digit Indian mobile number.";
  if (t.order.trim() && !orderCode(t.order)) p.order = "An order number looks like TG-0A1B2C.";
  return p;
}

export function readTrouble(body: unknown): Trouble | null {
  if (!body || typeof body !== "object") return null;
  const b = body as Record<string, unknown>;
  for (const k of ["phone", "order", "text"] as const) if (typeof b[k] !== "string" || (b[k] as string).length > TROUBLE_LIMITS[k]) return null;
  const t = { phone: b.phone as string, order: b.order as string, text: (b.text as string).replace(/\s+/g, " ").trim() };
  if (Object.keys(checkTrouble(t)).length) return null;
  const code = orderCode(t.order);
  return { ...t, phone: mobile(t.phone)!, order: code ? `TG-${code.toUpperCase()}` : "" };
}
export const problemNumber = (id: string) => `HP-${id.replace(/-/g, "").slice(0, 6).toUpperCase()}`;
