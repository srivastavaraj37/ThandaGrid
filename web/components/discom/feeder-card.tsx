import { Radio, Zap } from "lucide-react";
import { cn, fmtInt } from "@/lib/format";

export type Stress = "ok" | "high" | "critical";
export const stressOf = (pct: number): Stress => (pct >= 90 ? "critical" : pct >= 70 ? "high" : "ok");

const tone: Record<Stress, { text: string; bar: string; track: string; label: string }> = {
  ok: { text: "text-brand", bar: "bg-accent", track: "bg-brand-soft", label: "Normal" },
  high: { text: "text-amber-ink", bar: "bg-amber", track: "bg-amber/15", label: "High" },
  critical: { text: "text-warm", bar: "bg-warm", track: "bg-warm-soft", label: "Above 90%" },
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
  const s = loadingNow === null ? "ok" : stressOf(loadingNow);
  const t = tone[s];
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      className={cn(
        "flex w-full flex-col gap-2.5 rounded-[22px] border-2 bg-surface p-4 text-left transition-[border-color,box-shadow] duration-200",
        selected ? "border-brand shadow-[0_6px_20px_rgba(14,94,69,0.12)]" : "border-transparent hover:border-line-strong",
        s === "critical" && !selected && "border-warm/50",
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col">
          <span className="text-lg font-extrabold">{name}</span>
          <span className="text-[13px] text-ink-soft">
            {fmtInt(homes)} AC homes · {transformers}
          </span>
        </div>
        <div className="flex flex-col items-end">
          <span className={cn("text-[28px] leading-none font-extrabold", t.text)}>
            {loadingNow === null ? "…" : `${Math.round(loadingNow)}%`}
          </span>
          <span className="mt-1 text-xs text-ink-soft">loading now</span>
        </div>
      </div>
      <div className={cn("h-2.5 overflow-hidden rounded-full", t.track)}>
        <div
          className={cn("h-full rounded-full transition-[width] duration-500", t.bar)}
          style={{ width: `${Math.min(100, loadingNow ?? 0)}%` }}
        />
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[13px] text-ink-soft">
        {loadingWithout !== null && <span>Without ThandaGrid: {Math.round(loadingWithout)}%</span>}
        {hasLiveDevice && (
          <span className="inline-flex items-center gap-1 font-semibold text-brand-ink">
            <Radio size={14} aria-hidden /> Has live device
          </span>
        )}
        {eventActive && (
          <span className="inline-flex items-center gap-1 rounded-full bg-warm-soft px-2 py-0.5 font-semibold text-warm-ink">
            <Zap size={13} aria-hidden /> Grid help on
          </span>
        )}
      </div>
    </button>
  );
}
