"use client";
import { useMemo } from "react";
import { useAgentTick } from "../agents/live";
import { must, useLoad } from "../app/useLoad";
import { sb } from "../supabase";
import { useBrain } from "./BrainProvider";
import { buildGraph, type BrainGraph, type TeamDepartment } from "./graph";

/** The departments of the AI team, as text: a bot's check-in reloads them, and the same text leaves the map alone. */
async function loadDepartments(): Promise<string> {
  const db = sb();
  const [departments, agents] = await Promise.all([
    db.from("agent_departments").select("id, name, about").order("position").then(must),
    db.from("agents").select("department_id, state").is("retired_at", null).then(must),
  ]);
  return JSON.stringify(departments.map((d): TeamDepartment => {
    const mine = agents.filter((a) => a.department_id === d.id);
    return { ...d, agents: mine.length, connected: mine.filter((a) => a.state === "connected").length };
  }));
}

/** What the Deck shows: the brain's graph plus the AI team's departments, live. Without a team there is no Agents group. */
export function useDeckGraph(): BrainGraph | null {
  const { snap } = useBrain();
  const { data, loading } = useLoad(loadDepartments, [useAgentTick(["agents", "agent_departments"])]);
  // wait for the team, so the map doesn't open once without it and again with it
  return useMemo(() => (snap && !loading ? buildGraph(snap, data ? (JSON.parse(data) as TeamDepartment[]) : []) : null), [snap, data, loading]);
}
