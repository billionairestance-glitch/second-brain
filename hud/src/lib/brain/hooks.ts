"use client";
import { useCallback, useMemo, useState } from "react";
import { sb } from "../supabase";
import { useBrain } from "./BrainProvider";
import type { Attendee, LogRow, Snapshot } from "./snapshot";

export const TZ = "Europe/Belgrade";
/** YYYY-MM-DD in Europe/Belgrade */
export function localDay(d = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}
export function addDays(day: string, n: number) {
  const d = new Date(day + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export function fmtTime(iso: string) {
  return new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
}
export function fmtDay(day: string | null | undefined) {
  if (!day) return "—";
  return new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", timeZone: "UTC" }).format(new Date(day + "T12:00:00Z")).toUpperCase();
}
export function fmtWhen(iso: string) {
  const d = new Date(iso);
  const sameDay = localDay(d) === localDay();
  return sameDay ? fmtTime(iso) : `${fmtDay(localDay(d))} ${fmtTime(iso)}`;
}

// ---------- counts ----------
export type Counts = { notes: number; chunks: number; embedded: number; tokens: number; summarized: number; topicTags: number; notesWithTopic: number };
export function countsOf(s: Snapshot): Counts {
  return {
    notes: s.notes.length,
    chunks: s.chunks.length,
    embedded: s.embeddedChunks,
    tokens: s.chunks.reduce((a, c) => a + (c.token_count ?? 0), 0),
    summarized: s.notes.filter((n) => n.summary && n.summary.trim()).length,
    topicTags: s.topicTagCount,
    notesWithTopic: s.notes.filter((n) => (s.noteTopics[n.id]?.length ?? 0) > 0).length,
  };
}
export function useCounts(): Counts | null {
  const { snap } = useBrain();
  return useMemo(() => (snap ? countsOf(snap) : null), [snap]);
}

// ---------- subsystems ----------
export type SubStatus = "ok" | "warn" | "error" | "offline";
export type Subsystem = { key: string; name: string; status: SubStatus; last: LogRow | null; note: string | null };
const FAMILIES: { key: string; name: string; match: (e: string) => boolean }[] = [
  { key: "ingest", name: "INGEST", match: (e) => ["ingested", "updated", "secret_redacted", "ingest_failed", "chunking_failed"].includes(e) },
  { key: "autotag", name: "AUTO-TAG", match: (e) => e.startsWith("autotag_") },
  { key: "embed", name: "EMBED", match: (e) => e.startsWith("embedding_") || e.startsWith("embed_worker_") },
  { key: "ask", name: "ASK", match: (e) => e === "ask" || e.startsWith("ask_") },
  { key: "nightly", name: "NIGHTLY", match: (e) => e === "nightly_run" },
  { key: "weekly", name: "WEEKLY", match: (e) => e.startsWith("weekly_review") },
];
export function detailNote(row: LogRow | null): string | null {
  if (!row) return null;
  const d = (row.details ?? {}) as Record<string, unknown>;
  const v = d.reason ?? d.error ?? d.message;
  return v ? String(v).slice(0, 160) : null;
}
export function subsystemsOf(s: Snapshot): Subsystem[] {
  return FAMILIES.map((f) => {
    const last = s.logs.find((l) => f.match(l.event)) ?? null; // logs are newest first
    const status: SubStatus = !last ? "offline" : last.level === "error" ? "error" : last.level === "warn" ? "warn" : "ok";
    return { key: f.key, name: f.name, status, last, note: detailNote(last) };
  });
}
export function useSubsystems(): Subsystem[] {
  const { snap } = useBrain();
  return useMemo(() => (snap ? subsystemsOf(snap) : []), [snap]);
}

// ---------- my actions ----------
export type QueueItem = {
  key: string;
  kind: "task" | "action";
  id: string; // task id or action item id
  callId: string | null;
  text: string;
  meta: string;
  due: string | null;
  overdue: boolean;
  noteId: string | null;
  done: boolean;
};
export function queueOf(s: Snapshot): { items: QueueItem[]; others: number } {
  const mine = s.actions.filter((a) => a.owner_scope === "mine");
  const byKey = new Map(s.actions.map((a) => [`${a.call_id}:${a.action_item_id}`, a]));
  const today = localDay();
  const items: QueueItem[] = s.tasks.map((t) => {
    const a = t.call_id && t.action_item_id ? byKey.get(`${t.call_id}:${t.action_item_id}`) : undefined;
    const call = t.call_id ? s.calls.find((c) => c.id === t.call_id) : undefined;
    const callNote = call?.note_id ? s.notes.find((n) => n.id === call.note_id) : undefined;
    const src = a?.note_title ?? callNote?.title ?? "manual task";
    const date = a?.call_date ?? call?.call_date ?? null;
    return {
      key: `t:${t.id}`, kind: "task", id: t.id, callId: t.call_id, text: t.title,
      meta: `${src.toUpperCase()}${date ? " · " + fmtDay(date) : ""}${t.due_date ? " · DUE " + fmtDay(t.due_date) : ""}`,
      due: t.due_date, overdue: !!t.due_date && t.due_date < today, noteId: a?.note_id ?? callNote?.id ?? null, done: false,
    };
  });
  const taskKeys = new Set(s.tasks.filter((t) => t.call_id && t.action_item_id).map((t) => `${t.call_id}:${t.action_item_id}`));
  for (const a of mine) {
    if (taskKeys.has(`${a.call_id}:${a.action_item_id}`)) continue;
    items.push({
      key: `a:${a.call_id}:${a.action_item_id}`, kind: "action", id: a.action_item_id ?? "", callId: a.call_id, text: a.text ?? "",
      meta: `${(a.note_title ?? "call").toUpperCase()} · ${fmtDay(a.call_date)}`, due: a.due_date, overdue: !!a.overdue, noteId: a.note_id, done: false,
    });
  }
  return { items, others: s.actions.filter((a) => a.owner_scope === "others").length };
}

/** Priority queue with optimistic toggles (rollback on error). Done items stay visible (struck) for this session. */
export function useMyActions() {
  const { snap, refetch, pushToast } = useBrain();
  const base = useMemo(() => (snap ? queueOf(snap) : { items: [], others: 0 }), [snap]);
  const [doneMap, setDoneMap] = useState<Record<string, QueueItem>>({});
  const items = useMemo(() => {
    const open = base.items.filter((i) => !doneMap[i.key]);
    return [...open, ...Object.values(doneMap)];
  }, [base, doneMap]);

  const toggle = useCallback(
    async (item: QueueItem) => {
      const nowDone = !doneMap[item.key];
      setDoneMap((m) => {
        const n = { ...m };
        if (nowDone) n[item.key] = { ...item, done: true };
        else delete n[item.key];
        return n;
      });
      const db = sb();
      const r =
        item.kind === "task"
          ? await db.rpc("set_task_status", { p_task_id: item.id, p_status: nowDone ? "done" : "todo" })
          : await db.rpc("set_action_item_done", { p_call_id: item.callId!, p_item_id: item.id, p_done: nowDone });
      if (r.error || r.data === false) {
        setDoneMap((m) => {
          const n = { ...m };
          if (nowDone) delete n[item.key];
          else n[item.key] = { ...item, done: true };
          return n;
        });
        pushToast({ level: "error", title: "ACTION NOT SAVED", body: r.error?.message ?? "not found" });
        return;
      }
      void refetch();
    },
    [doneMap, pushToast, refetch],
  );
  return { items, others: base.others, open: items.filter((i) => !i.done).length, toggle };
}

// ---------- density / timeline / next call ----------
export type Density = { noteId: string; title: string; date: string; count: number };
export function densityOf(s: Snapshot): Density[] {
  const per: Record<string, number> = {};
  for (const c of s.chunks) per[c.note_id] = (per[c.note_id] ?? 0) + 1;
  return s.notes.map((n) => ({ noteId: n.id, title: n.title, date: n.note_date, count: per[n.id] ?? 0 })).sort((a, b) => b.count - a.count);
}
export function useChunkDensity(): Density[] {
  const { snap } = useBrain();
  return useMemo(() => (snap ? densityOf(snap) : []), [snap]);
}

export function useTimeline(days = 30) {
  const { snap } = useBrain();
  return useMemo(() => {
    const end = localDay();
    const start = addDays(end, -(days - 1));
    const notes = (snap?.notes ?? []).filter((n) => n.note_date >= start && n.note_date <= end);
    return { start, end, notes };
  }, [snap, days]);
}

export function useEventStream() {
  const { events, freshIds, realtime } = useBrain();
  return { events, freshIds, realtime };
}

export function useNextCall() {
  const { snap } = useBrain();
  return useMemo(() => {
    const c = snap?.scheduled.find((x) => new Date(x.starts_at).getTime() > snap.loadedAt);
    if (!c) return null;
    return { ...c, client: snap!.clients.find((k) => k.id === c.client_id) ?? null };
  }, [snap]);
}

// ---------- people ----------
export function isOwnerAttendee(a: Attendee, aliases: string[], email: string | null) {
  const n = (a.name ?? "").trim().toLowerCase();
  const e = (a.email ?? "").trim().toLowerCase();
  if (a.role === "internal" || a.role === "consultant") return true;
  if (n && aliases.includes(n)) return true;
  if (e && (aliases.includes(e) || (email && e === email.toLowerCase()))) return true;
  return false;
}
export type Person = { key: string; name: string; email: string | null; role: string | null; callIds: string[] };
export function peopleOf(s: Snapshot): Person[] {
  const map = new Map<string, Person>();
  for (const c of s.calls) {
    for (const a of c.attendees) {
      if (!a.name && !a.email) continue;
      if (isOwnerAttendee(a, s.aliases, s.userEmail)) continue;
      const key = (a.name ?? a.email ?? "").trim().toLowerCase();
      const p = map.get(key) ?? { key, name: a.name ?? a.email ?? "", email: a.email ?? null, role: a.role ?? null, callIds: [] };
      if (!p.email && a.email) p.email = a.email;
      if (a.role && a.role !== "external") p.role = a.role;
      if (!p.callIds.includes(c.id)) p.callIds.push(c.id);
      map.set(key, p);
    }
  }
  return [...map.values()].sort((a, b) => b.callIds.length - a.callIds.length || a.name.localeCompare(b.name));
}
export function usePeople() {
  const { snap } = useBrain();
  return useMemo(() => (snap ? peopleOf(snap) : []), [snap]);
}
