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
