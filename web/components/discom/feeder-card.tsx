import { cn, fmtInt } from "@/lib/format";

export type Stress = "ok" | "high" | "critical";
export const stressOf = (pct: number): Stress => (pct >= 90 ? "critical" : pct >= 70 ? "high" : "ok");

const tone: Record<Stress, { text: string; bar: string }> = {
  ok: { text: "text-ink", bar: "bg-brand" },
  high: { text: "text-amber-ink", bar: "bg-amber" },
  critical: { text: "text-warm", bar: "bg-warm" },
};

export function FeederCard({
  name,
  homes,
  transformers,
  loadingNow,
  loadingWithout,
  hasLiveDevice,
  eventActive,
  selected,
  onSelect,
}: {
  name: string;
  homes: number;
  transformers: string;
  loadingNow: number | null;
  loadingWithout: number | null;
  hasLiveDevice: boolean;
  eventActive: boolean;
  selected: boolean;
  onSelect: () => void;
}) {
  const t = tone[loadingNow === null ? "ok" : stressOf(loadingNow)];
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      className={cn("lit flex w-full flex-col gap-2 border-b border-line px-3 py-4 text-left hover:bg-surface-2", selected && "bg-surface-2")}
    >
      <span className="flex w-full items-baseline justify-between gap-3">
        <span className={cn("text-lg", selected ? "font-semibold underline decoration-2 underline-offset-4" : "font-medium")}>{name}</span>
        <span className={cn("text-2xl leading-none font-semibold", t.text)}>{loadingNow === null ? "…" : `${Math.round(loadingNow)}%`}</span>
      </span>
      {/* the thin mark is where the load would be without ThandaGrid */}
      <span className="relative block h-2 w-full bg-line" aria-hidden>
        <span className={cn("block h-full transition-[width] duration-300", t.bar)} style={{ width: `${Math.min(100, loadingNow ?? 0)}%` }} />
        {loadingWithout !== null && <span className="absolute -inset-y-1 w-0.5 bg-ink" style={{ left: `${Math.min(99.5, loadingWithout)}%` }} />}
      </span>
      <span className="flex w-full flex-wrap justify-between gap-x-3 text-base text-ink-soft">
        <span>
          {fmtInt(homes)} homes, {transformers}
        </span>
        {loadingWithout !== null && <span>{Math.round(loadingWithout)}% without</span>}
      </span>
      {(hasLiveDevice || eventActive) && (
        <span className="flex flex-wrap gap-x-4 font-semibold">
          {hasLiveDevice && <span className="text-brand-ink">Has the real ThandaPuck</span>}
          {eventActive && <span className="text-warm-ink">Grid help on</span>}
        </span>
      )}
    </button>
  );
}
