"use client";
import { useMemo, useState } from "react";
import { Empty } from "@/components/hud/HudPanel";
import { PageHead, Seg } from "@/components/ui/ui";
import { useBrain } from "@/lib/brain/BrainProvider";
import { detailNote, fmtWhen } from "@/lib/brain/hooks";

type Lv = "all" | "info" | "warn" | "error";

/** System log: the last 300 ingest_log rows (owner-scoped) with counts and a level filter. Live rows arrive via Realtime. */
export default function LogsPage() {
  const { snap, freshIds } = useBrain();
  const [level, setLevel] = useState<Lv>("all");
  const all = useMemo(() => snap?.logs ?? [], [snap]);
  const n = useMemo(() => ({
    all: all.length,
    info: all.filter((r) => r.level === "info").length,
    warn: all.filter((r) => r.level === "warn").length,
    error: all.filter((r) => r.level === "error").length,
  }), [all]);
  const rows = useMemo(() => all.filter((r) => level === "all" || r.level === level), [all, level]);
  return (
    <main className="page">
      <PageHead kicker="Pipeline events" title="System log">
        <Seg<Lv> label="Level filter" value={level} onChange={setLevel}
          options={[["all", `All ${n.all}`], ["info", `Info ${n.info}`], ["warn", `Warn ${n.warn}`], ["error", `Error ${n.error}`]]} />
      </PageHead>
      <div className="kpis">
        <div><b>{n.all}</b><span>Rows (latest 300)</span></div>
        <div><b className="lv-info">{n.info}</b><span>Info</span></div>
        <div><b className="lv-warn">{n.warn}</b><span>Warnings</span></div>
        <div><b className="lv-error">{n.error}</b><span>Errors</span></div>
      </div>
      <section className="hud-panel">
        {snap && rows.length === 0 && <Empty>No rows</Empty>}
        <div role="log">
          {rows.map((r) => (
            <div key={r.id} className={`log-row${freshIds.has(r.id) ? " fresh" : ""}`}>
              <span className="tm mono">{fmtWhen(r.created_at)}</span>
              <span className={`mono lv-${r.level}`}>{r.level.toUpperCase()}</span>
              <span className="ev-n mono">{r.event}</span>
              <span className="det">{detailNote(r) ?? (r.origin ? `origin: ${r.origin}` : "")}</span>
            </div>
          ))}
        </div>
      </section>
    </main>
  );
}
