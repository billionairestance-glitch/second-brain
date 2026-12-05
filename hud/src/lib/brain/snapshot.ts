"use client";
import { sb } from "../supabase";
import type { Database } from "../database.types";

type T = Database["public"]["Tables"];
type V = Database["public"]["Views"];

export type NoteRow = Pick<T["notes"]["Row"], "id" | "title" | "note_date" | "summary" | "client_id" | "source_id"> & {
  source_type: string | null;
  source_origin: string | null;
  source_url: string | null;
};
export type ChunkRow = { note_id: string; token_count: number | null };
export type Attendee = { name?: string; email?: string; role?: string };
export type CallRow = Pick<T["calls"]["Row"], "id" | "note_id" | "client_id" | "call_date"> & { attendees: Attendee[] };
export type LogRow = Pick<T["ingest_log"]["Row"], "id" | "created_at" | "level" | "event" | "details" | "origin">;
export type ActionRow = V["v_open_action_items"]["Row"];
export type TaskRow = Pick<T["tasks"]["Row"], "id" | "title" | "status" | "due_date" | "call_id" | "action_item_id" | "client_id" | "project_id" | "position" | "created_at">;
export type ClientRow = Pick<T["clients"]["Row"], "id" | "name" | "company" | "status">;
export type OfferRow = Pick<T["offers"]["Row"], "id" | "name" | "description" | "ai_summary" | "price_range" | "ideal_client" | "note_id" | "updated_at">;
export type FrameworkRow = Pick<T["frameworks"]["Row"], "id" | "name" | "description" | "ai_summary" | "use_when" | "note_id" | "updated_at">;
export type TimelineRow = V["v_client_timeline"]["Row"];
export type ScheduledRow = Pick<T["scheduled_calls"]["Row"], "id" | "title" | "client_id" | "starts_at" | "duration_min" | "agenda" | "status" | "meeting_url">;

export type Snapshot = {
  userEmail: string | null;
  notes: NoteRow[];
  chunks: ChunkRow[];
  embeddedChunks: number;
  topicTagCount: number;
  /** note_id → topic tag names */
  noteTopics: Record<string, string[]>;
  clients: ClientRow[];
  offers: OfferRow[];
  frameworks: FrameworkRow[];
  frameworkOffers: { framework_id: string; offer_id: string }[];
  clientFrameworks: { client_id: string; framework_id: string }[];
  calls: CallRow[];
  aliases: string[];
  actions: ActionRow[];
  tasks: TaskRow[];
  scheduled: ScheduledRow[];
  logs: LogRow[];
  timeline: TimelineRow[];
  loadedAt: number;
};

function must<D>(r: { data: D | null; error: { message: string } | null }, what: string): D {
  if (r.error) throw new Error(`${what}: ${r.error.message}`);
  return (r.data ?? ([] as unknown as D)) as D;
}

/** One round of parallel, owner-scoped (RLS) reads. Small data set, so we load it whole and derive in hooks. */
export async function loadSnapshot(): Promise<Snapshot> {
  const db = sb();
  const nowIso = new Date().toISOString();
  const [user, notes, chunks, embedded, topicTags, noteTags, clients, offers, frameworks, fo, cf, calls, aliases, actions, tasks, scheduled, logs, timeline] =
    await Promise.all([
      db.auth.getUser(),
      db.from("notes").select("id, title, note_date, summary, client_id, source_id, sources(type, origin, url)").order("note_date", { ascending: false }),
      db.from("chunks").select("note_id, token_count"),
      db.from("chunks").select("id", { count: "exact", head: true }).not("embedding", "is", null),
      db.from("tags").select("id", { count: "exact", head: true }).eq("kind", "topic"),
      db.from("note_tags").select("note_id, tags!inner(name, kind)").eq("tags.kind", "topic"),
      db.from("clients").select("id, name, company, status").order("name"),
      db.from("offers").select("id, name, description, ai_summary, price_range, ideal_client, note_id, updated_at").order("name"),
      db.from("frameworks").select("id, name, description, ai_summary, use_when, note_id, updated_at").order("name"),
      db.from("framework_offers").select("framework_id, offer_id"),
      db.from("client_frameworks").select("client_id, framework_id"),
      db.from("calls").select("id, note_id, client_id, call_date, attendees").order("call_date", { ascending: false }),
      db.from("owner_aliases").select("alias"),
      db.from("v_open_action_items").select("*").order("call_date", { ascending: false }),
      db.from("tasks").select("id, title, status, due_date, call_id, action_item_id, client_id, project_id, position, created_at").neq("status", "done").order("position"),
      db.from("scheduled_calls").select("id, title, client_id, starts_at, duration_min, agenda, status, meeting_url").gt("starts_at", nowIso).eq("status", "scheduled").order("starts_at").limit(5),
      db.from("ingest_log").select("id, created_at, level, event, details, origin").order("created_at", { ascending: false }).limit(300),
      db.from("v_client_timeline").select("*").order("event_date", { ascending: false }).limit(200),
    ]);
  if (embedded.error) throw new Error(`chunks: ${embedded.error.message}`);
  if (topicTags.error) throw new Error(`tags: ${topicTags.error.message}`);

  type RawNote = Omit<NoteRow, "source_type" | "source_origin" | "source_url"> & { sources: { type: string; origin: string; url: string | null } | null };
  const rawNotes = must(notes, "notes") as unknown as RawNote[];
  const noteTopics: Record<string, string[]> = {};
  for (const r of must(noteTags, "note_tags") as unknown as { note_id: string; tags: { name: string } }[]) {
    (noteTopics[r.note_id] ??= []).push(r.tags.name);
  }

  return {
    userEmail: user.data.user?.email ?? null,
    notes: rawNotes.map(({ sources, ...n }) => ({ ...n, source_type: sources?.type ?? null, source_origin: sources?.origin ?? null, source_url: sources?.url ?? null })),
    chunks: must(chunks, "chunks"),
    embeddedChunks: embedded.count ?? 0,
    topicTagCount: topicTags.count ?? 0,
    noteTopics,
    clients: must(clients, "clients"),
    offers: must(offers, "offers"),
    frameworks: must(frameworks, "frameworks"),
    frameworkOffers: must(fo, "framework_offers"),
    clientFrameworks: must(cf, "client_frameworks"),
    calls: (must(calls, "calls") as unknown as CallRow[]).map((c) => ({ ...c, attendees: Array.isArray(c.attendees) ? c.attendees : [] })),
    aliases: must(aliases, "owner_aliases").map((a) => a.alias.toLowerCase()),
    actions: must(actions, "v_open_action_items"),
    tasks: must(tasks, "tasks"),
    scheduled: must(scheduled, "scheduled_calls"),
    logs: must(logs, "ingest_log"),
    timeline: must(timeline, "v_client_timeline"),
    loadedAt: Date.now(),
  };
}
