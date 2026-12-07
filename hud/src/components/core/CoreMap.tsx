"use client";
import { memo, useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as RPointerEvent } from "react";
import type { BrainGraph, GNode, SectorKey } from "@/lib/brain/graph";

/**
 * The all-sectors relation map. One SVG coordinate space of 200×120 with the core at (100, 60); HTML nodes sit on top at
 * left = x/2 %, top = y/1.2 %. The map orbits slowly (rAF, paused on hover/drag/hidden tab/reduced motion); hubs, items
 * and the core can be dragged and spring back. Rings, the 3D dot globe and spoke packets are SMIL, so they need no re-renders.
 */
export const MAP_W = 200, MAP_H = 120;
type P = { x: number; y: number };

const ANG: Record<SectorKey, number> = { calls: -90, people: -18, clients: 54, offers: 126, actions: 198 };
export const SECTOR_ICON: Record<SectorKey, string> = {
  calls: "M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z",
  people: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0",
  clients: "M16 20v-1a4 4 0 0 0-8 0v1M12 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM20 20v-1a3 3 0 0 0-2-2.8M4 20v-1a3 3 0 0 1 2-2.8",
  offers: "M5 4h5v16H5zM14 4l5 1-3 15-5-1z",
  actions: "M9 6h11M9 12h11M9 18h11M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2",
};
/** Items shown per sector on the map (the focus view and the sector list show all). */
const MAX_ITEMS = 9;
const CORE_EDGE = 27.5;

export function hubHome(key: SectorKey): P {
  const a = (ANG[key] * Math.PI) / 180;
  return { x: 100 + 62 * Math.cos(a), y: 60 + 42 * Math.sin(a) };
}

/** "Northwind Advisory: kickoff prep" → "Kickoff prep"; the full title is in the tooltip. */
function shortLabel(s: string) {
  const i = s.indexOf(": ");
  const t = i > 0 && i < s.length - 3 ? s.slice(i + 2) : s;
  return t.charAt(0).toUpperCase() + t.slice(1);
}

type MNode = { id: string; key: SectorKey; hub: boolean; j: number; n: number; label: string; short: string; meta: string; color: string; sectorIdx: number; node?: GNode; count?: number };

// ---------- core geometry (pure, computed once) ----------
const TICKS = Array.from({ length: 90 }, (_, i) => {
  const a = (i / 90) * Math.PI * 2, long = i % 5 === 0, r2 = long ? 18.6 : 17.8;
  return { x1: 17 * Math.cos(a), y1: 17 * Math.sin(a), x2: r2 * Math.cos(a), y2: r2 * Math.sin(a), o: long ? 0.85 : 0.45, w: long ? 0.3 : 0.18 };
});

function buildGlobe() {
  const rnd = (i: number) => { const x = Math.sin(i * 12.9898 + 7) * 43758.5453; return x - Math.floor(x); };
  const GA = Math.PI * (3 - Math.sqrt(5)), N = 42, R = 9.6;
  const sph = Array.from({ length: N }, (_, i) => {
    const y = 1 - ((i + 0.5) / N) * 2, rr = Math.sqrt(1 - y * y), t = i * GA, k = R * (0.82 + rnd(i) * 0.18);
    return [rr * Math.cos(t) * k, y * k, rr * Math.sin(t) * k] as const;
  });
  const links: [number, number][] = [];
  sph.forEach((p, i) => sph.forEach((q, j) => { if (j > i && Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) < 5.4) links.push([i, j]); }));
  const F = 48, tilt = 0.38, ct = Math.cos(tilt), stl = Math.sin(tilt);
  const frames = Array.from({ length: F + 1 }, (_, f) => {
    const a = (f / F) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
    return sph.map(([x, y, z]) => {
      const x1 = x * ca - z * sa, z1 = x * sa + z * ca, y2 = y * ct - z1 * stl, z2 = y * stl + z1 * ct;
      return [x1, y2, (z2 / R + 1) / 2] as const; // depth 0 = back, 1 = front
    });
  });
  const V = (g: (fr: (typeof frames)[number]) => number) => frames.map((fr) => g(fr).toFixed(2)).join(";");
  return {
    pts: sph.map((_, i) => ({
      x: frames[0][i][0], y: frames[0][i][1], r: 0.22 + frames[0][i][2] * 0.5, o: 0.18 + frames[0][i][2] * 0.82,
      ax: V((p) => p[i][0]), ay: V((p) => p[i][1]), ar: V((p) => 0.22 + p[i][2] * 0.5), ao: V((p) => 0.18 + p[i][2] * 0.82),
    })),
    lines: links.map(([i, j]) => ({
      x1: frames[0][i][0], y1: frames[0][i][1], x2: frames[0][j][0], y2: frames[0][j][1], o: 0.06 + ((frames[0][i][2] + frames[0][j][2]) / 2) * 0.42,
      ax1: V((p) => p[i][0]), ay1: V((p) => p[i][1]), ax2: V((p) => p[j][0]), ay2: V((p) => p[j][1]), ao: V((p) => 0.06 + ((p[i][2] + p[j][2]) / 2) * 0.42),
    })),
  };
}
let GLOBE: ReturnType<typeof buildGlobe> | null = null;

const Spin = ({ dur }: { dur: string }) => <animateTransform attributeName="transform" type="rotate" from="0 0 0" to="360 0 0" dur={dur} repeatCount="indefinite" />;

/** Glow, tick dial, three dashed rings, guide circle and the 3D dot globe, centred on (0,0). `still` = reduced motion. */
export const CoreArt = memo(function CoreArt({ still, gid }: { still: boolean; gid: string }) {
  const g = (GLOBE ??= buildGlobe());
  const A = (name: string, values: string) => (still ? null : <animate attributeName={name} values={values} dur="18s" repeatCount="indefinite" />);
  return (
    <>
      <defs>
        <radialGradient id={gid}><stop offset="0" stopColor="#3FC8FF" stopOpacity=".22" /><stop offset=".7" stopColor="#3FC8FF" stopOpacity=".05" /><stop offset="1" stopColor="#3FC8FF" stopOpacity="0" /></radialGradient>
      </defs>
      <circle r="17" fill={`url(#${gid})`} />
      <g>
        {!still && <Spin dur="40s" />}
        {TICKS.map((t, i) => <line key={i} x1={t.x1} y1={t.y1} x2={t.x2} y2={t.y2} stroke="#3FC8FF" strokeOpacity={t.o} strokeWidth={t.w} />)}
      </g>
      <circle r="15.6" fill="none" stroke="#3FC8FF" strokeOpacity=".9" strokeWidth=".55" strokeDasharray="2.4 1.2 .6 1.2">{!still && <Spin dur="14s" />}</circle>
      <circle r="14" fill="none" stroke="#3FC8FF" strokeOpacity=".55" strokeWidth="1.1" strokeDasharray="3 2.4">{!still && <Spin dur="22s" />}</circle>
      <circle r="12.6" fill="none" stroke="#5FD6FF" strokeOpacity=".5" strokeWidth=".22" strokeDasharray=".4 .8">{!still && <Spin dur="10s" />}</circle>
      <circle r="10.6" fill="none" stroke="#5FD6FF" strokeOpacity=".12" strokeWidth=".15" />
      {g.lines.map((l, i) => (
        <line key={`l${i}`} x1={l.x1} y1={l.y1} x2={l.x2} y2={l.y2} stroke="#5FD6FF" strokeOpacity={l.o} strokeWidth=".12">
          {A("x1", l.ax1)}{A("y1", l.ay1)}{A("x2", l.ax2)}{A("y2", l.ay2)}{A("stroke-opacity", l.ao)}
        </line>
      ))}
      {g.pts.map((p, i) => (
        <circle key={`p${i}`} cx={p.x} cy={p.y} r={p.r} fill="#BFF0FF" fillOpacity={p.o}>
          {A("cx", p.ax)}{A("cy", p.ay)}{A("r", p.ar)}{A("fill-opacity", p.ao)}
        </circle>
      ))}
    </>
  );
});

function Hex({ hub, icon }: { hub: boolean; icon: string }) {
  const size = hub ? 58 : 26;
  return (
    <span className="hxw" style={{ width: hub ? 58 : 38, height: hub ? 58 : 38 }}>
      <svg className="hx" width={size} height={size} viewBox="-12 -12 24 24" aria-hidden>
        {hub && <circle className="hring" r="11.4" fill="none" stroke="currentColor" strokeOpacity=".7" strokeWidth=".5" strokeDasharray="1.6 1.6" />}
        <polygon points="0,-9 7.8,-4.5 7.8,4.5 0,9 -7.8,4.5 -7.8,-4.5" fill="currentColor" fillOpacity=".16" stroke="currentColor" strokeWidth={hub ? 1.1 : 0.9} />
        {hub && <polygon points="0,-5.4 4.7,-2.7 4.7,2.7 0,5.4 -4.7,2.7 -4.7,-2.7" fill="none" stroke="currentColor" strokeOpacity=".55" strokeWidth=".5" />}
        <path d={icon} transform={hub ? "translate(-3.6 -3.6) scale(.3)" : "translate(-4.2 -4.2) scale(.35)"} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  );
}

export function CoreMap({ g, reduce, flashIds, onHub, onItem }: {
  g: BrainGraph; reduce: boolean; flashIds: Set<string>;
  onHub: (sectorIdx: number, at: P) => void; onItem: (n: GNode) => void;
}) {
  // ---- nodes from the real graph ----
  const nodes = useMemo(() => {
    const out: MNode[] = [];
    g.sectors.forEach((s, si) => {
      const shown = s.items.slice(0, MAX_ITEMS);
      out.push({ id: `hub:${s.key}`, key: s.key, hub: true, j: 0, n: shown.length, label: s.label, short: s.label, meta: "Sector", color: s.color, sectorIdx: si, count: s.items.length });
      shown.forEach((it, j) => out.push({
        id: it.id, key: s.key, hub: false, j, n: shown.length, label: it.label, short: shortLabel(it.label), meta: `${it.kicker} · ${it.fact}`,
        color: it.color ?? s.color, sectorIdx: si, node: it,
      }));
    });
    return out;
  }, [g]);
  const byId = useMemo(() => Object.fromEntries(nodes.map((n) => [n.id, n])), [nodes]);
  const cross = useMemo(() => g.edges.filter((e) => byId[e.a] && byId[e.b]), [g, byId]);
  const adj = useMemo(() => {
    const m: Record<string, Set<string>> = {};
    const add = (a: string, b: string) => { (m[a] ??= new Set()).add(b); (m[b] ??= new Set()).add(a); };
    for (const n of nodes) add(n.id, n.hub ? "core" : `hub:${n.key}`);
    for (const e of cross) add(e.a, e.b);
    return m;
  }, [nodes, cross]);

  // ---- the engine (rot, springs, drag) lives in a ref; each frame that moves is published to `frame` for rendering ----
  const eng = useRef({ rot: 0, pos: {} as Record<string, P>, vel: {} as Record<string, P>, drag: null as string | null, moved: false, start: { x: 0, y: 0 }, hover: false });
  const [frame, setFrame] = useState<{ rot: number; pos: Record<string, P>; drag: string | null }>({ rot: 0, pos: {}, drag: null });
  const [hv, setHv] = useState<string | null>(null);
  const publish = () => { const e = eng.current; setFrame({ rot: e.rot, pos: { ...e.pos }, drag: e.drag }); };
  const publishRef = useRef(publish);
  useEffect(() => { publishRef.current = publish; });

  const homeOf = (id: string, rot: number): P => {
    if (id === "core") return { x: 100, y: 60 };
    const n = byId[id];
    if (!n) return { x: 100, y: 60 };
    const H = hubHome(n.key);
    if (n.hub) return H;
    const base = (ANG[n.key] * Math.PI) / 180, span = Math.min(3.0, 0.5 * (n.n - 1)), r = n.n > 3 ? 15 : 12;
    const a = base + (n.n === 1 ? 0.5 : -span / 2 + (span * n.j) / (n.n - 1)) + Math.sin(rot * 0.6 + n.j) * 0.08;
    return { x: H.x + r * 1.15 * Math.cos(a), y: H.y + r * Math.sin(a) };
  };
  const homeRef = useRef(homeOf);
  useEffect(() => { homeRef.current = homeOf; });

  useEffect(() => {
    let raf = 0;
    const loop = () => {
      const st = eng.current;
      let changed = false;
      if (!st.hover && !st.drag && !reduce && !document.hidden) { st.rot += 0.0035; changed = true; }
      for (const id of Object.keys(st.pos)) {
        if (id === st.drag) continue;
        const h = homeRef.current(id, st.rot), p = st.pos[id], v = st.vel[id] ?? { x: 0, y: 0 };
        v.x = (v.x + (h.x - p.x) * 0.13) * 0.78;
        v.y = (v.y + (h.y - p.y) * 0.13) * 0.78;
        changed = true;
        if (Math.abs(h.x - p.x) + Math.abs(h.y - p.y) < 0.04 && Math.abs(v.x) + Math.abs(v.y) < 0.04) { delete st.pos[id]; delete st.vel[id]; }
        else { st.pos[id] = { x: p.x + v.x, y: p.y + v.y }; st.vel[id] = v; }
      }
      if (changed) publishRef.current();
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [reduce]);

  const P = (id: string): P => frame.pos[id] ?? homeOf(id, frame.rot);
  const core = P("core");

  // ---- pointer: drag any node (or the core) with pointer capture; it springs home on release ----
  const down = (e: RPointerEvent<HTMLElement>) => {
    const id = e.currentTarget.dataset.node;
    if (e.button !== 0 || !id) return;
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* pointer already released */ }
    const st = eng.current;
    st.drag = id; st.moved = false; st.start = { x: e.clientX, y: e.clientY };
    st.pos[id] = P(id);
    publish();
  };
  const move = (e: RPointerEvent<HTMLDivElement>) => {
    const st = eng.current;
    if (!st.drag) return;
    if (!st.moved && Math.hypot(e.clientX - st.start.x, e.clientY - st.start.y) < 4) return;
    st.moved = true;
    const r = e.currentTarget.getBoundingClientRect();
    st.pos[st.drag] = {
      x: Math.max(2, Math.min(MAP_W - 2, ((e.clientX - r.left) / r.width) * MAP_W)),
      y: Math.max(2, Math.min(MAP_H - 2, ((e.clientY - r.top) / r.height) * MAP_H)),
    };
    publish();
  };
  const up = () => { if (eng.current.drag) { eng.current.drag = null; publish(); } };
  const click = (fn: () => void) => () => { if (eng.current.moved) { eng.current.moved = false; return; } fn(); };

  // ---- hover focus ----
  const focus = frame.drag ? null : hv;
  const rel = (id: string) => !focus || id === focus || !!adj[focus]?.has(id);
  const L = (a: P, b: P) => `M${a.x.toFixed(2)} ${a.y.toFixed(2)} L${b.x.toFixed(2)} ${b.y.toFixed(2)}`;
  const pct = (p: P) => ({ left: `${(p.x / 2).toFixed(3)}%`, top: `${(p.y / 1.2).toFixed(3)}%` });

  const hubs = nodes.filter((n) => n.hub);
  const items = nodes.filter((n) => !n.hub);
  const tipNode = focus ? byId[focus] : null;
  const tipP = tipNode && !tipNode.hub ? P(tipNode.id) : null;

  return (
    <div className="map-layer" onPointerMove={move} onPointerUp={up} onPointerCancel={up}
      onPointerEnter={() => { eng.current.hover = true; }} onPointerLeave={() => { eng.current.hover = false; setHv(null); up(); }}>
      <div className="sweep" aria-hidden />
      <svg className="g" viewBox={`0 0 ${MAP_W} ${MAP_H}`} preserveAspectRatio="none" aria-hidden>
        {cross.map((e, i) => {
          const A = P(e.a), B = P(e.b), mx = (A.x + B.x) / 2, my = (A.y + B.y) / 2, on = !!focus && (e.a === focus || e.b === focus);
          return <path key={`x${i}`} d={`M${A.x.toFixed(2)} ${A.y.toFixed(2)} Q${(mx + (core.x - mx) * 0.45).toFixed(2)} ${(my + (core.y - my) * 0.45).toFixed(2)} ${B.x.toFixed(2)} ${B.y.toFixed(2)}`}
            fill="none" stroke="#5FD6FF" strokeOpacity={on ? 0.8 : focus ? 0.04 : 0.16} strokeWidth=".18" />;
        })}
        {items.map((n) => {
          const on = !focus || (rel(n.id) && rel(`hub:${n.key}`));
          return <path key={`i${n.id}`} d={L(P(n.id), P(`hub:${n.key}`))} fill="none" stroke={n.color} strokeOpacity={on ? 0.5 : 0.08} strokeWidth=".22" />;
        })}
        {hubs.map((n, i) => {
          const p = P(n.id), dx = p.x - core.x, dy = p.y - core.y, d = Math.hypot(dx, dy) || 1;
          const d2 = L(p, { x: core.x + (dx / d) * CORE_EDGE, y: core.y + (dy / d) * CORE_EDGE });
          const on = rel(n.id);
          return (
            <g key={`s${n.id}`}>
              <path className="march2" d={d2} fill="none" stroke={n.color} strokeOpacity={on ? 0.7 : 0.12} strokeWidth=".45" />
              {on && !reduce && [0, 1].map((k) => (
                <circle key={k} r=".55" fill={n.color} style={{ filter: `drop-shadow(0 0 .8px ${n.color})` }}>
                  <animateMotion dur="2.4s" begin={`${-(k * 1.2 + i * 0.2)}s`} repeatCount="indefinite" path={d2} />
                </circle>
              ))}
            </g>
          );
        })}
        <g transform={`translate(${core.x.toFixed(2)} ${core.y.toFixed(2)}) scale(1.45)`}><CoreArt still={reduce} gid="core-glow" /></g>
      </svg>

      {g.keywords.words.map((w, i) => {
        const a = (i / g.keywords.words.length) * Math.PI * 2 - frame.rot * 0.5, r = 31 + (i % 2) * 3;
        return <span key={w} className="kw" style={pct({ x: core.x + r * 1.2 * Math.cos(a), y: core.y + r * Math.sin(a) })}>{w}</span>;
      })}

      <button className={`core-hit${frame.drag === "core" ? " drag" : ""}`} style={{ ...pct(core), zIndex: frame.drag === "core" ? 9 : 1 }} data-node="core" onPointerDown={down} onClick={click(() => undefined)}
        aria-label={`Holo Core: ${g.chunks} memory chunks, ${Math.round(g.embeddedPct)}% embedded. Drag to move it; it springs back.`} />

      {nodes.map((n) => {
        const p = P(n.id);
        const side = n.hub ? "" : p.x < P(`hub:${n.key}`).x - 1 ? " it lft" : " it";
        return (
          <button key={n.id} className={`hn${n.hub ? " hub" : ""}${side}${rel(n.id) ? "" : " dim"}${focus === n.id ? " on" : ""}${n.node && flashIds.has(n.id) ? " flash" : ""}`}
            style={{ ...pct(p), color: n.color, zIndex: frame.drag === n.id ? 9 : n.hub ? 4 : 3 } as CSSProperties}
            data-node={n.id} onPointerDown={down} onPointerEnter={() => setHv(n.id)} onPointerLeave={() => setHv((x) => (x === n.id ? null : x))}
            onFocus={() => setHv(n.id)} onBlur={() => setHv((x) => (x === n.id ? null : x))}
            onClick={click(() => (n.hub ? onHub(n.sectorIdx, p) : n.node && onItem(n.node)))}
            aria-label={n.hub ? `${n.label} sector, ${n.count} node${n.count === 1 ? "" : "s"}. Opens the sector.` : `${n.label}, ${n.meta}`}
            id={n.hub ? `node-${n.id}` : undefined}>
            <Hex hub={n.hub} icon={SECTOR_ICON[n.key]} />
            <span className="t">{n.short}</span>
            {n.hub && <span className="sub">{String(n.count).padStart(2, "0")} NODES</span>}
          </button>
        );
      })}

      {tipNode && tipP && (
        <div className={`tip1${tipP.y < 22 ? " below" : ""}`} role="tooltip"
          style={{ left: `${Math.max(12, Math.min(88, tipP.x / 2)).toFixed(2)}%`, top: `${(tipP.y / 1.2).toFixed(2)}%` }}>
          <b>{tipNode.label}</b><small>{tipNode.meta}</small>
        </div>
      )}
    </div>
  );
}
