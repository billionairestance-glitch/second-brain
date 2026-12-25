import type { Agent, Department } from "./team";
import { isLead, shortName, TOOLS } from "./team";

/** World units, centre 0,0: hub, jobs, agents, tools. */
export const RING = { hub: 170, job: 226, agent: 290, tool: 350 };
export type Seg = [x1: number, y1: number, x2: number, y2: number];
export type MapNode = {
  key: string; kind: "hub" | "job" | "agent" | "tool" | "head" | "you"; sec: number; x: number; y: number; label: string;
  /** the agent this node is (agent, head) */
  agent?: string;
  /** agents that use this job or tool */
  users?: string[];
};
export type Section = { id: string; color: string; count: number; hub: MapNode; nodes: MapNode[]; jobLines: Seg[]; toJob: (readonly [string, Seg])[]; toTool: (readonly [string, Seg])[] };
export type AgentMapLayout = { step: number; sections: Section[] };

const at = (r: number, deg: number): [number, number] => [r * Math.cos((deg * Math.PI) / 180), r * Math.sin((deg * Math.PI) / 180)];
const uniq = <T,>(xs: T[]) => [...new Set(xs)];

/** Places every department with its jobs, agents and tools, exactly as Agents.html does. */
export function layoutAgents(departments: Department[], agents: Agent[]): AgentMapLayout {
  const step = 360 / Math.max(1, departments.length), max = step - 11;
  const sections = departments.map((d, sec): Section => {
    const mid = -90 + sec * step, mine = agents.filter((a) => a.department_id === d.id);
    // a row of nodes; when it gets tight, every other one steps outward so the labels keep clear of each other
    const row = (n: number, r: number, gap: number, off: number) => {
      const g = n > 1 ? Math.min(max / (n - 1), gap) : 0, tight = n > 1 && (g * r * Math.PI) / 72 < 92;
      return Array.from({ length: n }, (_, k) => at(tight ? r + (k % 2 ? off : -off) : r, mid + g * (k - (n - 1) / 2)));
    };
    let jobs = uniq(mine.flatMap((a) => a.jobs));
    if (jobs.length > 6) jobs = uniq(mine.flatMap((a) => a.jobs.slice(0, 1)));
    // the one everybody answers to sits in the middle of the outer row: you in Leadership, the head everywhere else
    const lead = isLead(d), boss = lead ? undefined : agents.find((a) => a.role === "head" && a.heads_department_id === d.id);
    const used = uniq(mine.flatMap((a) => a.tools)).filter((t) => t !== "You"), rank = (t: string) => { const i = TOOLS.indexOf(t); return i < 0 ? 99 : i; };
    const tools: (string | null)[] = used.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
    if (mine.length && (lead || boss)) tools.splice(Math.ceil(tools.length / 2), 0, null); // null = the boss
    const [hx, hy] = at(RING.hub, mid);
    const pj = row(jobs.length, RING.job, jobs.length > 5 ? 9.4 : 13, 10), pa = row(mine.length, RING.agent, mine.length > 4 ? 9.4 : 15, 15), pt = row(tools.length, RING.tool, 11.5, 9);
    const hub: MapNode = { key: `d:${d.id}`, kind: "hub", sec, x: hx, y: hy, label: d.name };
    const nodes: MapNode[] = [
      ...tools.map((t, k): MapNode => t === null
        ? { key: `b:${d.id}`, kind: lead ? "you" : "head", sec, x: pt[k][0], y: pt[k][1], label: lead ? "You" : boss?.name ?? `Head of ${shortName(d)}`, agent: boss?.id, users: mine.map((a) => a.id) }
        : { key: `t:${d.id}:${t}`, kind: "tool", sec, x: pt[k][0], y: pt[k][1], label: t, users: mine.filter((a) => a.tools.includes(t)).map((a) => a.id) }),
      ...jobs.map((j, k): MapNode => ({ key: `j:${d.id}:${j}`, kind: "job", sec, x: pj[k][0], y: pj[k][1], label: j, users: mine.filter((a) => a.jobs.includes(j)).map((a) => a.id) })),
      ...mine.map((a, k): MapNode => ({ key: `a:${a.id}`, kind: "agent", sec, x: pa[k][0], y: pa[k][1], label: a.name, agent: a.id })),
      hub,
    ];
    return {
      id: d.id, color: d.color, count: mine.length, hub, nodes,
      jobLines: pj.map(([x, y]) => [hx, hy, x, y]),
      toJob: mine.flatMap((a, k) => jobs.flatMap((j, m) => (a.jobs.includes(j) ? [[a.id, [pj[m][0], pj[m][1], pa[k][0], pa[k][1]]] as const] : []))) as (readonly [string, Seg])[],
      toTool: mine.flatMap((a, k) => tools.flatMap((t, m) => (t === null || a.tools.includes(t) ? [[a.id, [pa[k][0], pa[k][1], pt[m][0], pt[m][1]]] as const] : []))) as (readonly [string, Seg])[],
    };
  });
  return { step, sections };
}
