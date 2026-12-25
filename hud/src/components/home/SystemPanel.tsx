"use client";
import Link from "next/link";
import { useMemo } from "react";
import { useBrain } from "@/lib/brain/BrainProvider";
import type { BrainGraph, GNode } from "@/lib/brain/graph";
import { detailNote, fmtTime } from "@/lib/brain/hooks";
import { plain } from "@/lib/app/fmt";
import { useAttentionCount, useSystemStatus } from "../hud/Header";
import { useServerMeters, useTabMeters } from "./useMeters";

const KIND: Record<GNode["kind"], string> = { call: "Call", person: "Person", client: "Client", offer: "Offer", framework: "Framework", task: "Task", action: "Action item", department: "Department" };
const WHY: Record<string, string> = { "note-client": "client", "call-person": "on the call", "offer-framework": "offer", "framework-client": "used with", "action-call": "came from", "shared-topic": "shared words" };
const star = (n: GNode) => (n.kind === "framework" ? "offer" : n.kind === "task" || n.kind === "action" ? (n.overdue ? "late" : "task") : n.kind);

/** Top right of the Deck: live system health, or the note selected on the map with its links. */
export function SystemPanel({ graph, sel, onSel }: { graph: BrainGraph | null; sel: string | null; onSel: (id: string | null) => void }) {
  return (
    <aside className="map-p" aria-label={sel ? "Selected note" : "System health"}>
      <Selected g={graph} sel={sel} onSel={onSel} />
      {!sel && <Health />}
      <div className="legend2"><span><i className="lg" />Direct link</span><span><i className="lg o" />Offer link</span><span><i className="lg w" />Shared words</span></div>
      <div className="legend2"><span><i className="k-call" />Call</span><span><i className="k-person" />Person</span><span><i className="k-offer" />Offer</span><span><i className="k-task" />Task</span><span><i className="k-late" />Overdue</span></div>
    </aside>
  );
}

function Selected({ g, sel, onSel }: { g: BrainGraph | null; sel: string | null; onSel: (id: string | null) => void }) {
  const { openNote } = useBrain();
  const hit = useMemo(() => {
    if (!g || !sel) return null;
    const all = new Map(g.sectors.flatMap((s) => s.items).map((n) => [n.id, n]));
    const n = all.get(sel);
    if (!n) return null;
    const links = new Map<string, { n: GNode; why: string }>();
    for (const e of g.edges) {
      const other = all.get(e.a === sel ? e.b : e.b === sel ? e.a : "");
      // when a pair has both, the direct link is named, not the shared words
      if (other && (!links.has(other.id) || e.kind !== "shared-topic")) links.set(other.id, { n: other, why: WHY[e.kind] ?? "linked" });
    }
    return { n, links: [...links.values()] };
  }, [g, sel]);
  if (!hit) return null;
  const { n, links } = hit;
  const href = n.kind === "client" ? `/clients/?id=${n.clientId}` : n.kind === "offer" || n.kind === "framework" ? "/library/" : n.kind === "department" ? `/agents/?dept=${n.id.slice(11)}` : "/tasks/";
  return (
    <div aria-live="polite">
      <span className="mp-k">{n.overdue ? "Overdue " : ""}{n.overdue ? KIND[n.kind].toLowerCase() : KIND[n.kind]} · {n.kind === "department" ? n.fact : `${links.length} connection${links.length === 1 ? "" : "s"}`}</span>
      <h3 className="mp-t">{n.label}</h3>
      <p className="mp-s">{plain(n.summary)}</p>
      {links.length > 0 && (
        <div className="ml">
          {links.map((l) => <button key={l.n.id} type="button" className={`lk k-${star(l.n)}`} onClick={() => onSel(l.n.id)}><i /><span>{l.n.label}</span><small>{l.why}</small></button>)}
        </div>
      )}
      <div className="inline">
        {n.noteId ? <button type="button" className="btn-s" onClick={() => openNote(n.noteId!)}>{n.kind === "person" ? "Open last call" : n.kind === "task" || n.kind === "action" ? "Open source note" : "Open"}</button> : <Link className="btn-s inline" href={href}>Open</Link>}
        <button type="button" className="btn-s" onClick={() => onSel(null)}>Close</button>
      </div>
    </div>
  );
}

function Health() {
  const { snap, error, events, realtime } = useBrain();
  const { fps, mb, mbMax } = useTabMeters();
  const { cpu, memory } = useServerMeters();
  const ai = useSystemStatus();
  const attention = useAttentionCount();
  const pct = (v: number | null) => (v === null ? null : `${v < 10 ? v.toFixed(1) : Math.round(v)}%`);
  const meters: [string, string | null, number, string][] = [
    ["RAM", mb ? `${mb} MB` : null, mb && mbMax ? Math.min((mb / mbMax) * 4, 1) * 100 : 0, "#8b7cff"],
    ["GPU", fps ? `${fps} fps` : null, Math.min(fps / 60, 1) * 100, "#ff5fa2"],
    ["CPU", pct(cpu), cpu ?? 0, "#6ed7ff"],
    ["Memory", pct(memory), memory ?? 0, "#6ed7ff"],
  ];
  const checks: [string, string][] = [
    error ? ["Database offline", " e"] : snap ? ["Database online", ""] : ["Connecting…", " w"],
    [`${snap?.embeddedChunks ?? "—"} chunks indexed`, snap && snap.embeddedChunks < snap.chunks.length ? " w" : ""],
    [ai.short, ai.level === "ok" ? "" : " w"],
    [`${attention ?? "—"} note${attention === 1 ? "" : "s"} to review`, attention ? " w" : ""],
  ];
  const live = realtime === "live";
  return (
    <>
      <div className="sy-h"><span className={`sy-live${live ? "" : " off"}`}><i />{live ? "Live" : realtime}</span><span>System health</span></div>
      <div className="sy-m">
        {meters.map(([t, v, p, c]) => <div key={t} className="sy-r"><span>{t}</span><span className="sy-bar"><i style={{ width: `${p}%`, background: c }} /></span><b className={v ? "" : "off"}>{v ?? "—"}</b></div>)}
      </div>
      <svg className="sy-pulse" viewBox="0 0 200 24" preserveAspectRatio="none" aria-hidden>
        {["bg", ""].map((c) => <path key={c} className={c} d="M0 12h60l6-8 6 16 6-12 4 4h48l6-9 6 18 6-9h52" />)}
      </svg>
      <div className="sy-c">{checks.map(([t, d], i) => <span key={i} className="sy-ck" title={i === 2 ? ai.tip || undefined : undefined}><span className={`sy-d${d}`} />{t}</span>)}</div>
      <div className="sy-log">
        {events.slice(0, 3).map((l) => {
          const note = detailNote(l), text = l.event.replace(/_/g, " ") + (note ? ` · ${note}` : "");
          return <p key={l.id} className={`sy-l${l.level === "error" ? " e" : l.level === "warn" ? " w" : ""}`} title={text}><span className="mono">{fmtTime(l.created_at)}</span>{text}</p>;
        })}
      </div>
    </>
  );
}
