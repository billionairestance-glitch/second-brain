"use client";
import { motion, useReducedMotion } from "motion/react";
import { useState, type CSSProperties } from "react";
import { useBrain } from "@/lib/brain/BrainProvider";
import { detailNote, fmtDay, fmtWhen, useChunkDensity, useCounts, useEventStream, useMyActions, useSubsystems, type Subsystem } from "@/lib/brain/hooks";
import { Empty, HudPanel, levelColor, StatusDot } from "../hud/HudPanel";
import { ArcGauge } from "../hud/Gauge";
import { CountUp } from "../hud/fx/text";

const STATUS_WORD = { ok: "OK", warn: "WARN", error: "ERR", offline: "NO DATA" } as const;

export function SubsystemsPanel({ index }: { index?: number }) {
  const subs = useSubsystems();
  const [hover, setHover] = useState<string | null>(null);
  return (
    <HudPanel title="SUBSYSTEMS" readout={`${subs.filter((s) => s.status === "ok").length}/${subs.length} NOMINAL`} index={index}>
      {subs.length === 0 && <Empty>LINKING…</Empty>}
      {subs.map((s: Subsystem) => (
        <div key={s.key} className="sub-row" tabIndex={0} onMouseEnter={() => setHover(s.key)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(s.key)} onBlur={() => setHover(null)}
          aria-label={`${s.name} ${STATUS_WORD[s.status]}${s.last ? `, last ${s.last.event} at ${fmtWhen(s.last.created_at)}` : ""}${s.note ? `: ${s.note}` : ""}`}>
          <StatusDot level={s.status} blink={s.status === "error"} />
          <span className="name">{s.name}</span>
          <span className="t">{s.last ? fmtWhen(s.last.created_at) : "—"}</span>
          <span className="st" style={{ color: s.status === "offline" ? "var(--dim)" : levelColor(s.status) }}>{STATUS_WORD[s.status]}</span>
          {hover === s.key && s.last && (
            <div className="tip" style={{ left: 12, top: "100%" }}>
              <div className="hud-panel">
                <div className="micro" style={{ color: levelColor(s.last.level) }}>{s.last.event}</div>
                <div className="mono dim" style={{ fontSize: 11 }}>{new Date(s.last.created_at).toLocaleString("en-GB", { timeZone: "Europe/Belgrade" })}</div>
                {s.note && <div style={{ marginTop: 4 }}>{s.note}</div>}
              </div>
            </div>
          )}
        </div>
      ))}
    </HudPanel>
  );
}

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
      {c && c.topicTags === 0 && <p className="mono" style={{ fontSize: 11, color: "var(--err)", margin: "8px 0 0", letterSpacing: ".12em" }}>0 TOPIC TAGS · AUTO-TAG HAS NOT PRODUCED ANY YET</p>}
    </HudPanel>
  );
}

export function PriorityQueue({ index }: { index?: number }) {
  const { items, others, open, toggle } = useMyActions();
  const { openNote, snap } = useBrain();
  return (
    <HudPanel title="PRIORITY QUEUE" readout={<span aria-live="polite">MY OPEN ACTIONS · <CountUp value={open} duration={0.5} /></span>} index={index}>
      {snap && items.length === 0 && <Empty>QUEUE CLEAR</Empty>}
      {items.map((it) => (
        <div key={it.key} className={`q-item${it.done ? " done" : ""}`}>
          <input type="checkbox" className="chk" checked={it.done} onChange={() => void toggle(it)} aria-label={`Mark "${it.text}" ${it.done ? "not done" : "done"}`} />
          <div>
            <span className="q-text">{it.text}</span>
            <div className="q-meta" style={it.overdue ? { color: "var(--err)" } : undefined}>
              {it.noteId ? (
                <button onClick={() => openNote(it.noteId)} style={{ background: "none", border: 0, padding: 0, color: "inherit", font: "inherit", letterSpacing: "inherit", cursor: "pointer", textAlign: "left" }}>{it.meta}{it.overdue ? " · OVERDUE" : ""}</button>
              ) : (
                <>{it.meta}{it.overdue ? " · OVERDUE" : ""}</>
              )}
            </div>
          </div>
        </div>
      ))}
      {others > 0 && <div className="q-more">+{others} ASSIGNED TO OTHERS</div>}
    </HudPanel>
  );
}

export function EventStream({ index }: { index?: number }) {
  const { events, freshIds, realtime } = useEventStream();
  const [hover, setHover] = useState<string | null>(null);
  return (
    <HudPanel title="EVENT STREAM" readout={<span style={{ display: "inline-flex", gap: 6, alignItems: "center" }}><StatusDot level={realtime === "live" ? "ok" : realtime === "offline" ? "error" : "offline"} blink={realtime === "live"} />{realtime === "live" ? "LIVE" : realtime === "offline" ? "REALTIME OFFLINE" : "CONNECTING"}</span>} index={index}>
      <div className="stream" role="log" aria-live="polite">
        {events.length === 0 && <Empty>NO EVENTS</Empty>}
        {events.map((e) => {
          const note = detailNote(e);
          return (
            <div key={e.id} className={`ev${freshIds.has(e.id) ? " fresh" : ""}`} tabIndex={0} onMouseEnter={() => setHover(e.id)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(e.id)} onBlur={() => setHover(null)}>
              <span className="tm">{fmtWhen(e.created_at)}</span>
              <span style={{ color: levelColor(e.level) }}>{e.event}</span>
              {hover === e.id && (
                <div className="tip" style={{ right: 4, top: "100%" }}>
                  <div className="hud-panel" style={{ "--c": levelColor(e.level) } as CSSProperties}>
                    <div className="micro" style={{ color: levelColor(e.level) }}>{e.level} · {e.origin ?? "system"}</div>
                    {note && <div style={{ marginTop: 4 }}>{note}</div>}
                    <pre className="mono dim" style={{ fontSize: 10, whiteSpace: "pre-wrap", margin: "6px 0 0", maxHeight: 140, overflow: "hidden" }}>{JSON.stringify(e.details, null, 1).slice(0, 400)}</pre>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </HudPanel>
  );
}
