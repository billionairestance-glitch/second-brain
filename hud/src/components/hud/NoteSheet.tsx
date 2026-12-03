"use client";
import { useEffect, useRef, useState } from "react";
import { sb } from "@/lib/supabase";
import { useBrain } from "@/lib/brain/BrainProvider";
import { fmtDay } from "@/lib/brain/hooks";
import { HudPanel } from "./HudPanel";

type Full = { id: string; title: string; note_date: string; summary: string | null; body: string; sources: { type: string; origin: string; url: string | null } | null };

function safeUrl(u: string | null | undefined) {
  try {
    const x = new URL(u ?? "");
    return x.protocol === "https:" || x.protocol === "http:" ? x.href : null;
  } catch {
    return null;
  }
}

/** Read-only note viewer (text only, never HTML). */
export function NoteSheet() {
  const { noteId, openNote } = useBrain();
  const [note, setNote] = useState<Full | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!noteId) return;
    let alive = true;
    sb()
      .from("notes")
      .select("id, title, note_date, summary, body, sources(type, origin, url)")
      .eq("id", noteId)
      .single()
      .then(({ data, error }) => {
        if (!alive) return;
        setErr(error?.message ?? null);
        setNote(data as unknown as Full);
        closeRef.current?.focus();
      });
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && openNote(null);
    window.addEventListener("keydown", onKey);
    return () => {
      alive = false;
      setNote(null);
      window.removeEventListener("keydown", onKey);
    };
  }, [noteId, openNote]);

  if (!noteId) return null;
  const url = safeUrl(note?.sources?.url);
  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-label="Note" onClick={(e) => e.target === e.currentTarget && openNote(null)}>
      <HudPanel className="sheet" as="aside" title={note ? `${note.sources?.type ?? "note"} · ${fmtDay(note.note_date)}` : "LOADING"} readout={
        <button ref={closeRef} className="hud-btn" onClick={() => openNote(null)} aria-label="Close note">✕ CLOSE</button>
      }>
        {err && <p className="c-err">{err}</p>}
        {note && (
          <>
            <h2 className="h-display" style={{ fontSize: 18, letterSpacing: ".1em", textTransform: "none" }}>{note.title}</h2>
            {url && <p><a href={url} target="_blank" rel="noopener noreferrer">Open source ↗</a></p>}
            {note.summary && <p style={{ color: "var(--ice)", fontSize: 16 }}>{note.summary}</p>}
            <div className="note-body">{note.body}</div>
          </>
        )}
      </HudPanel>
    </div>
  );
}
