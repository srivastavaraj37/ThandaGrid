import { Mail, Phone } from "lucide-react";
import { CONTACT } from "@/lib/contact";

/** The team's phones and email, big enough to tap. */
export function ContactLinks() {
  const rows = [
    ...CONTACT.phones.map((p) => ({ ...p, label: "Call", icon: Phone })),
    ...(CONTACT.email ? [{ ...CONTACT.email, label: "Email", icon: Mail }] : []),
  ];
  if (!rows.length) return null;
  return (
    <ul className="m-0 flex list-none flex-col gap-1 p-0">
      {rows.map(({ href, text, label, icon: Icon }) => (
        <li key={href}>
          <a href={href} className="flex min-h-12 items-center gap-3 font-semibold text-ink no-underline hover:underline">
            <Icon size={20} aria-hidden className="shrink-0 text-brand" />
            <span className="sr-only">{label} </span>
            <span className="min-w-0 break-words">{text}</span>
          </a>
        </li>
      ))}
    </ul>
  );
}
