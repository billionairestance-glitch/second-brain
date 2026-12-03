"use client";
import { useMemo } from "react";
import { useBrain } from "./BrainProvider";
import { countsOf, densityOf, fmtDay, fmtWhen, peopleOf, queueOf, subsystemsOf } from "./hooks";
import type { Snapshot } from "./snapshot";

export type SectorKey = "calls" | "people" | "clients" | "offers" | "actions" | "system";
export const SECTORS: { key: SectorKey; label: string; color: string }[] = [
  { key: "calls", label: "CALLS", color: "#3FD8FF" },
  { key: "people", label: "PEOPLE", color: "#9C8CFF" },
  { key: "clients", label: "CLIENTS", color: "#2EF2C8" },
  { key: "offers", label: "OFFERS", color: "#FFC857" },
  { key: "actions", label: "ACTIONS", color: "#FF9A4D" },
  { key: "system", label: "SYSTEM", color: "#5FA8FF" },
];
export const LINKED_COLOR = "#FF5C7A";

export type GNode = {
  id: string;
  sector: SectorKey;
  kind: "call" | "person" | "client" | "offer" | "framework" | "action" | "task" | "system";
  label: string;
  kicker: string;
  summary: string;
  fact: string;
  weight: number;
  noteId?: string | null;
  clientId?: string | null;
  color?: string;
};
export type GEdge = { a: string; b: string; kind: string };
export type Linked = { id: string; label: string; kind: "origin" | "person" | "client"; feeds: string[] };
export type Sector = { key: SectorKey; label: string; color: string; items: GNode[]; linked: Linked[] };
export type BrainGraph = { sectors: Sector[]; edges: GEdge[]; keywords: { words: string[]; auto: boolean }; embeddedPct: number; chunks: number; totalItems: number };

const STOP = new Set("a an and the of for to in on with at by from x vs call calls note notes meeting offer framework hours office prep our my your is are be it this that new".split(" "));
const clip = (s: string | null | undefined, n = 90) => (s ?? "").replace(/\s+/g, " ").trim().slice(0, n) + ((s ?? "").length > n ? "…" : "");

export function buildGraph(s: Snapshot): BrainGraph {
  const counts = countsOf(s);
  const chunkBy = Object.fromEntries(densityOf(s).map((d) => [d.noteId, d.count]));
  const clientName = (id: string | null | undefined) => s.clients.find((c) => c.id === id)?.name ?? null;
  const edges: GEdge[] = [];
  const linkRefs: Record<string, Linked> = {};
  const link = (id: string, label: string, kind: Linked["kind"], feeds: string) => {
    const l = (linkRefs[id] ??= { id, label, kind, feeds: [] });
    if (!l.feeds.includes(feeds)) l.feeds.push(feeds);
  };
  const { items: queue } = queueOf(s);
  const people = peopleOf(s);
  const subs = subsystemsOf(s);

  // CALLS = notes whose source type is call
  const callNotes = s.notes.filter((n) => n.source_type === "call");
  const calls: GNode[] = callNotes.map((n) => {
    const call = s.calls.find((c) => c.note_id === n.id);
    const open = queue.filter((q) => q.callId && q.callId === call?.id).length;
    return {
      id: `note:${n.id}`, sector: "calls", kind: "call", label: n.title, kicker: `CALL · ${fmtDay(n.note_date)}`,
      summary: n.summary ?? "No summary yet (summaries need AI credits or the fallback run).",
      fact: open ? `${open} open action${open === 1 ? "" : "s"} for you` : call ? `${call.attendees.length} attendees · ${chunkBy[n.id] ?? 0} chunks` : `${chunkBy[n.id] ?? 0} chunks`,
      weight: chunkBy[n.id] ?? 0, noteId: n.id, clientId: n.client_id,
    };
  });

  // PEOPLE = external attendees (owner + owner_aliases excluded)
  const peopleNodes: GNode[] = people.map((p) => {
    const lastCall = s.calls.find((c) => p.callIds.includes(c.id));
    return {
      id: `person:${p.key}`, sector: "people", kind: "person", label: p.name, kicker: `PERSON · ${p.callIds.length} CALL${p.callIds.length === 1 ? "" : "S"}`,
      summary: `${p.role && p.role !== "external" ? p.role + ". " : ""}Attended ${p.callIds.length} recorded call${p.callIds.length === 1 ? "" : "s"}${lastCall?.call_date ? `, last on ${fmtDay(lastCall.call_date)}` : ""}.`,
      fact: p.role && p.role !== "external" ? p.role : `${p.callIds.length} call${p.callIds.length === 1 ? "" : "s"}`,
      weight: p.callIds.length, noteId: lastCall?.note_id ?? null, clientId: lastCall?.client_id ?? null,
    };
  });

  // CLIENTS = clients (+ their timeline)
  const clientNodes: GNode[] = s.clients.map((c) => {
    const tl = s.timeline.filter((t) => t.client_id === c.id);
    const last = tl[0];
    return {
      id: `client:${c.id}`, sector: "clients", kind: "client", label: c.name, kicker: `CLIENT · ${c.status.toUpperCase()}`,
      summary: `${c.company && c.company !== c.name ? c.company.replace(/\.$/, "") + ". " : ""}${tl.length} timeline event${tl.length === 1 ? "" : "s"}${last ? `; latest: ${last.title} (${fmtDay(last.event_date)})` : ""}.`,
      fact: last ? `${fmtDay(last.event_date)} · ${clip(last.title, 40)}` : "No timeline yet",
      weight: 0, clientId: c.id,
    };
  });

  // OFFERS = offers + frameworks
  const offerNodes: GNode[] = [
    ...s.offers.map<GNode>((o) => ({
      id: `offer:${o.id}`, sector: "offers", kind: "offer", label: o.name, kicker: `OFFER · ${fmtDay(o.updated_at.slice(0, 10))}`,
      summary: o.ai_summary ?? o.description ?? "No description.", fact: o.price_range || clip(o.ideal_client, 50) || "Offer", weight: 0, noteId: o.note_id,
    })),
    ...s.frameworks.map<GNode>((f) => ({
      id: `framework:${f.id}`, sector: "offers", kind: "framework", label: f.name, kicker: `FRAMEWORK · ${fmtDay(f.updated_at.slice(0, 10))}`,
      summary: f.ai_summary ?? f.description ?? "No description.", fact: f.use_when ? `Use when: ${clip(f.use_when, 40)}` : "Framework", weight: 0, noteId: f.note_id,
    })),
  ];

  // ACTIONS = my open action items + tasks
  const actionNodes: GNode[] = queue.map((q) => ({
    id: `${q.kind}:${q.id}`, sector: "actions", kind: q.kind, label: q.text, kicker: `ACTION · ${q.meta.split(" · ").slice(-1)[0]}`,
    summary: `${q.text}. Source: ${q.meta.toLowerCase()}.`, fact: q.overdue ? `OVERDUE · due ${fmtDay(q.due)}` : q.due ? `Due ${fmtDay(q.due)}` : "No due date",
    weight: q.overdue ? 2 : 1, noteId: q.noteId,
  }));

  // SYSTEM = pipelines
  const sysNodes: GNode[] = subs.map((x) => ({
    id: `system:${x.key}`, sector: "system", kind: "system", label: x.name,
    kicker: `PIPELINE · ${x.status === "offline" ? "NO DATA" : x.status.toUpperCase()}`,
    summary: x.last ? `Last event ${x.last.event} at ${fmtWhen(x.last.created_at)}.${x.note ? " " + x.note : ""}` : "No events logged yet.",
    fact: x.last ? `${x.last.event} · ${fmtWhen(x.last.created_at)}` : "No events",
    weight: s.logs.filter((l) => l.event === x.last?.event).length,
    color: x.status === "error" ? "#FF5C7A" : x.status === "warn" ? "#FFC857" : undefined,
  }));

  // ---- edges ----
  const noteNodeId = (noteId: string | null | undefined) => (noteId && calls.some((c) => c.noteId === noteId) ? `note:${noteId}` : null);
  for (const n of calls) if (n.clientId && clientName(n.clientId)) edges.push({ a: n.id, b: `client:${n.clientId}`, kind: "note-client" });
  for (const p of people) for (const cid of p.callIds) {
    const nid = noteNodeId(s.calls.find((c) => c.id === cid)?.note_id);
    if (nid) edges.push({ a: nid, b: `person:${p.key}`, kind: "call-person" });
  }
  for (const fo of s.frameworkOffers) edges.push({ a: `offer:${fo.offer_id}`, b: `framework:${fo.framework_id}`, kind: "offer-framework" });
  for (const cf of s.clientFrameworks) edges.push({ a: `framework:${cf.framework_id}`, b: `client:${cf.client_id}`, kind: "framework-client" });
  for (const q of queue) {
    const nid = noteNodeId(s.calls.find((c) => c.id === q.callId)?.note_id);
    if (nid) edges.push({ a: `${q.kind}:${q.id}`, b: nid, kind: "action-call" });
  }
  const topicNotes = Object.entries(s.noteTopics);
  for (let i = 0; i < topicNotes.length; i++)
    for (let j = i + 1; j < topicNotes.length; j++)
      if (topicNotes[i][1].some((t) => topicNotes[j][1].includes(t))) {
        const a = noteNodeId(topicNotes[i][0]), b = noteNodeId(topicNotes[j][0]);
        if (a && b) edges.push({ a, b, kind: "shared-topic" });
      }

  // degree weights for non-note nodes
  const degree = (id: string) => edges.filter((e) => e.a === id || e.b === id).length;
  for (const n of [...clientNodes, ...offerNodes]) n.weight = degree(n.id);

  // ---- linked sources (origins, people, clients feeding each sector's items) ----
  const noteById = Object.fromEntries(s.notes.map((n) => [n.id, n]));
  const sectorLinked = (items: GNode[], key: SectorKey): Linked[] => {
    Object.keys(linkRefs).forEach((k) => delete linkRefs[k]);
    for (const it of items) {
      const origin = it.noteId ? noteById[it.noteId]?.source_origin : null;
      if (origin) link(`origin:${origin}`, origin.toUpperCase(), "origin", it.id);
      if (key !== "clients" && it.clientId && clientName(it.clientId)) link(`client:${it.clientId}`, clientName(it.clientId)!, "client", it.id);
      if (key !== "people")
        for (const e of edges) {
          const other = e.a === it.id ? e.b : e.b === it.id ? e.a : null;
          if (other?.startsWith("person:")) link(other, peopleNodes.find((p) => p.id === other)?.label ?? other, "person", it.id);
          if (key === "clients" && other?.startsWith("note:")) {
            const o = noteById[other.slice(5)]?.source_origin;
            if (o) link(`origin:${o}`, o.toUpperCase(), "origin", it.id);
          }
        }
    }
    if (key === "system") for (const l of s.logs) if (l.origin) {
      const sub = subs.find((x) => x.last?.id === l.id);
      if (sub) link(`origin:${l.origin}`, l.origin.toUpperCase(), "origin", `system:${sub.key}`);
    }
    return Object.values(linkRefs).sort((a, b) => b.feeds.length - a.feeds.length).slice(0, 6);
  };

  const byKey: Record<SectorKey, GNode[]> = { calls, people: peopleNodes, clients: clientNodes, offers: offerNodes, actions: actionNodes, system: sysNodes };
  const sectors: Sector[] = SECTORS.map((x) => ({ ...x, items: byKey[x.key], linked: sectorLinked(byKey[x.key], x.key) }));

  // ---- keywords: topic tags by frequency, else client names + frequent title words ----
  let keywords: { words: string[]; auto: boolean };
  const tagFreq: Record<string, number> = {};
  for (const tags of Object.values(s.noteTopics)) for (const t of tags) tagFreq[t] = (tagFreq[t] ?? 0) + 1;
  if (Object.keys(tagFreq).length) {
    keywords = { words: Object.entries(tagFreq).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([w]) => w), auto: false };
  } else {
    const freq: Record<string, number> = {};
    for (const n of s.notes) for (const w of n.title.toLowerCase().split(/[^a-z0-9]+/)) if (w.length > 3 && !STOP.has(w)) freq[w] = (freq[w] ?? 0) + 1;
    const words = [...s.clients.map((c) => c.name), ...Object.entries(freq).sort((a, b) => b[1] - a[1]).map(([w]) => w)];
    keywords = { words: [...new Set(words.map((w) => w.toLowerCase()))].slice(0, 10), auto: true };
  }

  return {
    sectors, edges, keywords,
    embeddedPct: counts.chunks ? (counts.embedded / counts.chunks) * 100 : 0,
    chunks: counts.chunks,
    totalItems: sectors.reduce((a, x) => a + x.items.length, 0),
  };
}

export function useBrainGraph(): BrainGraph | null {
  const { snap } = useBrain();
  return useMemo(() => (snap ? buildGraph(snap) : null), [snap]);
}
