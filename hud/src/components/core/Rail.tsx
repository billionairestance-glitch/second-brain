"use client";
import { useState, type CSSProperties } from "react";
import { useRouter } from "next/navigation";
import { useBrain } from "@/lib/brain/BrainProvider";
import { LINKED_COLOR, SECTORS, type BrainGraph, type GNode, type Linked, type SectorKey } from "@/lib/brain/graph";
import { runAsk, runSearch, type AskOutcome } from "@/lib/brain/ask";
import { BASE_PATH } from "@/lib/supabase";
import { HudPanel } from "../hud/HudPanel";
import { ArcGauge } from "../hud/Gauge";
import { useScramble, useTypewriter } from "../hud/fx/text";
import { Response } from "../deck/Center";

export type Selection = { type: "core" } | { type: "sector"; key: SectorKey } | { type: "node"; node: GNode } | { type: "linked"; linked: Linked };

function questionFor(sel: Selection, g: BrainGraph): { q: string; scope: { client_id?: string } } | null {
  if (sel.type === "core") return { q: "What are the most important open threads in my Second Brain right now?", scope: {} };
  if (sel.type === "sector") {
    const s = g.sectors.find((x) => x.key === sel.key)!;
    if (s.key === "system") return null;
    return { q: `Summarize what my notes say about these ${s.label.toLowerCase()}: ${s.items.slice(0, 6).map((i) => i.label).join("; ")}.`, scope: {} };
  }
  if (sel.type === "linked") return sel.linked.kind === "origin" ? null : { q: `What do my notes say about ${sel.linked.label}?`, scope: sel.linked.kind === "client" ? { client_id: sel.linked.id.slice(7) } : {} };
  const n = sel.node;
  switch (n.kind) {
    case "client": return { q: `Give me a status briefing on ${n.label}: recent calls, decisions and open actions.`, scope: { client_id: n.clientId! } };
    case "call": return { q: `Summarize the call "${n.label}" and list its decisions and action items.`, scope: {} };
    case "person": return { q: `What did ${n.label} say and ask for in our calls?`, scope: {} };
    case "offer": case "framework": return { q: `When should I use ${n.label}, and which clients is it a fit for?`, scope: {} };
    case "action": case "task": return { q: `What is the context for this action: "${n.label}"?`, scope: {} };
    default: return null;
  }
}

function Analysis({ g, sel }: { g: BrainGraph; sel: Selection }) {
  const { openNote, setBusy, setCited, busy } = useBrain();
  const router = useRouter();
  const [out, setOut] = useState<AskOutcome | null>(null);
  let value = 0, display = "", title = "", kicker = "", summary = "", color = "#3FD8FF";
  if (sel.type === "core") {
    value = g.embeddedPct; display = `${Math.round(g.embeddedPct)}%`; title = "HOLO CORE"; kicker = `CORE · ${g.chunks} CHUNKS · EMBEDDED`;
    summary = `${g.chunks} memory chunks, ${Math.round(g.embeddedPct)}% embedded. ${g.totalItems} mapped nodes across ${g.sectors.length} sectors and ${g.edges.length} links.`;
  } else if (sel.type === "sector") {
    const s = g.sectors.find((x) => x.key === sel.key)!;
    value = g.totalItems ? (s.items.length / g.totalItems) * 100 : 0; display = String(s.items.length); title = s.label; color = s.color;
    kicker = `SECTOR · ${s.items.length} NODES · ${s.linked.length} LINKED SOURCES`;
    summary = s.items.length ? `Top nodes: ${s.items.slice(0, 4).map((i) => i.label).join(" · ")}` : "No nodes in this sector yet.";
  } else if (sel.type === "linked") {
    value = 100; display = String(sel.linked.feeds.length); title = sel.linked.label; color = LINKED_COLOR;
    kicker = `LINKED SOURCE · ${sel.linked.kind.toUpperCase()}`; summary = `Feeds ${sel.linked.feeds.length} node${sel.linked.feeds.length === 1 ? "" : "s"} in this sector.`;
  } else {
    const n = sel.node;
    const s = g.sectors.find((x) => x.key === n.sector)!;
    const max = Math.max(1, ...s.items.map((i) => i.weight));
    value = (n.weight / max) * 100; display = String(n.weight); title = n.label; kicker = `${s.label} · ${n.kicker}`; summary = n.summary; color = n.color ?? s.color;
  }
  const t = useScramble(title.length > 48 ? title.slice(0, 48) + "…" : title);
  const typed = useTypewriter(summary, 140);
  const q = questionFor(sel, g);
  const noteId = sel.type === "node" ? sel.node.noteId : null;
  const openTarget =
    sel.type === "node" && sel.node.kind === "client" ? () => window.open(`${BASE_PATH}/classic/#clients`, "_self")
      : sel.type === "node" && sel.node.kind === "system" ? () => router.push("/logs/")
        : noteId ? () => openNote(noteId) : null;

  async function analyze() {
    if (!q || busy) return;
    setBusy(true);
    setOut(null);
    try {
      const r = await runAsk(q.q, q.scope);
      setOut(r);
      setCited(r.kind === "answer" ? r.citations.map((c) => c.note_id) : r.kind === "offline" ? r.sources.map((c) => c.note_id) : []);
    } finally { setBusy(false); }
  }
  async function search() {
    if (!out) return;
    setBusy(true);
    try { setOut(await runSearch(out.question, 10, q?.scope ?? {})); } finally { setBusy(false); }
  }

  return (
    <HudPanel title="NODE ANALYSIS" readout={sel.type.toUpperCase()}>
      <div style={{ display: "grid", gridTemplateColumns: "96px 1fr", gap: 12, alignItems: "center" }}>
        <ArcGauge value={value} display={display} label="" color={color} />
        <div style={{ minWidth: 0 }}>
          <div style={{ fontFamily: "var(--f-display)", fontSize: 13, letterSpacing: ".1em", color: "var(--ice-2)", textShadow: `0 0 10px ${color}`, wordBreak: "break-word" }}>{t}</div>
          <div className="micro" style={{ color, marginTop: 4 }}>{kicker}</div>
        </div>
      </div>
      <p style={{ fontSize: 15, minHeight: 40 }} aria-label={summary}>{typed}</p>
      <div style={{ display: "flex", gap: 8 }}>
        <button className="hud-btn on" onClick={() => void analyze()} disabled={!q || busy} title={q ? q.q : "Nothing to ask about this node"}>{busy ? "ANALYZING…" : "ANALYZE"}</button>
        <button className="hud-btn" onClick={() => openTarget?.()} disabled={!openTarget}>OPEN</button>
      </div>
      {out && <div style={{ marginTop: 12 }}><Response out={out} onSearch={() => void search()} /></div>}
    </HudPanel>
  );
}

export function Rail({ g, view, idx, sel, setSel, enterFocus }: { g: BrainGraph; view: "radial" | "focus"; idx: number; sel: Selection; setSel: (s: Selection) => void; enterFocus: (i: number) => void }) {
  const selKey = sel.type === "core" ? "core" : sel.type === "sector" ? `s:${sel.key}` : sel.type === "node" ? sel.node.id : sel.linked.id;
  const s = g.sectors[idx];
  return (
    <aside className="rail" aria-label="Map details">
      <Analysis key={selKey} g={g} sel={sel} />
      <HudPanel title="LEGEND">
        <div className="legend">
          {SECTORS.map((x) => <span key={x.key} style={{ "--c": x.color } as CSSProperties}><i />{x.label}</span>)}
          <span style={{ "--c": LINKED_COLOR } as CSSProperties}><i />LINKED SOURCE</span>
        </div>
      </HudPanel>
      <HudPanel title="DIRECTORY" readout={view === "radial" ? "SECTORS" : s.label}>
        <div className="dir">
          {view === "radial"
            ? g.sectors.map((x, i) => (
              <button key={x.key} style={{ "--c": x.color } as CSSProperties} onClick={() => enterFocus(i)} aria-current={selKey === `s:${x.key}`}>
                <span style={{ color: x.color }}>{x.label}</span><span className="mono dim">{x.items.length}</span>
              </button>
            ))
            : s.items.map((n) => (
              <button key={n.id} style={{ "--c": s.color } as CSSProperties} onClick={() => setSel({ type: "node", node: n })} aria-current={selKey === n.id}>
                <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{n.label}</span><span className="mono dim">{n.weight}</span>
              </button>
            ))}
          {view === "focus" && s.items.length === 0 && <p className="empty">EMPTY SECTOR</p>}
        </div>
      </HudPanel>
    </aside>
  );
}
