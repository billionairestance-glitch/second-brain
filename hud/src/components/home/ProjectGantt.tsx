"use client";
import Link from "next/link";
import type { CSSProperties } from "react";
import { sb } from "@/lib/supabase";
import { must, useLoad } from "@/lib/app/useLoad";
import { fmtDate } from "@/lib/app/fmt";
import { localDay } from "@/lib/brain/hooks";
import { Empty, HudPanel } from "../hud/HudPanel";
import { Badge, ErrorLine } from "../ui/ui";

type Row = { id: string; name: string; status: string; start_date: string | null; end_date: string | null; clients: { name: string } | null };

const DAY = 86_400_000;
const dayNum = (d: string) => Math.round(Date.parse(`${d}T00:00:00Z`) / DAY);
const STATUS_COLOR: Record<string, string> = { active: "#8B7CFF", paused: "#F5B14C", done: "#5FD39A" };

/** Gantt of every project that isn't done (projects.start_date → end_date), task progress inside each bar, a line for today. */
export function ProjectGantt({ index }: { index?: number }) {
  const q = useLoad(async () => {
    const [p, t] = await Promise.all([
      sb().from("projects").select("id, name, status, start_date, end_date, clients(name)").neq("status", "done").order("start_date", { ascending: true, nullsFirst: false }),
      sb().from("tasks").select("project_id, status").not("project_id", "is", null),
    ]);
    const prog = new Map<string, { n: number; done: number }>();
    for (const x of must(t)) {
      const c = prog.get(x.project_id!) ?? { n: 0, done: 0 };
      c.n++;
      if (x.status === "done") c.done++;
      prog.set(x.project_id!, c);
    }
    return { projects: must(p) as unknown as Row[], prog };
  }, []);

  const today = localDay();
  const all = q.data?.projects ?? [];
  const dated = all.filter((p) => p.start_date && p.end_date && p.end_date >= p.start_date);
  const rows = dated.slice(0, 2); // the card shows the first two; the rest are one click away
  const undated = all.filter((p) => !dated.includes(p));

  // range: first start → last end (and today), widened to whole months
  let lo = 0, hi = 1;
  const months: { at: number; label: string }[] = [];
  if (dated.length) {
    const starts = [...dated.map((p) => p.start_date!), today].sort();
    const ends = [...dated.map((p) => p.end_date!), today].sort();
    const s = new Date(`${starts[0]}T00:00:00Z`), e = new Date(`${ends[ends.length - 1]}T00:00:00Z`);
    const first = new Date(Date.UTC(s.getUTCFullYear(), s.getUTCMonth(), 1));
    const last = new Date(Date.UTC(e.getUTCFullYear(), e.getUTCMonth() + 1, 1));
    lo = first.getTime() / DAY;
    hi = last.getTime() / DAY;
    for (let m = new Date(first); m < last; m = new Date(Date.UTC(m.getUTCFullYear(), m.getUTCMonth() + 1, 1))) {
      const fmt = m.getUTCMonth() === 0 || months.length === 0 ? { month: "short", year: "numeric" } as const : { month: "short" } as const;
      months.push({ at: m.getTime() / DAY, label: new Intl.DateTimeFormat("en-GB", { ...fmt, timeZone: "UTC" }).format(m).toUpperCase() });
    }
  }
  const pct = (d: number) => `${((d - lo) / (hi - lo)) * 100}%`;
  const todayN = dayNum(today);

  return (
    <HudPanel title="Project timeline" readout={q.data ? `${all.length} project${all.length === 1 ? "" : "s"}` : "—"} index={index} className="gantt-panel">
      <ErrorLine>{q.error}</ErrorLine>
      {q.data && all.length === 0 && <Empty>No active or paused projects. Finished ones are under Tasks &amp; projects › Finished projects.</Empty>}
      {dated.length > 0 && (
        <div className="gantt" role="table" aria-label="Projects by start and end date">
          <div className="g-row g-head" role="row">
            <span className="g-label micro" role="columnheader">PROJECT</span>
            <div className="g-track" role="columnheader" aria-label="Timeline">
              {months.filter((_, k) => k % Math.ceil(months.length / 4) === 0).map((m) => <span key={m.at} className="g-month" style={{ left: pct(m.at) }}>{m.label}</span>)}
            </div>
          </div>
          {rows.map((p, i) => {
            const a = dayNum(p.start_date!), b = dayNum(p.end_date!) + 1; // end date is inclusive
            const pr = q.data!.prog.get(p.id);
            const late = p.status !== "done" && p.end_date! < today;
            const color = late ? "#FF6B8A" : STATUS_COLOR[p.status] ?? "#8B7CFF";
            const when = `${fmtDate(p.start_date)} → ${fmtDate(p.end_date)}`;
            return (
              <div key={p.id} className="g-row" role="row">
                <div className="g-label" role="cell">
                  <Link className="linkish g-name" href={`/tasks/?project=${p.id}`}>{p.name}</Link>
                  <span className="meta">{p.clients?.name && <span>{p.clients.name}</span>}<Badge kind={late ? "bad" : p.status === "paused" ? "warn" : p.status === "done" ? "ok" : ""}>{late ? "past end" : p.status}</Badge></span>
                </div>
                <div className="g-track" role="cell">
                  {months.map((m) => <span key={m.at} className="g-grid" style={{ left: pct(m.at) }} aria-hidden />)}
                  <Link href={`/tasks/?project=${p.id}`} className="g-bar" title={`${p.name}: ${when}${pr ? ` · ${pr.done}/${pr.n} tasks done` : ""}`}
                    style={{ left: pct(a), width: `calc(${pct(b)} - ${pct(a)})`, "--c": color, "--i": i } as CSSProperties}
                    aria-label={`${p.name}, ${when}, ${pr ? `${pr.done} of ${pr.n} tasks done` : "no tasks"}`}>
                    {pr && pr.n > 0 && <span className="g-fill" style={{ width: `${(pr.done / pr.n) * 100}%` }} />}
                    <span className="g-text">{when}{pr ? ` · ${pr.done}/${pr.n}` : ""}</span>
                  </Link>
                  {todayN >= lo && todayN < hi && <span className="g-today" style={{ left: pct(todayN) }} aria-hidden />}
                  {i === rows.length - 1 && todayN >= lo && todayN < hi && <span className="g-today-label" style={{ left: pct(todayN) }} aria-hidden>TODAY</span>}
                </div>
              </div>
            );
          })}
        </div>
      )}
      {dated.length > rows.length && <Link className="linkish small" href="/tasks/">+{dated.length - rows.length} more on Tasks &amp; projects</Link>}
      {undated.length > 0 && (
        <p className="muted small" style={{ margin: "8px 0 0" }}>
          Missing dates:{" "}
          {undated.map((p, i) => (
            <span key={p.id}>{i > 0 && ", "}<Link className="linkish" href={`/tasks/?project=${p.id}`}>{p.name}</Link>
              {p.start_date ? ` (starts ${fmtDate(p.start_date)}, no end)` : p.end_date ? ` (ends ${fmtDate(p.end_date)}, no start)` : ""}</span>
          ))}
        </p>
      )}
    </HudPanel>
  );
}
