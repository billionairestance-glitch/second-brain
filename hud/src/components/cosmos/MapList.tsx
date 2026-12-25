"use client";
import { useRouter } from "next/navigation";
import { useBrain } from "@/lib/brain/BrainProvider";
import type { BrainGraph } from "@/lib/brain/graph";
import { CoreOrb } from "./CoreOrb";

/** Phones (< 760px): the same groups and notes as a list instead of the 3D map. */
export function MapList({ g }: { g: BrainGraph | null }) {
  const { openNote } = useBrain(), router = useRouter();
  if (!g) return null;
  return (
    <div className="mobile-map">
      <CoreOrb size={180} label={`${g.chunks} memory chunks, ${Math.round(g.embeddedPct)}% embedded`} />
      {g.sectors.map((s) => (
        <details key={s.key} className="hud-panel" style={{ width: "100%" }}>
          <summary className="micro" style={{ color: s.color, cursor: "pointer", minHeight: 38, display: "flex", alignItems: "center" }}>{s.label} · {s.items.length} {s.key === "agents" ? "department" : "note"}{s.items.length === 1 ? "" : "s"}</summary>
          {s.items.map((n) => (
            <button key={n.id} className="src-card" style={{ width: "100%", marginTop: 8 }} onClick={() => (n.noteId ? openNote(n.noteId) : router.push(`/agents/?dept=${n.id.slice(11)}`))} disabled={!n.noteId && n.kind !== "department"}>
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
