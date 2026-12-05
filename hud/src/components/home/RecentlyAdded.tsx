"use client";
import Link from "next/link";
import { useBrain } from "@/lib/brain/BrainProvider";
import { sb } from "@/lib/supabase";
import { must, useLoad } from "@/lib/app/useLoad";
import { fmtDate } from "@/lib/app/fmt";
import { Empty, HudPanel } from "../hud/HudPanel";
import { Badge, ErrorLine } from "../ui/ui";

const kindOf = (t: string | null) => (t === "call" || t === "meeting_note" ? "call" : t === "offer" || t === "framework" ? t : "note");

/** The newest 8 notes from v_recent_notes (last 30 days). Refreshes after Capture via BrainProvider.version. */
export function RecentlyAdded({ index }: { index?: number }) {
  const { openNote } = useBrain();
  const q = useLoad(async () => must(await sb().from("v_recent_notes")
    .select("note_id, title, note_date, source_type, client_name, created_at")
    .order("note_date", { ascending: false }).order("created_at", { ascending: false }).limit(8)), []);
  return (
    <HudPanel title="RECENTLY ADDED" readout={<Link className="hud-btn" href="/calls/">SEE ALL →</Link>} index={index}>
      <ErrorLine>{q.error}</ErrorLine>
      {q.loading && <Empty>LOADING…</Empty>}
      {q.data?.length === 0 && <Empty>Nothing added in the last 30 days.</Empty>}
      <div className="list">
        {q.data?.map((n) => (
          <button key={n.note_id} className="row-item clickable recent-row" onClick={() => n.note_id && openNote(n.note_id)}>
            <span className="title static">{n.title}</span>
            <span className="meta">
              <Badge kind="neutral">{kindOf(n.source_type)}</Badge>
              {n.client_name && <span>{n.client_name}</span>}
              <span>{fmtDate(n.note_date)}</span>
            </span>
          </button>
        ))}
      </div>
    </HudPanel>
  );
}
