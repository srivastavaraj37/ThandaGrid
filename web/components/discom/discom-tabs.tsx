import Link from "next/link";
import { cn } from "@/lib/format";

const TABS = [
  { id: "live", href: "/discom", label: "Live" },
  { id: "planning", href: "/discom/planning", label: "Planning" },
] as const;

/** Live: real homes and real requests. Planning: simulated feeders, nothing leaves the screen. */
export function DiscomTabs({ current }: { current: (typeof TABS)[number]["id"] }) {
  return (
    <nav aria-label="DISCOM dashboard" className="border-b border-line">
      <div className="wrap flex gap-7">
        {TABS.map((t) => (
          <Link
            key={t.id}
            href={t.href}
            aria-current={t.id === current ? "page" : undefined}
            className={cn(
              "-mb-px flex min-h-12 items-center border-b-2 text-lg text-ink no-underline",
              t.id === current ? "border-brand font-semibold" : "border-transparent hover:border-line-strong",
            )}
          >
            {t.label}
          </Link>
        ))}
      </div>
    </nav>
  );
}
