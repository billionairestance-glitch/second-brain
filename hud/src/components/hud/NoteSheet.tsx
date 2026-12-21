"use client";
import { useEffect, useState, type FormEvent } from "react";
import { sb } from "@/lib/supabase";
import { useBrain } from "@/lib/brain/BrainProvider";
import { fmtDate, typeLabel } from "@/lib/app/fmt";
import { addCustomTags, assignClient, useClients } from "@/lib/app/data";
import { must } from "@/lib/app/useLoad";
import { Badge, Drawer, ExtLink } from "../ui/ui";

type Item = { id?: string; text?: string; owner?: string; due?: string; done?: boolean; playback_url?: string };
type Full = {
  id: string; title: string; note_date: string; summary: string | null; body: string; client_id: string | null;
  sources: { type: string; origin: string; url: string | null } | null;
  note_tags: { tag_id: string; added_by: string; tags: { name: string; kind: string } | null }[];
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
  const [editingId, setEditingId] = useState<string | null>(null);
  const editing = !!noteId && editingId === noteId;
  const [rev, setRev] = useState(0);

  useEffect(() => {
    if (!noteId) return;
    let alive = true;
    (async () => {
      const db = sb();
      const { data, error } = await db.from("notes")
        .select("id, title, note_date, summary, body, client_id, sources(type, origin, url), note_tags(tag_id, added_by, tags(name, kind)), calls(action_items, decisions, attendees)")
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
  }, [noteId, rev]);

  const close = () => openNote(null);
  const client = note?.client_id ? snap?.clients.find((c) => c.id === note.client_id)?.name : null;
  const call = note?.calls?.[0];
  const tags = (note?.note_tags ?? []).filter((t) => t.tags);
  return (
    <Drawer open={!!noteId} onClose={close} title={note ? `${typeLabel(note.sources?.type)} · ${fmtDate(note.note_date)}` : "Loading"}>
      {err && <p className="c-err">{err}</p>}
      {note && (
        <div className="stack">
          <div className="frow" style={{ justifyContent: "space-between", alignItems: "flex-start" }}>
            <h2 className="sheet-title">{lib?.name ?? note.title}</h2>
            {!editing && <button className="hud-btn" onClick={() => setEditingId(noteId)}>Edit note</button>}
          </div>
          {editing && <NoteEdit note={note} onDone={() => { setEditingId(null); setRev((r) => r + 1); }} />}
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
              <Section title="AI summary">{lib.ai_summary ? <p className="prose">{lib.ai_summary}</p> : <p className="muted">AI summary pending: written on the next AI run.</p>}</Section>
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

/**
 * Edit a note's title, date, client and tags. The date is mirrored to its call row, the client to its source, call and
 * the call's unassigned tasks (assignClient). Removing a tag only unlinks it from this note; the tag itself stays.
 */
function NoteEdit({ note, onDone }: { note: Full; onDone: () => void }) {
  const { pushToast, dataChanged } = useBrain();
  const clients = useClients();
  const [v, setV] = useState({ title: note.title, date: note.note_date, client: note.client_id ?? "", tags: "" });
  const [removed, setRemoved] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const tags = note.note_tags.filter((t) => t.tags);

  async function save(e: FormEvent) {
    e.preventDefault();
    const title = v.title.trim();
    if (!title) return setMsg("Title can't be empty.");
    setBusy(true);
    setMsg(null);
    try {
      const db = sb();
      if (title !== note.title || v.date !== note.note_date) must(await db.from("notes").update({ title, note_date: v.date }).eq("id", note.id).select("id"));
      if (v.date !== note.note_date) must(await db.from("calls").update({ call_date: v.date }).eq("note_id", note.id).select("id"));
      if ((v.client || null) !== note.client_id) {
        if (v.client) await assignClient(note.id, v.client);
        else {
          const n = must(await db.from("notes").update({ client_id: null }).eq("id", note.id).select("source_id").single());
          if (n.source_id) must(await db.from("sources").update({ client_id: null }).eq("id", n.source_id).select("id"));
          must(await db.from("calls").update({ client_id: null }).eq("note_id", note.id).select("id"));
        }
      }
      if (removed.size) must(await db.from("note_tags").delete().eq("note_id", note.id).in("tag_id", [...removed]).select("tag_id"));
      const add = v.tags.split(",").map((x) => x.trim()).filter(Boolean);
      if (add.length) await addCustomTags(note.id, add);
      pushToast({ level: "info", title: "Note saved" });
      dataChanged();
      onDone();
    } catch (err) {
      setBusy(false);
      setMsg(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <form className="stack form hud-panel" onSubmit={save}>
      <label className="field"><span className="micro">Title</span><input required maxLength={300} value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} autoFocus /></label>
      <div className="frow">
        <label className="field"><span className="micro">Date</span><input type="date" required value={v.date} onChange={(e) => setV({ ...v, date: e.target.value })} /></label>
        <label className="field grow"><span className="micro">Client</span>
          <select value={v.client} onChange={(e) => setV({ ...v, client: e.target.value })}><option value="">No client</option>{clients.data?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
        </label>
      </div>
      {tags.length > 0 && (
        <fieldset className="multi"><legend className="micro">Tags (click × to remove)</legend>
          <div className="tagrow">
            {tags.map((t) => removed.has(t.tag_id)
              ? <button type="button" key={t.tag_id} className="badge neutral struck" onClick={() => setRemoved((s) => { const n = new Set(s); n.delete(t.tag_id); return n; })} title="Undo">{t.tags!.kind}: {t.tags!.name} ↺</button>
              : <button type="button" key={t.tag_id} className="badge" onClick={() => setRemoved((s) => new Set(s).add(t.tag_id))} aria-label={`Remove tag ${t.tags!.name}`}>{t.tags!.kind}: {t.tags!.name} ×</button>)}
          </div>
        </fieldset>
      )}
      <label className="field"><span className="micro">Add tags (comma-separated)</span><input value={v.tags} onChange={(e) => setV({ ...v, tags: e.target.value })} placeholder="e.g. pricing, onboarding" /></label>
      <div className="frow">
        <button className="hud-btn pri" disabled={busy}>{busy ? "Saving…" : "Save note"}</button>
        <button type="button" className="hud-btn" onClick={onDone} disabled={busy}>Cancel</button>
        {msg && <span className="c-err">{msg}</span>}
      </div>
    </form>
  );
}
