/** The room on a dial, with a mark where the AC is set. Without a reading the dial stays empty. */
const LOW = 16;
const HIGH = 40;
const SWEEP = 270;
const R = 88;
const angle = (c: number) => -SWEEP / 2 + ((Math.min(HIGH, Math.max(LOW, c)) - LOW) / (HIGH - LOW)) * SWEEP;
const spot = (deg: number, r: number) => {
  const a = ((deg - 90) * Math.PI) / 180;
  return [(100 + r * Math.cos(a)).toFixed(2), (100 + r * Math.sin(a)).toFixed(2)];
};
const arc = (from: number, to: number) => `M${spot(from, R)}A${R} ${R} 0 ${to - from > 180 ? 1 : 0} 1 ${spot(to, R)}`;

export function RoomDial({ roomC, setC, note }: { roomC: number | null; setC: number | null; note: string }) {
  const set = setC === null ? null : angle(setC);
  const name = set === null ? null : spot(set, 105);
  return (
    <div className="relative mx-auto aspect-square w-full max-w-[17rem] sm:max-w-[25rem]">
      <svg viewBox="0 0 200 200" aria-hidden className="absolute inset-0 h-full w-full overflow-visible">
        <path d={arc(-SWEEP / 2, SWEEP / 2)} fill="none" stroke="currentColor" strokeOpacity={0.24} strokeWidth={13} strokeDasharray={roomC === null ? "2 5" : undefined} />
        {roomC !== null && <path d={arc(-SWEEP / 2, angle(roomC))} fill="none" stroke="var(--dial)" strokeWidth={13} />}
        {Array.from({ length: (HIGH - LOW) / 4 + 1 }, (_, i) => LOW + 4 * i).map((c) => {
          const [x, y] = spot(angle(c), 69);
          return (
            <text key={c} x={x} y={y} fill="currentColor" fillOpacity={0.85} fontSize={8.5} textAnchor="middle" dominantBaseline="central">
              {c}
            </text>
          );
        })}
        {set !== null && name && (
          <>
            <path d={`M${spot(set, 78)}L${spot(set, 99)}`} stroke="currentColor" strokeWidth={3.5} />
            <text x={name[0]} y={name[1]} fill="currentColor" fontSize={9.5} fontWeight={600} textAnchor={set < -12 ? "end" : set > 12 ? "start" : "middle"} dominantBaseline={Math.abs(set) > 75 ? "central" : "auto"}>
              AC {setC}°
            </text>
          </>
        )}
      </svg>
      <p className="absolute inset-0 m-0 flex flex-col items-center justify-center text-center leading-none">
        {roomC === null ? (
          <b className="text-5xl font-semibold">Offline</b>
        ) : (
          <b className="text-6xl font-semibold sm:text-8xl">
            {roomC}
            <span className="align-top text-4xl">°C</span>
          </b>
        )}
        <span className="mt-2 max-w-40 text-lg leading-snug">{note}</span>
      </p>
    </div>
  );
}
