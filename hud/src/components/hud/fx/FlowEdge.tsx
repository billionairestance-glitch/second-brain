"use client";
import { motion, useReducedMotion } from "motion/react";
import { useEffect, useState } from "react";

/**
 * Edge with glowing packets travelling along it (SVG animateMotion), toward the path's end point.
 * active → brighter, packets 2× faster. burst = a changing key (e.g. Realtime event counter): each new value
 * shows 6 white packets for ~1.1s. Reduced motion → static line, no packets.
 */
export function FlowEdge({ d, color, active, dim, packets = 2, dur = 2.4, draw, burst = 0, delay = 0 }: {
  d: string; color: string; active?: boolean; dim?: boolean; packets?: number; dur?: number; draw?: boolean; burst?: number; delay?: number;
}) {
  const reduce = useReducedMotion();
  const [bursting, setBursting] = useState(0);
  useEffect(() => {
    if (!burst) return;
    const on = setTimeout(() => setBursting(burst), 0);
    const off = setTimeout(() => setBursting(0), 1100);
    return () => { clearTimeout(on); clearTimeout(off); };
  }, [burst]);
  const dd = active ? dur / 2 : dur;
  return (
    <g className={`edge-g${dim ? " edge-dim" : ""}`}>
      <motion.path d={d} fill="none" stroke={color} strokeWidth={active ? 1.8 : 1} strokeOpacity={active ? 0.95 : 0.3}
        initial={draw && !reduce ? { pathLength: 0 } : false} animate={{ pathLength: 1 }} transition={{ duration: 0.5, delay }}
        style={{ transition: "stroke-opacity .3s, stroke-width .3s" }} />
      {!reduce &&
        Array.from({ length: packets }).map((_, i) => (
          <circle key={`p${i}-${active ? 1 : 0}`} r={active ? 2.8 : 1.6} fill={color} style={{ filter: `drop-shadow(0 0 4px ${color})` }}>
            <animateMotion dur={`${dd}s`} begin={`${(i * dd) / packets}s`} repeatCount="indefinite" path={d} />
          </circle>
        ))}
      {!reduce && bursting > 0 &&
        Array.from({ length: 6 }).map((_, i) => (
          <circle key={`b${bursting}-${i}`} r={2.6} fill="#fff" style={{ filter: `drop-shadow(0 0 6px ${color})` }}>
            <animateMotion dur="0.9s" begin={`${i * 0.15}s`} repeatCount="indefinite" path={d} />
          </circle>
        ))}
    </g>
  );
}
