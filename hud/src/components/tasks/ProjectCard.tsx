"use client";
import type { CSSProperties } from "react";
import type { Project, Task } from "@/lib/app/data";
import { fmtDate } from "@/lib/app/fmt";
import { localDay } from "@/lib/brain/hooks";

const DAY = 86_400_000, dayNum = (d: string) => Math.round(Date.parse(`${d}T00:00:00Z`) / DAY);
const short = (d: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${d}T12:00:00Z`));

/** A project: dates, client, progress, and its span with the due dates of its next tasks. Its name opens the project. */
export function ProjectCard({ p, client, tasks, onOpen, i }: { p: Project; client: string | null; tasks: Task[]; onOpen: () => void; i: number }) {
  const done = tasks.filter((t) => t.status === "done").length, pct = tasks.length ? Math.round((done / tasks.length) * 100) : 0;
  const today = localDay(), late = p.status !== "done" && !!p.end_date && p.end_date < today;
  const dates = p.start_date || p.end_date ? `${fmtDate(p.start_date) || "…"} → ${fmtDate(p.end_date) || "…"}` : null;
  return (
    <div className="card rise" style={{ "--i": Math.min(i, 6) + 2 } as CSSProperties}>
      <div className="card-h"><span className="lbl">Project</span><span className={`chip${late ? " err" : p.status === "paused" ? " warn" : " ok"}`}>{late ? "past its end date" : p.status}</span></div>
      <button className="pj-name" onClick={onOpen}>{p.name}</button>
      <p className="muted">{[dates, client].filter(Boolean).join(" · ") || "No dates or client yet"}</p>
      <div className="prog"><i style={{ width: `${pct}%` }} /></div>
      <p className="muted">{tasks.length ? `${done} of ${tasks.length} task${tasks.length === 1 ? "" : "s"} done` : "No tasks linked yet"}</p>
      {p.start_date && p.end_date && p.end_date >= p.start_date && <Span p={p} from={p.start_date} to={p.end_date} pct={pct} tasks={tasks} today={today} />}
    </div>
  );
}

function Span({ p, from, to, pct, tasks, today }: { p: Project; from: string; to: string; pct: number; tasks: Task[]; today: string }) {
  const s = new Date(`${from}T00:00:00Z`), e = new Date(`${to}T00:00:00Z`);
  const lo = Date.UTC(s.getUTCFullYear(), s.getUTCMonth(), 1) / DAY, hi = Date.UTC(e.getUTCFullYear(), e.getUTCMonth() + 1, 1) / DAY;
  const at = (d: number) => ((d - lo) / (hi - lo)) * 100;
  const months: { at: number; label: string }[] = [];
  for (let m = new Date(lo * DAY); m.getTime() / DAY < hi; m = new Date(Date.UTC(m.getUTCFullYear(), m.getUTCMonth() + 1, 1)))
    months.push({ at: m.getTime() / DAY, label: new Intl.DateTimeFormat("en-GB", { month: "short", timeZone: "UTC" }).format(m) });
  const a = at(dayNum(from)), b = at(dayNum(to) + 1), now = at(dayNum(today));
  const marks = tasks.filter((t) => t.status !== "done" && t.due_date && t.due_date >= from && t.due_date <= to).sort((x, y) => x.due_date!.localeCompare(y.due_date!)).slice(0, 3);
  return (
    <div className="mg" role="img" aria-label={`${p.name}: ${fmtDate(from)} to ${fmtDate(to)}, ${pct}% done${marks.length ? `; next due: ${marks.map((t) => `${t.title} ${short(t.due_date!)}`).join(", ")}` : ""}`}>
      {months.filter((_, k) => k % Math.ceil(months.length / 6) === 0).map((m) => <span key={m.at} className="mg-m" style={{ left: `${at(m.at)}%` }}>{m.label}</span>)}
      <div className="mg-t"><span className="mg-b" style={{ left: `${a}%`, width: `${b - a}%` }}><i style={{ width: `${pct}%` }} /><span>{short(from)} → {short(to)}</span></span></div>
      {marks.map((t) => {
        const x = at(dayNum(t.due_date!) + 0.5), flip = x > 50;
        return <div key={t.id} className="mg-t"><span className="mg-p" style={{ left: `${x}%` }} /><span className="mg-l" style={flip ? { right: `calc(${100 - x}% + 12px)` } : { left: `calc(${x}% + 12px)` }}>{t.title.length > 34 ? `${t.title.slice(0, 33).trimEnd()}…` : t.title} · {short(t.due_date!)}</span></div>;
      })}
      {now >= 0 && now <= 100 && <span className="mg-now" style={{ left: `${now}%` }} title="Today" />}
    </div>
  );
}
