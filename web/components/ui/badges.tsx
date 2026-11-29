import { cn } from "@/lib/format";

/** Data from the one real ThandaPuck. Never use for anything else. */
export function LiveBadge({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full bg-brand-soft px-2.5 py-1 text-xs font-bold tracking-wider text-brand-ink",
        className,
      )}
    >
      <span aria-hidden className="tg-live-dot h-2 w-2 rounded-full bg-accent" />
      LIVE DEVICE
    </span>
  );
}

/** Anything produced by a model. Dashed border so it reads differently from real data at a glance. */
export function SimBadge({ label = "SIMULATED", className }: { label?: string; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-lg border border-dashed border-sim-line bg-sim-soft px-2 py-0.5 text-[11px] font-bold tracking-wider text-sim",
        className,
      )}
    >
      {label}
    </span>
  );
}

export function OfflineBadge({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full bg-surface-2 px-2.5 py-1 text-xs font-bold tracking-wider text-ink-soft",
        className,
      )}
    >
      <span aria-hidden className="h-2 w-2 rounded-full bg-ink-soft" />
      OFFLINE
    </span>
  );
}
