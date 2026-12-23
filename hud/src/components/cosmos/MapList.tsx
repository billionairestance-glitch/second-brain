"use client";
import { useBrain } from "@/lib/brain/BrainProvider";
import { useBrainGraph } from "@/lib/brain/graph";
import { CoreOrb } from "./CoreOrb";

/** Phones (< 760px): the same groups and notes as a list instead of the 3D map. */
export function MapList() {
  const { openNote } = useBrain();
  const g = useBrainGraph();
  if (!g) return null;
  return (
    <div className="mobile-map">
      <CoreOrb size={180} label={`${g.chunks} memory chunks, ${Math.round(g.embeddedPct)}% embedded`} />
      {g.sectors.map((s) => (
        <details key={s.key} className="hud-panel" style={{ width: "100%" }}>
          <summary className="micro" style={{ color: s.color, cursor: "pointer", minHeight: 38, display: "flex", alignItems: "center" }}>{s.label} · {s.items.length} note{s.items.length === 1 ? "" : "s"}</summary>
          {s.items.map((n) => (
            <button key={n.id} className="src-card" style={{ width: "100%", marginTop: 8 }} onClick={() => n.noteId && openNote(n.noteId)} disabled={!n.noteId}>
              <div className="micro" style={{ color: s.color }}>{n.kicker}</div>
              <div className="t">{n.label}</div>
              <div className="x">{n.fact}</div>
            </button>
          ))}
        </details>
      ))}
    </div>
  );
}
