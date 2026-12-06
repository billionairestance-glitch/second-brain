"use client";
import { useEffect, useState } from "react";
import { sb } from "@/lib/supabase";
import { useBrain } from "@/lib/brain/BrainProvider";
import { fmtDate, typeLabel } from "@/lib/app/fmt";
import { Badge, Drawer, ExtLink } from "../ui/ui";

type Item = { id?: string; text?: string; owner?: string; due?: string; done?: boolean; playback_url?: string };
type Full = {
  id: string; title: string; note_date: string; summary: string | null; body: string; client_id: string | null;
  sources: { type: string; origin: string; url: string | null } | null;
  note_tags: { added_by: string; tags: { name: string; kind: string } | null }[];
  calls: { action_items: Item[]; decisions: { text: string }[]; attendees: { name?: string; email?: string }[] }[];
};
type Lib = {
  name: string; description: string | null; ai_summary: string | null; use_when?: string | null; body?: string | null;
  price_range?: string | null; ideal_client?: string | null; deliverables?: string[] | null;
};

/** Read-only note viewer used everywhere (text only, never HTML). Frameworks and offers show their library fields. */
export function NoteSheet() {
  const { noteId, openNote, snap } = useBrain();
  const [note, setNote] = useState<Full | null>(null);
  const [lib, setLib] = useState<Lib | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!noteId) return;
    let alive = true;
    (async () => {
      const db = sb();
      const { data, error } = await db.from("notes")
        .select("id, title, note_date, summary, body, client_id, sources(type, origin, url), note_tags(added_by, tags(name, kind)), calls(action_items, decisions, attendees)")
        .eq("id", noteId).single();
      if (!alive) return;
      if (error) { setErr(error.message); return; }
      const n = data as unknown as Full;
      setNote(n);
      const t = n.sources?.type;
      if (t === "framework" || t === "offer") {
        const r = await db.from(t === "framework" ? "frameworks" : "offers").select("*").eq("note_id", n.id).maybeSingle();
        if (alive) setLib((r.data as Lib | null) ?? null);
      }
    })();
    return () => { alive = false; setNote(null); setLib(null); setErr(null); };
  }, [noteId]);

  const close = () => openNote(null);
  const client = note?.client_id ? snap?.clients.find((c) => c.id === note.client_id)?.name : null;
  const call = note?.calls?.[0];
  const tags = (note?.note_tags ?? []).filter((t) => t.tags);
  return (
    <Drawer open={!!noteId} onClose={close} title={note ? `${typeLabel(note.sources?.type)} · ${fmtDate(note.note_date)}` : "LOADING"}>
      {err && <p className="c-err">{err}</p>}
      {note && (
        <div className="stack">
          <h2 className="sheet-title">{lib?.name ?? note.title}</h2>
          <div className="meta">
            <Badge kind="neutral">{typeLabel(note.sources?.type)}</Badge>
            <Badge kind="neutral">{note.sources?.origin}</Badge>
            <Badge>{client}</Badge>
            {lib?.price_range && <Badge kind="neutral">{lib.price_range}</Badge>}
            <ExtLink url={note.sources?.url} />
          </div>
          {tags.length > 0 && <div className="tagrow">{tags.map((t, i) => <Badge key={i} kind={t.tags!.kind === "topic" ? "" : "neutral"}>{t.tags!.kind}: {t.tags!.name}</Badge>)}</div>}
          {call?.attendees?.length ? <div className="meta">With: {call.attendees.map((a) => a.name || a.email).filter(Boolean).join(", ")}</div> : null}
          {lib ? (
            <>
              {lib.description && <Section title="Description"><p className="prose">{lib.description}</p></Section>}
              <Section title="AI summary">{lib.ai_summary ? <p className="prose">{lib.ai_summary}</p> : <p className="muted">AI summary pending: needs Anthropic credits.</p>}</Section>
              {lib.use_when && <Section title="Use when"><p className="prose">{lib.use_when}</p></Section>}
              {lib.body && <Section title="Steps"><div className="note-body">{lib.body}</div></Section>}
              {lib.ideal_client && <Section title="Ideal client"><p className="prose">{lib.ideal_client}</p></Section>}
              {lib.deliverables?.length ? <Section title="Deliverables"><ul className="plain">{lib.deliverables.map((d, i) => <li key={i}>{d}</li>)}</ul></Section> : null}
            </>
          ) : (
            <>
              {note.summary && <Section title="Summary"><p className="prose">{note.summary}</p></Section>}
              {call?.action_items?.length ? (
                <Section title="Action items">
                  <ul className="plain">{call.action_items.map((a, i) => (
                    <li key={a.id ?? i}>{a.done ? "✓ " : ""}{a.text}{a.owner ? ` (${a.owner})` : ""}{a.due ? ` · due ${a.due}` : ""} <ExtLink url={a.playback_url}>▶</ExtLink></li>
                  ))}</ul>
                </Section>
              ) : null}
              {call?.decisions?.length ? <Section title="Decisions"><ul className="plain">{call.decisions.map((d, i) => <li key={i}>{d.text}</li>)}</ul></Section> : null}
              <Section title="Full note"><div className="note-body">{note.body}</div></Section>
            </>
          )}
        </div>
      )}
    </Drawer>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return <section className="sec"><h3 className="micro">{title}</h3>{children}</section>;
}
