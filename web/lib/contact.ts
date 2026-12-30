// How a customer reaches the team. These are public on the order page, so the team sets them in Vercel; an empty one is not shown.
import { mobile } from "./order";
const email = (process.env.NEXT_PUBLIC_CONTACT_EMAIL || "").trim();
export const CONTACT = {
  /** one or more numbers, with commas between them */
  phones: (process.env.NEXT_PUBLIC_CONTACT_PHONE || "")
    .split(",")
    .map(mobile)
    .filter((p): p is string => !!p)
    .map((p) => ({ href: `tel:+91${p}`, text: `+91 ${p.slice(0, 5)} ${p.slice(5)}` })),
  email: /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) ? { href: `mailto:${email}`, text: email } : null,
};
