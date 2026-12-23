"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { invoke, sb } from "../supabase";
import { useBrain } from "../brain/BrainProvider";
import { fmtTime, localDay, queueOf, subsystemsOf } from "../brain/hooks";
import type { Snapshot } from "../brain/snapshot";
import { INDEX_REASONS, REASON_LABEL, type AttentionRow } from "@/components/calls/Attention";
import { fmtDate, friendly } from "./fmt";
import { must, useLoad } from "./useLoad";

export type NoticeKind = "call" | "digest" | "note" | "task" | "project" | "idea" | "system";
/** `id` changes when there is something new to say about the same thing (new due date, digest rewritten), which makes it unread again. */
export type Notice = { id: string; kind: NoticeKind; title: string; body: string; at: string; href: string };

const DAY = 86400e3;
const JOB: Record<string, string> = { ingest: "Adding notes", autotag: "Auto-tagging", embed: "Indexing", ask: "Ask", nightly: "The nightly update", weekly: "The weekly review" };
/** Start of a day in Belgrade (winter time; an hour off in summer, which only affects the "x ago" label). */
const startOf = (day: string, plus = 0) => new Date(Date.parse(`${day}T00:00:00+01:00`) + plus * DAY).toISOString();

type Match = { id: string; kind: "framework" | "offer"; name: string; similarity: number };
/** Weaker matches than this are only listed in the client's pre-call brief. */
const GOOD_MATCH = 0.82;
const tried = new Set<string>();

/**
 * Frameworks and offers that fit a client by meaning (pre-call-brief without its AI text, so no Gemini quota is used).
 * Asked again only when the client has a new call or the Library changed; the answer is kept in this browser.
 */
async function matchesFor(s: Snapshot, clientId: string, stamp: string): Promise<Match[]> {
  const key = `sb-fit-${clientId}`;
  try {
    const kept = JSON.parse(localStorage.getItem(key) ?? "null") as { stamp: string; list: Match[] } | null;
    if (kept?.stamp === stamp) return kept.list;
  } catch { /* unreadable or blocked storage: ask again */ }
  if (tried.has(key + stamp)) return [];
  tried.add(key + stamp);
  const r = await invoke<{ relevant_frameworks_and_offers?: Match[] }>("pre-call-brief", { client_id: clientId, include_brief: false });
  if (!r.ok) return [];
  const list = (r.data.relevant_frameworks_and_offers ?? []).map(({ id, kind, name, similarity }) => ({ id, kind, name, similarity }));
  try { localStorage.setItem(key, JSON.stringify({ stamp, list })); } catch { /* asked again next time */ }
  return list;
}

async function ideas(s: Snapshot): Promise<Notice[]> {
  const library = [...s.frameworks, ...s.offers];
  if (!library.length) return [];
  const projects = must(await sb().from("projects").select("name, client_id"));
  const libAt = library.map((x) => x.updated_at).sort().at(-1)!;
  const per = await Promise.all(s.clients.map(async (c): Promise<Notice[]> => {
    const calls = s.calls.filter((x) => x.client_id === c.id);
    if (!calls.length) return [];
    const lastCall = calls.map((x) => x.call_date).sort().at(-1)!;
    const list = await matchesFor(s, c.id, `${calls.length}|${lastCall}|${libAt}|${library.length}`);
    // already in use: an applied framework, or an offer this client's projects are named after
    const names = projects.filter((p) => p.client_id === c.id).map((p) => p.name.toLowerCase());
    const used = (m: Match) => m.kind === "framework"
      ? s.clientFrameworks.some((x) => x.client_id === c.id && x.framework_id === m.id)
      : names.some((n) => n.includes(m.name.toLowerCase().replace(/\s*\boffer\b\s*/g, " ").trim()));
    return list.filter((m) => m.similarity >= GOOD_MATCH && library.some((x) => x.id === m.id) && !used(m)).map((m) => ({
      id: `idea:${c.id}:${m.id}`, kind: "idea", title: `${m.name} could fit ${c.name}`,
      body: `${Math.round(m.similarity * 100)}% match with your calls. ${m.kind === "framework" ? "Apply the framework to this client." : "See the offer in the client's brief."}`,
      at: [libAt, startOf(lastCall)].sort().at(-1)!,
      href: m.kind === "framework" ? `/clients/?id=${c.id}&apply=${m.id}` : `/clients/?id=${c.id}&brief=1`,
    }));
  }));
  return per.flat();
}

async function collect(s: Snapshot): Promise<Notice[]> {
  const db = sb(), now = Date.now(), today = localDay();
  const since = (days: number) => new Date(now - days * DAY).toISOString();
  const [calls, digests, attention, projects, scheduled] = await Promise.all([
    db.from("calls").select("id, note_id, created_at, client_id").gte("created_at", since(14)).then(must),
    db.from("digests").select("id, kind, period_start, period_end, created_at, updated_at, summary").gte("updated_at", since(21)).then(must),
    db.from("v_untagged_or_stale").select("note_id, title, reasons").then(must) as Promise<Pick<AttentionRow, "note_id" | "title" | "reasons">[]>,
    db.from("projects").select("id, name, client_id, end_date, status, tasks(status, completed_at)").then(must),
    db.from("scheduled_calls").select("id, title, starts_at, duration_min, client_id").eq("status", "scheduled").then(must),
  ]);
  const out: Notice[] = [];
  const clientName = (id: string | null) => s.clients.find((c) => c.id === id)?.name;

  for (const c of calls) {
    const note = s.notes.find((n) => n.id === c.note_id);
    if (note) out.push({ id: `call:${c.id}`, kind: "call", title: "Call added", body: [note.title, clientName(c.client_id)].filter(Boolean).join(" · "), at: c.created_at, href: `/calls/?note=${note.id}` });
  }

  for (const d of digests) {
    const weekly = d.kind === "weekly", at = weekly ? d.updated_at : d.created_at;
    if (at < since(weekly ? 21 : 7)) continue;
    out.push({ id: `digest:${d.id}:${weekly ? at : ""}`, kind: "digest", title: weekly ? "Weekly review is ready" : "Daily digest is ready", body: weekly ? `${fmtDate(d.period_start)} – ${fmtDate(d.period_end)}` : fmtDate(d.period_start), at, href: `/calls/?view=digests&digest=${d.id}` });
  }

  const noteIds = attention.map((a) => a.note_id);
  const dates = noteIds.length ? must(await db.from("notes").select("id, created_at, content_updated_at").in("id", noteIds)) : [];
  for (const a of attention) {
    const when = dates.find((n) => n.id === a.note_id), at = when?.content_updated_at ?? when?.created_at ?? new Date(now).toISOString(), reasons = a.reasons ?? [];
    // indexing clears by itself within minutes; it only needs a look when it is stuck
    if (reasons.length && reasons.every((r) => INDEX_REASONS.includes(r)) && now - Date.parse(at) < DAY) continue;
    out.push({ id: `note:${a.note_id}:${at}`, kind: "note", title: reasons.includes("call_without_client") ? "Call needs a client" : "Note needs attention", body: [a.title, reasons.map((r) => REASON_LABEL[r] ?? r).join(", ")].filter(Boolean).join(" · "), at, href: `/calls/?view=attention&note=${a.note_id}` });
  }

  for (const q of queueOf(s).items) {
    if (!q.due || q.due > today) continue;
    const late = q.due < today;
    out.push({ id: `task:${q.id}:${q.due}:${late ? "late" : "today"}`, kind: "task", title: late ? "Task is overdue" : "Task is due today", body: `${q.text}${late ? ` · due ${fmtDate(q.due)}` : ""}`, at: startOf(q.due, late ? 1 : 0), href: q.kind === "task" ? `/tasks/?task=${q.id}` : q.noteId ? `/calls/?note=${q.noteId}` : "/tasks/" });
  }

  for (const p of projects) {
    if (p.status === "done") continue;
    const href = `/tasks/?project=${p.id}&open=1`;
    if (p.end_date && p.end_date < today) out.push({ id: `project:${p.id}:late:${p.end_date}`, kind: "project", title: "Project is past its end date", body: `${p.name} · ended ${fmtDate(p.end_date)}`, at: startOf(p.end_date, 1), href });
    else if (p.end_date && startOf(p.end_date, -7) <= new Date(now).toISOString()) out.push({ id: `project:${p.id}:soon:${p.end_date}`, kind: "project", title: "Project ends soon", body: `${p.name} · ends ${fmtDate(p.end_date)}`, at: startOf(p.end_date, -7), href });
    if (p.tasks.length && p.tasks.every((t) => t.status === "done")) {
      const at = p.tasks.map((t) => t.completed_at ?? "").sort().at(-1) || new Date(now).toISOString();
      out.push({ id: `project:${p.id}:finished:${p.tasks.length}`, kind: "project", title: "All tasks done, close the project?", body: p.name, at, href });
    }
  }

  for (const c of scheduled) {
    const start = Date.parse(c.starts_at), end = start + (c.duration_min ?? 0) * 60e3, who = clientName(c.client_id);
    const day = localDay(new Date(start)), body = [c.title, who, `${day === today ? "" : `${fmtDate(day)}, `}${fmtTime(c.starts_at)}`].filter(Boolean).join(" · ");
    if (end < now) out.push({ id: `slot:${c.id}:notes:${c.starts_at}`, kind: "call", title: "Call ended, add its notes", body, at: new Date(end).toISOString(), href: `/calls/?slot=${c.id}` });
    else if (day === today) out.push({ id: `slot:${c.id}:today:${c.starts_at}`, kind: "call", title: "Call today", body, at: startOf(day), href: `/calls/?slot=${c.id}` });
  }

  for (const f of subsystemsOf(s)) {
    if (!f.last || (f.status !== "warn" && f.status !== "error")) continue;
    out.push({ id: `system:${f.last.id}`, kind: "system", title: f.noCredits ? "AI paused, free quota used" : `${JOB[f.key] ?? f.name} had a problem`, body: f.noCredits ? "It resets at midnight Pacific time." : f.note ? friendly(f.note) : f.last.event.replace(/_/g, " "), at: f.last.created_at, href: "/logs/" });
  }

  return out;
}

// ---------- read state ----------
/** Short stand-in for an id: the list of read notices travels with the sign-in token, so it has to stay small. */
const short = (id: string) => { let h = 5381; for (let i = 0; i < id.length; i++) h = (Math.imul(h, 33) ^ id.charCodeAt(i)) >>> 0; return h.toString(36); };
const KEY = "sb-notices-read", KEEP = 90;
const parse = (v: unknown) => (typeof v === "string" ? v.split(".").filter(Boolean) : []);
const local = () => { try { return parse(localStorage.getItem(KEY)); } catch { return []; } };

/** Everything that needs the owner, newest first, and which of it is unread. Read state is kept on the owner's account, so it follows every device. */
export function useNotices() {
  const { snap } = useBrain();
  const [read, setRead] = useState<string[] | null>(null);
  const q = useLoad(async () => {
    if (!snap) return null;
    const [list, user] = await Promise.all([collect(snap), sb().auth.getUser()]);
    setRead((r) => [...new Set([...(r ?? []), ...local(), ...parse(user.data.user?.user_metadata?.notices_read)])]);
    return list;
  }, [snap?.loadedAt]);
  const { reload } = q;
  // dates pass (a task becomes overdue, a call ends) without any data changing
  useEffect(() => { const id = setInterval(reload, 10 * 60e3); return () => clearInterval(id); }, [reload]);

  // matching can take several seconds, so it joins the list when it is ready
  const fits = useLoad(async () => (snap ? ideas(snap) : []), [snap?.loadedAt]).data;
  const list = useMemo(() => q.data && [...q.data, ...(fits ?? [])].sort((a, b) => b.at.localeCompare(a.at)), [q.data, fits]);
  const unread = useMemo(() => new Set(list && read ? list.filter((n) => !read.includes(short(n.id))).map((n) => n.id) : []), [list, read]);
  const markRead = useCallback(() => {
    if (!list || !unread.size) return;
    const now = list.map((n) => short(n.id)), next = [...now, ...(read ?? []).filter((x) => !now.includes(x))].slice(0, Math.max(KEEP, now.length));
    setRead(next);
    try { localStorage.setItem(KEY, next.join(".")); } catch { /* the account copy below still counts */ }
    void sb().auth.updateUser({ data: { notices_read: next.slice(0, KEEP).join(".") } }).catch(() => undefined);
  }, [list, read, unread]);
  return { list, unread, markRead, error: q.error };
}
