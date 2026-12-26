import { FEEDERS } from "@/lib/sim/fleet";
import { fmtInt } from "@/lib/format";

const HOUSE = "M1.2 9.2V4.6L5 1.4L8.8 4.6V9.2Z";
const SMALL = "M2 8.4V4.7L5 2L8 4.7V8.4Z";
const ROWS = 28;

/** One real home and every simulated one, each drawn once. */
export function HomeField() {
  return (
    <div className="flex flex-col gap-8 md:flex-row md:items-end md:gap-12">
      <figure className="m-0 shrink-0">
        <svg viewBox="0 0 10 10" role="img" aria-label="One solid house" className="block h-28 w-28 md:h-40 md:w-40">
          <path d={HOUSE} fill="var(--calm)" />
          <rect x={4.1} y={6.2} width={1.8} height={3} fill="var(--dusk)" />
        </svg>
        <figcaption className="mt-3 leading-snug">
          <b className="block text-xl font-semibold">1 real room</b>
          with our ThandaPuck
        </figcaption>
      </figure>
      <div className="grid min-w-0 flex-1 gap-x-8 gap-y-6 md:grid-cols-[var(--cols)]" style={{ "--cols": FEEDERS.map((f) => `${Math.ceil(f.homes / ROWS)}fr`).join(" ") } as React.CSSProperties}>
        {FEEDERS.map((f) => (
          <figure key={f.id} className="m-0 min-w-0">
            <Field id={f.id} homes={f.homes} rows={ROWS} className="hidden md:block" />
            <Field id={`${f.id}m`} homes={f.homes} rows={Math.ceil(f.homes / 25)} className="md:hidden" />
            <figcaption className="mt-3 leading-snug">
              <b className="block text-xl font-semibold">{fmtInt(f.homes)} simulated</b>
              {f.name}
            </figcaption>
          </figure>
        ))}
      </div>
    </div>
  );
}

function Field({ id, homes, rows, className }: { id: string; homes: number; rows: number; className: string }) {
  // whole columns, then the homes left over in a shorter one, so the count is exact
  const cols = Math.floor(homes / rows);
  const rest = homes - cols * rows;
  const w = (cols + (rest ? 1 : 0)) * 10;
  return (
    <svg viewBox={`0 0 ${w} ${rows * 10}`} role="img" aria-label={`${homes} outlined houses`} className={`w-full ${className}`}>
      <pattern id={`homes-${id}`} width={10} height={10} patternUnits="userSpaceOnUse">
        <path d={SMALL} fill="none" stroke="var(--heat-line)" strokeWidth={0.9} />
      </pattern>
      <rect width={cols * 10} height={rows * 10} fill={`url(#homes-${id})`} />
      {rest > 0 && <rect x={cols * 10} y={(rows - rest) * 10} width={10} height={rest * 10} fill={`url(#homes-${id})`} />}
    </svg>
  );
}
