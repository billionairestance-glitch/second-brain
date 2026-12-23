"use client";
import Link from "next/link";
import { useState } from "react";
import { useBrain } from "@/lib/brain/BrainProvider";
import { localDay, useMyActions, useNextCall, type QueueItem } from "@/lib/brain/hooks";
import { fmtDateTime, safeUrl } from "@/lib/app/fmt";
import { useClients } from "@/lib/app/data";
import { Empty, HudPanel } from "../hud/HudPanel";
import { Drawer } from "../ui/ui";
import { ScheduleForm } from "../calls/ScheduleForm";
import { DIGEST_SCHEDULE, useRunWeeklyReview } from "../calls/weekly";
import { Icon } from "../hud/Header";

const QC = {
  capture: "M12 5v14M5 12h14",
  schedule: "M4 6h16v14H4zM4 10h16M9 3v4M15 3v4",
  ask: "M12 3a3 3 0 0 1 3 3v6a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM5 11a7 7 0 0 0 14 0M12 18v3",
  review: "M4 7h16v13H4zM9 7V4h6v3",
};

/** Four shortcuts: the global Capture drawer, the schedule form, Ask, and running the weekly review now. */
export function QuickCommands() {
  const { setCaptureOpen, pushToast, dataChanged } = useBrain();
  const weekly = useRunWeeklyReview();
  const [sched, setSched] = useState(false);
  const clients = useClients();
  return (
    <HudPanel title="Quick commands" index={0}>
      <div className="qc">
        <button onClick={() => setCaptureOpen(true)} aria-keyshortcuts="c"><Icon d={QC.capture} size={17} />Capture a note</button>
        <button onClick={() => setSched(true)}><Icon d={QC.schedule} size={17} />Schedule a call</button>
        <Link href="/ask/"><Icon d={QC.ask} size={17} />Ask your brain</Link>
        <button onClick={() => void weekly.run()} disabled={weekly.running} title={DIGEST_SCHEDULE.weekly}><Icon d={QC.review} size={17} />{weekly.running ? "Writing weekly review…" : "Run weekly review"}</button>
      </div>
      <Drawer open={sched} onClose={() => setSched(false)} title="Schedule a call">
        <ScheduleForm call={null} clients={clients.data ?? []} onDone={() => { setSched(false); pushToast({ level: "info", title: "Call saved" }); dataChanged(); }} />
      </Drawer>
    </HudPanel>
  );
}

/** The next scheduled call (starts_at > now, status scheduled) with a link to its client's pre-call brief. */
export function NextCallCard() {
  const next = useNextCall();
  const { snap, pushToast, dataChanged } = useBrain();
  const [sched, setSched] = useState(false);
  const clients = useClients();
  const url = safeUrl(next?.meeting_url);
  return (
    <HudPanel title="Next call" className="next-call" index={0}>
      {!snap && <Empty>Linking memory core…</Empty>}
      {snap && !next && (
        <div className="stack">
          <Empty>No upcoming calls scheduled.</Empty>
          <div><button className="hud-btn on" onClick={() => setSched(true)}>Schedule a call</button></div>
        </div>
      )}
      {next && (
        <div className="stack">
          <div>
            <h3 className="nc-title">{next.title}</h3>
            <div className="meta">
              <span>{fmtDateTime(next.starts_at)} (Belgrade)</span>
              {next.duration_min ? <span>{next.duration_min} min</span> : null}
              {next.client ? <Link className="linkish" href={`/clients/?id=${next.client.id}`}>{next.client.name}</Link> : <span>No client linked</span>}
            </div>
          </div>
          {next.agenda && <p className="excerpt">{next.agenda}</p>}
          <div className="frow">
            {next.client_id
              ? <Link className="hud-btn on" href={`/clients/?id=${next.client_id}#brief`}>Open brief</Link>
              : <Link className="hud-btn" href="/calls/#upcoming">Link a client for a brief</Link>}
            {url && <a className="hud-btn" href={url} target="_blank" rel="noopener noreferrer">Join ↗</a>}
          </div>
        </div>
      )}
      <Drawer open={sched} onClose={() => setSched(false)} title="Schedule a call">
        <ScheduleForm call={null} clients={clients.data ?? []} onDone={() => { setSched(false); pushToast({ level: "info", title: "Call saved" }); dataChanged(); }} />
      </Drawer>
    </HudPanel>
  );
}

const byUrgency = (a: QueueItem, b: QueueItem) =>
  Number(b.overdue) - Number(a.overdue) || (a.due ?? "9999-12-31").localeCompare(b.due ?? "9999-12-31");

/** Due today or overdue (my open tasks + my open action items), overdue first. Undated and later items live on Tasks. Checkboxes persist via RPC. */
export function TodaysTasks() {
  const { items, toggle } = useMyActions();
  const { openNote, snap } = useBrain();
  const today = localDay();
  const LIMIT = 3;
  const isDue = (i: QueueItem) => i.overdue || (!!i.due && i.due <= today);
  const dueItems = items.filter((i) => !i.done && isDue(i)).sort(byUrgency);
  const later = items.filter((i) => !i.done && !isDue(i)).length;
  const done = items.filter((i) => i.done && isDue(i));
  const shown = [...dueItems.slice(0, LIMIT), ...done].slice(0, LIMIT + 1);
  return (
    <HudPanel title="Today's tasks" readout={<span aria-live="polite">{snap ? `${dueItems.length} due` : "—"}</span>} index={1}>
      {snap && shown.length === 0 && <Empty>Nothing due today or overdue.</Empty>}
      {shown.map((it) => (
        <div key={it.key} className={`q-item${it.done ? " done" : ""}`}>
          <input type="checkbox" className="chk" checked={it.done} onChange={() => void toggle(it)} aria-label={`Mark "${it.text}" ${it.done ? "not done" : "done"}`} />
          <div>
            <span className="q-text">{it.text}</span>
            <div className="q-meta" style={it.overdue ? { color: "var(--err)" } : undefined}>
              {it.noteId
                ? <button className="linkish" style={{ color: "inherit", letterSpacing: "inherit" }} onClick={() => openNote(it.noteId!)}>{it.meta}{it.overdue ? " · Overdue" : ""}</button>
                : <>{it.meta}{it.overdue ? " · Overdue" : ""}</>}
            </div>
          </div>
        </div>
      ))}
      <div className="frow" style={{ marginTop: 8 }}>
        {dueItems.length > LIMIT && <span className="muted small">+{dueItems.length - LIMIT} more due</span>}
        {later > 0 && <span className="muted small">{later} more open with no or later due date</span>}
        <Link className="hud-btn" href="/tasks/">All tasks & projects →</Link>
      </div>
    </HudPanel>
  );
}
