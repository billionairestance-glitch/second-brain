import { useId, type CSSProperties } from "react";

const RINGS = [
  { r: 47, dash: ".5 1.6", d: 11, rev: false, w: 2.2, o: 0.9 },
  { r: 43, dash: "22 3 4 3", d: 22, rev: true, w: 1, o: 0.7 },
  { r: 39, dash: "3 9", d: 40, rev: false, w: 1.6, o: 0.55 },
  { r: 35, dash: "8 2 1 2", d: 60, rev: true, w: 0.8, o: 0.6 },
];

/**
 * 4 counter-rotating dashed rings (11s, 22s rev, 40s, 60s rev) + 72 ticks. CSS rotation with transform-box: fill-box.
 * Boot: a sweeping mask "draws the rings on". Reduced motion → static (hud.css).
 */
export function ReactorRings({ ticks = true, color = "#3FD8FF" }: { ticks?: boolean; color?: string }) {
  const id = useId().replace(/:/g, "");
  return (
    <svg viewBox="0 0 100 100" aria-hidden style={{ overflow: "visible", filter: `drop-shadow(0 0 3px ${color})` }}>
      <defs>
        <radialGradient id={`g${id}`}>
          <stop offset="0" stopColor={color} stopOpacity=".18" />
          <stop offset="1" stopColor={color} stopOpacity="0" />
        </radialGradient>
        <mask id={`m${id}`}>
          <circle className="ring-reveal" cx="50" cy="50" r="25.2" fill="none" stroke="#fff" strokeWidth="56" strokeDasharray="158.4 158.4" transform="rotate(-90 50 50)" />
        </mask>
      </defs>
      <circle cx="50" cy="50" r="31" fill={`url(#g${id})`} />
      <g mask={`url(#m${id})`}>
        {ticks &&
          Array.from({ length: 72 }).map((_, i) => {
            const a = (i / 72) * Math.PI * 2;
            const long = i % 6 === 0;
            return (
              <line key={i} x1={50 + 49.2 * Math.cos(a)} y1={50 + 49.2 * Math.sin(a)} x2={50 + (long ? 51.6 : 50.6) * Math.cos(a)} y2={50 + (long ? 51.6 : 50.6) * Math.sin(a)}
                stroke={color} strokeOpacity={long ? 0.8 : 0.4} strokeWidth={long ? 0.5 : 0.3} />
            );
          })}
        {RINGS.map((g, i) => (
          <circle key={i} className={`ring${g.rev ? " rev" : ""}`} cx="50" cy="50" r={g.r} fill="none" stroke={color} strokeOpacity={g.o} strokeWidth={g.w}
            strokeDasharray={g.dash} style={{ "--d": `${g.d}s` } as CSSProperties} />
        ))}
      </g>
    </svg>
  );
}
