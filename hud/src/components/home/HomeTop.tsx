"use client";
import Link from "next/link";
import { useState } from "react";
import { useBrain } from "@/lib/brain/BrainProvider";
import { useMyActions, useNextCall, type QueueItem } from "@/lib/brain/hooks";
import { fmtDateTime, safeUrl } from "@/lib/app/fmt";
import { useClients } from "@/lib/app/data";
import { Empty, HudPanel } from "../hud/HudPanel";
import { Drawer } from "../ui/ui";
import { ScheduleForm } from "../calls/ScheduleForm";
import { Icon } from "../hud/Header";

const QC = {
  capture: "M12 5v14M5 12h14",
  schedule: "M4 6h16v14H4zM4 10h16M9 3v4M15 3v4",
  ask: "M12 3a3 3 0 0 1 3 3v6a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM5 11a7 7 0 0 0 14 0M12 18v3",
  review: "M4 7h16v13H4zM9 7V4h6v3",
};

/** Four shortcuts: the global Capture drawer, the schedule form, Ask, and Calls › Digests (where the weekly review runs). */
export function QuickCommands() {
  const { setCaptureOpen, pushToast, dataChanged } = useBrain();
  const [sched, setSched] = useState(false);
  const clients = useClients();
  return (
    <HudPanel title="QUICK COMMANDS" index={0}>
      <div className="qc">
        <button onClick={() => setCaptureOpen(true)} aria-keyshortcuts="c"><Icon d={QC.capture} size={17} />Capture a note</button>
        <button onClick={() => setSched(true)}><Icon d={QC.schedule} size={17} />Schedule a call</button>
        <Link href="/ask/"><Icon d={QC.ask} size={17} />Ask your brain</Link>
        <Link href="/calls/#digests"><Icon d={QC.review} size={17} />Run weekly review</Link>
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
    <HudPanel title="NEXT CALL" className="next-call" index={0}>
      {!snap && <Empty>Linking memory core…</Empty>}
      {snap && !next && (
        <div className="stack">
          <Empty>No upcoming calls scheduled.</Empty>
          <div><button className="hud-btn on" onClick={() => setSched(true)}>+ SCHEDULE A CALL</button></div>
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
            {url && <a className="hud-btn" href={url} target="_blank" rel="noopener noreferrer">JOIN ↗</a>}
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

/** My open tasks + my open action items: overdue first, then by due date. Checkboxes persist via RPC. */
export function TodaysTasks() {
  const { items, open, toggle } = useMyActions();
  const { openNote, snap } = useBrain();
  const LIMIT = 8;
  const openItems = items.filter((i) => !i.done).sort(byUrgency);
  const done = items.filter((i) => i.done);
  const shown = [...openItems.slice(0, LIMIT), ...done];
  return (
    <HudPanel title="TODAY'S TASKS" readout={<span aria-live="polite">{snap ? `${open} OPEN` : "—"}</span>} index={1}>
      {snap && items.length === 0 && <Empty>Nothing open. Nice.</Empty>}
      {shown.map((it) => (
        <div key={it.key} className={`q-item${it.done ? " done" : ""}`}>
          <input type="checkbox" className="chk" checked={it.done} onChange={() => void toggle(it)} aria-label={`Mark "${it.text}" ${it.done ? "not done" : "done"}`} />
          <div>
            <span className="q-text">{it.text}</span>
            <div className="q-meta" style={it.overdue ? { color: "var(--err)" } : undefined}>
              {it.noteId
                ? <button className="linkish" style={{ color: "inherit", letterSpacing: "inherit" }} onClick={() => openNote(it.noteId!)}>{it.meta}{it.overdue ? " · OVERDUE" : ""}</button>
                : <>{it.meta}{it.overdue ? " · OVERDUE" : ""}</>}
            </div>
          </div>
        </div>
      ))}
      <div className="frow" style={{ marginTop: 8 }}>
        {openItems.length > LIMIT && <span className="muted small">+{openItems.length - LIMIT} more</span>}
        <Link className="hud-btn" href="/tasks/">ALL TASKS & PROJECTS →</Link>
      </div>
    </HudPanel>
  );
}
