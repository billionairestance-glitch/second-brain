"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useBrain } from "@/lib/brain/BrainProvider";
import { runSearch, type SearchResult } from "@/lib/brain/ask";
import { fmtDate, friendly, typeLabel } from "@/lib/app/fmt";
import { Badge } from "../ui/ui";

/** Sidebar search (Ctrl/⌘ + K): meaning + keywords via the `search` function (same request as the classic app). */
export function GlobalSearch({ onPick }: { onPick?: () => void }) {
  const { openNote, snap } = useBrain();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [res, setRes] = useState<{ q: string; results: SearchResult[] } | { q: string; error: string } | null>(null);
  const seq = useRef(0);
  const box = useRef<HTMLFormElement>(null), input = useRef<HTMLInputElement>(null);
  const [mac, setMac] = useState(false);
  useEffect(() => { const id = setTimeout(() => setMac(/Mac|iPhone|iPad/.test(navigator.userAgent)), 0); return () => clearTimeout(id); }, []);

  async function run(text: string) {
    const t = text.trim();
    if (t.length < 2) { setOpen(false); return; }
    const my = ++seq.current;
    setOpen(true);
    setRes(null);
    const r = await runSearch(t, 12);
    if (my !== seq.current) return;
    setRes(r.kind === "search" ? { q: t, results: r.results } : { q: t, error: r.kind === "error" ? friendly(r.message) : "Search failed" });
  }

  useEffect(() => {
    if (q.trim().length < 2) return;
    const id = setTimeout(() => void run(q), 450);
    return () => clearTimeout(id);
  }, [q]);

  useEffect(() => {
    const onDoc = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "k") { e.preventDefault(); input.current?.focus(); input.current?.select(); }
    };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDoc); document.removeEventListener("keydown", onKey); };
  }, []);

  const client = (id: string | null) => (id && snap?.clients.find((c) => c.id === id)?.name) || null;
  return (
    <form ref={box} className="gsearch" role="search" onSubmit={(e: FormEvent) => { e.preventDefault(); void run(q); }}>
      <label className="sr-only" htmlFor="gsearch-q">Search everything</label>
      <input ref={input} id="gsearch-q" aria-keyshortcuts="Control+K Meta+K" value={q} onChange={(e) => { setQ(e.target.value); if (e.target.value.trim().length < 2) setOpen(false); }}
        onFocus={() => res && q.trim().length >= 2 && setOpen(true)} placeholder="Search your notes…" autoComplete="off" />
      <kbd aria-hidden>{mac ? "⌘K" : "Ctrl K"}</kbd>
      {open && (
        <div className="gsearch-panel hud-panel" aria-live="polite">
          {!res && <p className="empty">Searching…</p>}
          {res && "error" in res && <p className="notice bad">{res.error}</p>}
          {res && "results" in res && (res.results.length === 0 ? <p className="empty">No matches</p> : res.results.map((r) => (
            <button key={r.note_id} type="button" className="row-item clickable" onClick={() => { setOpen(false); onPick?.(); openNote(r.note_id); }}>
              <span className="title">{r.title}</span>
              <span className="meta">
                <span>{fmtDate(r.date)}</span><Badge kind="neutral">{typeLabel(r.source_type)}</Badge><Badge>{client(r.client_id)}</Badge>
                {r.similarity != null && <Badge kind="neutral">{Math.round(r.similarity * 100)}% match</Badge>}
              </span>
              {r.excerpts?.[0] && <span className="excerpt clamp">{r.excerpts[0]}</span>}
            </button>
          )))}
        </div>
      )}
    </form>
  );
}
