import { fmt1, fmtInt } from "@/lib/format";

/** The evening peak without and with ThandaGrid, as two bars on the same scale. */
export function PeakBars({ basePeak, tgPeak, cutPct }: { basePeak: number; tgPeak: number; cutPct: number }) {
  const rows = [
    { label: "Without ThandaGrid", kw: basePeak, color: "var(--chart-base)" },
    { label: "With ThandaGrid", kw: tgPeak, color: "var(--chart-tg)" },
  ];
  return (
    <div className="grid items-center gap-x-10 gap-y-3 md:grid-cols-[auto_1fr]">
      <p className="m-0 leading-tight">
        <b className="block text-5xl font-semibold">{fmt1(cutPct)}%</b>
        <span className="text-ink-soft">lower evening peak, 7 to 11 PM</span>
      </p>
      <dl className="m-0 flex flex-col gap-2">
        {rows.map((r) => (
          <div key={r.label}>
            <div className="flex justify-between">
              <dt>{r.label}</dt>
              <dd className="m-0 font-semibold">{fmtInt(r.kw)} kW</dd>
            </div>
            <div className="h-3" aria-hidden>
              <div className="h-full transition-[width] duration-300" style={{ width: `${(r.kw / basePeak) * 100}%`, background: r.color }} />
            </div>
          </div>
        ))}
      </dl>
    </div>
  );
}
