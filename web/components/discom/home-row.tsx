const MOST = 24;

/** The homes on a feeder as houses. Answers are counts: yes first, then no, then the rest, so a place in the row never says which home it is. */
export function HomeRow({ homes, online, answers }: { homes: number; online: number; answers: { yes: number; no: number } | null }) {
  if (homes < 1 || homes > MOST) return null;
  const size = homes <= 2 ? "h-40 md:h-52" : homes <= 8 ? "h-24 md:h-32" : "h-16";
  return (
    <div aria-hidden className="flex flex-wrap items-end justify-center gap-x-5 gap-y-3 md:justify-end">
      {Array.from({ length: homes }, (_, i) => {
        const yes = !!answers && i < answers.yes;
        const no = !!answers && !yes && i < answers.yes + answers.no;
        const lit = answers ? yes : i < online;
        return (
          <svg key={i} viewBox="0 0 100 100" className={size}>
            <path d="M10 102V44L50 10L90 44V102Z" fill={no ? "none" : "var(--house)"} stroke="var(--house)" strokeWidth={3} strokeLinejoin="round" />
            <path d="M68 26V12H78V34" fill={no ? "none" : "var(--house)"} stroke="var(--house)" strokeWidth={3} />
            {yes ? (
              <path d="M32 62L45 75L70 47" fill="none" stroke="#ffd58a" strokeWidth={8} strokeLinecap="round" strokeLinejoin="round" />
            ) : (
              [28, 56].map((x) => <rect key={x} x={x} y={52} width={16} height={18} fill={lit ? "#ffd58a" : "var(--unlit)"} />)
            )}
          </svg>
        );
      })}
    </div>
  );
}
