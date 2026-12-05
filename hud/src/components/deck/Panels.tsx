"use client";
import { motion, useReducedMotion } from "motion/react";
import { useBrain } from "@/lib/brain/BrainProvider";
import { fmtDay, useChunkDensity, useCounts } from "@/lib/brain/hooks";
import { Empty, HudPanel } from "../hud/HudPanel";
import { ArcGauge } from "../hud/Gauge";
import { CountUp } from "../hud/fx/text";

export function DensityPanel({ index }: { index?: number }) {
  const rows = useChunkDensity();
  const { openNote } = useBrain();
  const reduce = useReducedMotion();
  const max = Math.max(1, ...rows.map((r) => r.count));
  return (
    <HudPanel title="MEMORY DENSITY" readout={`${rows.reduce((a, r) => a + r.count, 0)} CHUNKS`} index={index}>
      {rows.length === 0 && <Empty>NO NOTES YET</Empty>}
      {rows.map((r, i) => (
        <button key={r.noteId} className="bar-row" onClick={() => openNote(r.noteId)} style={{ width: "100%", background: "none", border: 0, padding: 0, cursor: "pointer", textAlign: "left" }}
          aria-label={`${r.title}: ${r.count} chunks`}>
          <span className="lbl"><span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{r.title}</span><span className="mono dim" style={{ fontSize: 10 }}>{fmtDay(r.date)}</span></span>
          <span className="bar-track">
            <motion.span className="bar-fill" initial={reduce ? false : { scaleX: 0 }} animate={{ scaleX: r.count / max }} transition={{ duration: 0.8, delay: i * 0.05, ease: "easeOut" }} style={{ display: "block" }} />
          </span>
          <span className="v">{r.count}</span>
        </button>
      ))}
    </HudPanel>
  );
}

export function GaugesPanel({ index }: { index?: number }) {
  const c = useCounts();
  const pct = (a: number, b: number) => (b > 0 ? (a / b) * 100 : 0);
  return (
    <HudPanel title="CORE INTEGRITY" readout={c ? <><CountUp value={c.tokens} /> TOKENS</> : "—"} index={index}>
      <div className="gauges">
        <ArcGauge label="EMBEDDED" value={c ? pct(c.embedded, c.chunks) : null} sub={c ? `${c.embedded}/${c.chunks}` : undefined} />
        <ArcGauge label="SUMMARIZED" value={c ? pct(c.summarized, c.notes) : null} sub={c ? `${c.summarized}/${c.notes}` : undefined} />
        <ArcGauge label="TOPIC TAGS" value={c ? pct(c.notesWithTopic, c.notes) : null} sub={c ? `${c.notesWithTopic}/${c.notes}` : undefined} />
      </div>
    </HudPanel>
  );
}
