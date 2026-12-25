"use client";
import Link from "next/link";
import { useState } from "react";
import { sb } from "@/lib/supabase";
import { useBrain } from "@/lib/brain/BrainProvider";
import { must, useLoad } from "@/lib/app/useLoad";
import { fmtDateTime } from "@/lib/app/fmt";
import { useAgentTick } from "@/lib/agents/live";
import { bossOf, firstMessage, LEVELS, levelsFor, routineMessage, STATUS, statusOf, type Agent, type Department, type Level, type Team } from "@/lib/agents/team";
import { Loading } from "@/components/ui/ui";
import { Icon, ICON } from "@/components/hud/icons";
import { ActionCard, Back, Copy, ROBOT, tint, why } from "./parts";

export function Legend() {
  return (
    <>
      <span className="lbl">Legend</span>
      <div className="ag-leg">
        <span><i className="k-hub" />Department</span><span><i className="k-ag" />AI agent</span><span><i className="k-job" />Job</span>
        <span><i className="k-tool" />Tool or data</span><span><i className="k-hd" />Head</span><span><i className="k-you" />You</span>
        <span><i className="k-plan" />Not connected</span><span><i className="k-on" />Connected</span><span><i className="k-quiet" />Not seen for 2 days</span><span><i className="k-pause" />Paused</span>
      </div>
    </>
  );
}

/** Bots that connected without naming a department. */
export function NewArrivals({ team, onPick, onPlaced }: { team: Team; onPick: (a: Agent) => void; onPlaced: (dept: string, agent: string) => void }) {
  const [err, setErr] = useState("");
  const list = team.agents.filter((a) => !a.department_id), teams = team.departments.filter((d) => d.key !== "lead");
  if (!list.length) return null;
  async function place(a: Agent, dept: string) {
    if (!dept) return;
    setErr("");
    const r = await sb().from("agents").update({ department_id: dept, is_new: false }).eq("id", a.id);
    if (r.error) return setErr(why(r.error));
    onPlaced(dept, a.id);
  }
  return (
    <section className="ag-arr" aria-label="New arrivals">
      <span className="lbl">New arrivals</span>
      {list.map((a) => (
        <div key={a.id}>
          <button type="button" className="linkish" onClick={() => onPick(a)}>{a.name}</button>
          <select aria-label={`Place ${a.name} in a department`} value="" onChange={(e) => void place(a, e.target.value)}>
            <option value="">Place in…</option>
            {teams.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
        </div>
      ))}
      {!teams.length && <p className="ag-hint">Add a department first, then place them in it.</p>}
      {err && <p className="ag-err" role="alert">{err}</p>}
    </section>
  );
}

export function Directory({ team, onDept, onAgent, onNew }: { team: Team; onDept: (d: Department) => void; onAgent: (a: Agent) => void; onNew: () => void }) {
  return (
    <>
      <span className="lbl">Directory</span>
      {team.departments.map((d) => {
        const list = team.agents.filter((a) => a.department_id === d.id);
        return (
          <div key={d.id} className="ag-dg" style={tint(d.color)}>
            <button type="button" className="ag-dh" onClick={() => onDept(d)}><i aria-hidden />{d.name}<small>{list.length}<span className="sr-only"> agents</span></small></button>
            {list.map((a) => {
              const s = statusOf(a, team.at);
              return <button key={a.id} type="button" className="ag-di" onClick={() => onAgent(a)}><span>{a.name}{a.is_new && <em className="ag-newchip">New</em>}</span>{s !== "planned" ? <small><i className={`ag-dot ${s}`} aria-hidden />{STATUS[s][0]}</small> : <span className="sr-only">, not connected</span>}</button>;
            })}
          </div>
        );
      })}
      <button type="button" className="ag-new" onClick={onNew}><Icon d={ICON.plus} size={14} />Add a department</button>
    </>
  );
}

const PAGE = 10;
type Conn = { key: string; type: string; id: string; name: string; reads: boolean; wrote: boolean };
const TYPE: Record<string, string> = { note: "Note", call: "Call", client: "Client", framework: "Framework", offer: "Offer", project: "Project", task: "Task" };

/** What this agent's logged work touched, newest first, with the current names. */
async function loadLinks(agent: string): Promise<Conn[]> {
  const db = sb();
  const rows = must(await db.from("agent_links").select("entity_type, entity_id, direction, created_at, agent_actions!inner(agent_id)").eq("agent_actions.agent_id", agent).order("created_at", { ascending: false }).limit(60));
  const ids = (t: string) => [...new Set(rows.filter((r) => r.entity_type === t).map((r) => r.entity_id))];
  const get = async (t: string, run: (list: string[]) => PromiseLike<{ data: { id: string; name: string }[] | null; error: { message: string } | null }>) => (ids(t).length ? must(await run(ids(t))).map((x) => [`${t}:${x.id}`, x.name] as const) : []);
  const names = new Map<string, string>((await Promise.all([
    get("note", (l) => db.from("notes").select("id, name:title").in("id", l)),
    get("client", (l) => db.from("clients").select("id, name").in("id", l)),
    get("framework", (l) => db.from("frameworks").select("id, name").in("id", l)),
    get("offer", (l) => db.from("offers").select("id, name").in("id", l)),
    get("project", (l) => db.from("projects").select("id, name").in("id", l)),
    get("task", (l) => db.from("tasks").select("id, name:title").in("id", l)),
  ])).flat());
  const calls = new Map<string, { note: string | null; title: string }>();
  if (ids("call").length) for (const c of must(await db.from("calls").select("id, note_id, notes(title)").in("id", ids("call")))) calls.set(c.id, { note: c.note_id, title: c.notes?.title ?? "Call" });
  const out = new Map<string, Conn>();
  for (const r of rows) {
    const key = `${r.entity_type}:${r.entity_id}`, call = calls.get(r.entity_id), name = r.entity_type === "call" ? call?.title : names.get(key);
    if (!name) continue;
    const c = out.get(key) ?? { key, type: r.entity_type, id: call ? call.note ?? "" : r.entity_id, name, reads: false, wrote: false };
    if (r.direction === "wrote") c.wrote = true; else c.reads = true;
    out.set(key, c);
  }
  return [...out.values()].slice(0, 12);
}
const hrefOf = (c: Conn) => c.type === "call" ? (c.id ? `/calls/?note=${c.id}` : "/calls/") : c.type === "client" ? `/clients/?id=${c.id}` : c.type === "project" ? `/tasks/?project=${c.id}&open=1` : c.type === "task" ? `/tasks/?task=${c.id}` : "/library/";
const REACH: [permission: string, name: string, about: string, href: string][] = [
  ["read_calls", "Calls", "Calls and transcripts", "/calls/"], ["read_library", "Library", "Offers and frameworks", "/library/"], ["read_clients", "Clients", "Client records", "/clients/"],
];

function Connections({ team, agent }: { team: Team; agent: Agent }) {
  const { openNote } = useBrain();
  const tick = useAgentTick(["agent_actions"], 800);
  const q = useLoad(() => loadLinks(agent.id), [agent.id, tick]);
  const io = (c: Conn) => (c.reads && c.wrote ? "reads and writes" : c.wrote ? "wrote" : "read");
  if (q.error) return <><span className="lbl">Connected to</span><p className="ag-err" role="alert">{q.error}</p></>;
  if (!q.data) return <><span className="lbl">Connected to</span><Loading /></>;
  if (q.data.length) return (
    <>
      <span className="lbl">Connected to</span>
      <div className="conn">
        {q.data.map((c) => {
          const inner = <><b>{TYPE[c.type] ?? c.type}</b><span>{c.name}</span><small>{io(c)}</small></>;
          return c.type === "note" ? <button key={c.key} type="button" className="conn-r" onClick={() => openNote(c.id)}>{inner}</button> : <Link key={c.key} className="conn-r" href={hrefOf(c)}>{inner}</Link>;
        })}
      </div>
    </>
  );
  const can = REACH.filter(([p]) => team.permissions.some((x) => x.agent_id === agent.id && x.permission === p && x.level === "allow"));
  return (
    <>
      <span className="lbl">Can reach <small>(from its permissions, nothing used yet)</small></span>
      <div className="conn">
        {can.map(([p, k, v, href]) => <Link key={p} className="conn-r" href={href}><b>{k}</b><span>{v}</span><small>may read</small></Link>)}
        {!can.length && <p className="ag-hint">Only its own notes. Open more under Permissions.</p>}
      </div>
    </>
  );
}

function Activity({ agent, onDone }: { agent: Agent; onDone: () => void }) {
  const [n, setN] = useState(PAGE);
  const tick = useAgentTick(["agent_actions", "agent_runs"]);
  const q = useLoad(async () => {
    const db = sb();
    const [actions, run] = await Promise.all([
      db.from("agent_actions").select("*", { count: "exact" }).eq("agent_id", agent.id).order("created_at", { ascending: false }).range(0, n - 1),
      db.from("agent_runs").select("status, summary, error, started_at, finished_at").eq("agent_id", agent.id).order("started_at", { ascending: false }).limit(1).then(must),
    ]);
    return { list: must(actions), total: actions.count ?? 0, run: run[0] };
  }, [agent.id, n, tick]);
  const r = q.data?.run;
  return (
    <>
      <span className="lbl">Recent activity</span>
      {q.error && <p className="ag-err" role="alert">{q.error}</p>}
      {!q.data && !q.error && <Loading />}
      {r && <p className="ag-run"><span className={`chip ${r.status === "done" ? "ok" : r.status === "failed" ? "err" : "acc"}`}>{r.status === "done" ? "Last run finished" : r.status === "failed" ? "Last run failed" : "Running now"}</span>{(r.error || r.summary) && <span>{r.error || r.summary}</span>}</p>}
      {q.data && !q.data.list.length && <div className="ag-empty"><b>Nothing logged yet</b><p>Runs, results and your approvals appear here once this agent reports in.</p></div>}
      {q.data?.list.map((a) => <ActionCard key={a.id} a={a} onDone={() => { q.reload(); onDone(); }} />)}
      {q.data && q.data.total > q.data.list.length && <button type="button" className="hud-btn sm" onClick={() => setN(n + PAGE)}>Show more ({q.data.total - q.data.list.length})</button>}
    </>
  );
}

function Permissions({ team, agent, reload }: { team: Team; agent: Agent; reload: () => void }) {
  const [err, setErr] = useState(""), [sent, setSent] = useState<Record<string, Level>>({});
  async function change(permission: string, level: Level) {
    setErr(""); setSent({ ...sent, [permission]: level });
    const r = await sb().from("agent_permissions").update({ level }).eq("agent_id", agent.id).eq("permission", permission);
    if (r.error) { setErr(why(r.error)); setSent((s) => { const n = { ...s }; delete n[permission]; return n; }); }
    reload();
  }
  return (
    <>
      <span className="lbl">Permissions <small>(only you can change them)</small></span>
      <div className="perm">
        {team.permissions.filter((p) => p.agent_id === agent.id).map((p) => {
          const level = (sent[p.permission] ?? p.level) as Level, can = levelsFor(agent, p.permission), options = can.includes(level) ? can : [level, ...can], [label, chip] = LEVELS[level];
          return (
            <div key={p.permission} className="perm-r"><span>{p.label}</span>
              {options.length < 2 ? <span className={`chip ${chip}`}>{label}</span> : (
                <select className={`chip ${chip}`} aria-label={p.label} value={level} onChange={(e) => void change(p.permission, e.target.value as Level)}>
                  {options.map((o) => <option key={o} value={o}>{LEVELS[o][0]}</option>)}
                </select>
              )}
            </div>
          );
        })}
      </div>
      {err && <p className="ag-err" role="alert">{err}</p>}
    </>
  );
}

export function RecordPanel({ team, agent, onBack, onEdit, onRemoved, reload, backLabel = "Directory" }: { team: Team; agent: Agent; onBack: () => void; onEdit: () => void; onRemoved: () => void; reload: () => void; backLabel?: string }) {
  const { pushToast } = useBrain();
  const [err, setErr] = useState("");
  const dept = team.departments.find((d) => d.id === agent.department_id), s = statusOf(agent, team.at), [label, chip] = STATUS[s];
  const by = agent.created_by_agent_id ? team.names.get(agent.created_by_agent_id) ?? "a bot" : null;
  async function save(change: { retired_at?: string; state?: string }, done: () => void) {
    setErr("");
    const r = await sb().from("agents").update(change).eq("id", agent.id);
    if (r.error) return setErr(why(r.error));
    done(); reload();
  }
  const remove = () => {
    if (!window.confirm(`Remove ${agent.name}? It leaves the map and its bot is refused from now on. What it logged is kept.`)) return;
    void save({ retired_at: new Date().toISOString() }, () => { pushToast({ level: "info", title: `${agent.name} removed` }); onRemoved(); });
  };
  return (
    <div className="ag-det" style={tint(dept?.color ?? "#8b7cff")}>
      <Back onClick={onBack}>{backLabel}</Back>
      <div className="ag-dt"><i aria-hidden><Icon d={ROBOT} size={28} /></i><div><h2>{agent.name}</h2><p>{dept ? `Reports to ${bossOf(team, agent)}` : "New arrival, no department yet"}</p></div></div>
      <div className="ag-st">
        <span className={`chip ${chip}`}>{label}</span>{agent.is_new && <span className="chip acc">New</span>}<span className="grow" />
        <button type="button" className="hud-btn sm" onClick={onEdit}>Edit</button>
      </div>
      {agent.other_chat_at && <p className="ag-hint">Also used from another Grok chat ({fmtDateTime(agent.other_chat_at)}). If that was not you, check it in Grok.</p>}
      {by && <p className="ag-hint">Created by {by}{agent.reason ? `: “${agent.reason}”` : "."}</p>}
      {err && <p className="ag-err" role="alert">{err}</p>}
      <span className="lbl">Purpose</span><p className="ag-p">{agent.purpose || "No description yet."}</p>
      <span className="lbl">Jobs</span>{agent.jobs.length ? <ul className="ag-jl">{agent.jobs.map((j) => <li key={j}>{j}</li>)}</ul> : <p className="ag-p">No jobs yet.</p>}
      <div className="kv">
        <div><small>Department</small><b>{dept?.name ?? "None yet"}</b></div><div><small>Runs on</small><b>{agent.runs_on}</b></div>
        <div><small>Cadence</small><b>{agent.cadence}</b></div><div><small>Last run</small><b>{agent.last_run_at ? fmtDateTime(agent.last_run_at) : "Not yet"}</b></div>
      </div>
      <div className="ag-copies">
        <Copy text={firstMessage(team, agent)} name={`Copy first message for ${agent.name}`} pri={agent.state === "planned"}>Copy first message</Copy>
        {agent.state === "connected" && <Copy text={routineMessage(agent)} name={`Copy routine for ${agent.name}`}>Copy routine</Copy>}
      </div>
      <Permissions key={agent.id} team={team} agent={agent} reload={reload} />
      <Connections team={team} agent={agent} />
      <Activity key={`a${agent.id}`} agent={agent} onDone={reload} />
      <div className="ag-end">
        {agent.state === "paused" ? <button type="button" className="hud-btn sm" onClick={() => void save({ state: agent.first_connected_at ? "connected" : "planned" }, () => undefined)}>Resume agent</button>
          : <button type="button" className="hud-btn sm" onClick={() => void save({ state: "paused" }, () => undefined)}>Pause agent</button>}
        {agent.role === "staff" && <button type="button" className="hud-btn sm ag-rm" onClick={remove}>Remove agent</button>}
      </div>
    </div>
  );
}
