"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Header } from "@/components/hud/Header";
import { HudPanel } from "@/components/hud/HudPanel";
import { Badge, Drawer, ErrorLine, ExtLink, Loading, PageHead, Seg } from "@/components/ui/ui";
import { ScheduleForm } from "@/components/calls/ScheduleForm";
import { CaptureForm, emptyDraft } from "@/components/calls/CaptureForm";
import { Attention } from "@/components/calls/Attention";
import { useBrain } from "@/lib/brain/BrainProvider";
import { sb, invoke } from "@/lib/supabase";
import { must, useLoad } from "@/lib/app/useLoad";
import { nameOf, useClients, type Scheduled } from "@/lib/app/data";
import { fmtDate, fmtDateTime, friendly, typeLabel } from "@/lib/app/fmt";

type Sub = "upcoming" | "calls" | "record" | "attention" | "digests";
const SUBS: [Sub, string][] = [["upcoming", "Upcoming"], ["calls", "Calls"], ["record", "Record a note"], ["attention", "Needs attention"], ["digests", "Digests"]];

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
  const [draft, setDraft] = useState(emptyDraft);

  return (
    <>
      <Header />
      <main className="page">
        <PageHead kicker="CALLS & NOTES" title="Calls">
          <button className="hud-btn on" onClick={() => setSched({ open: true, call: null })}>+ SCHEDULE A CALL</button>
        </PageHead>
        <Seg label="Calls view" value={sub} options={SUBS} onChange={setSub} />
        {sub === "upcoming" && <Upcoming onEdit={(call) => setSched({ open: true, call })} />}
        {sub === "calls" && <CallsList />}
        {sub === "record" && (
          <HudPanel title="RECORD A NOTE">
            <CaptureForm clients={clients.data ?? []} draft={draft} setDraft={setDraft}
              onSaved={(m) => { setDraft(emptyDraft()); pushToast({ level: "info", title: m }); dataChanged(); }} />
          </HudPanel>
        )}
        {sub === "attention" && <Attention />}
        {sub === "digests" && <Digests />}
      </main>
      <Drawer open={sched.open} onClose={() => setSched({ open: false, call: null })} title={sched.call ? "EDIT SCHEDULED CALL" : "SCHEDULE A CALL"}>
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
    <HudPanel title="UPCOMING" readout={q.data ? `${q.data.length} SCHEDULED` : undefined}>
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
              {s.client_id && <Link className="hud-btn" href={`/clients/?id=${s.client_id}#brief`}>PRE-CALL BRIEF</Link>}
              <button className="hud-btn" onClick={() => onEdit(s)}>EDIT</button>
              <button className="hud-btn" onClick={() => void cancel(s)}>CANCEL</button>
            </span>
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
        {(f.client || f.tag || f.from || f.to) && <button className="hud-btn" onClick={() => setF({ client: "", tag: "", from: "", to: "" })}>CLEAR</button>}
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
                <ExtLink url={n.sources?.url}>▶ recording</ExtLink>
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
  const { pushToast, dataChanged } = useBrain();
  const [running, setRunning] = useState(false);
  const q = useLoad(async () => must(await sb().from("digests").select("*").order("period_start", { ascending: false }).limit(200)) as unknown as Digest[], []);

  async function runWeekly() {
    setRunning(true);
    const r = await invoke("weekly-review", {});
    setRunning(false);
    if (!r.ok) return pushToast({ level: "warn", title: "Weekly review not written", body: friendly(r.message) });
    pushToast({ level: "info", title: "Weekly review written" });
    dataChanged();
  }

  return (
    <HudPanel title="DIGESTS" readout={<button className="hud-btn" onClick={() => void runWeekly()} disabled={running}>{running ? "RUNNING…" : "RUN WEEKLY REVIEW"}</button>}>
      <ErrorLine>{q.error}</ErrorLine>
      {q.loading && <Loading />}
      {q.data?.length === 0 && <p className="empty">No digests yet. The nightly job writes one each day.</p>}
      <div className="list">{q.data?.map((d) => <DigestItem key={d.id} d={d} />)}</div>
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
