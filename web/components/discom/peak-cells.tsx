import { AlertTriangle, Check } from "lucide-react";
import { fmt1, fmtInt } from "@/lib/format";

const CELLS = 12;

function CellRow({ label, kw, lit, tone }: { label: string; kw: number; lit: number; tone: "base" | "tg" }) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex justify-between text-sm">
        <span className="text-hero-ink">{label}</span>
        <span className={tone === "tg" ? "font-extrabold text-[#3ddc97]" : "font-extrabold text-white"}>{fmtInt(kw)} kW</span>
      </div>
      <div className="grid grid-cols-12 gap-[3px]" aria-hidden>
        {Array.from({ length: CELLS }, (_, i) => (
          <span
            key={i}
            className="h-4 rounded-[4px] transition-colors duration-500"
            style={{ background: i < lit ? (tone === "tg" ? "#3ddc97" : "#f0b48a") : "rgba(255,255,255,0.1)" }}
          />
        ))}
      </div>
    </div>
  );
}

/** Evening peak, without vs with ThandaGrid, as power cells. Replaces a line chart on small screens. */
export function PeakCells({
  basePeak,
  tgPeak,
  cutPct,
  staggerNote,
  staggerOk = true,
}: {
  basePeak: number;
  tgPeak: number;
  cutPct: number;
  staggerNote: string;
  staggerOk?: boolean;
}) {
  const litBase = CELLS - 1;
  const litTg = Math.max(1, Math.round((tgPeak / basePeak) * litBase));
  return (
    <div
      role="img"
      aria-label={`Evening peak AC load: ${fmtInt(basePeak)} kilowatts without ThandaGrid, ${fmtInt(tgPeak)} kilowatts with ThandaGrid, ${fmt1(cutPct)} percent lower.`}
      className="relative flex flex-col gap-3 overflow-hidden rounded-[20px] bg-hero p-4 text-white"
    >
      <div aria-hidden className="absolute -top-12 -right-12 h-36 w-36 rounded-full bg-[#12a06b] opacity-25" />
      <div className="relative flex items-end justify-between">
        <div className="flex flex-col gap-0.5">
          <span className="text-xs font-bold tracking-wider text-[#8ed9b4]">EVENING PEAK, 7 TO 11 PM</span>
          <span className="text-sm text-hero-ink">AC load on this feeder</span>
        </div>
        <div className="flex flex-col items-end">
          <span className="text-[32px] leading-none font-black tracking-tight text-[#3ddc97]">{fmt1(cutPct)}%</span>
          <span className="text-xs font-semibold text-hero-ink">lower</span>
        </div>
      </div>
      <div className="relative flex flex-col gap-3">
        <CellRow label="Without ThandaGrid" kw={basePeak} lit={litBase} tone="base" />
        <CellRow label="With ThandaGrid" kw={tgPeak} lit={litTg} tone="tg" />
      </div>
      <div className="relative flex items-center gap-2 rounded-xl bg-white/10 px-3 py-2">
        {staggerOk ? (
          <Check size={16} strokeWidth={2.6} className="shrink-0 text-[#3ddc97]" aria-hidden />
        ) : (
          <AlertTriangle size={16} className="shrink-0 text-[#f0b48a]" aria-hidden />
        )}
        <span className="text-[13px] text-[#e6f4ec]">{staggerNote}</span>
      </div>
    </div>
  );
}
