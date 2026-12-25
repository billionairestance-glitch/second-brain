import { memo, type CSSProperties } from "react";
import type { MapLayout } from "./layout";

const short = (s: string, n = 34) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
const many = (n: number, what: string) => `${n} ${what}${n === 1 ? "" : "s"}`;

/** The clickable part of the map: one button per note, then one per group (render.ts relies on that order and moves them). */
export const MapPoints = memo(function MapPoints({ m, planetary }: { m: MapLayout; planetary: boolean }) {
  // a note carries the keys of the notes it links to, so selecting one lights its neighbours too
  const near = new Map<string, string>();
  for (const { keys: [a, b] } of m.chords) if (b) { near.set(a, `${near.get(a) ?? ""} n-${b}`); near.set(b, `${near.get(b) ?? ""} n-${a}`); }
  return (
    <div className="gx-pts">
      {m.nodes.map((n) => (
        <div key={n.id} className={`nd cat-${n.group} n-${n.key}${near.get(n.key) ?? ""} k-${n.kind}${n.hot ? " k-hot" : ""}${n.deg >= 5 ? " hub" : ""}`} style={{ "--d": `${n.delay}ms` } as CSSProperties}>
          <button type="button" className="star" data-id={n.id} aria-label={`${n.label}, ${n.size === undefined ? many(n.deg, "connection") : many(n.size, "agent")}`}><i /><em>{short(n.label)}<small>{n.size ?? n.deg}</small></em></button>
        </div>
      ))}
      {m.groups.map((g) => (
        <div key={g.key} className={`nd gp gp-${g.key}`} style={{ "--d": `${g.delay}ms`, "--gc": g.color } as CSSProperties}>
          <button type="button" className="gstar" data-g={g.key} aria-label={`${g.label}: ${g.key === "agents" ? many(g.count, "department") : `${many(g.count, "note")}, ${many(g.links, "link")}`}. Hover to see them, click to zoom in`}>
            <i /><em>{g.label}<small>{planetary ? `${g.key === "agents" ? many(g.count, "department") : `${many(g.count, "note")} · ${many(g.links, "link")}`}` : g.count}</small></em>
          </button>
        </div>
      ))}
    </div>
  );
});
