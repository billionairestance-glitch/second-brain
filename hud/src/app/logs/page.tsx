"use client";
import { useMemo, useState, type CSSProperties } from "react";
import { Loading, PageHead, Seg } from "@/components/ui/ui";
import { useBrain } from "@/lib/brain/BrainProvider";
import { countsOf, detailNote, fmtWhen, useSubsystems, type Subsystem } from "@/lib/brain/hooks";

type Lv = "all" | "info" | "warn" | "error";
const PIPE: [string, string][] = [["ingest", "Save"], ["embed", "Embed"], ["autotag", "Auto-tag"], ["weekly", "Weekly review"], ["ask", "Ask"]];

function stepNote(s: Subsystem | undefined) {
  if (!s?.last) return "Not run yet";
  const at = fmtWhen(s.last.created_at);
  if (s.status === "ok") return `Working · ${at}`;
  return `${s.noCredits ? "Paused: free AI quota used up" : s.note ?? s.last.event.replace(/_/g, " ")} · ${at}`;
}

/** System log: pipeline health, memory, schedule and the last 300 ingest_log rows (owner-scoped). Live rows arrive via Realtime. */
export default function LogsPage() {
  const { snap, freshIds } = useBrain();
  const subs = useSubsystems();
  const [level, setLevel] = useState<Lv>("all");
  const all = useMemo(() => snap?.logs ?? [], [snap]);
  const n = (l: Lv) => all.filter((r) => l === "all" || r.level === l).length;
  const rows = all.filter((r) => level === "all" || r.level === level);
  const c = useMemo(() => (snap ? countsOf(snap) : null), [snap]);
  const pct = c?.chunks ? Math.round((c.embedded / c.chunks) * 100) : 0;
  const last = subs.filter((s) => s.last && (s.key === "nightly" || s.key === "weekly")).map((s) => s.last!.created_at).sort().pop();
  return (
    <main className="page pg">
      <PageHead title="System log" sub="How the pipeline is doing. Nothing is lost while the AI is paused: notes are saved, embedded and searchable." />
      {!snap && <Loading />}
      {snap && c && (
        <div className="sys">
          <div className="card wide rise" style={{ "--i": 1 } as CSSProperties}>
            <div className="card-h"><span className="lbl">Pipeline</span><span className="muted">Every note goes through these steps</span></div>
            <div className="pipe">
              {PIPE.map(([key, name], i) => {
                const s = subs.find((x) => x.key === key);
                return <div key={key} className={`pstep ${s?.status ?? "offline"}`} style={{ "--i": i } as CSSProperties}><span className="pdot" /><b>{name}</b><small>{stepNote(s)}</small></div>;
              })}
            </div>
          </div>
          <div className="card rise" style={{ "--i": 2 } as CSSProperties}>
            <div className="card-h"><span className="lbl">Memory</span><span className="muted">{c.notes} notes</span></div>
            <div className="big"><b>{c.chunks.toLocaleString("en-US")}</b><small>chunks · {pct}% embedded</small></div>
            <div className="prog"><i style={{ width: `${pct}%` }} /></div>
          </div>
          <div className="card rise" style={{ "--i": 3 } as CSSProperties}>
            <div className="card-h"><span className="lbl">Schedule</span><span className="muted">Belgrade time</span></div>
            <p className="kvl"><span>Nightly run</span><b>02:00</b></p>
            <p className="kvl"><span>Weekly review</span><b>Mon 08:00</b></p>
            <p className="kvl"><span>Last run</span><b>{last ? fmtWhen(last) : "Not in the latest log"}</b></p>
          </div>
          <div className="card wide rise" style={{ "--i": 4 } as CSSProperties}>
            <div className="card-h"><span className="lbl">Log · latest {all.length}</span>
              <Seg<Lv> sm label="Level filter" value={level} onChange={setLevel} options={[["all", `All ${n("all")}`], ["info", `Info ${n("info")}`], ["warn", `Warn ${n("warn")}`], ["error", `Error ${n("error")}`]]} /></div>
            <div role="log">
              {rows.length === 0 && <p className="empty">No rows</p>}
              {rows.map((r) => (
                <div key={r.id} className={`log${freshIds.has(r.id) ? " fresh" : ""}`}>
                  <span className="mono">{fmtWhen(r.created_at)}</span><span className={`lv lv-${r.level}`}>{r.level}</span><span className="mono">{r.event}</span>
                  <span className="muted">{detailNote(r) ?? (r.origin ? `origin: ${r.origin}` : "")}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
