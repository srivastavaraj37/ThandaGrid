import Link from "next/link";
import { canSeeTeam, type DiscomRole } from "@/lib/discom-roles";
import { cn } from "@/lib/format";

const TABS = [
  { id: "live", href: "/discom", label: "Live" },
  { id: "planning", href: "/discom/planning", label: "Planning" },
  { id: "team", href: "/discom/team", label: "Staff" },
] as const;

/** Live: real homes and real requests. Planning: simulated feeders, nothing leaves the screen. Staff: only for those who may see it. */
export function DiscomTabs({ current, role }: { current: (typeof TABS)[number]["id"]; role?: DiscomRole }) {
  return (
    <nav aria-label="DISCOM dashboard" className="border-b border-line">
      <div className="wrap flex gap-7">
        {TABS.filter((t) => t.id !== "team" || (role && canSeeTeam(role))).map((t) => (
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
