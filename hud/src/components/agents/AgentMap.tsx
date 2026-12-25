"use client";
import { useEffect, useLayoutEffect, useMemo, useRef, type CSSProperties, type ReactNode } from "react";
import { useBrainGraph } from "@/lib/brain/graph";
import { layoutAgents, type MapNode } from "@/lib/agents/layout";
import { useAgentChanges } from "@/lib/agents/live";
import { isLead, headOf, shortName, STATUS, statusOf, type Agent, type Department, type Team } from "@/lib/agents/team";
import { count } from "@/lib/app/fmt";
import { Icon } from "@/components/hud/icons";
import { LEFT, PEOPLE, RIGHT, ROBOT, tint } from "./parts";
import { startAgentScene, type AgentScene } from "./scene";

export type MapProps = {
  team: Team; cat: string | null; sel: string | null; full: boolean; calm: boolean;
  /** agents whose bot has just connected */
  arrived: { ids: string[]; at: number } | null;
  onDept: (id: string) => void; onAgent: (a: Agent) => void; onOverview: () => void; onFull: () => void;
  onEditDept: (d: Department) => void; onBringBack: (d: Department) => void; first: ReactNode;
};

export function AgentMap({ team, cat, sel, full, calm, arrived, onDept, onAgent, onOverview, onFull, onEditDept, onBringBack, first }: MapProps) {
  const graph = useBrainGraph();
  const { departments, agents } = team;
  // the same team gives the same picture: a check-in that only moves "last seen" must not redraw the map
  const shape = JSON.stringify([departments.map((d) => [d.id, d.name, d.short_name, d.color, d.key]), agents.filter((a) => a.department_id).map((a) => [a.id, a.name, a.department_id, a.role, a.heads_department_id, a.jobs, a.tools])]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const l = useMemo(() => layoutAgents(departments, agents), [shape]);

  const canvas = useRef<HTMLCanvasElement>(null), root = useRef<HTMLDivElement>(null), scene = useRef<AgentScene | null>(null), still = useRef(calm), known = useRef<Set<string> | null>(null);
  const focus = departments.findIndex((d) => d.id === cat), open = focus < 0 ? null : departments[focus];

  useLayoutEffect(() => { still.current = calm; }, [calm]);
  useLayoutEffect(() => {
    if (!canvas.current) return;
    const s = scene.current = startAgentScene(canvas.current, () => still.current);
    return () => { s.stop(); scene.current = null; };
  }, []);
  useLayoutEffect(() => { scene.current?.view({ focus, sel }); }, [focus, sel]);
  useLayoutEffect(() => {
    if (!root.current) return;
    const now = l.sections.flatMap((s) => s.nodes.flatMap((n) => (n.kind === "agent" ? [n.agent!] : []))), was = known.current;
    // a new agent that is already connected came in by itself: only its department redraws, and the arrival plays there
    const fresh = was && now.length > was.size ? now.filter((id) => !was.has(id)) : [], bots = new Set(agents.filter((a) => a.origin === "connected" && a.state === "connected").map((a) => a.id));
    known.current = new Set(now);
    scene.current?.layout(l, root.current, fresh.length && fresh.every((id) => bots.has(id)) ? fresh : []);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `agents` only explains the change `l` already describes
  }, [l]);
  useEffect(() => { scene.current?.globe(graph); }, [graph]);
  useEffect(() => { if (arrived) scene.current?.arrive(arrived.ids); }, [arrived]);
  useAgentChanges((c) => { if (c?.table === "agent_actions" && c.type === "INSERT") scene.current?.pulse(String(c.row.agent_id)); });

  const byId = useMemo(() => new Map(agents.map((a) => [a.id, a])), [agents]);
  const lost = agents.filter((a) => !a.department_id);
  const node = (n: MapNode, on: boolean) => {
    const d = departments[n.sec], tab = focus >= 0 && !on ? -1 : undefined, rel = on && sel && n.users?.includes(sel) ? " rel" : "";
    if (!d) return null;
    if (n.kind === "hub") {
      const size = l.sections[n.sec].count, up = focus < 0 && Math.abs(n.sec * l.step - 180) < 1;
      return <button key={n.key} data-k={n.key} type="button" className={`ag-n ag-hub${up ? " up" : ""}`} tabIndex={tab} onClick={() => onDept(d.id)} aria-label={`${d.name}, ${count(size, "agent")}. Open`}><i><Icon d={PEOPLE} size={26} /></i><em>{d.name}<small>{size ? count(size, "agent") : "No agents yet"}</small></em></button>;
    }
    if (n.kind === "agent") {
      const a = byId.get(n.agent!);
      if (!a) return null;
      const s = statusOf(a, team.at), says = `${a.name}, ${d.name}, ${STATUS[s][0].toLowerCase()}${a.is_new ? ", new" : ""}`;
      return <button key={n.key} data-k={n.key} type="button" className={`ag-n ag-ag ${s}${a.id === sel ? " sel" : ""}`} tabIndex={tab} onClick={() => onAgent(a)} aria-label={says} title={a.name}><i><Icon d={ROBOT} size={22} /><u /><svg className="ag-close" viewBox="0 0 50 50" aria-hidden><circle cx="25" cy="25" r="23.8" pathLength={1} /></svg></i><em>{a.name}{a.is_new && <small className="ag-newchip">New</small>}</em></button>;
    }
    if (n.kind === "head") {
      const h = n.agent ? byId.get(n.agent) : null;
      return <button key={n.key} data-k={n.key} type="button" className={`ag-n ag-tool hd${rel}`} tabIndex={on ? undefined : -1} onClick={() => (on && h ? onAgent(h) : onDept(d.id))} aria-label={`Open the ${n.label}`} title={n.label}><i><Icon d={ROBOT} size={22} /></i><em>{n.label}</em></button>;
    }
    return <span key={n.key} data-k={n.key} className={`ag-n ${n.kind === "job" ? "ag-job" : "ag-tool"}${n.kind === "you" ? " you" : ""}${rel}`} aria-hidden={!on}><i /><em>{n.label}</em></span>;
  };

  const step = (by: number) => onDept(departments[(focus + by + departments.length) % departments.length].id);
  const empty = open && !agents.some((a) => a.department_id === open.id), head = open && !isLead(open) ? headOf(team, open.id) : undefined;
  const away = open ? agents.filter((a) => a.home_department_id === open.id && a.department_id !== open.id && a.role === "staff") : [];
  const picked = sel ? byId.get(sel) : undefined;
  return (
    <section className={["ag-scene", open && "foc", open && sel && "pk"].filter(Boolean).join(" ")} style={{ "--fc": open?.color ?? "#8b7cff" } as CSSProperties} aria-label="Agent map">
      <canvas ref={canvas} aria-hidden />
      <div ref={root} className="ag-nodes">
        {l.sections.map((s, i) => (
          <div key={s.id} data-sec={s.id} className={`ag-sec${i === focus ? " on" : ""}`} style={tint(s.color)} onPointerOver={() => scene.current?.hover(i)} onPointerOut={() => scene.current?.hover(-1)}>
            {s.nodes.map((n) => node(n, i === focus))}
          </div>
        ))}
      </div>
      <p className="sr-only" role="status">{picked ? `${picked.name}, record open` : open ? `${open.name}, ${count(l.sections[focus]?.count ?? 0, "agent")}` : "All departments"}</p>
      {lost.length > 0 && !open && (
        <div className="ag-lost"><span>New arrivals</span>
          <div>{lost.slice(0, 8).map((a, k) => <button key={a.id} type="button" className={`${statusOf(a, team.at)}${a.id === sel ? " sel" : ""}`} style={{ "--k": k } as CSSProperties} onClick={() => onAgent(a)} aria-label={`${a.name}, new arrival, ${STATUS[statusOf(a, team.at)][0].toLowerCase()}`} title={a.name}><i><Icon d={ROBOT} size={16} /></i><em>{a.name}</em></button>)}</div>
        </div>
      )}
      {!departments.length && first}
      {open && (
        <>
          <div className="ag-title"><h2>{open.name}</h2>{open.about && <p>{open.about}</p>}{empty && head && <button type="button" onClick={() => onAgent(head)}>Led by the {head.name || `Head of ${shortName(open)}`}</button>}</div>
          <button type="button" className="hud-btn sm ag-back" onClick={onOverview}><Icon d={LEFT} size={13} />All agents</button>
          {!isLead(open) && <button type="button" className="hud-btn sm ag-edit" onClick={() => onEditDept(open)}>Edit department</button>}
          {empty && (
            <div className="ag-none"><b>No agents here yet</b>
              <p>{away.length ? "You moved them to other departments." : "Move existing agents here, or add new ones."}</p>
              <button type="button" className="hud-btn pri sm" onClick={() => (away.length ? onBringBack(open) : onEditDept(open))}>{away.length ? "Bring them back" : "Choose agents"}</button>
            </div>
          )}
          <div className="ag-pill">
            <button type="button" onClick={() => step(-1)} aria-label="Previous department"><Icon d={LEFT} size={15} /></button><b>{open.name}</b>
            <button type="button" onClick={() => step(1)} aria-label="Next department"><Icon d={RIGHT} size={15} /></button>
          </div>
        </>
      )}
      <button type="button" className="hud-btn sm ag-full" onClick={onFull}>{full ? "Show panel" : "Hide panel"}</button>
    </section>
  );
}
