"use client";
import { HudPanel } from "../hud/HudPanel";
import { Badge, ErrorLine, Loading } from "../ui/ui";
import { useBrain } from "@/lib/brain/BrainProvider";
import { sb } from "@/lib/supabase";
import { must, useLoad } from "@/lib/app/useLoad";
import { fmtDate, typeLabel } from "@/lib/app/fmt";

export type AttentionRow = { note_id: string; title: string; note_date: string; source_type: string; client_id: string | null; reasons: string[] };

export const REASON_LABEL: Record<string, string> = {
  no_topic_tags: "no topic tags", not_embedded: "not indexed", embedding_stale: "index stale",
  chunks_missing_embedding: "indexing…", not_auto_tagged: "not AI-tagged", tags_stale: "tags stale",
  no_summary: "no summary", call_without_client: "no client", very_short: "very short",
};

export function useAttention() {
  return useLoad(async () => must(await sb().from("v_untagged_or_stale").select("note_id, title, note_date, source_type, client_id, reasons")) as AttentionRow[], []);
}

/** Notes that need a look (v_untagged_or_stale). "Done" hides the reasons until the note's content changes. */
export function Attention() {
  const q = useAttention();
  const { openNote, pushToast, dataChanged } = useBrain();
  async function dismiss(id: string) {
    const { error } = await sb().rpc("dismiss_attention", { p_note_id: id });
    if (error) return pushToast({ level: "error", title: "Not dismissed", body: error.message });
    pushToast({ level: "info", title: "Marked done" });
    dataChanged();
  }
  return (
    <HudPanel title="NEEDS ATTENTION" readout={q.data ? `${q.data.length}` : undefined}>
      <ErrorLine>{q.error}</ErrorLine>
      {q.loading && <Loading />}
      {q.data?.length === 0 && <p className="empty">Everything is tagged and indexed.</p>}
      <div className="list">
        {q.data?.map((n) => (
          <div key={n.note_id} className="row-item">
            <button className="title" onClick={() => openNote(n.note_id)}>{n.title}</button>
            <span className="meta"><span>{fmtDate(n.note_date)}</span><Badge kind="neutral">{typeLabel(n.source_type)}</Badge></span>
            <span className="tagrow">{n.reasons.map((r) => <Badge key={r} kind="warn">{REASON_LABEL[r] ?? r}</Badge>)}</span>
            <span className="actions"><button className="hud-btn" onClick={() => void dismiss(n.note_id)}>✓ DONE</button></span>
          </div>
        ))}
      </div>
    </HudPanel>
  );
}
