"use client";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import type { CSSProperties } from "react";
import type { GNode } from "@/lib/brain/graph";
import { HudPanel } from "../hud/HudPanel";
import { useScramble, useTypewriter } from "../hud/fx/text";

export const GLYPH: Record<GNode["kind"] | "hub" | "linked", string> = {
  call: "☎", person: "◉", client: "◆", offer: "◈", framework: "▦", action: "✓", task: "✓", system: "⚙", hub: "", linked: "◇",
};

function hexPoints(r: number) {
  return Array.from({ length: 6 }, (_, i) => {
    const a = (Math.PI / 3) * i - Math.PI / 2;
    return `${(r + r * Math.cos(a)).toFixed(2)},${(r + r * Math.sin(a)).toFixed(2)}`;
  }).join(" ");
}

export function Hex({ size, color, glyph, hub, dim }: { size: number; color: string; glyph?: string; hub?: boolean; dim?: boolean }) {
  const r = size / 2;
  return (
    <svg width={size} height={size} viewBox={`-2 -2 ${size + 4} ${size + 4}`} style={{ overflow: "visible", display: "block" }} aria-hidden>
      {hub && (
        <circle className="hub-ring" cx={r} cy={r} r={r + 9} fill="none" stroke={color} strokeOpacity=".7" strokeWidth="1.2" strokeDasharray="4 6" />
      )}
      <polygon points={hexPoints(r)} fill={color} fillOpacity={dim ? 0.05 : hub ? 0.16 : 0.12} stroke={color} strokeWidth={hub ? 2 : 1.2} />
      {hub && <polygon points={hexPoints(r * 0.62)} transform={`translate(${r * 0.38} ${r * 0.38})`} fill="none" stroke={color} strokeOpacity=".5" />}
      {glyph && (
        <text x={r} y={r + size * 0.14} textAnchor="middle" fill={color} style={{ font: `${Math.round(size * 0.4)}px var(--f-ui)` }}>{glyph}</text>
      )}
    </svg>
  );
}

/** Targeting reticle: dashed ring rotating in from scale .6 / 90°, plus 4 corner ticks. */
export function Reticle({ size, color }: { size: number; color: string }) {
  const reduce = useReducedMotion();
  const s = size + 22;
  return (
    <motion.svg className="reticle" width={s} height={s} viewBox={`0 0 ${s} ${s}`} style={{ marginLeft: -s / 2, marginTop: -s / 2, overflow: "visible" }}
      initial={reduce ? { opacity: 0 } : { scale: 0.6, rotate: 90, opacity: 0 }} animate={{ scale: 1, rotate: 0, opacity: 1 }} exit={{ opacity: 0 }}
      transition={{ type: "spring", stiffness: 300, damping: 24 }} aria-hidden>
      <circle cx={s / 2} cy={s / 2} r={s / 2 - 3} fill="none" stroke={color} strokeWidth="1" strokeDasharray="5 5" className="hub-ring" />
      {[0, 1, 2, 3].map((i) => {
        const x = i % 2 ? s : 0, y = i > 1 ? s : 0, dx = i % 2 ? -1 : 1, dy = i > 1 ? -1 : 1;
        return <path key={i} d={`M${x} ${y + dy * 8} L${x} ${y} L${x + dx * 8} ${y}`} fill="none" stroke={color} strokeWidth="1.6" />;
      })}
    </motion.svg>
  );
}

/** Holo tooltip: clip-path reveal, scrambled title, typed meta line. */
export function HoloTip({ node, x, y, flip, color }: { node: Pick<GNode, "label" | "kicker" | "fact">; x: number; y: number; flip: boolean; color: string }) {
  const title = useScramble(node.label.length > 60 ? node.label.slice(0, 60) + "…" : node.label);
  const meta = useTypewriter(`${node.kicker} · ${node.fact}`, 120);
  return (
    <div className="tip" style={{ left: flip ? undefined : x, right: flip ? `calc(100% - ${x}px)` : undefined, top: y - 20, "--c": color } as CSSProperties} role="tooltip">
      <HudPanel>
        <div style={{ fontWeight: 700, color: "var(--ice-2)", fontSize: 15 }}>{title}</div>
        <div className="mono" style={{ fontSize: 11, color, letterSpacing: ".12em", marginTop: 4, minHeight: 14 }}>{meta}</div>
      </HudPanel>
    </div>
  );
}

export function Shockwave({ x, y, color, k }: { x: number; y: number; color: string; k: number }) {
  const reduce = useReducedMotion();
  return (
    <AnimatePresence>
      {k > 0 && (
        <motion.div key={k} className="shock" style={{ left: x, top: y, "--c": color } as CSSProperties}
          initial={{ scale: reduce ? 1 : 0, opacity: 0.8 }} animate={{ scale: reduce ? 1 : 6, opacity: 0 }} transition={{ duration: 0.6, ease: "easeOut" }} />
      )}
    </AnimatePresence>
  );
}
