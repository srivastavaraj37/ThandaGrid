// Room temperature dial: 20 to 32 °C over a 240° arc, comfort band 26 to 28.5 °C.
const MIN = 20;
const MAX = 32;
const R = 90;
const C = 110;

function point(temp: number) {
  const t = Math.min(MAX, Math.max(MIN, temp));
  const a = ((150 + ((t - MIN) / (MAX - MIN)) * 240) * Math.PI) / 180;
  return { x: C + R * Math.cos(a), y: C + R * Math.sin(a) };
}

function arc(from: number, to: number) {
  const p0 = point(from);
  const p1 = point(to);
  const large = ((to - from) / (MAX - MIN)) * 240 > 180 ? 1 : 0;
  return `M${p0.x.toFixed(2)} ${p0.y.toFixed(2)} A${R} ${R} 0 ${large} 1 ${p1.x.toFixed(2)} ${p1.y.toFixed(2)}`;
}

export function TempDial({ roomC, label, sub }: { roomC: number; label: string; sub: React.ReactNode }) {
  const m = point(roomC);
  // DHT11 reports whole degrees; show one decimal only when the sensor gives it
  const shown = Number.isInteger(roomC) ? String(roomC) : roomC.toFixed(1);
  return (
    <div className="relative h-[176px] w-[220px]">
      <svg role="img" aria-label={`${label}: ${shown} °C`} width="220" height="176" viewBox="0 0 220 176" fill="none">
        <path d={arc(MIN, MAX)} className="stroke-surface-2" strokeWidth="14" strokeLinecap="round" />
        <path d={arc(26, 28.5)} stroke="#8ED9B4" strokeWidth="14" strokeLinecap="round" />
        <circle cx={m.x} cy={m.y} r="11" className="fill-surface stroke-brand transition-all duration-700" strokeWidth="5" />
      </svg>
      <div className="absolute inset-x-0 top-[44px] flex flex-col items-center">
        <span className="text-[0.8125rem] font-semibold text-ink-soft">{label}</span>
        <span className="text-[4.75rem] leading-none font-extrabold tracking-[-0.04em]">
          {shown}
          <span className="relative top-2 align-top text-[2.1rem] font-bold">°C</span>
        </span>
        <span className="mt-1 flex items-center gap-1 text-[0.9375rem] text-ink-soft">{sub}</span>
      </div>
    </div>
  );
}
