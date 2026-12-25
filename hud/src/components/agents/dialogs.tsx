"use client";
import { useState } from "react";
import { sb } from "@/lib/supabase";
import { COLORS, headOf, isLead, TOOLS, type Agent, type Department, type Team } from "@/lib/agents/team";
import { Dialog, tint, why } from "./parts";

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const MAX_AGENTS = 10, MAX_DEPARTMENTS = 8;
type Saved = (id: string, agent?: string) => void;

export function DepartmentDialog({ team, dept, onClose, onSaved, onRemoved }: { team: Team; /** null = a new one */ dept: Department | null; onClose: () => void; onSaved: Saved; onRemoved: () => void }) {
  const staff = team.agents.filter((a) => a.role === "staff");
  const [f, setF] = useState(() => ({
    name: dept?.name ?? "", about: dept?.about ?? "", ids: dept ? staff.filter((a) => a.department_id === dept.id).map((a) => a.id) : [] as string[],
    color: dept?.color ?? (COLORS.find(([c]) => !team.departments.some((d) => d.color.toLowerCase() === c)) ?? COLORS[0])[0],
  }));
  const [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const full = !dept && team.departments.length >= MAX_DEPARTMENTS;
  const set = (o: Partial<typeof f>) => { setF({ ...f, ...o }); setErr(""); };
  const colors = COLORS.some(([c]) => c === f.color) ? COLORS : [[f.color, "Current colour"] as [string, string], ...COLORS];

  async function save() {
    if (full || busy) return;
    const name = f.name.trim().replace(/\s+/g, " "), db = sb();
    if (!name) return setErr("Give the department a name.");
    if (team.departments.some((d) => d.id !== dept?.id && same(d.name, name))) return setErr(`You already have a department called ${name}.`);
    if (f.ids.length > MAX_AGENTS) return setErr("A department holds up to 10 agents.");
    setBusy(true);
    if (!dept) {
      const r = await db.rpc("create_department", { p_name: name, p_about: f.about.trim(), p_color: f.color, p_move: f.ids });
      if (r.error) { setBusy(false); return setErr(why(r.error)); }
      return onSaved(r.data);
    }
    // those that leave go back to where they belong (or to New arrivals), and only then the new ones come in
    const was = staff.filter((a) => a.department_id === dept.id), out = was.filter((a) => !f.ids.includes(a.id)), add = f.ids.filter((id) => !was.some((a) => a.id === id));
    const jobs = [
      () => db.from("agent_departments").update({ about: f.about.trim(), color: f.color, ...(dept.is_core ? {} : { name }) }).eq("id", dept.id),
      ...out.map((a) => () => db.from("agents").update({ department_id: a.home_department_id === dept.id ? null : a.home_department_id }).eq("id", a.id)),
      ...(add.length ? [() => db.from("agents").update({ department_id: dept.id }).in("id", add)] : []),
    ];
    for (const run of jobs) { const r = await run(); if (r.error) { setBusy(false); return setErr(why(r.error)); } }
    onSaved(dept.id);
  }
  async function remove() {
    if (!dept || busy) return;
    if (!window.confirm(`Remove ${dept.name}? Its head goes too, and agents you moved here go back to where they were.`)) return;
    setBusy(true);
    const r = await sb().from("agent_departments").delete().eq("id", dept.id);
    setBusy(false);
    if (r.error) return setErr(why(r.error));
    onRemoved();
  }

  return (
    <Dialog title={dept ? "Edit department" : "Add a department"} onClose={onClose} onSubmit={() => void save()}>
      {full ? <p className="ag-p">The map holds eight departments. Remove one you added to make room.</p> : (
        <>
          <p className="ag-hint">Its head joins Leadership automatically. The COO can create departments too.</p>
          <label className="ag-f" htmlFor="ag-name">Name{dept?.is_core && <small> (fixed for the starter departments)</small>}</label>
          <input id="ag-name" className="ag-in" maxLength={20} autoComplete="off" placeholder="Legal, Support, People…" value={f.name} disabled={dept?.is_core} onChange={(e) => set({ name: e.target.value })} aria-invalid={!!err} aria-describedby="ag-err" />
          <p className="ag-err" id="ag-err" role="alert">{err}</p>
          <label className="ag-f" htmlFor="ag-about">What this department does <small>(optional)</small></label>
          <input id="ag-about" className="ag-in" maxLength={70} autoComplete="off" value={f.about} onChange={(e) => set({ about: e.target.value })} />
          <span className="ag-f">Colour</span>
          <div className="ag-sw" role="radiogroup" aria-label="Colour">
            {colors.map(([c, t]) => <button key={c} type="button" role="radio" aria-checked={f.color === c} aria-label={t} title={t} style={tint(c)} onClick={() => set({ color: c })} />)}
          </div>
          <span className="ag-f">Agents to move here <small>({f.ids.length} chosen)</small></span>
          <div className="ag-pick">
            {!staff.length && <p className="ag-hint">There are no agents to move yet.</p>}
            {staff.map((a) => (
              <label key={a.id}>
                <input type="checkbox" checked={f.ids.includes(a.id)} onChange={() => set({ ids: f.ids.includes(a.id) ? f.ids.filter((x) => x !== a.id) : [...f.ids, a.id] })} />
                <span>{a.name}</span><small>{team.departments.find((d) => d.id === a.department_id)?.name ?? "New arrival"}</small>
              </label>
            ))}
          </div>
        </>
      )}
      <div className="ag-da">
        {dept && !dept.is_core && <button type="button" className="hud-btn sm ag-rm" disabled={busy} onClick={() => void remove()}>Remove department</button>}
        <span />
        <button type="button" className="hud-btn sm" onClick={onClose}>Cancel</button>
        {!full && <button type="submit" className="hud-btn pri sm" disabled={busy}>{dept ? "Save changes" : "Add department"}</button>}
      </div>
    </Dialog>
  );
}

const CADENCES = ["Hourly", "Daily", "Weekly", "When asked"];
export function AgentDialog({ team, agent, open, onClose, onSaved }: { team: Team; /** null = a new one */ agent: Agent | null; /** the department open on the map */ open: string | null; onClose: () => void; onSaved: Saved }) {
  const teams = team.departments.filter((d) => !isLead(d)), fixed = !!agent && agent.role !== "staff";
  const [f, setF] = useState(() => ({
    name: agent?.name ?? "", dept: agent?.department_id ?? (teams.find((d) => d.id === open) ?? teams[0])?.id ?? "", purpose: agent?.purpose ?? "",
    jobs: (agent?.jobs ?? []).join("\n"), tools: agent?.tools ?? ["BrainOS"], cadence: agent?.cadence ?? "Daily",
  }));
  const [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const set = (o: Partial<typeof f>) => { setF({ ...f, ...o }); setErr(""); };
  const dept = teams.find((d) => d.id === f.dept), head = headOf(team, f.dept);

  async function save() {
    if (busy) return;
    const name = f.name.trim().replace(/\s+/g, " "), jobs = [...new Set(f.jobs.split("\n").map((x) => x.trim()).filter(Boolean))], cadence = f.cadence.trim() || "Daily";
    if (!name) return setErr("Give the agent a name.");
    if (team.agents.some((a) => a.id !== agent?.id && same(a.name, name))) return setErr(`You already have an agent called ${name}.`);
    if (!fixed && !dept) return setErr("Choose a department.");
    if (dept && agent?.department_id !== dept.id && team.agents.filter((a) => a.department_id === dept.id).length >= MAX_AGENTS) return setErr(`${dept.name} is full. A department holds up to 10 agents.`);
    if (jobs.length > 8 || jobs.some((j) => j.length > 60)) return setErr("Use at most 8 jobs, each up to 60 characters.");
    if (f.tools.length > 12) return setErr("Use at most 12 tools.");
    setBusy(true);
    const fields = { name, purpose: f.purpose.trim(), jobs, tools: f.tools, cadence };
    if (agent) {
      const r = await sb().from("agents").update({ ...fields, ...(fixed ? {} : { department_id: f.dept }) }).eq("id", agent.id);
      if (r.error) { setBusy(false); return setErr(why(r.error)); }
      return onSaved(fixed ? agent.department_id! : f.dept, agent.id);
    }
    const r = await sb().rpc("create_agent", { p_name: name, p_purpose: fields.purpose, p_department: f.dept, p_jobs: jobs, p_tools: f.tools, p_cadence: cadence });
    if (r.error) { setBusy(false); return setErr(why(r.error)); }
    onSaved(f.dept, r.data);
  }

  return (
    <Dialog title={agent ? `Edit ${agent.name}` : "Add an agent"} onClose={onClose} onSubmit={() => void save()}>
      {!fixed && dept && <p className="ag-hint">{head ? `It reports to the ${head.name}, who can also create agents in this department.` : "It reports to you."}</p>}
      <label className="ag-f" htmlFor="aa-name">Name</label>
      <input id="aa-name" className="ag-in" maxLength={60} autoComplete="off" placeholder="Partnerships scout" value={f.name} onChange={(e) => set({ name: e.target.value })} aria-invalid={!!err} aria-describedby="aa-err" />
      <p className="ag-err" id="aa-err" role="alert">{err}</p>
      {!fixed && (
        <>
          <span className="ag-f">Department</span>
          <div className="ag-chips" role="radiogroup" aria-label="Department">
            {teams.map((d) => <button key={d.id} type="button" role="radio" aria-checked={d.id === f.dept} style={tint(d.color)} onClick={() => set({ dept: d.id })}>{d.name}</button>)}
          </div>
        </>
      )}
      <label className="ag-f" htmlFor="aa-does">What it does</label>
      <textarea id="aa-does" className="ag-in ag-ta" maxLength={400} rows={2} value={f.purpose} onChange={(e) => set({ purpose: e.target.value })} />
      <label className="ag-f" htmlFor="aa-jobs">Jobs <small>(a few words each, one per line)</small></label>
      <textarea id="aa-jobs" className="ag-in ag-ta" rows={2} placeholder="Find new partners" value={f.jobs} onChange={(e) => set({ jobs: e.target.value })} />
      <span className="ag-f">Tools and data</span>
      <div className="ag-chips" role="group" aria-label="Tools and data">
        {[...new Set([...TOOLS, ...(agent?.tools ?? [])])].filter((t) => t !== "You").map((t) => (
          <button key={t} type="button" aria-pressed={f.tools.includes(t)} onClick={() => set({ tools: f.tools.includes(t) ? f.tools.filter((x) => x !== t) : [...f.tools, t] })}>{t}</button>
        ))}
      </div>
      <label className="ag-f" htmlFor="aa-cad">How often it runs</label>
      <input id="aa-cad" className="ag-in" list="aa-cads" maxLength={60} autoComplete="off" value={f.cadence} onChange={(e) => set({ cadence: e.target.value })} />
      <datalist id="aa-cads">{CADENCES.map((c) => <option key={c} value={c} />)}</datalist>
      {!agent && <p className="ag-hint">New agents start with read access to the library and may write notes. You open up the rest.</p>}
      <div className="ag-da">
        <span />
        <button type="button" className="hud-btn sm" onClick={onClose}>Cancel</button>
        <button type="submit" className="hud-btn pri sm" disabled={busy}>{agent ? "Save changes" : "Add agent"}</button>
      </div>
    </Dialog>
  );
}
