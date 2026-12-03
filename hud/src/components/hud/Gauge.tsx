"use client";
import { animate, useReducedMotion } from "motion/react";
import { useEffect, useState } from "react";

export function thresholdColor(pct: number) {
  return pct >= 90 ? "var(--cyan)" : pct >= 40 ? "var(--warn)" : "var(--err)";
}

/** 270° arc gauge. value 0..100 (null = offline). Sweeps from 0 on mount/change. */
export function ArcGauge({ value, label, sub, color, size = 96, display }: { value: number | null; label: string; sub?: string; color?: string; size?: number; display?: string }) {
  const reduce = useReducedMotion();
  const [shown, setShown] = useState(0);
  const target = value ?? 0;
  useEffect(() => {
    if (reduce) {
      const id = requestAnimationFrame(() => setShown(target));
      return () => cancelAnimationFrame(id);
    }
    const c = animate(0, target, { duration: 0.9, ease: "easeOut", onUpdate: setShown });
    return () => c.stop();
  }, [target, reduce]);
  const r = 38;
  const circ = 2 * Math.PI * r;
  const arc = circ * 0.75;
  const col = value === null ? "var(--dim)" : (color ?? thresholdColor(target));
  return (
    <div className="gauge" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={value ?? undefined} aria-label={`${label} ${value === null ? "offline" : Math.round(target) + "%"}`}>
      <svg viewBox="0 0 100 100" width={size} height={size}>
        <g transform="rotate(135 50 50)">
          <circle cx="50" cy="50" r={r} fill="none" stroke="rgba(63,216,255,.12)" strokeWidth="6" strokeDasharray={`${arc} ${circ}`} />
          <circle cx="50" cy="50" r={r} fill="none" stroke={col} strokeWidth="6" strokeLinecap="butt"
            strokeDasharray={`${(arc * shown) / 100} ${circ}`} style={{ filter: `drop-shadow(0 0 4px ${col})` }} />
          {Array.from({ length: 28 }).map((_, i) => {
            const a = (i / 27) * 1.5 * Math.PI;
            return <line key={i} x1={50 + 45 * Math.cos(a)} y1={50 + 45 * Math.sin(a)} x2={50 + 47.5 * Math.cos(a)} y2={50 + 47.5 * Math.sin(a)} stroke="rgba(63,216,255,.35)" strokeWidth="0.8" />;
          })}
        </g>
        <text x="50" y="52" textAnchor="middle" fill="#E6FBFF" style={{ font: "700 17px var(--f-display)" }}>
          {value === null ? "—" : display ?? `${Math.round(shown)}%`}
        </text>
        {sub && <text x="50" y="66" textAnchor="middle" fill="#5FA9C0" style={{ font: "9px var(--f-mono)", letterSpacing: ".12em" }}>{sub}</text>}
      </svg>
      <div className="lbl">{label}</div>
    </div>
  );
}
