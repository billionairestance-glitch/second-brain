"use client";
import { useMemo, useState } from "react";
import { Header } from "@/components/hud/Header";
import { Empty, HudPanel, levelColor } from "@/components/hud/HudPanel";
import { useBrain } from "@/lib/brain/BrainProvider";
import { detailNote, fmtWhen } from "@/lib/brain/hooks";

/** LOGS: the last 300 ingest_log rows (owner-scoped) with a level filter. Live rows arrive via Realtime. */
export default function LogsPage() {
  const { snap, freshIds } = useBrain();
  const [level, setLevel] = useState<"all" | "info" | "warn" | "error">("all");
  const rows = useMemo(() => (snap?.logs ?? []).filter((r) => level === "all" || r.level === level), [snap, level]);
  return (
    <>
      <Header />
      <main style={{ padding: "18px 28px" }}>
        <HudPanel title="INGEST LOG" readout={`${rows.length} ROWS`}>
          <div style={{ display: "flex", gap: 6, marginBottom: 12 }} role="group" aria-label="Level filter">
            {(["all", "info", "warn", "error"] as const).map((l) => (
              <button key={l} className={`hud-btn${level === l ? " on" : ""}`} aria-pressed={level === l} onClick={() => setLevel(l)}>{l}</button>
            ))}
          </div>
          {snap && rows.length === 0 && <Empty>NO ROWS</Empty>}
          <div role="log">
            {rows.map((r) => (
              <div key={r.id} className={`ev${freshIds.has(r.id) ? " fresh" : ""}`} style={{ gridTemplateColumns: "120px 70px 220px 1fr" }}>
                <span className="tm">{fmtWhen(r.created_at)}</span>
                <span style={{ color: levelColor(r.level) }}>{r.level.toUpperCase()}</span>
                <span style={{ color: levelColor(r.level) }}>{r.event}</span>
                <span className="muted" style={{ fontFamily: "var(--f-ui)", fontSize: 14 }}>{detailNote(r) ?? (r.origin ? `origin: ${r.origin}` : "")}</span>
              </div>
            ))}
          </div>
        </HudPanel>
      </main>
    </>
  );
}
