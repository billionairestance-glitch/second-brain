"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useMemo, useRef, useState, type CSSProperties, type FormEvent } from "react";
import { HudPanel } from "@/components/hud/HudPanel";
import { Avatar, Drawer, ErrorLine, Loading, PageHead } from "@/components/ui/ui";
import { ClientForm, ProjectForm } from "@/components/tasks/forms";
import { PreCallBrief } from "@/components/clients/Brief";
import { useBrain } from "@/lib/brain/BrainProvider";
import { isOwnerAttendee } from "@/lib/brain/hooks";
import { sb } from "@/lib/supabase";
import { must, useLoad } from "@/lib/app/useLoad";
import { useClients, type Client } from "@/lib/app/data";
import { count, fmtDate, plain } from "@/lib/app/fmt";

export default function ClientsPage() {
  return <Suspense fallback={<main className="page pg"><Loading /></main>}><Clients /></Suspense>;
}

const chipOf = (status: string) => (status === "active" ? " ok" : status === "lead" ? " acc" : "");

/** Every client on the left by calls together; the picked one (?id=) on the right. */
function Clients() {
  const params = useSearchParams(), id = params.get("id"), apply = params.get("apply"), brief = params.has("brief");
  const clients = useClients();
  const { snap, pushToast, dataChanged } = useBrain();
  const router = useRouter();
  const right = useRef<HTMLDivElement>(null);
  const [adding, setAdding] = useState(false);
  const rows = useMemo(() => (clients.data ?? []).map((c) => ({ c, n: snap?.calls.filter((x) => x.client_id === c.id).length ?? 0 }))
    .sort((a, b) => b.n - a.n || a.c.name.localeCompare(b.c.name)), [clients.data, snap]);
  const c = id ? rows.find((x) => x.c.id === id)?.c : rows[0]?.c;
  const top = Math.max(1, ...rows.map((x) => x.n)), active = rows.filter((x) => x.c.status === "active").length;
  return (
    <main className="page pg">
      <PageHead title="Clients" sub={clients.data && `${count(rows.length, "client")}, ${active} active. Pick one to see its calls, projects and pre-call brief.`}>
        <button className="hud-btn pri" onClick={() => setAdding(true)}>+ Add client</button>
      </PageHead>
      <ErrorLine>{clients.error}</ErrorLine>
      {clients.loading && <Loading />}
      {clients.data && (
        <div className="people">
          <div className="card rise" style={{ "--i": 1 } as CSSProperties}>
            <div className="card-h"><span className="lbl">Everyone</span><span className="muted">by calls together</span></div>
            {rows.length === 0 && <p className="empty">No clients yet. Use “+ Add client”, or record a note with a client name.</p>}
            {rows.map(({ c: x, n }, i) => (
              <button key={x.id} className={`pp${x.id === c?.id ? " on" : ""}`} aria-pressed={x.id === c?.id} style={{ "--i": i } as CSSProperties} onClick={() => {
                router.replace(`/clients/?id=${x.id}`, { scroll: false });
                if (matchMedia("(max-width: 900px)").matches) right.current?.scrollIntoView({ block: "start", behavior: "smooth" });
              }}>
                <Avatar name={x.name} />
                <span className="pp-m"><b>{x.name}</b><small>{[x.company !== x.name && x.company, x.status].filter(Boolean).join(" · ")}</small></span>
                <span className="pp-bar"><i style={{ width: `${(n / top) * 100}%` }} /></span><span className="mono" title={count(n, "call")}>{n}</span>
              </button>
            ))}
          </div>
          <div ref={right} style={{ minWidth: 0, scrollMarginTop: 12 }}>
            {id && !c && <div className="card"><p className="empty">Client not found.</p></div>}
            {c && <ClientDetail key={apply || brief ? params.toString() : c.id} c={c} clients={clients.data} apply={apply} brief={brief} />}
          </div>
        </div>
      )}
      <Drawer open={adding} onClose={() => setAdding(false)} title="Add client">
        {adding && (
          <ClientForm clients={clients.data ?? []}
            onDone={(newId, name) => { setAdding(false); pushToast({ level: "info", title: `Client added: ${name}` }); dataChanged(); router.push(`/clients/?id=${newId}`); }} />
        )}
      </Drawer>
    </main>
  );
}

/** `apply` = a framework to offer for this client, `brief` = open the pre-call brief (both from a notification). */
function ClientDetail({ c, clients, apply, brief }: { c: Client; clients: Client[]; apply: string | null; brief: boolean }) {
  const { snap, openNote, pushToast, dataChanged } = useBrain();
  const [pf, setPf] = useState(false);
  const [editing, setEditing] = useState(false);
  const projects = useLoad(async () => {
    const ps = must(await sb().from("projects").select("*").eq("client_id", c.id).order("name"));
    const counts = ps.length ? must(await sb().from("tasks").select("project_id, status").in("project_id", ps.map((p) => p.id))) : [];
    return ps.map((p) => {
      const pt = counts.filter((t) => t.project_id === p.id);
      return { ...p, total: pt.length, open: pt.filter((t) => t.status !== "done").length };
    });
  }, [c.id]);
  const timeline = useLoad(async () => must(await sb().from("v_client_timeline").select("*").eq("client_id", c.id).order("event_date", { ascending: false }).limit(100)), [c.id]);

  const calls = snap?.calls.filter((x) => x.client_id === c.id) ?? [];
  const next = snap?.scheduled.filter((x) => x.client_id === c.id).length ?? 0;
  const seen = new Map<string, number>();
  for (const x of calls) for (const a of x.attendees) if (a.name && snap && !isOwnerAttendee(a, snap.aliases, snap.userEmail)) seen.set(a.name, (seen.get(a.name) ?? 0) + 1);
  const people = [...seen].sort((a, b) => b[1] - a[1]).map(([n]) => n);
  const tasks = snap?.tasks.filter((t) => t.client_id === c.id) ?? [];
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Belgrade" }).format(new Date());
  const late = tasks.filter((t) => t.due_date && t.due_date < today).length;
  const live = projects.data?.filter((p) => p.status !== "done") ?? [];
  const last = calls.map((x) => snap?.notes.find((n) => n.id === x.note_id)).find((n) => n?.summary);

  return (
    <div className="stack">
      <div className="card person rise" style={{ "--i": 2 } as CSSProperties}>
        <div className="pr-h"><Avatar name={c.name} lg />
          <div><h2>{c.name}</h2><p className="muted">{[c.company !== c.name && c.company, c.industry, `${count(calls.length, "call")} together`].filter(Boolean).join(" · ")}</p></div>
          <button className="hud-btn sm" onClick={() => setEditing(true)}>Edit client</button></div>
        <span className="lbl">Timeline</span>
        <ErrorLine>{timeline.error}</ErrorLine>
        {timeline.loading && <Loading />}
        {timeline.data?.length === 0 && <p className="empty">Nothing yet for this client.</p>}
        <div className={`tl${(timeline.data?.length ?? 0) > 8 ? " scroll" : ""}`}>
          {timeline.data?.map((r, i) => (
            <button key={`${r.note_id}-${i}`} className="tl-i" style={{ animationDelay: `${Math.min(i, 12) * 60}ms` }} disabled={!r.note_id} title={r.summary ? plain(r.summary).slice(0, 300) : undefined} onClick={() => r.note_id && openNote(r.note_id)}>
              <span className="tl-d">{fmtDate(r.event_date)}</span><span className="tl-dot" aria-hidden />
              <span>{r.title}{r.event_type === "framework_applied" && <span className="muted"> · framework applied</span>}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="card rise" style={{ "--i": 3 } as CSSProperties}>
        <div className="card-h"><span className="lbl">Client</span><span className={`chip${chipOf(c.status)}`}>{c.status}</span></div>
        <h3 className="h3">{c.company || c.name}</h3>
        {c.notes && <p className={c.notes.length > 320 ? "dt-sum scrolls" : "muted"} tabIndex={c.notes.length > 320 ? 0 : undefined} style={{ marginTop: 6, whiteSpace: "pre-wrap" }}>{c.notes}</p>}
        <div className="kv">
          <div><small>{people.length > 1 ? "Contacts" : "Contact"}</small><b>{people.slice(0, 3).join(", ") || "None recorded"}{people.length > 3 && ` +${people.length - 3}`}</b></div>
          <div><small>Calls</small><b>{calls.length}{next > 0 && ` + ${next} coming up`}</b></div>
          <div><small>{live.length > 1 ? "Projects" : "Project"}</small><b>{live.map((p) => p.name).join(", ") || "None active"}</b></div>
          <div><small>Open tasks</small><b>{tasks.length}{late > 0 && ` · ${late} overdue`}</b></div>
        </div>
        {last && <><span className="lbl">Last call</span><p className="dt-sum long" style={{ margin: "8px 0 14px" }}>{plain(last.summary!)}</p></>}
        <PreCallBrief c={c} show={brief} />
        <div className="acts"><Link className="hud-btn" href={`/calls/?client=${c.id}#calls`}>Open calls</Link><Link className="hud-btn ghost" href={`/tasks/?client=${c.id}`}>Open tasks</Link></div>
      </div>

      <HudPanel title="Projects" readout={<button className="hud-btn" onClick={() => setPf(true)}>+ New project</button>}>
        <ErrorLine>{projects.error}</ErrorLine>
        {projects.data?.length === 0 && <p className="empty">No projects for this client.</p>}
        {projects.data?.map((p) => (
          <Link key={p.id} className="mini-task" href={`/tasks/?project=${p.id}`}><span className={`dt ${p.status === "done" ? "ok" : p.status === "paused" ? "warn" : "acc"}`} />{p.name}<small>{p.total - p.open} of {p.total} done{p.end_date ? ` · ends ${fmtDate(p.end_date)}` : ""}</small></Link>
        ))}
      </HudPanel>

      <AppliedFrameworks c={c} apply={apply} />

      <Drawer open={editing} onClose={() => setEditing(false)} title="Edit client">
        {editing && <ClientForm client={c} clients={clients} onDone={(_, name) => { setEditing(false); pushToast({ level: "info", title: `Client saved: ${name}` }); dataChanged(); }} />}
      </Drawer>
      <Drawer open={pf} onClose={() => setPf(false)} title="New project">
        <ProjectForm project={null} clientId={c.id} clients={clients} onDone={(m) => { setPf(false); pushToast({ level: "info", title: m }); dataChanged(); }} />
      </Drawer>
    </div>
  );
}

type Applied = { framework_id: string; applied_at: string; notes: string | null; frameworks: { name: string; note_id: string | null } | null };

/** Frameworks used with this client (client_frameworks). Feeds the Library's usage counts and the client timeline. */
function AppliedFrameworks({ c, apply }: { c: Client; apply: string | null }) {
  const { pushToast, dataChanged, openNote } = useBrain();
  const [open, setOpen] = useState(!!apply);
  const q = useLoad(async () => must(await sb().from("client_frameworks").select("framework_id, applied_at, notes, frameworks(name, note_id)")
    .eq("client_id", c.id).order("applied_at", { ascending: false })) as unknown as Applied[], [c.id]);
  const fws = useLoad(async () => must(await sb().from("frameworks").select("id, name").order("name")), []);
  return (
    <HudPanel title="Frameworks applied" readout={<button className="hud-btn" onClick={() => setOpen(true)} disabled={!fws.data?.length}>+ Apply framework</button>}>
      <ErrorLine>{q.error}</ErrorLine>
      {fws.data?.length === 0 && <p className="empty">No frameworks in the Library yet. Add one there first.</p>}
      {q.data?.length === 0 && !!fws.data?.length && <p className="empty">No frameworks applied to this client yet.</p>}
      <div className="list">
        {q.data?.map((a) => (
          <div key={a.framework_id} className="row-item">
            <button className="title" onClick={() => a.frameworks?.note_id && openNote(a.frameworks.note_id)}>{a.frameworks?.name}</button>
            <span className="meta"><span>applied {fmtDate(a.applied_at)}</span></span>
            {a.notes && <span className="excerpt clamp">{a.notes}</span>}
          </div>
        ))}
      </div>
      <Drawer open={open} onClose={() => setOpen(false)} title="Apply framework">
        {open && <ApplyFrameworkForm c={c} first={apply} frameworks={fws.data ?? []} applied={q.data ?? []}
          onDone={(name) => { setOpen(false); pushToast({ level: "info", title: `${name} applied to ${c.name}` }); dataChanged(); }} />}
      </Drawer>
    </HudPanel>
  );
}

function ApplyFrameworkForm({ c, first, frameworks, applied, onDone }: { c: Client; first: string | null; frameworks: { id: string; name: string }[]; applied: Applied[]; onDone: (name: string) => void }) {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Belgrade" }).format(new Date());
  const [v, setV] = useState({ fw: first ?? "", date: today, notes: "" });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const again = applied.find((a) => a.framework_id === v.fw);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      must(await sb().from("client_frameworks").upsert({ client_id: c.id, framework_id: v.fw, applied_at: v.date, notes: v.notes.trim() || null }, { onConflict: "client_id,framework_id" }).select("framework_id"));
      onDone(frameworks.find((f) => f.id === v.fw)?.name ?? "Framework");
    } catch (err) {
      setBusy(false);
      setMsg(err instanceof Error ? err.message : String(err));
    }
  }
  return (
    <form className="stack form" onSubmit={submit}>
      <label className="field"><span className="micro">Framework</span>
        <select required value={v.fw} onChange={(e) => setV({ ...v, fw: e.target.value })} autoFocus><option value="">Choose a framework…</option>{frameworks.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select>
      </label>
      {again && <p className="notice">Already applied on {fmtDate(again.applied_at)}. Saving updates that date and note.</p>}
      <label className="field"><span className="micro">Applied on</span><input type="date" required value={v.date} onChange={(e) => setV({ ...v, date: e.target.value })} /></label>
      <label className="field"><span className="micro">Note (optional)</span><textarea rows={3} value={v.notes} onChange={(e) => setV({ ...v, notes: e.target.value })} placeholder="How it was used, outcome…" /></label>
      <div className="frow"><button className="hud-btn pri" disabled={busy || !v.fw}>{busy ? "Saving…" : "Apply framework"}</button>{msg && <span className="c-err">{msg}</span>}</div>
    </form>
  );
}
