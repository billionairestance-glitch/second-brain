"use client";
import { useState, type FormEvent } from "react";
import { sb } from "@/lib/supabase";
import { must } from "@/lib/app/useLoad";
import { STATUSES, type Client, type Project, type Task } from "@/lib/app/data";

const msgOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** New / edit task. Status changes go through set_task_status so call action items stay in sync. */
export function TaskEditor({ task, defaults, clients, projects, onDone }: {
  task: Task | null; defaults: Partial<Task>; clients: Client[]; projects: Project[]; onDone: (msg: string) => void;
}) {
  const v0 = { status: "todo", ...defaults, ...(task ?? {}) } as Partial<Task>;
  const [v, setV] = useState({
    title: v0.title ?? "", status: v0.status ?? "todo", due: v0.due_date ?? "", client: v0.client_id ?? "", project: v0.project_id ?? "", desc: v0.description ?? "",
  });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const projOpts = projects.filter((p) => !v.client || p.client_id === v.client || !p.client_id);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const row = { title: v.title.trim(), description: v.desc.trim() || null, due_date: v.due || null, client_id: v.client || null, project_id: v.project || null };
    try {
      if (task) {
        must(await sb().from("tasks").update(row).eq("id", task.id));
        if (v.status !== task.status) must(await sb().rpc("set_task_status", { p_task_id: task.id, p_status: v.status }));
      } else {
        must(await sb().from("tasks").insert({ ...row, status: v.status, completed_at: v.status === "done" ? new Date().toISOString() : null }));
      }
      onDone(task ? "Task saved" : "Task created");
    } catch (err) {
      setBusy(false);
      setMsg(msgOf(err));
    }
  }

  return (
    <form className="stack form" onSubmit={submit}>
      <label className="field"><span className="micro">Title</span><input required maxLength={300} value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} /></label>
      <div className="frow">
        <label className="field"><span className="micro">Status</span>
          <select value={v.status} onChange={(e) => setV({ ...v, status: e.target.value })}>{STATUSES.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>
        </label>
        <label className="field"><span className="micro">Due date</span><input type="date" value={v.due} onChange={(e) => setV({ ...v, due: e.target.value })} /></label>
      </div>
      <div className="frow">
        <label className="field grow"><span className="micro">Client</span>
          <select value={v.client} onChange={(e) => {
            const client = e.target.value;
            const keep = projects.some((p) => p.id === v.project && (!client || p.client_id === client || !p.client_id));
            setV({ ...v, client, project: keep ? v.project : "" });
          }}><option value="">No client</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
        </label>
        <label className="field grow"><span className="micro">Project</span>
          <select value={v.project} onChange={(e) => {
            const p = projects.find((x) => x.id === e.target.value);
            setV({ ...v, project: e.target.value, client: !v.client && p?.client_id ? p.client_id : v.client });
          }}><option value="">No project</option>{projOpts.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
        </label>
      </div>
      <label className="field"><span className="micro">Description</span><textarea rows={5} value={v.desc} onChange={(e) => setV({ ...v, desc: e.target.value })} /></label>
      {task?.source === "call" && <p className="muted small">From a call&apos;s action items. Marking it done also ticks the item in the call.</p>}
      <div className="frow"><button className="hud-btn pri" disabled={busy}>{task ? "Save" : "Create task"}</button>{msg && <span className="c-err">{msg}</span>}</div>
    </form>
  );
}

export function ProjectForm({ project, clientId, clients, onDone }: { project: Project | null; clientId: string | null; clients: Client[]; onDone: (msg: string) => void }) {
  const [v, setV] = useState({
    name: project?.name ?? "", client: project?.client_id ?? clientId ?? "", status: project?.status ?? "active",
    start: project?.start_date ?? "", end: project?.end_date ?? "", desc: project?.description ?? "",
  });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const row = { name: v.name.trim(), client_id: v.client || null, status: v.status, start_date: v.start || null, end_date: v.end || null, description: v.desc.trim() || null };
    try {
      must(project ? await sb().from("projects").update(row).eq("id", project.id) : await sb().from("projects").insert(row));
      onDone("Project saved");
    } catch (err) {
      setBusy(false);
      setMsg(msgOf(err));
    }
  }
  return (
    <form className="stack form" onSubmit={submit}>
      <label className="field"><span className="micro">Name</span><input required value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></label>
      <div className="frow">
        <label className="field grow"><span className="micro">Client</span>
          <select value={v.client} onChange={(e) => setV({ ...v, client: e.target.value })}><option value="">No client</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
        </label>
        <label className="field"><span className="micro">Status</span>
          <select value={v.status} onChange={(e) => setV({ ...v, status: e.target.value })}><option value="active">Active</option><option value="paused">Paused</option><option value="done">Done</option></select>
        </label>
      </div>
      <div className="frow">
        <label className="field"><span className="micro">Start</span><input type="date" value={v.start} onChange={(e) => setV({ ...v, start: e.target.value })} /></label>
        <label className="field"><span className="micro">End</span><input type="date" value={v.end} onChange={(e) => setV({ ...v, end: e.target.value })} /></label>
      </div>
      <label className="field"><span className="micro">Description</span><textarea rows={4} value={v.desc} onChange={(e) => setV({ ...v, desc: e.target.value })} /></label>
      <div className="frow"><button className="hud-btn pri" disabled={busy}>Save</button>{msg && <span className="c-err">{msg}</span>}</div>
    </form>
  );
}

/** New or edit client: a row in `clients` (owner_id defaults to the signed-in user; status lead/active/past). Names must be unique (case-insensitive). */
export function ClientForm({ client = null, clients, onDone }: { client?: Client | null; clients: Client[]; onDone: (id: string, name: string) => void }) {
  const [v, setV] = useState({
    name: client?.name ?? "", company: client?.company ?? "", status: client?.status ?? "lead", industry: client?.industry ?? "", notes: client?.notes ?? "",
  });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV((x) => ({ ...x, [k]: e.target.value }));
  async function submit(e: FormEvent) {
    e.preventDefault();
    const name = v.name.trim();
    if (clients.some((c) => c.id !== client?.id && c.name.trim().toLowerCase() === name.toLowerCase())) { setMsg(`“${name}” already exists.`); return; }
    setBusy(true);
    setMsg(null);
    const row = { name, status: v.status, company: v.company.trim() || null, industry: v.industry.trim() || null, notes: v.notes.trim() || null };
    try {
      const saved = must(client
        ? await sb().from("clients").update(row).eq("id", client.id).select("id").single()
        : await sb().from("clients").insert(row).select("id").single());
      onDone(saved.id, name);
    } catch (err) {
      setBusy(false);
      setMsg(msgOf(err));
    }
  }
  return (
    <form className="stack form" onSubmit={submit}>
      <label className="field"><span className="micro">Name</span><input required maxLength={200} value={v.name} onChange={set("name")} autoFocus /></label>
      <div className="frow">
        <label className="field grow"><span className="micro">Company</span><input maxLength={200} value={v.company} onChange={set("company")} /></label>
        <label className="field"><span className="micro">Status</span>
          <select value={v.status} onChange={set("status")}><option value="lead">Lead</option><option value="active">Active</option><option value="past">Past</option></select>
        </label>
      </div>
      <label className="field"><span className="micro">Industry</span><input maxLength={200} value={v.industry} onChange={set("industry")} /></label>
      <label className="field"><span className="micro">Notes</span><textarea rows={4} value={v.notes} onChange={set("notes")} /></label>
      <div className="frow"><button className="hud-btn pri" disabled={busy || !v.name.trim()}>{busy ? "Saving…" : client ? "Save changes" : "Add client"}</button>{msg && <span className="c-err">{msg}</span>}</div>
    </form>
  );
}
