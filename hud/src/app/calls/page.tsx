"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { HudPanel } from "@/components/hud/HudPanel";
import { Badge, Drawer, ErrorLine, ExtLink, Loading, PageHead, Seg } from "@/components/ui/ui";
import { ScheduleForm } from "@/components/calls/ScheduleForm";
import { Attention } from "@/components/calls/Attention";
import { DIGEST_SCHEDULE, useRunWeeklyReview } from "@/components/calls/weekly";
import { useBrain } from "@/lib/brain/BrainProvider";
import { sb } from "@/lib/supabase";
import { must, useLoad } from "@/lib/app/useLoad";
import { nameOf, useClients, type Scheduled } from "@/lib/app/data";
import { fmtDate, fmtDateTime, typeLabel } from "@/lib/app/fmt";

type Sub = "upcoming" | "calls" | "attention" | "digests";
const SUBS: [Sub, string][] = [["upcoming", "Upcoming"], ["calls", "Calls"], ["attention", "Needs attention"], ["digests", "Digests"]];

/** Sub-view lives in the hash (#digests), like the classic app's #calls:digests. */
function useHashSub(): [Sub, (s: Sub) => void] {
  const [sub, setSub] = useState<Sub>("upcoming");
  useEffect(() => {
    const read = () => {
      const h = location.hash.slice(1) as Sub;
      setSub(SUBS.some(([k]) => k === h) ? h : "upcoming");
    };
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);
  return [sub, (s) => { history.replaceState(null, "", `#${s}`); setSub(s); }];
}

export default function CallsPage() {
  const [sub, setSub] = useHashSub();
  const clients = useClients();
  const [sched, setSched] = useState<{ open: boolean; call: Scheduled | null }>({ open: false, call: null });
  const { dataChanged, pushToast } = useBrain();

  return (
    <>
      <main className="page">
        <PageHead kicker="Calls & notes" title="Calls">
          <button className="hud-btn pri" onClick={() => setSched({ open: true, call: null })}>+ Schedule a call</button>
        </PageHead>
        <Seg label="Calls view" value={sub} options={SUBS} onChange={setSub} />
        {sub === "upcoming" && <Upcoming onEdit={(call) => setSched({ open: true, call })} />}
        {sub === "upcoming" && <PastOpen />}
        {sub === "calls" && <CallsList />}
        {sub === "attention" && <Attention />}
        {sub === "digests" && <Digests />}
      </main>
      <Drawer open={sched.open} onClose={() => setSched({ open: false, call: null })} title={sched.call ? "Edit scheduled call" : "Schedule a call"}>
        <ScheduleForm call={sched.call} clients={clients.data ?? []} onDone={() => { setSched({ open: false, call: null }); pushToast({ level: "info", title: "Call saved" }); dataChanged(); }} />
      </Drawer>
    </>
  );
}

function Upcoming({ onEdit }: { onEdit: (s: Scheduled) => void }) {
  const clients = useClients();
  const { pushToast, dataChanged } = useBrain();
  const q = useLoad(async () => must(await sb().from("scheduled_calls").select("*").eq("status", "scheduled")
    .gte("starts_at", new Date(Date.now() - 3 * 3600e3).toISOString()).order("starts_at")) as Scheduled[], []);

  async function cancel(s: Scheduled) {
    if (!confirm(`Cancel “${s.title}”?`)) return;
    const { error } = await sb().from("scheduled_calls").update({ status: "cancelled" }).eq("id", s.id);
    if (error) return pushToast({ level: "error", title: "Not cancelled", body: error.message });
    pushToast({ level: "info", title: "Call cancelled" });
    dataChanged();
  }

  return (
    <HudPanel title="Upcoming" readout={q.data ? `${q.data.length} scheduled` : undefined}>
      <ErrorLine>{q.error}</ErrorLine>
      {q.loading && <Loading />}
      {q.data?.length === 0 && <p className="empty">Nothing scheduled. Use “+ Schedule a call”.</p>}
      <div className="list">
        {q.data?.map((s) => (
          <div key={s.id} className="row-item">
            <span className="title static">{s.title}</span>
            <span className="meta">
              <span>{fmtDateTime(s.starts_at)}</span><span>{s.duration_min} min</span><Badge>{nameOf(clients.data, s.client_id)}</Badge>
              <ExtLink url={s.meeting_url}>Join ↗</ExtLink>
            </span>
            {s.agenda && <span className="excerpt clamp">{s.agenda}</span>}
            <span className="actions">
              {s.client_id && <Link className="hud-btn" href={`/clients/?id=${s.client_id}#brief`}>Pre-call brief</Link>}
              <button className="hud-btn" onClick={() => onEdit(s)}>Edit</button>
              <button className="hud-btn" onClick={() => void cancel(s)}>Cancel</button>
            </span>
          </div>
        ))}
      </div>
    </HudPanel>
  );
}

type RecCall = { id: string; call_date: string | null; client_id: string | null; notes: { title: string } | null };

/** Scheduled calls whose time has passed (3 h grace) but that were never closed: mark done, or link the recorded call. */
function PastOpen() {
  const clients = useClients();
  const { pushToast, dataChanged } = useBrain();
  const [linking, setLinking] = useState<string | null>(null);
  const [pick, setPick] = useState("");
  const q = useLoad(async () => must(await sb().from("scheduled_calls").select("*").eq("status", "scheduled")
    .lt("starts_at", new Date(Date.now() - 3 * 3600e3).toISOString()).order("starts_at", { ascending: false })) as Scheduled[], []);
  const recs = useLoad(async () => must(await sb().from("calls").select("id, call_date, client_id, notes(title)").order("call_date", { ascending: false }).limit(200)) as unknown as RecCall[], []);

  async function close(s: Scheduled, callId: string | null) {
    const { error } = await sb().from("scheduled_calls").update(callId ? { status: "done", call_id: callId } : { status: "done" }).eq("id", s.id);
    if (error) return pushToast({ level: "error", title: "Not saved", body: error.message });
    pushToast({ level: "info", title: callId ? "Call closed and linked to its recording" : "Call marked done" });
    setLinking(null);
    setPick("");
    dataChanged();
  }
  /** Same client first, then closest call date. */
  const options = (s: Scheduled) => {
    const day = s.starts_at.slice(0, 10);
    const dist = (r: RecCall) => (r.call_date ? Math.abs(Date.parse(r.call_date) - Date.parse(day)) : 9e15);
    return [...(recs.data ?? [])].sort((a, b) => Number(b.client_id === s.client_id && !!s.client_id) - Number(a.client_id === s.client_id && !!s.client_id) || dist(a) - dist(b));
  };

  if (!q.data?.length) return null;
  return (
    <HudPanel title="Past, not closed" readout={`${q.data.length}`}>
      <p className="muted small" style={{ margin: "0 0 6px" }}>These calls were scheduled for a time that has passed. Close each one so it doesn&apos;t linger.</p>
      <ErrorLine>{q.error}</ErrorLine>
      <div className="list">
        {q.data.map((s) => (
          <div key={s.id} className="row-item">
            <span className="title static">{s.title}</span>
            <span className="meta"><span>{fmtDateTime(s.starts_at)}</span><Badge>{nameOf(clients.data, s.client_id)}</Badge></span>
            {linking === s.id ? (
              <form className="frow" onSubmit={(e) => { e.preventDefault(); if (pick) void close(s, pick); }}>
                <select aria-label="Recorded call" value={pick} onChange={(e) => setPick(e.target.value)} autoFocus>
                  <option value="">Choose the recorded call…</option>
                  {options(s).map((r) => <option key={r.id} value={r.id}>{r.notes?.title ?? "Call"} · {fmtDate(r.call_date)}</option>)}
                </select>
                <button className="hud-btn pri" disabled={!pick}>Link and close</button>
                <button type="button" className="hud-btn" onClick={() => { setLinking(null); setPick(""); }}>Back</button>
              </form>
            ) : (
              <span className="actions">
                <button className="hud-btn pri" onClick={() => void close(s, null)}>Mark done</button>
                {!!recs.data?.length && <button className="hud-btn" onClick={() => { setLinking(s.id); setPick(""); }}>Link recording</button>}
              </span>
            )}
          </div>
        ))}
      </div>
    </HudPanel>
  );
}

type CallNote = {
  id: string; title: string; summary: string | null; note_date: string; client_id: string | null;
  sources: { type: string; url: string | null; origin: string; occurred_at: string | null };
  calls: { attendees: { name?: string; email?: string }[] }[];
  note_tags: { tags: { name: string; kind: string } | null }[];
};

/** One list: recorded calls and manual call / meeting notes, newest first, with client / tag / date filters. */
function CallsList() {
  const clients = useClients();
  const { openNote } = useBrain();
  const [f, setF] = useState({ client: "", tag: "", from: "", to: "" });
  const tags = useLoad(async () => must(await sb().from("tags").select("id, name, kind").in("kind", ["topic", "custom", "date"]).order("kind").order("name")), []);
  const q = useLoad(async () => {
    let query = sb().from("notes")
      .select("id, title, summary, note_date, client_id, sources!inner(type, url, origin, occurred_at), calls(attendees), note_tags(tags(name, kind))")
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
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  const recorded = q.data?.filter((n) => n.calls?.length).length ?? 0;

  return (
    <HudPanel title="CALLS & MEETING NOTES" readout={q.data ? `${q.data.length} ITEM(S) · ${recorded} RECORDED` : undefined}>
      <div className="filters" role="group" aria-label="Filters">
        <select aria-label="Client" value={f.client} onChange={set("client")}><option value="">All clients</option>{clients.data?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
        <select aria-label="Tag" value={f.tag} onChange={set("tag")}><option value="">All tags</option>{tags.data?.map((t) => <option key={t.id} value={t.id}>{t.kind}: {t.name}</option>)}</select>
        <label className="inline"><span className="micro">From</span><input type="date" value={f.from} onChange={set("from")} /></label>
        <label className="inline"><span className="micro">To</span><input type="date" value={f.to} onChange={set("to")} /></label>
        {(f.client || f.tag || f.from || f.to) && <button className="hud-btn" onClick={() => setF({ client: "", tag: "", from: "", to: "" })}>Clear</button>}
      </div>
      <ErrorLine>{q.error}</ErrorLine>
      {q.loading && <Loading />}
      {q.data?.length === 0 && <p className="empty">No calls or notes match these filters.</p>}
      <div className="list">
        {q.data?.map((n) => {
          const attendees = (n.calls?.[0]?.attendees ?? []).map((a) => a.name || a.email).filter(Boolean);
          const topics = (n.note_tags ?? []).filter((x) => x.tags?.kind === "topic").map((x) => x.tags!.name);
          return (
            <div key={n.id} className="row-item">
              <button className="title" onClick={() => openNote(n.id)}>{n.title}</button>
              <span className="meta">
                <span>{fmtDate(n.sources?.occurred_at ?? n.note_date)}</span>
                <Badge kind="neutral">{n.calls?.length ? "recorded call" : typeLabel(n.sources.type)}</Badge>
                <Badge>{nameOf(clients.data, n.client_id)}</Badge>
                <ExtLink url={n.sources?.url}>{n.calls?.length ? "▶ Recording" : "Open source ↗"}</ExtLink>
              </span>
              {attendees.length > 0 && <span className="meta">With: {attendees.join(", ")}</span>}
              {n.summary && <span className="excerpt clamp">{n.summary}</span>}
              {topics.length > 0 && <span className="tagrow">{topics.map((t) => <Badge key={t}>{t}</Badge>)}</span>}
            </div>
          );
        })}
      </div>
    </HudPanel>
  );
}

type Digest = { id: string; kind: string; period_start: string; period_end: string | null; summary: string | null; content: unknown };

function Digests() {
  const [kind, setKind] = useState<"weekly" | "daily">("weekly");
  const weekly = useRunWeeklyReview();
  const q = useLoad(async () => must(await sb().from("digests").select("*").order("period_start", { ascending: false }).limit(200)) as unknown as Digest[], []);
  const n = { weekly: q.data?.filter((d) => d.kind === "weekly").length ?? 0, daily: q.data?.filter((d) => d.kind === "daily").length ?? 0 };
  const rows = q.data?.filter((d) => d.kind === kind);

  return (
    <HudPanel title="Digests" readout={kind === "weekly"
      ? <button className="hud-btn pri" onClick={() => void weekly.run()} disabled={weekly.running}>{weekly.running ? "Running…" : "Run weekly review now"}</button>
      : undefined}>
      <div className="frow" style={{ marginBottom: 10 }}>
        <Seg label="Digest type" value={kind} onChange={setKind} options={[["weekly", `Weekly ${n.weekly}`], ["daily", `Daily ${n.daily}`]]} />
      </div>
      <p className="muted small" style={{ margin: "0 0 8px" }}>{DIGEST_SCHEDULE[kind]}</p>
      <ErrorLine>{q.error}</ErrorLine>
      {q.loading && <Loading />}
      {rows?.length === 0 && <p className="empty">No {kind} digests yet.</p>}
      <div className="list">{rows?.map((d) => <DigestItem key={d.id} d={d} />)}</div>
    </HudPanel>
  );
}

function DigestItem({ d }: { d: Digest }) {
  const c = d.content && typeof d.content === "object" && !Array.isArray(d.content) ? (d.content as Record<string, unknown>) : null;
  const detail = c ? Object.entries(c).filter(([k, v]) => k !== "summary" && ((typeof v === "string" && v.trim()) || typeof v === "number" || (Array.isArray(v) && v.length))) : [];
  return (
    <details className="row-item digest">
      <summary>
        <span className="meta"><Badge kind={d.kind === "weekly" ? "" : "neutral"}>{d.kind}</Badge>
          <span>{d.kind === "weekly" ? `${fmtDate(d.period_start)} – ${fmtDate(d.period_end)}` : fmtDate(d.period_start)}</span></span>
        <span className="excerpt clamp">{d.summary ?? ""}</span>
      </summary>
      <div className="stack" style={{ marginTop: 8 }}>
        <p className="prose">{d.summary ?? ""}</p>
        {detail.map(([k, v]) => (
          <section key={k} className="sec"><h3 className="micro">{k.replaceAll("_", " ")}</h3>
            {Array.isArray(v)
              ? <ul className="plain">{v.slice(0, 50).map((x, i) => <li key={i}>{typeof x === "object" && x ? String((x as Record<string, unknown>).title ?? (x as Record<string, unknown>).text ?? (x as Record<string, unknown>).name ?? JSON.stringify(x)) : String(x)}</li>)}</ul>
              : <p className="prose">{String(v)}</p>}
          </section>
        ))}
      </div>
    </details>
  );
}
