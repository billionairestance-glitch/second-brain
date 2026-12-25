"use client";
import { useEffect, useRef, useState } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { sb } from "../supabase";

const TABLES = ["agents", "agent_departments", "agent_runs", "agent_actions", "agent_keys"] as const;
export type AgentTable = (typeof TABLES)[number];
/** null = the connection was (re)made, so something may have been missed. */
export type AgentChange = { table: AgentTable; type: "INSERT" | "UPDATE" | "DELETE"; row: Record<string, unknown> } | null;

// One Realtime channel for the menu badge, the bell and the Agents page together.
const listeners = new Set<(c: AgentChange) => void>();
let channel: RealtimeChannel | null = null;
const tell = (c: AgentChange) => listeners.forEach((f) => f(c));
const wake = () => { if (document.visibilityState === "visible") tell(null); };

function open() {
  if (channel) return;
  let ch = sb().channel("agents-live");
  for (const table of TABLES) {
    ch = ch.on("postgres_changes", { event: "*", schema: "public", table }, (p) => tell({ table, type: p.eventType, row: p.new as Record<string, unknown> }));
  }
  channel = ch.subscribe((status) => { if (status === "SUBSCRIBED") tell(null); });
  document.addEventListener("visibilitychange", wake); // a sleeping laptop misses events
}
function close() {
  if (listeners.size || !channel) return;
  void sb().removeChannel(channel);
  channel = null;
  document.removeEventListener("visibilitychange", wake);
}

export function useAgentChanges(on: (c: AgentChange) => void) {
  const latest = useRef(on);
  useEffect(() => { latest.current = on; });
  useEffect(() => {
    const f = (c: AgentChange) => latest.current(c);
    listeners.add(f);
    open();
    return () => { listeners.delete(f); close(); };
  }, []);
}

/** A number that goes up shortly after one of these tables changed: use it as a dependency of useLoad. */
export function useAgentTick(tables: readonly AgentTable[], wait = 250) {
  const [tick, setTick] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useAgentChanges((c) => {
    if (c && !tables.includes(c.table)) return;
    timer.current ??= setTimeout(() => { timer.current = null; setTick((t) => t + 1); }, wait);
  });
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); timer.current = null; }, []);
  return tick;
}
