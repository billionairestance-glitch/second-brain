"use client";
import Link from "next/link";
import { useRef, useState, type CSSProperties } from "react";
import { Avatar, ErrorLine, ExtLink, Loading } from "../ui/ui";
import { Icon } from "../hud/Header";
import { useBrain } from "@/lib/brain/BrainProvider";
import { isOwnerAttendee, TZ, type SubStatus } from "@/lib/brain/hooks";
import type { Attendee } from "@/lib/brain/snapshot";
import { sb } from "@/lib/supabase";
import { must, useLoad } from "@/lib/app/useLoad";
import { nameOf, useClients, type Client, type Scheduled } from "@/lib/app/data";
import { count, fmtDate, fmtDateTime, plain, typeLabel } from "@/lib/app/fmt";
import { handOff } from "@/lib/app/handoff";

const ASK = "M4 5h16v11H9l-5 4z", MAP = "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 3v18M3 12h18";

type CallNote = {
  id: string; title: string; summary: string | null; note_date: string; client_id: string | null;
  sources: { type: string; url: string | null };
  calls: { id: string; attendees: Attendee[] }[];
  note_tags: { tags: { name: string; kind: string } | null }[];
};
type When = "next" | "live" | "ended" | "past";
type Slot = Scheduled & { when: When; left: number };

const part = (iso: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { timeZone: iso.length === 10 ? "UTC" : TZ, ...o }).format(new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso));

/** Scheduled calls still open, with where each stands now. A call counts as past 3 hours after its start. */
function useSlots() {
  return useLoad(async () => {
    const rows = must(await sb().from("scheduled_calls").select("*").eq("status", "scheduled").order("starts_at")) as Scheduled[];
    const now = Date.now();
    return rows.map((s): Slot => {
      const run = (now - Date.parse(s.starts_at)) / 60e3;
      return { ...s, left: run, when: run < 0 ? "next" : run < (s.duration_min ?? 0) ? "live" : run < 180 ? "ended" : "past" };
    });
  }, []);
}

/** Calls on the left (live and scheduled first, then recorded calls and meeting notes), the picked one on the right. */
export function CallsView({ upcoming, start, onEdit }: { upcoming: boolean; /** `n:<note id>` or `s:<scheduled call id>` to open with */ start: string | null; onEdit: (s: Scheduled) => void }) {
  const clients = useClients();
  const { snap } = useBrain();
  const slots = useSlots();
  const [f, setF] = useState(() => ({ client: new URLSearchParams(window.location.search).get("client") ?? "", tag: "", from: "", to: "" }));
  const [pick, setPick] = useState<string | null>(start);
  const right = useRef<HTMLDivElement>(null);
  const tags = useLoad(async () => must(await sb().from("tags").select("id, name, kind").in("kind", ["topic", "custom", "date"]).order("kind").order("name")), []);
  const q = useLoad(async () => {
    let query = sb().from("notes")
      .select("id, title, summary, note_date, client_id, sources!inner(type, url), calls(id, attendees), note_tags(tags(name, kind))")
      .in("sources.type", ["call", "meeting_note"])
      .order("note_date", { ascending: false }).limit(300);
    if (f.client) query = query.eq("client_id", f.client);
    if (f.from) query = query.gte("note_date", f.from);
    if (f.to) query = query.lte("note_date", f.to);
    if (f.tag) {
      const ids = must(await sb().from("note_tags").select("note_id").eq("tag_id", f.tag)).map((r) => r.note_id);
      query = query.in("id", ids.length ? ids : ["00000000-0000-0000-0000-000000000000"]);
    }
    return must(await query) as unknown as CallNote[];
  }, [f.client, f.tag, f.from, f.to]);

  const filtered = !!(f.client || f.tag || f.from || f.to);
  const open = (slots.data ?? []).filter((s) => !f.client || s.client_id === f.client);
  const soon = open.filter((s) => s.when !== "past"), past = open.filter((s) => s.when === "past").reverse();
  const notes = q.data ?? [];
  const guests = (n: CallNote) => [...new Set((n.calls?.[0]?.attendees ?? []).filter((a) => (a.name || a.email) && !isOwnerAttendee(a, snap?.aliases ?? [], snap?.userEmail ?? null)).map((a) => (a.name || a.email)!))];
  const chunks = (id: string) => snap?.chunks.filter((c) => c.note_id === id).length ?? 0;

  const first = upcoming && soon[0] ? `s:${soon[0].id}` : notes[0] ? `n:${notes[0].id}` : soon[0] ? `s:${soon[0].id}` : past[0] ? `s:${past[0].id}` : null;
  const has = (k: string) => open.some((s) => `s:${s.id}` === k) || notes.some((n) => `n:${n.id}` === k);
  const sel = pick && has(pick) ? pick : slots.data && q.data ? first : null;
  const slot = open.find((s) => `s:${s.id}` === sel), note = notes.find((n) => `n:${n.id}` === sel);
  const choose = (k: string) => { setPick(k); if (matchMedia("(max-width: 900px)").matches) requestAnimationFrame(() => right.current?.scrollIntoView({ block: "start", behavior: "smooth" })); };
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  const day = (iso: string) => <span className="cl-d"><b>{part(iso, { day: "numeric" })}</b><small>{part(iso, { month: "short" })}</small></span>;
  const who = (s: Slot) => nameOf(clients.data, s.client_id);

  return (
    <div className="split">
      <div className="card list-c rise" style={{ "--i": 1 } as CSSProperties}>
        {soon.map((s) => (
          <button key={s.id} className={`cl live-call${sel === `s:${s.id}` ? " on" : ""}`} aria-pressed={sel === `s:${s.id}`} onClick={() => choose(`s:${s.id}`)}>
            {s.when === "live" ? <span className="pulse" /> : day(s.starts_at)}
            <span className="cl-m"><b>{s.title}</b><small>{[s.when === "live" ? `Now · ${Math.floor(s.left)} min in` : part(s.starts_at, { weekday: "short", hour: "2-digit", minute: "2-digit" }), who(s), `${s.duration_min} min`].filter(Boolean).join(" · ")}</small></span>
            {s.when !== "next" && <span className="chip warn">{s.when === "live" ? "Add notes after" : "Add notes"}</span>}
          </button>
        ))}
        {past.map((s) => (
          <button key={s.id} className={`cl${sel === `s:${s.id}` ? " on" : ""}`} aria-pressed={sel === `s:${s.id}`} onClick={() => choose(`s:${s.id}`)}>
            {day(s.starts_at)}<span className="cl-m"><b>{s.title}</b><small>{who(s) ?? "Scheduled call"}</small></span><span className="chip warn">Not closed</span>
          </button>
        ))}
        <details className="fold" open={filtered || undefined}>
          <summary>{filtered ? `Filtered · ${count(notes.length, "result")}` : "Filter calls and notes"}</summary>
          <div className="filters" role="group" aria-label="Filters">
            <select aria-label="Client" value={f.client} onChange={set("client")}><option value="">All clients</option>{clients.data?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
            <select aria-label="Tag" value={f.tag} onChange={set("tag")}><option value="">All tags</option>{tags.data?.map((t) => <option key={t.id} value={t.id}>{t.kind}: {t.name}</option>)}</select>
            <label className="inline"><span className="lbl">From</span><input type="date" value={f.from} onChange={set("from")} /></label>
            <label className="inline"><span className="lbl">To</span><input type="date" value={f.to} onChange={set("to")} /></label>
            {filtered && <button className="hud-btn sm" onClick={() => setF({ client: "", tag: "", from: "", to: "" })}>Clear</button>}
          </div>
        </details>
        <ErrorLine>{q.error ?? slots.error}</ErrorLine>
        {q.loading && <Loading />}
        {q.data?.length === 0 && <p className="empty" style={{ padding: 12 }}>{filtered ? "No calls or notes match these filters." : "No calls yet. Use “Add a transcript”."}</p>}
        {notes.map((n, i) => (
          <button key={n.id} className={`cl${sel === `n:${n.id}` ? " on" : ""}`} aria-pressed={sel === `n:${n.id}`} style={{ "--i": i } as CSSProperties} onClick={() => choose(`n:${n.id}`)}>
            {day(n.note_date)}
            <span className="cl-m"><b>{n.title}</b><small>{[guests(n).join(", ") || (n.calls?.length ? null : "Meeting note"), chunks(n.id) ? count(chunks(n.id), "chunk") : null].filter(Boolean).join(" · ")}</small></span>
          </button>
        ))}
      </div>
      <div ref={right} style={{ minWidth: 0, scrollMarginTop: 12 }}>
        {slot && <SlotDetail key={slot.id} s={slot} client={who(slot)} onEdit={onEdit} />}
        {note && <NoteDetail key={note.id} n={note} guests={guests(note)} chunks={chunks(note.id)} clients={clients.data} />}
      </div>
    </div>
  );
}

function NoteDetail({ n, guests, chunks, clients }: { n: CallNote; guests: string[]; chunks: number; clients: Client[] | null }) {
  const { snap, openNote } = useBrain();
  const callId = n.calls?.[0]?.id ?? null;
  const tasks = useLoad(async () => (callId ? must(await sb().from("tasks").select("id, title, status, due_date, action_item_id").eq("call_id", callId).order("position")) : []), [callId]);
  const kind = n.calls?.length ? "Call" : typeLabel(n.sources.type).replace(/^./, (c) => c.toUpperCase());
  const tags = [...new Set((n.note_tags ?? []).filter((x) => x.tags && x.tags.kind !== "date" && x.tags.kind !== "source").map((x) => x.tags!.name))];
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date());
  // an action item that already became a task is shown once, as the task
  const items = (snap?.actions ?? []).filter((a) => callId && a.call_id === callId && !tasks.data?.some((t) => t.action_item_id === a.action_item_id));
  const client = nameOf(clients, n.client_id), sum = n.summary ? plain(n.summary) : "";
  return (
    <div className="card detail rise" style={{ "--i": 2 } as CSSProperties}>
      <div className="dt-h">
        <div><span className="chip">{kind} · {part(n.note_date, { day: "numeric", month: "short", year: "numeric" })}</span><h2>{n.title}</h2></div>
        {chunks > 0 && <div className="dt-num"><b>{chunks}</b><small>chunk{chunks === 1 ? "" : "s"} in memory</small></div>}
      </div>
      <div className="dt-sec"><span className="lbl">Summary</span>
        {sum ? <p className={`dt-sum${sum.length > 320 ? " long" : ""}`}>{sum}</p> : <p className="muted">No summary yet. It is written on the next AI run; the full text is saved and searchable.</p>}</div>
      <div className="g2">
        <div className="dt-sec"><span className="lbl">People</span>
          {guests.map((g) => <span key={g} className="av-row"><Avatar name={g} />{g}</span>)}
          {!guests.length && <p className="muted">No one else is recorded.</p>}</div>
        <div className="dt-sec"><span className="lbl">Client</span>
          <p>{client ? <Link className="linkish" href={`/clients/?id=${n.client_id}`}>{client}</Link> : <span className="muted">Not linked to a client</span>}</p>
          {tags.length > 0 && <><span className="lbl">Keywords</span><div className="chips">{tags.map((t) => <span key={t} className="chip">{t}</span>)}</div></>}</div>
      </div>
      {callId && (
        <div className="dt-sec"><span className="lbl">Tasks from this call</span>
          <ErrorLine>{tasks.error}</ErrorLine>
          {tasks.data?.map((t) => {
            const done = t.status === "done", late = !done && !!t.due_date && t.due_date < today;
            return <Link key={t.id} className="mini-task" href="/tasks/"><span className={`dt${done ? " ok" : late ? " err" : ""}`} />{t.title}<small>{done ? "Done" : t.due_date ? `Due ${fmtDate(t.due_date)}${late ? " · overdue" : ""}` : t.status === "in_progress" ? "In progress" : "Open"}</small></Link>;
          })}
          {tasks.data && items.map((a) => (
            <span key={a.action_item_id} className="mini-task"><span className={`dt${a.overdue ? " err" : ""}`} />{a.text}<small>{[a.owner, a.due_date && `Due ${fmtDate(a.due_date)}${a.overdue ? " · overdue" : ""}`].filter(Boolean).join(" · ") || "Open"}</small></span>
          ))}
          {tasks.data?.length === 0 && items.length === 0 && <p className="muted">No tasks are linked to this call.</p>}</div>
      )}
      <div className="acts">
        <Link className="hud-btn" href="/ask/" onClick={() => handOff("ask", `What was decided in “${n.title}”?`)}><Icon d={ASK} size={15} />Ask about this {n.calls?.length ? "call" : "note"}</Link>
        <button className="hud-btn" onClick={() => openNote(n.id)}>Open full note</button>
        {n.sources.type === "call" && <Link className="hud-btn ghost" href="/" onClick={() => handOff("map", `note:${n.id}`)}><Icon d={MAP} size={15} />See it on the map</Link>}
        <ExtLink url={n.sources.url}>{n.calls?.length ? "▶ Recording" : "Open source ↗"}</ExtLink>
      </div>
    </div>
  );
}

type RecCall = { id: string; call_date: string | null; client_id: string | null; notes: { title: string } | null };
const STATE: Record<When, [string, SubStatus | ""]> = { next: ["Coming up", ""], live: ["Live now", "error"], ended: ["Just ended", "warn"], past: ["Past, not closed", "warn"] };

function SlotDetail({ s, client, onEdit }: { s: Slot; client: string | null; onEdit: (s: Scheduled) => void }) {
  const { pushToast, dataChanged, setCaptureOpen } = useBrain();
  const [linking, setLinking] = useState(false);
  const [rec, setRec] = useState("");
  const recs = useLoad(async () => (s.when === "next" ? [] : must(await sb().from("calls").select("id, call_date, client_id, notes(title)").order("call_date", { ascending: false }).limit(200)) as unknown as RecCall[]), [s.when]);
  const [label, tone] = STATE[s.when];

  async function cancel() {
    if (!confirm(`Cancel “${s.title}”?`)) return;
    const { error } = await sb().from("scheduled_calls").update({ status: "cancelled" }).eq("id", s.id);
    if (error) return pushToast({ level: "error", title: "Not cancelled", body: error.message });
    pushToast({ level: "info", title: "Call cancelled" });
    dataChanged();
  }
  async function close(callId: string | null) {
    const { error } = await sb().from("scheduled_calls").update(callId ? { status: "done", call_id: callId } : { status: "done" }).eq("id", s.id);
    if (error) return pushToast({ level: "error", title: "Not saved", body: error.message });
    pushToast({ level: "info", title: callId ? "Call closed and linked to its recording" : "Call marked done" });
    dataChanged();
  }
  /** Same client first, then closest call date. */
  const options = () => {
    const dist = (r: RecCall) => (r.call_date ? Math.abs(Date.parse(r.call_date) - Date.parse(s.starts_at.slice(0, 10))) : 9e15);
    const mine = (r: RecCall) => Number(!!s.client_id && r.client_id === s.client_id);
    return [...(recs.data ?? [])].sort((a, b) => mine(b) - mine(a) || dist(a) - dist(b));
  };

  return (
    <div className="card detail rise" style={{ "--i": 2 } as CSSProperties}>
      <div className="dt-h"><div><span className={`chip${tone === "error" ? " err" : tone === "warn" ? " warn" : " acc"}`}>{label}</span><h2>{s.title}</h2></div></div>
      <div className="kv">
        <div><small>When</small><b>{fmtDateTime(s.starts_at)}</b></div><div><small>Length</small><b>{s.duration_min} min</b></div>
        <div><small>Client</small><b>{client ? <Link className="linkish" href={`/clients/?id=${s.client_id}`}>{client}</Link> : "None"}</b></div>
        {s.meeting_url && <div><small>Meeting</small><b><ExtLink url={s.meeting_url}>Join ↗</ExtLink></b></div>}
      </div>
      {s.agenda && <div className="dt-sec"><span className="lbl">Agenda</span><p className="dt-sum" style={{ whiteSpace: "pre-wrap" }}>{s.agenda}</p></div>}
      {s.when === "past" && <p className="muted" style={{ marginTop: 14 }}>This call’s time has passed. Close it so it doesn’t linger.</p>}
      {linking ? (
        <form className="acts" onSubmit={(e) => { e.preventDefault(); if (rec) void close(rec); }}>
          <select aria-label="Recorded call" value={rec} onChange={(e) => setRec(e.target.value)} autoFocus style={{ maxWidth: "100%" }}>
            <option value="">Choose the recorded call…</option>
            {options().map((r) => <option key={r.id} value={r.id}>{r.notes?.title ?? "Call"} · {fmtDate(r.call_date)}</option>)}
          </select>
          <button className="hud-btn pri" disabled={!rec}>Link and close</button>
          <button type="button" className="hud-btn" onClick={() => { setLinking(false); setRec(""); }}>Back</button>
        </form>
      ) : (
        <div className="acts">
          {s.when !== "next" && <button className="hud-btn" onClick={() => setCaptureOpen(true)}>Add notes</button>}
          {s.when === "past" && <button className="hud-btn pri" onClick={() => void close(null)}>Mark done</button>}
          {s.when === "past" && !!recs.data?.length && <button className="hud-btn" onClick={() => setLinking(true)}>Link recording</button>}
          {s.client_id && s.when !== "past" && <Link className="hud-btn" href={`/clients/?id=${s.client_id}#brief`}>Pre-call brief</Link>}
          {s.when !== "past" && <button className="hud-btn" onClick={() => onEdit(s)}>Edit</button>}
          {s.when !== "past" && <button className="hud-btn ghost" onClick={() => void cancel()}>Cancel call</button>}
        </div>
      )}
    </div>
  );
}
