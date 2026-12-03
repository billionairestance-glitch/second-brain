"use client";
import { motion, useReducedMotion } from "motion/react";

/** Edge with glowing packets travelling along it (SVG animateMotion). Reduced motion → static line, no packets. */
export function FlowEdge({ d, color, active, dim, packets = 2, dur = 2.4, draw, burst = 0 }: {
  d: string; color: string; active?: boolean; dim?: boolean; packets?: number; dur?: number; draw?: boolean; burst?: number;
}) {
  const reduce = useReducedMotion();
  const n = packets + burst;
  return (
    <g className={`edge-g${dim ? " edge-dim" : ""}`}>
      <motion.path d={d} fill="none" stroke={color} strokeWidth={active ? 1.8 : 1} strokeOpacity={active ? 0.95 : 0.3}
        initial={draw && !reduce ? { pathLength: 0 } : false} animate={{ pathLength: 1 }} transition={{ duration: 0.5 }}
        style={{ transition: "stroke-opacity .3s, stroke-width .3s" }} />
      {!reduce &&
        Array.from({ length: n }).map((_, i) => {
          const dd = active ? dur / 2 : dur;
          const isBurst = i >= packets;
          return (
            <circle key={`${i}-${isBurst ? burst : 0}`} r={active || isBurst ? 2.8 : 1.6} fill={isBurst ? "#fff" : color} style={{ filter: `drop-shadow(0 0 4px ${color})` }}>
              <animateMotion dur={`${isBurst ? 0.9 : dd}s`} begin={isBurst ? `${(i - packets) * 0.12}s` : `${(i * dd) / packets}s`}
                repeatCount={isBurst ? "1" : "indefinite"} fill={isBurst ? "freeze" : "remove"} path={d} />
              {isBurst && <animate attributeName="opacity" values="1;1;0" dur="0.9s" begin={`${(i - packets) * 0.12}s`} fill="freeze" />}
            </circle>
          );
        })}
    </g>
  );
}
