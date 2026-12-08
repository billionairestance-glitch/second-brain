"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState, type FormEvent } from "react";
import { HudPanel } from "@/components/hud/HudPanel";
import { Badge, Drawer, ErrorLine, ExtLink, Loading, PageHead } from "@/components/ui/ui";
import { ClientForm, ProjectForm } from "@/components/tasks/forms";
import { PreCallBrief } from "@/components/clients/Brief";
import { useBrain } from "@/lib/brain/BrainProvider";
import { sb } from "@/lib/supabase";
import { must, useLoad } from "@/lib/app/useLoad";
import { useClients, useProjects, type Client } from "@/lib/app/data";
import { fmtDate } from "@/lib/app/fmt";

export default function ClientsPage() {
  return (
    <>
      <Suspense fallback={<main className="page"><Loading /></main>}>
        <Clients />
      </Suspense>
    </>
  );
}

function Clients() {
  const id = useSearchParams().get("id");
  const clients = useClients();
  const projects = useProjects();
  const c = id ? clients.data?.find((x) => x.id === id) : null;
  const { pushToast, dataChanged } = useBrain();
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  return (
    <main className="page">
      <PageHead kicker="Relationships" title={c ? c.name : "Clients"}>
        {id && <Link className="hud-btn" href="/clients/">◂ All clients</Link>}
        {!id && <button className="hud-btn pri" onClick={() => setAdding(true)}>+ Add client</button>}
      </PageHead>
      <ErrorLine>{clients.error}</ErrorLine>
      {clients.loading && <Loading />}
      {!id && clients.data && (
        <HudPanel title="Clients" readout={`${clients.data.length}`}>
          {clients.data.length === 0 && <p className="empty">No clients yet. Use “+ Add client”, or record a note with a client name.</p>}
          <div className="list">
            {clients.data.map((x) => {
              const np = projects.data?.filter((p) => p.client_id === x.id).length ?? 0;
              return (
                <div key={x.id} className="row-item client-row">
                  <span className="avatar sm" aria-hidden>{initials(x.name)}</span>
                  <Link className="title" href={`/clients/?id=${x.id}`}>{x.name}</Link>
                  <span className="meta">{x.company && <span>{x.company}</span>}<Badge kind={x.status === "active" ? "ok" : "neutral"}>{x.status}</Badge>{np > 0 && <Badge kind="neutral">{np} project(s)</Badge>}</span>
                </div>
              );
            })}
          </div>
        </HudPanel>
      )}
      {id && clients.data && !c && <p className="empty">Client not found.</p>}
      {c && <ClientDetail c={c} clients={clients.data ?? []} />}
      <Drawer open={adding} onClose={() => setAdding(false)} title="Add client">
        {adding && (
          <ClientForm clients={clients.data ?? []}
            onDone={(newId, name) => { setAdding(false); pushToast({ level: "info", title: `Client added: ${name}` }); dataChanged(); router.push(`/clients/?id=${newId}`); }} />
        )}
      </Drawer>
    </main>
  );
}

function ClientDetail({ c, clients }: { c: Client; clients: Client[] }) {
  const { openNote, pushToast, dataChanged } = useBrain();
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
  const timeline = useLoad(async () => must(await sb().from("v_client_timeline").select("*").eq("client_id", c.id).limit(100)), [c.id]);

  return (
    <div className="stack">
      <section className="hud-panel client-hero">
        <span className="avatar" aria-hidden>{initials(c.name)}</span>
        <div style={{ minWidth: 0 }}>
          <div className="meta"><Badge kind={c.status === "active" ? "ok" : "neutral"}>{c.status}</Badge>{c.company && <span>{c.company}</span>}{c.industry && <span>{c.industry}</span>}</div>
          {c.notes && <p className="muted" style={{ margin: "6px 0 0" }}>{c.notes}</p>}
        </div>
        <button className="hud-btn" style={{ marginLeft: "auto", alignSelf: "flex-start" }} onClick={() => setEditing(true)}>Edit client</button>
      </section>

      <PreCallBrief c={c} />

      <HudPanel title="Projects" readout={<button className="hud-btn" onClick={() => setPf(true)}>+ New project</button>}>
        <ErrorLine>{projects.error}</ErrorLine>
        {projects.data?.length === 0 && <p className="empty">No projects for this client.</p>}
        <div className="list">
          {projects.data?.map((p) => (
            <div key={p.id} className="row-item">
              <Link className="title" href={`/tasks/?project=${p.id}`}>{p.name}</Link>
              <span className="meta"><Badge kind={p.status === "active" ? "ok" : "neutral"}>{p.status}</Badge>
                {(p.start_date || p.end_date) && <span>{fmtDate(p.start_date) || "…"} → {fmtDate(p.end_date) || "…"}</span>}
                <span>{p.open} open / {p.total} task(s)</span></span>
              {p.description && <span className="excerpt clamp">{p.description}</span>}
            </div>
          ))}
        </div>
      </HudPanel>

      <AppliedFrameworks c={c} />

      <HudPanel title="Timeline" readout={timeline.data ? `${timeline.data.length}` : undefined}>
        <ErrorLine>{timeline.error}</ErrorLine>
        {timeline.loading && <Loading />}
        {timeline.data?.length === 0 && <p className="empty">Nothing yet for this client.</p>}
        <div className="tl">
          {timeline.data?.map((r, i) => (
            <div key={`${r.note_id}-${i}`} className="tl-i" style={{ animationDelay: `${Math.min(i, 12) * 40}ms` }}>
              <span className="tl-d">{fmtDate(r.event_date)}</span>
              <span className="tl-dot" aria-hidden />
              <div style={{ minWidth: 0, display: "flex", flexDirection: "column", gap: 4 }}>
                <button className="title linkish" style={{ textAlign: "left" }} onClick={() => r.note_id && openNote(r.note_id)}>{r.title}</button>
                <span className="meta"><Badge kind="neutral">{r.event_type === "framework_applied" ? "framework applied" : r.source_type}</Badge><ExtLink url={r.source_url} /></span>
                {r.summary && <span className="excerpt clamp">{r.summary}</span>}
              </div>
            </div>
          ))}
        </div>
      </HudPanel>

      <Drawer open={editing} onClose={() => setEditing(false)} title="Edit client">
        {editing && <ClientForm client={c} clients={clients} onDone={(_, name) => { setEditing(false); pushToast({ level: "info", title: `Client saved: ${name}` }); dataChanged(); }} />}
      </Drawer>
      <Drawer open={pf} onClose={() => setPf(false)} title="New project">
        <ProjectForm project={null} clientId={c.id} clients={clients} onDone={(m) => { setPf(false); pushToast({ level: "info", title: m }); dataChanged(); }} />
      </Drawer>
    </div>
  );
}

/** Up to two initials from a real client name. */
function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "?";
}

type Applied = { framework_id: string; applied_at: string; notes: string | null; frameworks: { name: string; note_id: string | null } | null };

/** Frameworks used with this client (client_frameworks). Feeds the Library's usage counts and the client timeline. */
function AppliedFrameworks({ c }: { c: Client }) {
  const { pushToast, dataChanged, openNote } = useBrain();
  const [open, setOpen] = useState(false);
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
        {open && <ApplyFrameworkForm c={c} frameworks={fws.data ?? []} applied={q.data ?? []}
          onDone={(name) => { setOpen(false); pushToast({ level: "info", title: `${name} applied to ${c.name}` }); dataChanged(); }} />}
      </Drawer>
    </HudPanel>
  );
}

function ApplyFrameworkForm({ c, frameworks, applied, onDone }: { c: Client; frameworks: { id: string; name: string }[]; applied: Applied[]; onDone: (name: string) => void }) {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Belgrade" }).format(new Date());
  const [v, setV] = useState({ fw: "", date: today, notes: "" });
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
