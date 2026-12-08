"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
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
