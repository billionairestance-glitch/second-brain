"use client";
import { sb } from "../supabase";
import type { Database } from "../database.types";
import { must, useLoad } from "./useLoad";

type T = Database["public"]["Tables"];
export type Client = Pick<T["clients"]["Row"], "id" | "name" | "company" | "status" | "industry" | "notes">;
export type Project = T["projects"]["Row"];
export type Task = T["tasks"]["Row"];
export type Scheduled = T["scheduled_calls"]["Row"];

export const STATUSES: [Task["status"], string][] = [["todo", "To do"], ["in_progress", "In progress"], ["done", "Done"]];

export function useClients() {
  return useLoad(async () => must(await sb().from("clients").select("id, name, company, status, industry, notes").order("name")) as Client[], []);
}
export function useProjects() {
  return useLoad(async () => must(await sb().from("projects").select("*").order("name")) as Project[], []);
}
export function useTasks() {
  return useLoad(async () => must(await sb().from("tasks").select("*").order("position")) as Task[], []);
}

export const nameOf = <X extends { id: string; name: string }>(list: X[] | null, id: string | null | undefined) =>
  (id && list?.find((x) => x.id === id)?.name) || null;

/** Finds a client by exact (case-insensitive) name, or creates it (status "lead", the table default). */
export async function ensureClient(name: string, clients: Client[] | null): Promise<string> {
  const n = name.trim();
  const hit = clients?.find((c) => c.name.toLowerCase() === n.toLowerCase());
  if (hit) return hit.id;
  const row = must(await sb().from("clients").insert({ name: n }).select("id").single());
  return row.id;
}

/**
 * Sets the client on a note and everything linked to it, so the tables agree: the note, its source, its call
 * row(s) and those calls' tasks that have no client yet (the calls trigger does the same for tasks).
 */
export async function assignClient(noteId: string, clientId: string) {
  const note = must(await sb().from("notes").update({ client_id: clientId }).eq("id", noteId).select("source_id").single());
  if (note.source_id) must(await sb().from("sources").update({ client_id: clientId }).eq("id", note.source_id).select("id"));
  const calls = must(await sb().from("calls").update({ client_id: clientId }).eq("note_id", noteId).select("id"));
  if (calls.length) must(await sb().from("tasks").update({ client_id: clientId }).in("call_id", calls.map((c) => c.id)).is("client_id", null).select("id"));
}

/** Adds custom tags (created if missing) to a note, linked with added_by = 'manual'. */
export async function addCustomTags(noteId: string, names: string[]) {
  const want = [...new Set(names.map((n) => n.trim().toLowerCase()).filter(Boolean))];
  if (!want.length) throw new Error("Type at least one tag");
  const have = must(await sb().from("tags").select("id, name").eq("kind", "custom").in("name", want));
  const missing = want.filter((n) => !have.some((t) => t.name === n));
  const made = missing.length ? must(await sb().from("tags").insert(missing.map((name) => ({ name, kind: "custom" }))).select("id, name")) : [];
  const ids = [...have, ...made].map((t) => t.id);
  must(await sb().from("note_tags").upsert(ids.map((tag_id) => ({ note_id: noteId, tag_id, added_by: "manual" })), { onConflict: "note_id,tag_id", ignoreDuplicates: true }).select("tag_id"));
}
