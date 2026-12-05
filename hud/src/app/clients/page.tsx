"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { Header } from "@/components/hud/Header";
import { HudPanel } from "@/components/hud/HudPanel";
import { Badge, Drawer, ErrorLine, ExtLink, Loading, PageHead } from "@/components/ui/ui";
import { ProjectForm } from "@/components/tasks/forms";
import { BriefView, type BriefData } from "@/components/clients/Brief";
import { useBrain } from "@/lib/brain/BrainProvider";
import { invoke, sb } from "@/lib/supabase";
import { must, useLoad } from "@/lib/app/useLoad";
import { useClients, useProjects, type Client } from "@/lib/app/data";
import { fmtDate, friendly } from "@/lib/app/fmt";

export default function ClientsPage() {
  return (
    <>
      <Header />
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
  return (
    <main className="page">
      <PageHead kicker="RELATIONSHIPS" title={c ? c.name : "Clients"}>
        {id && <Link className="hud-btn" href="/clients/">◂ ALL CLIENTS</Link>}
      </PageHead>
      <ErrorLine>{clients.error}</ErrorLine>
      {clients.loading && <Loading />}
      {!id && clients.data && (
        <HudPanel title="CLIENTS" readout={`${clients.data.length}`}>
          {clients.data.length === 0 && <p className="empty">No clients yet. They&apos;re created when you record a note with a client name.</p>}
          <div className="list">
            {clients.data.map((x) => {
              const np = projects.data?.filter((p) => p.client_id === x.id).length ?? 0;
              return (
                <div key={x.id} className="row-item">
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
    </main>
  );
}

function ClientDetail({ c, clients }: { c: Client; clients: Client[] }) {
  const { openNote, pushToast, dataChanged } = useBrain();
  const [brief, setBrief] = useState<{ busy: boolean; data: BriefData | null; err: string | null }>({ busy: false, data: null, err: null });
  const [withAi, setWithAi] = useState(true);
  const [pf, setPf] = useState(false);
  const projects = useLoad(async () => {
    const ps = must(await sb().from("projects").select("*").eq("client_id", c.id).order("name"));
    const counts = ps.length ? must(await sb().from("tasks").select("project_id, status").in("project_id", ps.map((p) => p.id))) : [];
    return ps.map((p) => {
      const pt = counts.filter((t) => t.project_id === p.id);
      return { ...p, total: pt.length, open: pt.filter((t) => t.status !== "done").length };
    });
  }, [c.id]);
  const timeline = useLoad(async () => must(await sb().from("v_client_timeline").select("*").eq("client_id", c.id).limit(100)), [c.id]);

  async function runBrief() {
    setBrief({ busy: true, data: null, err: null });
    const r = await invoke<BriefData>("pre-call-brief", { client_id: c.id, include_brief: withAi });
    setBrief(r.ok ? { busy: false, data: r.data, err: null } : { busy: false, data: null, err: friendly(r.message) });
  }

  return (
    <div className="stack">
      <HudPanel title="CLIENT" readout={<Badge kind={c.status === "active" ? "ok" : "neutral"}>{c.status}</Badge>}>
        <div className="meta">{c.company && <span>{c.company}</span>}{c.industry && <span>{c.industry}</span>}</div>
        {c.notes && <p className="muted">{c.notes}</p>}
        <div className="frow">
          <button className="hud-btn on" disabled={brief.busy} onClick={() => void runBrief()}>{brief.busy ? "BUILDING…" : "PRE-CALL BRIEF"}</button>
          <label className="inline check"><input type="checkbox" className="chk" checked={withAi} onChange={(e) => setWithAi(e.target.checked)} /> Include AI summary</label>
        </div>
        {brief.err && <p className="notice">{brief.err}</p>}
        {brief.data && <BriefView b={brief.data} />}
      </HudPanel>

      <HudPanel title="PROJECTS" readout={<button className="hud-btn" onClick={() => setPf(true)}>+ NEW PROJECT</button>}>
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

      <HudPanel title="TIMELINE" readout={timeline.data ? `${timeline.data.length}` : undefined}>
        <ErrorLine>{timeline.error}</ErrorLine>
        {timeline.loading && <Loading />}
        {timeline.data?.length === 0 && <p className="empty">Nothing yet for this client.</p>}
        <div className="list">
          {timeline.data?.map((r, i) => (
            <div key={`${r.note_id}-${i}`} className="row-item">
              <button className="title" onClick={() => r.note_id && openNote(r.note_id)}>{r.title}</button>
              <span className="meta"><span>{fmtDate(r.event_date)}</span><Badge kind="neutral">{r.event_type === "framework_applied" ? "framework applied" : r.source_type}</Badge><ExtLink url={r.source_url} /></span>
              {r.summary && <span className="excerpt clamp">{r.summary}</span>}
            </div>
          ))}
        </div>
      </HudPanel>

      <Drawer open={pf} onClose={() => setPf(false)} title="NEW PROJECT">
        <ProjectForm project={null} clientId={c.id} clients={clients} onDone={(m) => { setPf(false); pushToast({ level: "info", title: m }); dataChanged(); }} />
      </Drawer>
    </div>
  );
}
