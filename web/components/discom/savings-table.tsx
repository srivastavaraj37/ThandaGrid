"use client";

import { Download } from "lucide-react";
import { useMemo, useState } from "react";
import { LiveBadge, OfflineBadge, SimBadge } from "@/components/ui/badges";
import type { Telemetry } from "@/lib/contract";
import { cn, fmt1, fmt2, fmtInt, fmtRs } from "@/lib/format";

const PAGE = 20;
const PEAK_HOURS = 4;
/** Default reward per kWh saved in the peak. An assumption; the DISCOM sets the real rate. */
export const DEFAULT_REWARD_RS_PER_KWH = 5;

interface Row {
  id: string;
  baseKw: number;
  actualKw: number;
  kwReduced: number;
  kwhSaved: number;
  reward: number;
}

export function SavingsTable({
  feederName,
  basePeakKwh,
  tgPeakKwh,
  device,
}: {
  feederName: string;
  basePeakKwh: Float64Array;
  tgPeakKwh: Float64Array;
  /** the real ThandaPuck, only on the feeder it is assigned to */
  device: { online: boolean; telemetry: Telemetry | null; configured: boolean; id: string } | null;
}) {
  const [rate, setRate] = useState(DEFAULT_REWARD_RS_PER_KWH);
  const [shown, setShown] = useState(PAGE);

  const rows: Row[] = useMemo(
    () =>
      Array.from(basePeakKwh, (b, i) => {
        const t = tgPeakKwh[i];
        const saved = Math.max(0, b - t);
        return {
          id: `Home ${String(i + 1).padStart(4, "0")}`,
          baseKw: b / PEAK_HOURS,
          actualKw: t / PEAK_HOURS,
          kwReduced: (b - t) / PEAK_HOURS,
          kwhSaved: saved,
          reward: saved * rate,
        };
      }),
    [basePeakKwh, tgPeakKwh, rate],
  );
  const totals = useMemo(
    () => rows.reduce((s, r) => ({ kw: s.kw + r.kwReduced, kwh: s.kwh + r.kwhSaved, rs: s.rs + r.reward }), { kw: 0, kwh: 0, rs: 0 }),
    [rows],
  );

  const exportCsv = () => {
    const head = "home,data,baseline_kw_7_11pm,actual_kw_7_11pm,kw_reduced,kwh_saved_7_11pm,reward_rs";
    const lines = rows.map(
      (r) => `${r.id},simulated,${r.baseKw.toFixed(3)},${r.actualKw.toFixed(3)},${r.kwReduced.toFixed(3)},${r.kwhSaved.toFixed(3)},${r.reward.toFixed(2)}`,
    );
    const note = `# ThandaGrid verified savings, ${feederName}, one May evening. Simulated homes. Reward rate Rs ${rate} per kWh (assumption).`;
    const deviceLine = device ? [`${device.id},live device (no power meter yet: kW not measured),,,,,`] : [];
    const blob = new Blob([[note, head, ...deviceLine, ...lines].join("\n")], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `thandagrid-savings-${feederName.toLowerCase().replace(/\s+/g, "-")}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const th = "px-3 py-2.5 text-left text-xs font-bold tracking-wide text-ink-soft whitespace-nowrap";
  const td = "px-3 py-2.5 text-sm whitespace-nowrap";
  const num = `${td} text-right`;

  return (
    <section aria-labelledby="savings-title" className="flex flex-col gap-4 rounded-[24px] bg-surface p-4 md:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-2">
            <h2 id="savings-title" className="m-0 text-lg font-extrabold">
              Verified savings per home
            </h2>
            <SimBadge />
          </div>
          <p className="m-0 text-[13px] text-ink-soft">
            7 to 11 PM, each home against its own baseline. {fmtInt(rows.length)} homes: {fmtInt(totals.kw)} kW lower on
            average over the 4 hours, {fmtInt(totals.kwh)} kWh saved, {fmtRs(totals.rs)} in rewards. A negative value means the
            home used a little more than its own baseline (it already ran warm, and the fan adds load); it earns no reward.
          </p>
        </div>
        <button
          type="button"
          onClick={exportCsv}
          className="inline-flex h-11 items-center gap-2 rounded-[14px] border-2 border-line-strong px-4 text-sm font-bold hover:bg-surface-2"
        >
          <Download size={18} aria-hidden /> Export CSV
        </button>
      </div>

      <label className="flex flex-wrap items-center gap-2 text-sm text-ink-soft">
        Reward rate, Rs per kWh saved
        <input
          type="number"
          min={0}
          step={0.5}
          value={rate}
          onChange={(e) => setRate(Math.max(0, Number(e.target.value) || 0))}
          className="h-11 w-24 rounded-xl border border-line-strong bg-surface-2 px-3 text-base text-ink"
        />
        <span className="text-xs">(assumption, set by the DISCOM)</span>
      </label>

      <div className="overflow-x-auto rounded-2xl border border-line">
        <table className="w-full border-collapse">
          <caption className="sr-only">Savings per home on {feederName}, 7 to 11 PM</caption>
          <thead className="bg-surface-2">
            <tr>
              <th scope="col" className={th}>Home</th>
              <th scope="col" className={`${th} text-right`}>Baseline kW (avg)</th>
              <th scope="col" className={`${th} text-right`}>Actual kW (avg)</th>
              <th scope="col" className={`${th} text-right`}>kW reduced</th>
              <th scope="col" className={`${th} text-right`}>kWh saved</th>
              <th scope="col" className={`${th} text-right`}>Reward (Rs)</th>
            </tr>
          </thead>
          <tbody>
            {device && (
              <tr className="border-t border-line bg-brand-soft/40">
                <th scope="row" className={`${td} text-left font-bold`}>
                  <span className="flex items-center gap-2">
                    {device.id} {device.online ? <LiveBadge /> : <OfflineBadge />}
                  </span>
                </th>
                <td colSpan={5} className={`${td} whitespace-normal text-ink-soft`}>
                  {device.online && device.telemetry
                    ? `Live: room ${device.telemetry.roomC} °C, AC ${device.telemetry.acOn ? `${device.telemetry.setC} °C` : "off"}, mode ${device.telemetry.mode.replace("_", " ").toLowerCase()}. `
                    : device.configured
                      ? "Real device, offline right now. "
                      : "Real device. Live connection not set up on this build. "}
                  kW is not shown: the puck has no power meter yet, and we do not estimate it.
                </td>
              </tr>
            )}
            {rows.slice(0, shown).map((r) => (
              <tr key={r.id} className="border-t border-line">
                <th scope="row" className={`${td} text-left font-semibold`}>{r.id}</th>
                <td className={num}>{fmt2(r.baseKw)}</td>
                <td className={num}>{fmt2(r.actualKw)}</td>
                <td className={cn(num, "font-semibold", r.kwReduced >= 0 ? "text-brand-ink" : "text-ink-soft")}>{fmt2(r.kwReduced)}</td>
                <td className={num}>{fmt2(r.kwhSaved)}</td>
                <td className={num}>{fmt1(r.reward)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {shown < rows.length && (
        <button
          type="button"
          onClick={() => setShown((s) => s + PAGE)}
          className="h-12 self-center rounded-[14px] px-5 text-sm font-bold text-brand hover:bg-brand-soft"
        >
          Show {Math.min(PAGE, rows.length - shown)} more homes
        </button>
      )}
    </section>
  );
}
