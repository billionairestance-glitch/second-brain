"use client";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "./database.types";

// Public client configuration (public by design). The publishable key only identifies the
// project; every read/write is checked by Supabase Auth (your session) + row-level security.
// Never put a secret / service-role key here.
export const SUPABASE_URL = "https://plrxsnpwngduclxmnblz.supabase.co";
export const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_tXYNDv-Z2aQN7cUgsrNC-w_DUel02p4";

let client: SupabaseClient<Database> | null = null;
export function sb(): SupabaseClient<Database> {
  if (!client) {
    // Default storage key, so the classic app (/classic/) and the HUD share one sign-in on the same origin.
    client = createClient<Database>(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
      auth: { persistSession: true, autoRefreshToken: true },
    });
  }
  return client;
}

export type InvokeResult<T> = { ok: true; status: number; data: T } | { ok: false; status: number; data: Record<string, unknown> | null; message: string };

/** Calls an owner-JWT edge function. Never use for machine-secret functions (auto-tag, embed-worker, nightly-update). */
export async function invoke<T>(name: "ask" | "search" | "pre-call-brief" | "weekly-review" | "ingest" | "system-metrics", body: unknown): Promise<InvokeResult<T>> {
  const { data, error } = await sb().functions.invoke(name, { body: body as Record<string, unknown> });
  if (!error) return { ok: true, status: 200, data: data as T };
  const ctx = (error as { context?: Response }).context;
  let payload: Record<string, unknown> | null = null;
  let status = 0;
  if (ctx && typeof ctx.json === "function") {
    status = ctx.status;
    try {
      payload = await ctx.json();
    } catch {
      /* not JSON */
    }
  }
  const message = (payload?.error as string) || (payload?.message as string) || error.message;
  return { ok: false, status, data: payload, message };
}

export const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH || "";
