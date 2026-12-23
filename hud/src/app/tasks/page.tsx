"use client";
import { useSearchParams } from "next/navigation";
import { Suspense, useState, type CSSProperties, type DragEvent, type ReactNode } from "react";
import { Badge, Drawer, ErrorLine, ExtLink, Loading, PageHead, Seg } from "@/components/ui/ui";
import { ProjectForm, TaskEditor } from "@/components/tasks/forms";
import { ProjectCard } from "@/components/tasks/ProjectCard";
import { useBrain } from "@/lib/brain/BrainProvider";
import { localDay } from "@/lib/brain/hooks";
import { sb } from "@/lib/supabase";
import { must, useLoad } from "@/lib/app/useLoad";
import { nameOf, STATUSES, useClients, useProjects, useTasks, type Project, type Task } from "@/lib/app/data";
import { count, fmtDate } from "@/lib/app/fmt";

type DrawerState =
  | { kind: "task"; task: Task | null; defaults: Partial<Task> }
  | { kind: "project"; project: Project | null; clientId: string | null }
  | { kind: "panel"; id: string }
  | null;

const weekAgo = () => Date.now() - 7 * 86400e3;
/** Done tasks move to the archive 7 days after completion (no completion date = archived). Nothing is deleted. */
const isArchived = (t: Task) => t.status === "done" && (!t.completed_at || new Date(t.completed_at).getTime() <= weekAgo());

export default function TasksPage() {
  return <Suspense fallback={<main className="page pg"><Loading /></main>}><FromLink /></Suspense>;
}
/** Opening another client's or project's link while already here starts the page again with those filters. */
function FromLink() {
  const q = useSearchParams();
  return <Tasks key={q.toString()} client={q.get("client") ?? ""} project={q.get("project") ?? ""} task={q.get("task")} open={q.has("open")} />;
}

function Tasks({ client, project, task, open }: { client: string; project: string; /** task to open, from a notification */ task: string | null; /** open the project's panel */ open: boolean }) {
  const clients = useClients();
  const projects = useProjects();
  const tasks = useTasks();
  const { pushToast, dataChanged } = useBrain();
  const [view, setView] = useState<"list" | "board" | "archived" | "finished">("list");
  // ?project=<id> / ?client=<id> (from a client's page) preselect the filters. Pages only render after the
  // client-side auth check, so reading location here never mismatches the static HTML.
  const [f, setF] = useState({ client, project });
  const [drawer, setDrawer] = useState<DrawerState>(open && project ? { kind: "panel", id: project } : null);
  const [asked, setAsked] = useState(task);
  const others = useLoad(async () => must(await sb().from("v_open_action_items").select("*").eq("is_mine", false).limit(100)), []);

  async function addAlias(name: string) {
    const r = await saveAlias(name);
    pushToast(r ? { level: "error", title: "Not saved", body: r } : { level: "info", title: `“${name.trim()}” now counts as you` });
    if (!r) dataChanged();
  }
  const done = (msg: string) => { pushToast({ level: "info", title: msg }); setDrawer(null); dataChanged(); };
  const all = tasks.data ?? [];
  // the task a notification points to opens as soon as the list is here
  if (asked && tasks.data) {
    const t = tasks.data.find((x) => x.id === asked);
    setAsked(null);
    if (t) setDrawer({ kind: "task", task: t, defaults: {} });
  }
  const list = all.filter((t) => (!f.client || t.client_id === f.client) && (!f.project || t.project_id === f.project));
  const archived = list.filter(isArchived).sort((a, b) => (b.completed_at ?? "").localeCompare(a.completed_at ?? ""));
  const shown = list.filter((t) => !isArchived(t));
  const inScope = (projects.data ?? []).filter((p) => (!f.client || p.client_id === f.client) && (!f.project || p.id === f.project));
  const activeProjects = inScope.filter((p) => p.status !== "done");
  const finishedProjects = inScope.filter((p) => p.status === "done").sort((a, b) => (b.end_date ?? b.updated_at).localeCompare(a.end_date ?? a.updated_at));

  async function move(id: string, status: string, position: number | null) {
    const { error } = await sb().rpc("set_task_status", { p_task_id: id, p_status: status, p_position: position ?? undefined });
    if (error) pushToast({ level: "error", title: "Task not moved", body: error.message });
    dataChanged();
  }

  const ctx = { clients: clients.data ?? [], projects: projects.data ?? [] };
  const edit = (t: Task) => setDrawer({ kind: "task", task: t, defaults: {} });
  const today = localDay();
  const openTasks = shown.filter((t) => t.status !== "done"), late = openTasks.filter((t) => t.due_date && t.due_date < today).length;
  const cards = (list: Project[]) => list.map((p, i) => <ProjectCard key={p.id} p={p} i={i} client={nameOf(ctx.clients, p.client_id)} tasks={all.filter((t) => t.project_id === p.id)} onOpen={() => setDrawer({ kind: "panel", id: p.id })} />);
  const scope = f.client || f.project ? " for this filter" : "";
  return (
    <>
      <main className="page pg">
        <PageHead title="Tasks & projects" sub={tasks.data && projects.data && `${openTasks.length} open, ${late} overdue, ${count(activeProjects.length, "project")} running. Tick a task to finish it.`}>
          <Seg<string> label="Task view" value={view} onChange={(v) => setView(v as "list" | "board")} options={[["list", "List"], ["board", "Board"]]} />
          <button className="hud-btn" onClick={() => setDrawer({ kind: "project", project: null, clientId: f.client || null })}>+ New project</button>
          <button className="hud-btn pri" onClick={() => setDrawer({ kind: "task", task: null, defaults: { client_id: f.client || null, project_id: f.project || null } })}>+ New task</button>
        </PageHead>

        <div className="toolbar" role="group" aria-label="Task filters">
          <select aria-label="Client filter" value={f.client} onChange={(e) => setF({ ...f, client: e.target.value })}><option value="">All clients</option>{ctx.clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
          <select aria-label="Project filter" value={f.project} onChange={(e) => setF({ ...f, project: e.target.value })}><option value="">All projects</option>{ctx.projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
          <button className="hud-btn ghost sm" aria-pressed={view === "archived"} onClick={() => setView(view === "archived" ? "list" : "archived")}>Archived tasks {archived.length}</button>
          <button className="hud-btn ghost sm" aria-pressed={view === "finished"} onClick={() => setView(view === "finished" ? "list" : "finished")}>Finished projects {finishedProjects.length}</button>
        </div>
        <ErrorLine>{tasks.error ?? projects.error}</ErrorLine>
        {tasks.loading && <Loading />}

        {tasks.data && view === "list" && (
          <div className="g-main">
            <div className="card rise" style={{ "--i": 1 } as CSSProperties}>
              <div className="card-h"><span className="lbl">Focus</span><span className="muted">{openTasks.length} open</span></div>
              <Focus tasks={openTasks} ctx={ctx} today={today} open={edit} move={move} />
            </div>
            <div className="stack">
              {cards(activeProjects)}
              {projects.data && activeProjects.length === 0 && <div className="card"><p className="empty">No projects running{scope}. Use “+ New project”.</p></div>}
              <div className="card rise" style={{ "--i": 4 } as CSSProperties}>
                <div className="card-h"><span className="lbl">Done lately</span><span className="muted">last 7 days</span></div>
                {shown.filter((t) => t.status === "done").sort((a, b) => (b.completed_at ?? "").localeCompare(a.completed_at ?? "")).map((t) => <Row key={t.id} t={t} ctx={ctx} open={edit} move={move} />)}
                {openTasks.length === shown.length && <p className="empty">Nothing finished this week.</p>}
              </div>
            </div>
          </div>
        )}
        {tasks.data && view === "board" && (
          <>
            <Board tasks={shown} ctx={ctx} open={edit} move={move} />
            {activeProjects.length > 0 && <div className="lib">{cards(activeProjects)}</div>}
          </>
        )}

        {view === "archived" && (
          <div className="card">
            <div className="card-h"><span className="lbl">Archived tasks</span><span className="muted">{archived.length}</span></div>
            <p className="muted">Done tasks move here 7 days after they were completed. Reopen one to put it back on the board.</p>
            {tasks.data && archived.length === 0 && <p className="empty">No archived tasks{scope}.</p>}
            {archived.map((t) => <Row key={t.id} t={t} ctx={ctx} open={edit} move={move}><button className="hud-btn sm" onClick={() => void move(t.id, "todo", null)}>Reopen</button></Row>)}
          </div>
        )}

        {view === "finished" && (
          <>
            <p className="muted">Projects marked done. They no longer appear on the Deck timeline. Open one to see its tasks or reopen it.</p>
            {projects.data && finishedProjects.length === 0 && <p className="empty">No finished projects{scope}.</p>}
            <div className="lib">{cards(finishedProjects)}</div>
          </>
        )}

        {(others.data?.length ?? 0) > 0 && (
          <details className="card others">
            <summary className="micro">Action items owned by others ({others.data!.length})</summary>
            <div className="list">
              {others.data!.map((a, i) => (
                <div key={`${a.call_id}-${a.action_item_id}-${i}`} className="row-item">
                  <span>{a.text}</span>
                  <span className="meta">
                    {a.owner && <span>{a.owner}</span>}
                    {a.owner && <button className="linkish" onClick={() => void addAlias(a.owner!)} title={`Count "${a.owner}" as you on action items`}>This is me</button>}
                    {a.due_date ? <Badge kind={a.overdue ? "bad" : "warn"}>due {fmtDate(a.due_date)}</Badge> : a.due_raw ? <Badge kind="neutral">{a.due_raw}</Badge> : null}
                    <Badge>{a.client_name}</Badge>
                    {a.note_title && a.note_id && <NoteLink id={a.note_id}>{a.note_title}</NoteLink>}
                    <ExtLink url={a.source_url}>▶ Recording</ExtLink>
                  </span>
                </div>
              ))}
            </div>
          </details>
        )}
      </main>

      <Drawer open={drawer?.kind === "task"} onClose={() => setDrawer(null)} title={drawer?.kind === "task" && drawer.task ? "Edit task" : "New task"}>
        {drawer?.kind === "task" && <TaskEditor task={drawer.task} defaults={drawer.defaults} {...ctx} onDone={done} />}
      </Drawer>
      <Drawer open={drawer?.kind === "project"} onClose={() => setDrawer(null)} title={drawer?.kind === "project" && drawer.project ? "Edit project" : "New project"}>
        {drawer?.kind === "project" && <ProjectForm project={drawer.project} clientId={drawer.clientId} clients={ctx.clients} onDone={done} />}
      </Drawer>
      <Drawer open={drawer?.kind === "panel"} onClose={() => setDrawer(null)} title="Project" wide>
        {drawer?.kind === "panel" && <ProjectPanel id={drawer.id} tasks={all} ctx={ctx} setDrawer={setDrawer} move={move} />}
      </Drawer>
    </>
  );
}

function NoteLink({ id, children }: { id: string; children: React.ReactNode }) {
  const { openNote } = useBrain();
  return <button className="linkish" onClick={() => openNote(id)}>{children}</button>;
}

type Ctx = { clients: { id: string; name: string }[]; projects: { id: string; name: string }[] };

function TaskMeta({ t, ctx }: { t: Task; ctx: Ctx }) {
  const overdue = t.status !== "done" && !!t.due_date && t.due_date < localDay();
  return (
    <span className="meta">
      {t.due_date && <Badge kind={overdue ? "bad" : "warn"}>{overdue ? `overdue · ${fmtDate(t.due_date)}` : fmtDate(t.due_date)}</Badge>}
      <Badge>{nameOf(ctx.clients, t.client_id)}</Badge>
      <Badge kind="neutral">{nameOf(ctx.projects, t.project_id)}</Badge>
      {t.source === "call" && <Badge kind="neutral">from call</Badge>}
    </span>
  );
}

/** "Growth Sprint · Northwind · due 9 Dec" */
function metaOf(t: Task, ctx: Ctx, today = localDay()) {
  const late = t.status !== "done" && !!t.due_date && t.due_date < today;
  return [t.status === "in_progress" && "In progress", nameOf(ctx.projects, t.project_id), nameOf(ctx.clients, t.client_id), t.source === "call" && "from a call",
    t.status === "done" ? t.completed_at && `done ${fmtDate(t.completed_at)}` : t.due_date && `${late ? "was due" : "due"} ${fmtDate(t.due_date)}`].filter(Boolean).join(" · ") || "No project or date";
}
type Act = { ctx: Ctx; open: (t: Task) => void; move: (id: string, s: string, p: number | null) => Promise<void> };

function Row({ t, ctx, open, move, children }: Act & { t: Task; children?: ReactNode }) {
  const done = t.status === "done";
  return (
    <div className={`trow${done ? " done" : ""}`}>
      <input type="checkbox" className="chk" checked={done} aria-label={`Mark "${t.title}" ${done ? "not done" : "done"}`} onChange={(e) => void move(t.id, e.target.checked ? "done" : "todo", null)} />
      <button onClick={() => open(t)}><b>{t.title}</b><small>{metaOf(t, ctx)}</small></button>
      {children}
    </div>
  );
}

/** Open tasks by urgency. */
function Focus({ tasks, today, ...act }: Act & { tasks: Task[]; today: string }) {
  const week = new Date(Date.parse(`${today}T00:00:00Z`) + 7 * 86400e3).toISOString().slice(0, 10);
  const by = (fn: (t: Task) => boolean) => tasks.filter(fn).sort((a, b) => (a.due_date ?? "").localeCompare(b.due_date ?? "") || a.position - b.position);
  const groups: [string, string, Task[]][] = [
    ["Overdue", "err", by((t) => !!t.due_date && t.due_date < today)],
    ["This week", "warn", by((t) => !!t.due_date && t.due_date >= today && t.due_date <= week)],
    ["Later", "acc", by((t) => !!t.due_date && t.due_date > week)],
    ["Anytime", "", by((t) => !t.due_date)],
  ];
  if (!tasks.length) return <p className="empty">No open tasks. Use “+ New task”.</p>;
  return groups.filter((g) => g[2].length).map(([label, dot, list]) => (
    <div key={label} className="tgroup">
      <div className="tg-h"><span className={`dt ${dot}`} />{label}<small>{list.length}</small></div>
      {list.map((t) => <Row key={t.id} t={t} {...act} />)}
    </div>
  ));
}

/** Drag cards between columns (HTML5 DnD), or use the buttons on a card; click its title to edit. */
function Board({ tasks, ctx, open, move }: Act & { tasks: Task[] }) {
  const [over, setOver] = useState<string | null>(null);
  return (
    <div className="board">
      {STATUSES.map(([st, label], c) => {
        const list = tasks.filter((t) => t.status === st).sort((a, b) => a.position - b.position);
        const drop = (e: DragEvent) => {
          e.preventDefault();
          setOver(null);
          const id = e.dataTransfer.getData("text/plain");
          if (!id) return;
          const others = list.filter((t) => t.id !== id);
          const target = (e.target as HTMLElement).closest<HTMLElement>("[data-id]");
          const ti = target ? others.findIndex((t) => t.id === target.dataset.id) : -1;
          const pos = ti >= 0 ? (ti === 0 ? others[0].position - 1 : (others[ti - 1].position + others[ti].position) / 2)
            : others.length ? others[others.length - 1].position + 1 : Date.now() / 1000;
          const t = tasks.find((x) => x.id === id);
          if (t && t.status === st && t.position === pos) return;
          void move(id, st, pos);
        };
        return (
          <div key={st} className={`bcol rise${over === st ? " over" : ""}`} style={{ "--i": c + 1 } as CSSProperties} onDragOver={(e) => { e.preventDefault(); setOver(st); }} onDragLeave={() => setOver(null)} onDrop={drop}>
            <div className="card-h"><span className="lbl">{label}</span><span className="muted">{list.length}</span></div>
            {list.length === 0 && <p className="empty small">Drop here</p>}
            {list.map((t) => (
              <div key={t.id} data-id={t.id} className={`bcard${st === "done" ? " done" : ""}`} draggable
                onDragStart={(e) => { e.dataTransfer.setData("text/plain", t.id); e.dataTransfer.effectAllowed = "move"; }}>
                <button className="open" onClick={() => open(t)}><b>{t.title}</b><small>{metaOf(t, ctx)}</small></button>
                <div className="bmove">{STATUSES.filter(([k]) => k !== st).map(([k, name]) => <button key={k} className="hud-btn sm ghost" onClick={() => void move(t.id, k, null)} aria-label={`Move "${t.title}" to ${name}`}>{name}</button>)}</div>
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}

/** Project details, progress and linked tasks (status per task, add task, link an existing task). */
function ProjectPanel({ id, tasks, ctx, setDrawer, move }: { id: string; tasks: Task[]; ctx: { clients: Ctx["clients"]; projects: Project[] }; setDrawer: (d: DrawerState) => void; move: (id: string, s: string, p: number | null) => void }) {
  const { pushToast, dataChanged } = useBrain();
  const [link, setLink] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const p = ctx.projects.find((x) => x.id === id);
  if (!p) return <p className="empty">Project not found.</p>;
  const all = tasks.filter((t) => t.project_id === id);
  const archived = all.filter(isArchived).length;
  const pt = all.filter((t) => showArchived || !isArchived(t))
    .sort((a, b) => Number(a.status === "done") - Number(b.status === "done") || (a.due_date ?? "9999").localeCompare(b.due_date ?? "9999"));
  const unlinked = tasks.filter((t) => !t.project_id && t.status !== "done");
  const d = all.filter((t) => t.status === "done").length;

  async function setProjectStatus(status: "done" | "active") {
    const { error } = await sb().from("projects").update({ status }).eq("id", p!.id);
    if (error) return pushToast({ level: "error", title: "Project not updated", body: error.message });
    pushToast({ level: "info", title: status === "done" ? "Project marked done" : "Project reopened" });
    dataChanged();
  }

  async function linkTask() {
    const t = unlinked.find((x) => x.id === link);
    if (!t) return pushToast({ level: "warn", title: "Choose a task first" });
    const row: { project_id: string; client_id?: string } = { project_id: p!.id };
    if (!t.client_id && p!.client_id) row.client_id = p!.client_id;
    const { error } = await sb().from("tasks").update(row).eq("id", t.id);
    if (error) return pushToast({ level: "error", title: "Not linked", body: error.message });
    pushToast({ level: "info", title: "Task linked" });
    setLink("");
    dataChanged();
  }

  return (
    <div className="stack">
      <h2 className="sheet-title">{p.name}</h2>
      <div className="meta">
        <Badge>{nameOf(ctx.clients, p.client_id)}</Badge><Badge kind={p.status === "active" ? "ok" : "neutral"}>{p.status}</Badge>
        {(p.start_date || p.end_date) && <span>{fmtDate(p.start_date) || "…"} → {fmtDate(p.end_date) || "…"}</span>}
      </div>
      {p.description && <p className="muted">{p.description}</p>}
      <div className="frow">
        <button className="hud-btn" onClick={() => setDrawer({ kind: "project", project: p, clientId: p.client_id })}>Edit project</button>
        {p.status === "done"
          ? <button className="hud-btn" onClick={() => void setProjectStatus("active")}>Reopen project</button>
          : <button className="hud-btn" onClick={() => void setProjectStatus("done")}>Mark project done</button>}
        <button className="hud-btn pri" onClick={() => setDrawer({ kind: "task", task: null, defaults: { project_id: p.id, client_id: p.client_id } })}>+ Add task</button>
      </div>
      <div className="meta">{d} of {all.length} task(s) done
        {archived > 0 && <button className="linkish" onClick={() => setShowArchived((x) => !x)}>{showArchived ? "Hide" : "Show"} {archived} archived</button>}</div>
      <span className="bar"><span style={{ width: `${all.length ? Math.round((d / all.length) * 100) : 0}%` }} /></span>
      <div className="list">
        {pt.length === 0 && <p className="empty">No tasks linked yet.</p>}
        {pt.map((t) => (
          <div key={t.id} className="row-item with-check">
            <select className="status-sel" aria-label={`Status of ${t.title}`} value={t.status} onChange={(e) => move(t.id, e.target.value, null)}>
              {STATUSES.map(([v, n]) => <option key={v} value={v}>{n}</option>)}
            </select>
            <span className="main">
              <button className={`title${t.status === "done" ? " struck" : ""}`} onClick={() => setDrawer({ kind: "task", task: t, defaults: {} })}>{t.title}</button>
              <TaskMeta t={t} ctx={ctx} />
            </span>
          </div>
        ))}
      </div>
      <div className="frow">
        <label className="field grow"><span className="micro">Link existing task</span>
          <select value={link} onChange={(e) => setLink(e.target.value)}><option value="">Choose a task…</option>{unlinked.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}</select>
        </label>
        <button className="hud-btn" onClick={() => void linkTask()}>Link</button>
      </div>
    </div>
  );
}

/** Adds a name that means "me" on action items (owner_aliases has no owner default, so owner_id comes from the session). Returns an error message or null. */
async function saveAlias(name: string): Promise<string | null> {
  const alias = name.trim();
  if (!alias) return "Type a name first";
  const { data } = await sb().auth.getSession();
  const uid = data.session?.user.id;
  if (!uid) return "Not signed in";
  const have = await sb().from("owner_aliases").select("alias");
  if (have.error) return have.error.message;
  if (have.data.some((a) => a.alias.trim().toLowerCase() === alias.toLowerCase())) return `“${alias}” is already on the list`;
  const { error } = await sb().from("owner_aliases").insert({ owner_id: uid, alias });
  return error?.message ?? null;
}
