"use client";
import { useMemo, useState } from "react";
import { useBrain } from "@/lib/brain/BrainProvider";
import { addDays, fmtDay, useTimeline } from "@/lib/brain/hooks";
import { Empty, HudPanel } from "../hud/HudPanel";
import { useSize } from "../hud/useSize";

export const SOURCE_COLORS: Record<string, string> = {
  call: "#3FD8FF", meeting_note: "#9C8CFF", framework: "#FFC857", offer: "#FFC857", note: "#2EF2C8", other: "#5FA8FF",
};
export const sourceColor = (t: string | null | undefined) => SOURCE_COLORS[t ?? "other"] ?? SOURCE_COLORS.other;

export function CaptureTimeline({ index }: { index?: number }) {
  const { start, end, notes } = useTimeline(30);
  const { openNote, snap } = useBrain();
  const [ref, { w }] = useSize<HTMLDivElement>();
  const [hover, setHover] = useState<string | null>(null);
  const pad = 30, axisY = 95;
  const days = 30;
  const x = (day: string) => {
    const i = Math.round((Date.parse(day + "T12:00:00Z") - Date.parse(start + "T12:00:00Z")) / 864e5);
    return pad + (i / (days - 1)) * Math.max(1, w - 2 * pad);
  };
  const marks = useMemo(() => {
    const perDay: Record<string, number> = {};
    return [...notes].sort((a, b) => a.note_date.localeCompare(b.note_date)).map((n, i) => {
      const k = (perDay[n.note_date] = (perDay[n.note_date] ?? -1) + 1);
      return { n, stack: k, above: i % 2 === 0 };
    });
  }, [notes]);
  const types = [...new Set(notes.map((n) => n.source_type ?? "other"))];
  const ticks = Array.from({ length: days }, (_, i) => addDays(start, i));

  return (
    <HudPanel title="CAPTURE TIMELINE · LAST 30 DAYS" readout={`${notes.length} CAPTURES · ${fmtDay(start)} → ${fmtDay(end)}`} index={index}>
      <div style={{ display: "flex", gap: 14, flexWrap: "wrap", marginBottom: 4 }}>
        {types.map((t) => (
          <span key={t} className="micro" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <i style={{ width: 8, height: 8, transform: "rotate(45deg)", background: sourceColor(t), boxShadow: `0 0 6px ${sourceColor(t)}`, display: "inline-block" }} />{t.replace("_", " ")}
          </span>
        ))}
      </div>
      {snap && notes.length === 0 && <Empty>NO CAPTURES IN THE LAST 30 DAYS</Empty>}
      <div className="timeline" ref={ref}>
        {w > 0 && (
          <>
            <svg aria-hidden>
              <defs>
                <linearGradient id="axis" x1="0" x2="1">
                  <stop offset="0" stopColor="#3FD8FF" stopOpacity="0" />
                  <stop offset=".15" stopColor="#3FD8FF" stopOpacity=".8" />
                  <stop offset=".85" stopColor="#3FD8FF" stopOpacity=".8" />
                  <stop offset="1" stopColor="#3FD8FF" stopOpacity="0" />
                </linearGradient>
              </defs>
              <line x1={0} x2={w} y1={axisY} y2={axisY} stroke="url(#axis)" strokeWidth="2" style={{ filter: "drop-shadow(0 0 6px #3FD8FF)" }} />
              {ticks.map((d, i) => (
                <g key={d}>
                  <line x1={x(d)} x2={x(d)} y1={axisY - (i % 7 === 0 ? 7 : 3)} y2={axisY + (i % 7 === 0 ? 7 : 3)} stroke="#3FD8FF" strokeOpacity={i % 7 === 0 ? 0.8 : 0.35} />
                  {(i % 7 === 0 || i === days - 1) && <text x={x(d)} y={axisY + 76} textAnchor="middle" fill="#4E8FA6" style={{ font: "10px var(--f-mono)", letterSpacing: ".14em" }}>{i === days - 1 ? "TODAY" : fmtDay(d)}</text>}
                </g>
              ))}
              {marks.map(({ n, stack, above }) => (
                <line key={n.id} x1={x(n.note_date)} x2={x(n.note_date)} y1={axisY} y2={axisY + (above ? -1 : 1) * (22 + stack * 16)} stroke={sourceColor(n.source_type)} strokeOpacity=".35" />
              ))}
            </svg>
            {marks.map(({ n, stack, above }) => {
              const cx = x(n.note_date);
              const cy = axisY + (above ? -1 : 1) * (22 + stack * 16);
              const col = sourceColor(n.source_type);
              return (
                <div key={n.id}>
                  <button className="tl-mark" style={{ left: cx, top: cy, background: col, boxShadow: `0 0 10px ${col}` }}
                    onClick={() => openNote(n.id)} onMouseEnter={() => setHover(n.id)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(n.id)} onBlur={() => setHover(null)}
                    aria-label={`${n.title}, ${n.source_type ?? "note"}, ${fmtDay(n.note_date)}`} />
                  {stack === 0 && <span className="tl-label" style={{ left: cx, top: above ? cy - 28 : cy + 12 }}>{n.title}</span>}
                  {hover === n.id && (
                    <div className="tip" style={{ left: Math.min(Math.max(cx - 120, 0), w - 300), top: above ? cy + 14 : cy - 130 }}>
                      <div className="hud-panel">
                        <div className="micro" style={{ color: col }}>{n.source_type ?? "note"} · {fmtDay(n.note_date)}</div>
                        <div style={{ fontWeight: 700, color: "var(--ice-2)" }}>{n.title}</div>
                        <div className="muted" style={{ fontSize: 13 }}>{n.summary ?? "No summary yet."}</div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </>
        )}
      </div>
    </HudPanel>
  );
}
