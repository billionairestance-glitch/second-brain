"use client";
import { useEffect, useRef, useState } from "react";
import { sb } from "@/lib/supabase";
import { useBrain } from "@/lib/brain/BrainProvider";
import { count } from "@/lib/app/fmt";
import { useMedia, useTeam, type Agent, type Department } from "@/lib/agents/team";
import { ErrorLine, Loading, PageHead } from "@/components/ui/ui";
import { AgentMap } from "./AgentMap";
import { AgentDialog, DepartmentDialog } from "./dialogs";
import { ApprovalsDrawer, ConnectDrawer } from "./drawers";
import { Directory, Legend, NewArrivals, RecordPanel } from "./panel";
import { why } from "./parts";

type Open = { kind: "dept"; dept: Department | null } | { kind: "agent"; agent: Agent | null } | { kind: "connect" } | { kind: "approvals" } | null;

export function AgentsPage({ agent: asked, dept, approvals }: { /** record to open, from a link */ agent: string | null; /** department to open, from a link */ dept: string | null; approvals: boolean }) {
  const q = useTeam(), team = q.data, { reload } = q;
  const { pushToast } = useBrain();
  const phone = useMedia("(max-width: 760px)"), calm = useMedia("(prefers-reduced-motion: reduce)"), narrow = useMedia("(max-width: 1180px)");
  const [link, setLink] = useState(asked);
  const [at, setAt] = useState<{ cat: string | null; sel: string | null }>({ cat: dept, sel: null });
  const [choice, setFull] = useState<boolean | null>(null), [open, setOpen] = useState<Open>(approvals ? { kind: "approvals" } : null), [busy, setBusy] = useState(false);
  const [arrived, setArrived] = useState<{ ids: string[]; at: number } | null>(null);

  // in a narrow window the panel lies over the map, so it starts closed there and opens with a record
  const full = choice ?? narrow;

  // the agent a link points to opens as soon as the team is here
  if (link && team) {
    const a = team.agents.find((x) => x.id === link);
    setLink(null);
    if (a) setAt({ cat: a.department_id, sel: a.id });
  }
  // `sel` may be ahead of the data for a moment (just created); then nothing is selected yet
  const sel = team?.agents.find((a) => a.id === at.sel) ?? null, cat = team?.departments.find((d) => d.id === at.cat)?.id ?? null;
  const go = (a: Agent) => { setAt({ cat: a.department_id, sel: a.id }); };
  const back = () => setAt({ cat: null, sel: null });

  // ---------- a bot connected for the first time ----------
  const seen = useRef<Map<string, string | null> | null>(null), here = useRef({ at, phone, calm });
  useEffect(() => { here.current = { at, phone, calm }; });
  useEffect(() => {
    if (!team) return;
    const was = seen.current;
    seen.current = new Map(team.agents.map((a) => [a.id, a.first_connected_at]));
    if (!was) return;
    const fresh = team.agents.filter((a) => a.first_connected_at && !was.get(a.id));
    if (!fresh.length) return;
    const { at: v, phone: list, calm: still } = here.current;
    const onMap = (a: Agent) => !list && !still && !!a.department_id && (!v.cat || v.cat === a.department_id);
    const ids = fresh.filter(onMap).map((a) => a.id);
    const id = setTimeout(() => { if (ids.length) setArrived({ ids, at: Date.now() }); }, 0);
    for (const a of fresh.filter((x) => !onMap(x))) pushToast({ level: "info", title: `${a.name} connected`, body: a.department_id ? undefined : "It needs a department.", action: { label: "Show", run: () => setAt({ cat: a.department_id, sel: a.id }) } });
    return () => clearTimeout(id);
  }, [team, pushToast]);

  // the "New" chip goes away once its record was opened
  const fresh = sel?.is_new ? sel.id : null;
  useEffect(() => { if (fresh) void sb().from("agents").update({ is_new: false }).eq("id", fresh).then(() => undefined); }, [fresh]);

  // Escape steps back one level: record, department, overview
  const esc = useRef(() => {});
  useEffect(() => { esc.current = () => { if (at.sel) setAt({ ...at, sel: null }); else if (at.cat) back(); }; });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || document.querySelector("[role=dialog]") || (e.target as HTMLElement).closest?.("input, textarea, select")) return;
      esc.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  async function starter() {
    setBusy(true);
    const r = await sb().rpc("install_starter_team");
    setBusy(false);
    if (r.error) return pushToast({ level: "error", title: "Team not installed", body: why(r.error) });
    pushToast({ level: "info", title: r.data ? "Your team is here" : "Everyone is already here", body: r.data ? "They are planned. Connect a Grok bot to bring one to life." : undefined });
    reload();
  }
  async function bringBack(d: Department) {
    const r = await sb().from("agents").update({ department_id: d.id }).eq("home_department_id", d.id).eq("role", "staff").is("retired_at", null);
    if (r.error) pushToast({ level: "error", title: "Not moved", body: why(r.error) });
    reload();
  }
  const saved = (id: string, agent?: string) => { setOpen(null); setAt({ cat: id, sel: agent ?? null }); reload(); };

  if (!team) return <main className="page pg ag-page"><PageHead title="Agents" />{q.error ? <ErrorLine>{q.error}</ErrorLine> : <Loading />}</main>;
  const n = team.agents.length, on = team.agents.filter((a) => a.state === "connected").length, wait = team.pending.length, blank = !team.departments.length;
  const first = (
    <div className="ag-first"><h2>Build your AI team</h2><p>Start from a ready-made company of 6 departments, or connect a Grok bot and it appears here by itself.</p>
      <div className="acts"><button type="button" className="hud-btn pri" disabled={busy} onClick={() => void starter()}>{busy ? "Adding…" : "Use the starter team"}</button><button type="button" className="hud-btn" onClick={() => setOpen({ kind: "connect" })}>Connect Grok bots</button></div>
    </div>
  );
  const record = sel && <RecordPanel key={sel.id} team={team} agent={sel} reload={reload} onEdit={() => setOpen({ kind: "agent", agent: sel })} onRemoved={() => setAt({ ...at, sel: null })} onBack={() => setAt({ cat: phone ? null : at.cat, sel: null })} backLabel={phone ? "All agents" : "Directory"} />;
  const arrivals = <NewArrivals team={team} onPick={go} onPlaced={saved} />;
  const directory = <Directory team={team} onAgent={go} onNew={() => setOpen({ kind: "dept", dept: null })} onDept={(d) => { if (!phone) setAt({ cat: d.id, sel: null }); else if (d.key !== "lead") setOpen({ kind: "dept", dept: d }); }} />;

  return (
    <main className="page pg ag-page">
      <div className="ag-dust" aria-hidden><i className="d1" /><i className="d2" /><i className="d3" /><i className="d4" /><i className="d5" /></div>
      <PageHead title="Agents" sub={n ? `${count(n, "AI employee")} in ${count(team.departments.length, "department")}.${on ? ` ${on} connected.` : ""}` : "Your AI employees, live."}>
        {wait > 0 && <button type="button" className="hud-btn sm ag-wait" onClick={() => setOpen({ kind: "approvals" })}>{wait} waiting for you</button>}
        <button type="button" className="hud-btn sm" onClick={() => setOpen({ kind: "connect" })}>Connect Grok bots</button>
        <button type="button" className="hud-btn sm" onClick={() => setOpen({ kind: "dept", dept: null })}>Add a department</button>
        {!blank && <button type="button" className="hud-btn pri sm" onClick={() => setOpen(team.departments.some((d) => d.key !== "lead") ? { kind: "agent", agent: null } : { kind: "dept", dept: null })}>Add an agent</button>}
      </PageHead>
      <ErrorLine>{q.error}</ErrorLine>
      {phone ? (
        <div className="card ag-panel ag-list">{record || <>{blank ? first : null}{arrivals}{!blank && directory}</>}</div>
      ) : (
        <div className={`ag-wrap${full && !(narrow && sel) ? " full" : ""}`}>
          <AgentMap team={team} cat={cat} sel={sel?.id ?? null} full={full && !(narrow && !!sel)} calm={calm} arrived={arrived} first={first}
            onDept={(id) => setAt({ cat: id, sel: null })} onAgent={go} onOverview={back} onFull={() => { if (narrow && sel) setAt({ ...at, sel: null }); setFull(!(full && !(narrow && sel))); }} onEditDept={(d) => setOpen({ kind: "dept", dept: d })} onBringBack={(d) => void bringBack(d)} />
          {(!full || (narrow && sel)) && <aside className="card ag-panel" aria-label="Agent details">{record || <><Legend />{arrivals}{directory}</>}</aside>}
        </div>
      )}
      {open?.kind === "connect" && <ConnectDrawer team={team} reload={reload} onClose={() => setOpen(null)} onStarter={() => void starter()} />}
      {open?.kind === "approvals" && <ApprovalsDrawer team={team} reload={reload} onClose={() => setOpen(null)} onOpen={(a) => { setOpen(null); go(a); }} />}
      {open?.kind === "dept" && <DepartmentDialog team={team} dept={open.dept} onClose={() => setOpen(null)} onSaved={saved} onRemoved={() => { setOpen(null); back(); reload(); }} />}
      {open?.kind === "agent" && <AgentDialog team={team} agent={open.agent} open={cat} onClose={() => setOpen(null)} onSaved={saved} />}
    </main>
  );
}
