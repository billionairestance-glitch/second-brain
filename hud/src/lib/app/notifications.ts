"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { invoke, sb } from "../supabase";
import { useBrain } from "../brain/BrainProvider";
import { fmtTime, localDay, queueOf, subsystemsOf } from "../brain/hooks";
import type { Snapshot } from "../brain/snapshot";
import { INDEX_REASONS, REASON_LABEL, type AttentionRow } from "@/components/calls/Attention";
import { fmtDate, friendly } from "./fmt";
import { must, useLoad } from "./useLoad";
import { useAgentTick } from "../agents/live";

export type NoticeKind = "call" | "digest" | "note" | "task" | "project" | "idea" | "system" | "approval" | "agent";
/** `id` changes when there is something new to say about the same thing (new due date, digest rewritten), which makes it unread again. */
export type Notice = { id: string; kind: NoticeKind; title: string; body: string; at: string; href: string; /** something a bot created, which the owner can take back from the list */ remove?: { table: "agents" | "agent_departments"; id: string; ask: string } };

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

/** What the AI team needs the owner for. Everyone still waiting for a decision is one notice, and so is a crowd of bots connecting. */
async function teamNotices(): Promise<Notice[]> {
  const db = sb(), since = new Date(Date.now() - 14 * DAY).toISOString();
  const [agents, departments, pending] = await Promise.all([
    db.from("agents").select("id, name, department_id, heads_department_id, created_by_agent_id, reason, origin, first_connected_at, created_at").is("retired_at", null).then(must),
    db.from("agent_departments").select("id, name, created_by_agent_id, reason, created_at").then(must),
    db.from("agent_actions").select("id, title, agent_id, created_at", { count: "exact" }).eq("approval", "pending").order("created_at", { ascending: false }).limit(1),
  ]);
  const latest = must(pending)[0], n = pending.count ?? 0, out: Notice[] = [];
  const named = (id: string | null) => agents.find((a) => a.id === id)?.name ?? "A bot";
  if (latest) out.push({ id: `approval:${latest.id}`, kind: "approval", title: n > 1 ? `${n} things are waiting for your OK` : "Waiting for your OK", body: `${latest.title} · ${named(latest.agent_id)}`, at: latest.created_at, href: "/agents/?approvals=1" });

  for (const d of departments) {
    if (!d.created_by_agent_id || d.created_at < since) continue;
    const head = agents.find((a) => a.heads_department_id === d.id);
    out.push({ id: `dept:${d.id}`, kind: "agent", title: `New department: ${d.name}`, body: `${named(d.created_by_agent_id)}: ${d.reason ?? "no reason given"}`, at: d.created_at, href: head ? `/agents/?id=${head.id}` : "/agents/",
      remove: { table: "agent_departments", id: d.id, ask: `Remove ${d.name}? Its head goes too, and agents moved there go back to where they were.` } });
  }
  const joined: typeof agents = [];
  for (const a of agents) {
    const href = `/agents/?id=${a.id}`;
    if (a.created_by_agent_id && a.created_at >= since && !departments.some((d) => d.id === a.heads_department_id && d.created_by_agent_id))
      out.push({ id: `agent:${a.id}`, kind: "agent", title: `New agent: ${a.name}`, body: `${named(a.created_by_agent_id)}: ${a.reason ?? "no reason given"}`, at: a.created_at, href, remove: { table: "agents", id: a.id, ask: `Remove ${a.name}? It leaves the map and its bot is refused from now on. What it logged is kept.` } });
    if (!a.department_id) out.push({ id: `arrival:${a.id}`, kind: "agent", title: `${a.name} needs a department`, body: "It connected by itself. Choose where it works.", at: a.first_connected_at ?? a.created_at, href });
    else if (a.first_connected_at && a.first_connected_at >= since) joined.push(a);
  }
  joined.sort((a, b) => b.first_connected_at!.localeCompare(a.first_connected_at!));
  if (joined.length > 3) out.push({ id: `joined:${joined[0].id}`, kind: "agent", title: `${joined.length} bots connected`, body: joined.map((a) => a.name).join(", "), at: joined[0].first_connected_at!, href: "/agents/" });
  else for (const a of joined) out.push({ id: `joined:${a.id}`, kind: "agent", title: `${a.name} connected`, body: "Its bot has reached BrainOS for the first time.", at: a.first_connected_at!, href: `/agents/?id=${a.id}` });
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
  const tick = useAgentTick(["agents", "agent_departments", "agent_actions"], 800);
  const team = useLoad(teamNotices, [tick]);
  const list = useMemo(() => q.data && [...q.data, ...(fits ?? []), ...(team.data ?? [])].sort((a, b) => b.at.localeCompare(a.at)), [q.data, fits, team.data]);
  const unread = useMemo(() => new Set(list && read ? list.filter((n) => !read.includes(short(n.id))).map((n) => n.id) : []), [list, read]);
  const markRead = useCallback(() => {
    if (!list || !unread.size) return;
    const now = list.map((n) => short(n.id)), next = [...now, ...(read ?? []).filter((x) => !now.includes(x))].slice(0, Math.max(KEEP, now.length));
    setRead(next);
    try { localStorage.setItem(KEY, next.join(".")); } catch { /* the account copy below still counts */ }
    void sb().auth.updateUser({ data: { notices_read: next.slice(0, KEEP).join(".") } }).catch(() => undefined);
  }, [list, read, unread]);
  return { list, unread, markRead, error: q.error ?? team.error, reload: team.reload };
}
