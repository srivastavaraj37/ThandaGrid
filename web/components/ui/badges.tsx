import { cn } from "@/lib/format";

/** Data from the one real ThandaPuck. Never use for anything else. */
export function LiveBadge({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2 text-base font-semibold text-brand-ink", className)}>
      <span aria-hidden className="h-2 w-2 rounded-full bg-accent" />
      Live device
    </span>
  );
}

/** Anything produced by a model. Dashed border so it reads differently from real data at a glance. */
export function SimBadge({ label = "Simulated", className }: { label?: string; className?: string }) {
  return (
    <span className={cn("inline-flex items-center rounded border border-dashed border-sim-line px-2 text-base leading-6 text-sim", className)}>
      {label}
    </span>
  );
}

export function OfflineBadge({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2 text-base font-semibold text-ink-soft", className)}>
      <span aria-hidden className="h-2 w-2 rounded-full border-2 border-ink-soft" />
      Offline
    </span>
  );
}
