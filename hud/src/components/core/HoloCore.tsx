"use client";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { useBrain } from "@/lib/brain/BrainProvider";
import { LINKED_COLOR, SECTORS, useBrainGraph, type BrainGraph, type GNode, type Linked, type Sector } from "@/lib/brain/graph";
import { useSize } from "../hud/useSize";
import { ReactorRings } from "../hud/fx/ReactorRings";
import { ParticleCore } from "../hud/fx/ParticleCore";
import { GLYPH, Hex, HoloTip, Reticle, Shockwave } from "./HexNode";
import { Rail, type Selection } from "./Rail";
import { Command, Greeting } from "../deck/Center";
import { LiveFlow, LivePath, OffsetsCtx, springHome, useOffset, useOffsets } from "./live";

type P = { x: number; y: number };
type Placed = { id: string; x: number; y: number; size: number; color: string; label: string; sub?: string; glyph: string; hub?: boolean; node?: GNode; linked?: Linked; ghost?: boolean; sectorIdx?: number; order: number };

const spring = { type: "spring" as const, stiffness: 400, damping: 22 };
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

// ---------- layouts ----------
function radialLayout(g: BrainGraph, w: number, h: number) {
  const c: P = { x: w / 2, y: h / 2 };
  const coreD = Math.min(400, Math.min(w, h) * 0.42);
  const rx = Math.min(w * 0.37, w / 2 - 110), ry = Math.min(h * 0.37, h / 2 - 90);
  const hubs: Placed[] = [];
  const items: Placed[] = [];
  g.sectors.forEach((s, i) => {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / g.sectors.length;
    const hx = c.x + rx * Math.cos(a), hy = c.y + ry * Math.sin(a);
    hubs.push({ id: `hub:${s.key}`, x: hx, y: hy, size: 58, color: s.color, label: s.label, sub: `${String(s.items.length).padStart(2, "0")} NODES`, glyph: "", hub: true, sectorIdx: i, order: i });
    const shown = s.items.slice(0, 9);
    shown.forEach((n, k) => {
      const off = shown.length === 1 ? 0 : -0.4 + (0.8 * k) / (shown.length - 1);
      const d = 82 + (k % 2) * 36;
      items.push({
        id: n.id, x: clamp(hx + d * Math.cos(a + off), 24, w - 24), y: clamp(hy + d * Math.sin(a + off), 24, h - 24), size: 26,
        color: n.color ?? s.color, label: n.label, glyph: GLYPH[n.kind], node: n, sectorIdx: i, order: k,
      });
    });
  });
  return { c, coreD, hubs, items };
}

function focusLayout(g: BrainGraph, idx: number, w: number, h: number) {
  const s = g.sectors[idx];
  const hub: Placed = { id: `hub:${s.key}`, x: w / 2, y: h * 0.8, size: 64, color: s.color, label: s.label, sub: `${String(s.items.length).padStart(2, "0")} NODES`, glyph: "", hub: true, sectorIdx: idx, order: 0 };
  const cap = Math.max(1, Math.min(8, Math.floor((w * 0.8) / 132)));
  const shown = s.items.slice(0, cap);
  const items: Placed[] = shown.map((n, k) => ({
    id: n.id, x: w * (0.1 + (0.8 * (k + 0.5)) / shown.length), y: h * 0.42, size: 40, color: n.color ?? s.color, label: n.label, glyph: GLYPH[n.kind], node: n, sectorIdx: idx, order: k,
  }));
  const linked: Placed[] = s.linked.map((l, k) => ({
    id: l.id, x: w * (0.15 + (0.7 * (k + 0.5)) / s.linked.length), y: h * 0.14, size: 28, color: LINKED_COLOR, label: l.label, glyph: GLYPH.linked, linked: l, order: k,
  }));
  const n = g.sectors.length;
  const prev = g.sectors[(idx + n - 1) % n], next = g.sectors[(idx + 1) % n];
  const ghosts: Placed[] = [
    { id: `hub:${prev.key}`, x: w * 0.09, y: h * 0.86, size: 44, color: prev.color, label: prev.label, glyph: "", hub: true, ghost: true, sectorIdx: (idx + n - 1) % n, order: 0 },
    { id: `hub:${next.key}`, x: w * 0.91, y: h * 0.86, size: 44, color: next.color, label: next.label, glyph: "", hub: true, ghost: true, sectorIdx: (idx + 1) % n, order: 1 },
  ];
  return { hub, items, linked, ghosts, more: s.items.length - shown.length };
}

// ---------- node ----------
function NodeEl({ p, hovered, selected, dimmed, flash, ping, from, onHover, onClick, onDrag }: {
  p: Placed; hovered: boolean; selected: boolean; dimmed: boolean; flash: boolean; ping: boolean; from?: P & { delay: number };
  onHover: (id: string | null) => void; onClick: (p: Placed) => void; onDrag: (id: string | null) => void;
}) {
  const reduce = useReducedMotion();
  const o = useOffset(p.id);
  const moved = useDragGuard();
  const initial = from && !reduce ? { x: from.x - p.x, y: from.y - p.y, opacity: 0, scale: 0.4 } : false;
  return (
    <motion.div drag dragMomentum={false} onDragStart={() => { moved.start(); onDrag(p.id); }} onDragEnd={() => { springHome(o); moved.end(); onDrag(null); }}
      className="drag" style={{ position: "absolute", left: p.x, top: p.y, x: o.x, y: o.y, zIndex: hovered ? 6 : p.hub ? 3 : 2, opacity: p.ghost ? 0.4 : 1 }}>
      <motion.button
        className={`node${p.hub ? " hub" : ""}${dimmed ? " dimmed" : ""}${flash ? " flash" : ""}${selected ? " selected" : ""}`}
        style={{ "--c": p.color, width: p.size, height: p.size, marginLeft: -p.size / 2, marginTop: -p.size / 2 } as CSSProperties}
        initial={initial}
        animate={{ x: 0, y: 0, opacity: 1, scale: ping && !reduce ? [1, 1.2, 1] : 1 }}
        whileHover={reduce ? undefined : { scale: 1.15 }}
        transition={{ default: spring, scale: ping ? { duration: 0.35, delay: p.order * 0.04 } : spring, x: { ...spring, delay: from?.delay ?? 0 }, y: { ...spring, delay: from?.delay ?? 0 }, opacity: { duration: 0.25, delay: from?.delay ?? 0 } }}
        onMouseEnter={() => onHover(p.id)} onMouseLeave={() => onHover(null)} onFocus={() => onHover(p.id)} onBlur={() => onHover(null)}
        onClick={() => { if (!moved.active()) onClick(p); }}
        aria-label={p.hub ? `${p.label} sector, ${p.sub ?? ""}${p.ghost ? " (switch sector)" : ""}` : `${p.label}${p.node ? `, ${p.node.kicker}` : p.linked ? ", linked source" : ""}`}
        aria-pressed={selected}
        id={p.hub && !p.ghost ? `node-${p.id}` : undefined}
      >
        <span className="hexwrap" style={{ filter: `drop-shadow(0 0 ${hovered ? 12 : 6}px ${p.color})` }}>
          <Hex size={p.size} color={p.color} glyph={p.glyph} hub={p.hub} />
        </span>
        <span className="nlabel" style={p.hub ? undefined : { fontSize: p.size > 30 ? 13 : 11 }}>
          {p.hub ? p.label : p.label.length > 22 ? p.label.slice(0, 21) + "…" : p.label}
          {p.hub && p.sub && <span className="nsub">{p.sub}</span>}
        </span>
      </motion.button>
      <AnimatePresence>{(hovered || selected) && <Reticle size={p.size} color={p.color} />}</AnimatePresence>
    </motion.div>
  );
}

// ---------- main ----------
/** A drag ends with a pointerup that would also "click" the node: swallow that one click. */
function useDragGuard() {
  const r = useRef(false);
  const [api] = useState(() => ({
    start: () => { r.current = true; },
    end: () => { setTimeout(() => { r.current = false; }, 0); },
    active: () => r.current,
  }));
  return api;
}

/** The home page: the Holo Core map in the middle, `left` panels beside it, node analysis on the right, ask bar below. */
export function HoloCore({ left }: { left?: ReactNode }) {
  const offsets = useOffsets();
  return <OffsetsCtx.Provider value={offsets}><Home left={left} /></OffsetsCtx.Provider>;
}

/** Follows the core's drag offset (keywords orbit the core wherever it is pulled). */
function FollowCore({ children }: { children: ReactNode }) {
  const o = useOffset("core");
  return <motion.div style={{ position: "absolute", inset: 0, x: o.x, y: o.y, pointerEvents: "none" }}>{children}</motion.div>;
}

function CoreEl({ c, d, chunks, embeddedPct, selected, onSelect, onHover, onDrag }: {
  c: P; d: number; chunks: number; embeddedPct: number; selected: boolean; onSelect: () => void; onHover: (id: string | null) => void; onDrag: (id: string | null) => void;
}) {
  const { pulseKey, busy } = useBrain();
  const o = useOffset("core");
  const moved = useDragGuard();
  return (
    <motion.div drag dragMomentum={false} onDragStart={() => { moved.start(); onDrag("core"); }} onDragEnd={() => { springHome(o); moved.end(); onDrag(null); }}
      className={`drag core-el${busy ? " busy" : ""}`} style={{ position: "absolute", left: c.x - d / 2, top: c.y - d / 2, width: d, height: d, x: o.x, y: o.y, zIndex: 1 }}>
      <div className="core-spin" style={{ position: "absolute", inset: 0 }}><ReactorRings /></div>
      <div style={{ position: "absolute", left: "50%", top: "50%", transform: "translate(-50%,-50%)" }}>
        <ParticleCore count={chunks} size={Math.round(d * 0.86)} pulseKey={pulseKey} speed={busy ? 2 : 1} />
      </div>
      <button onClick={() => { if (!moved.active()) onSelect(); }}
        onMouseEnter={() => onHover("core")} onMouseLeave={() => onHover(null)} onFocus={() => onHover("core")} onBlur={() => onHover(null)}
        aria-label={`Holo Core: ${chunks} chunks, ${Math.round(embeddedPct)}% embedded. Drag to move it; it springs back.`} aria-pressed={selected}
        style={{ position: "absolute", left: "22%", top: "22%", width: "56%", height: "56%", borderRadius: "50%", background: "transparent", border: 0, cursor: "inherit" }} />
    </motion.div>
  );
}

function Home({ left }: { left?: ReactNode }) {
  const g = useBrainGraph();
  const { snap, cited, burstKey } = useBrain();
  const reduce = useReducedMotion();
  const [ref, { w, h }] = useSize<HTMLDivElement>();
  const [view, setView] = useState<"radial" | "focus">("radial");
  const [idx, setIdx] = useState(0);
  const [dir, setDir] = useState(1);
  const [phase, setPhase] = useState<"idle" | "zoom-in" | "returning">("idle");
  const [zoomTo, setZoomTo] = useState<P>({ x: 0, y: 0 });
  const [hoverId, setHoverId] = useState<string | null>(null);
  const [sel, setSel] = useState<Selection>({ type: "core" });
  const [shock, setShock] = useState({ x: 0, y: 0, color: "#3FD8FF", k: 0 });
  const [flashIds, setFlashIds] = useState<Set<string>>(new Set());
  const [dragId, onDrag] = useState<string | null>(null);

  const radial = useMemo(() => (g && w ? radialLayout(g, w, h) : null), [g, w, h]);
  const focus = useMemo(() => (g && w ? focusLayout(g, idx, w, h) : null), [g, idx, w, h]);
  const sector: Sector | null = g?.sectors[idx] ?? null;

  // adjacency for focus+context
  const adj = useMemo(() => {
    const m = new Map<string, Set<string>>();
    const add = (a: string, b: string) => { (m.get(a) ?? m.set(a, new Set()).get(a)!).add(b); (m.get(b) ?? m.set(b, new Set()).get(b)!).add(a); };
    if (!g) return m;
    for (const e of g.edges) add(e.a, e.b);
    for (const s of g.sectors) {
      add(`hub:${s.key}`, "core");
      for (const n of s.items) add(n.id, `hub:${s.key}`);
      for (const l of s.linked) for (const f of l.feeds) add(l.id, f);
    }
    return m;
  }, [g]);
  const related = useCallback((id: string) => !hoverId || id === hoverId || !!adj.get(hoverId)?.has(id), [hoverId, adj]);
  const edgeOn = (a: string, b: string) => !!hoverId && (a === hoverId || b === hoverId);
  const edgeDim = (a: string, b: string) => !!hoverId && !(a === hoverId || b === hoverId);

  // nodes cited by the last ask/search answer flash when it returns
  useEffect(() => {
    if (!g || !cited.length) return;
    const ids = new Set<string>();
    for (const s of g.sectors) for (const n of s.items) if (n.noteId && cited.includes(n.noteId)) ids.add(n.id);
    const on = setTimeout(() => setFlashIds(ids), 0);
    const off = setTimeout(() => setFlashIds(new Set()), 3200);
    return () => { clearTimeout(on); clearTimeout(off); };
  }, [cited, g]);

  const enterFocus = useCallback((i: number, from?: P) => {
    if (!g) return;
    const s = g.sectors[i];
    setSel({ type: "sector", key: s.key });
    if (view === "focus") {
      setDir(i > idx || (idx === g.sectors.length - 1 && i === 0) ? 1 : -1);
      setIdx(i);
      return;
    }
    const at = from ?? { x: w / 2, y: h / 2 };
    setShock((x) => ({ x: at.x, y: at.y, color: s.color, k: x.k + 1 }));
    setIdx(i);
    if (reduce) { setView("focus"); return; }
    setZoomTo(at);
    setPhase("zoom-in");
    setTimeout(() => { setView("focus"); setPhase("idle"); }, 450);
  }, [g, view, idx, w, h, reduce]);

  const back = useCallback(() => {
    if (view !== "focus") return;
    setZoomTo(radial?.hubs[idx] ?? { x: w / 2, y: h / 2 });
    setPhase(reduce ? "idle" : "returning");
    setView("radial");
    setHoverId(null);
  }, [view, radial, idx, w, h, reduce]);

  const step = useCallback((d: number) => {
    if (!g) return;
    const n = g.sectors.length;
    const i = (idx + d + n) % n;
    if (view === "focus") { setDir(d); setIdx(i); setSel({ type: "sector", key: g.sectors[i].key }); }
    else { setIdx(i); document.getElementById(`node-hub:${g.sectors[i].key}`)?.focus(); }
  }, [g, idx, view]);

  function onKey(e: KeyboardEvent) {
    if ((e.target as HTMLElement).tagName === "INPUT") return;
    if (e.key === "Escape") { e.preventDefault(); back(); }
    if (e.key === "ArrowRight") { e.preventDefault(); step(1); }
    if (e.key === "ArrowLeft") { e.preventDefault(); step(-1); }
  }

  function clickNode(p: Placed) {
    if (p.hub && p.sectorIdx !== undefined) {
      if (view === "radial" || p.ghost) return enterFocus(p.sectorIdx, { x: p.x, y: p.y });
      setSel({ type: "sector", key: g!.sectors[p.sectorIdx].key });
      return;
    }
    setShock((x) => ({ x: p.x, y: p.y, color: p.color, k: x.k + 1 }));
    if (p.node) setSel({ type: "node", node: p.node });
    else if (p.linked) setSel({ type: "linked", linked: p.linked });
  }

  const zoomed = { scale: 1.6, x: (w / 2 - zoomTo.x) * 0.6, y: (h / 2 - zoomTo.y) * 0.6 };
  const identity = { scale: 1, x: 0, y: 0 };
  const hoverP = dragId ? undefined : [...(radial && view === "radial" ? [...radial.hubs, ...radial.items] : []), ...(focus && view === "focus" ? [focus.hub, ...focus.items, ...focus.linked, ...focus.ghosts] : [])].find((p) => p.id === hoverId);
  const hoveredHubKey = hoverId?.startsWith("hub:") ? hoverId.slice(4) : null;
  const burstHub = burstKey ? burstKey % SECTORS.length : -1;

  const nodeProps = (p: Placed) => ({
    p, hovered: hoverId === p.id,
    selected: (sel.type === "node" && sel.node.id === p.id) || (sel.type === "sector" && p.hub && !p.ghost && p.id === `hub:${sel.key}`) || (sel.type === "linked" && sel.linked.id === p.id),
    dimmed: !related(p.id), flash: flashIds.has(p.id),
    ping: !!hoveredHubKey && p.node?.sector === hoveredHubKey,
    onHover: setHoverId, onClick: clickNode, onDrag,
  });

  return (
    <div className="home">
      <div className="col home-left">{left}</div>
      <section className="home-center">
      <div className="core-top">
        <Greeting />
        <div role="tablist" aria-label="Map view" style={{ display: "flex", gap: 6 }}>
          <button role="tab" aria-selected={view === "radial"} className={`hud-btn${view === "radial" ? " on" : ""}`} onClick={back}>ALL SECTORS</button>
          <button role="tab" aria-selected={view === "focus"} className={`hud-btn${view === "focus" ? " on" : ""}`} onClick={() => enterFocus(idx, radial?.hubs[idx])}>FOCUS</button>
        </div>
      </div>

      <div className={`map${dragId ? " dragging" : ""}`} ref={ref} onKeyDown={onKey} aria-label="Knowledge map. Drag the core or any node and it springs back. Tab through nodes, Enter selects, Escape returns to all sectors, arrow keys change sector.">
        <div className="radar" aria-hidden />
        {!g && <p className="empty" style={{ padding: 20 }}>{snap ? "BUILDING MAP…" : "LINKING MEMORY CORE…"}</p>}
        {g && w > 0 && radial && focus && (
          <AnimatePresence mode="wait" initial={false}>
            {view === "radial" ? (
              <motion.div key="radial" className="map-layer" initial={phase === "returning" ? { ...zoomed, opacity: 0.3 } : { opacity: 0 }}
                animate={phase === "zoom-in" ? { ...zoomed, opacity: 0.2 } : { ...identity, opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.1 } }}
                transition={{ duration: 0.45, ease: phase === "zoom-in" ? "easeIn" : "easeOut" }} onAnimationComplete={() => phase === "returning" && setPhase("idle")}>
                <svg className="edges" viewBox={`0 0 ${w} ${h}`} width={w} height={h} aria-hidden>
                  {g.edges.map((e, i) => {
                    const a = radial.items.find((x) => x.id === e.a), b = radial.items.find((x) => x.id === e.b);
                    if (!a || !b) return null;
                    const on = edgeOn(e.a, e.b);
                    const { x: cx, y: cy } = radial.c;
                    return <LivePath key={`x${i}`} a={a} b={b} build={(ax, ay, bx, by) => `M${ax} ${ay} Q${(ax + bx) / 2 + (cx - (ax + bx) / 2) * 0.35} ${(ay + by) / 2 + (cy - (ay + by) / 2) * 0.35} ${bx} ${by}`}
                      fill="none" stroke={on ? "#BFF4FF" : "#3FD8FF"} strokeOpacity={on ? 0.9 : hoverId ? 0.04 : 0.1} strokeWidth={on ? 1.4 : 0.8} style={{ transition: "stroke-opacity .25s" }} />;
                  })}
                  {radial.items.map((it) => {
                    const hub = radial.hubs[it.sectorIdx!];
                    return <LiveFlow key={`i${it.id}`} a={it} b={hub} color={it.color} packets={1} dur={3} active={edgeOn(it.id, hub.id)} dim={edgeDim(it.id, hub.id)} />;
                  })}
                  {radial.hubs.map((hb, i) => {
                    const r = radial.coreD * 0.5;
                    return <LiveFlow key={`h${hb.id}`} a={hb} b={{ id: "core", ...radial.c }} build={(ax, ay, bx, by) => {
                      const dx = ax - bx, dy = ay - by, d = Math.hypot(dx, dy) || 1;
                      return `M${ax} ${ay} L${bx + (dx / d) * r} ${by + (dy / d) * r}`;
                    }} color={hb.color} packets={2} active={edgeOn(hb.id, "core") || hoverId === hb.id} dim={edgeDim(hb.id, "core")} burst={i === burstHub ? burstKey : 0} />;
                  })}
                </svg>
                <CoreEl c={radial.c} d={radial.coreD} chunks={g.chunks} embeddedPct={g.embeddedPct} selected={sel.type === "core"} onHover={setHoverId} onDrag={onDrag}
                  onSelect={() => { setSel({ type: "core" }); setShock((x) => ({ x: radial.c.x, y: radial.c.y, color: "#3FD8FF", k: x.k + 1 })); }} />
                <FollowCore>
                {g.keywords.words.map((k, i) => {
                  const a = (i / g.keywords.words.length) * Math.PI * 2 + 0.3;
                  const r = radial.coreD * 0.62 + (i % 2) * 18;
                  return <span key={k} className="kw" style={{ left: radial.c.x + r * Math.cos(a), top: radial.c.y + r * Math.sin(a) * 0.82, animationDelay: `${-i * 0.7}s` }}>{k}</span>;
                })}
                <span className="micro" style={{ position: "absolute", left: radial.c.x, top: radial.c.y + radial.coreD * 0.62 + 34, transform: "translateX(-50%)", color: "var(--dim)" }}>
                  {g.keywords.auto ? "KEYWORDS" : "TOP TOPIC TAGS"}
                </span>
                </FollowCore>
                {radial.hubs.map((p) => <NodeEl key={p.id} {...nodeProps(p)} />)}
                {radial.items.map((p) => <NodeEl key={p.id} {...nodeProps(p)} />)}
              </motion.div>
            ) : (
              <motion.div key="focus" className="map-layer" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.15 } }}>
                <div className="crumb">
                  <button className="hud-btn" onClick={back} aria-label="Back to core (Escape)">◂ CORE</button>
                  <span className="micro" style={{ color: sector?.color }}>SECTOR {sector?.label}</span>
                </div>
                <AnimatePresence mode="popLayout" initial={false} custom={dir}>
                  <motion.div key={sector?.key} className="map-layer" custom={dir}
                    initial={reduce ? { opacity: 0 } : { x: dir * 90, opacity: 0 }} animate={{ x: 0, opacity: 1 }} exit={reduce ? { opacity: 0 } : { x: -dir * 90, opacity: 0 }}
                    transition={{ duration: 0.3, ease: "easeOut" }}>
                    <svg className="edges" viewBox={`0 0 ${w} ${h}`} width={w} height={h} aria-hidden>
                      {focus.ghosts.map((gh) => [0, 1, 2].map((k) => (
                        <path key={`${gh.id}-${k}`} d={`M${gh.x} ${gh.y} L${gh.x + (k - 1) * 34} ${gh.y - 70 - k * 10}`} stroke={gh.color} strokeOpacity=".22" fill="none" strokeDasharray="3 4" />
                      )))}
                      {focus.linked.map((l) => l.linked!.feeds.map((f) => {
                        const it = focus.items.find((x) => x.id === f);
                        if (!it) return null;
                        return <LiveFlow key={`${l.id}>${f}`} a={l} b={it} color={LINKED_COLOR} packets={1} dur={2.6} draw delay={0.3} active={edgeOn(l.id, f)} dim={edgeDim(l.id, f)} />;
                      }))}
                      {focus.items.map((it, k) => {
                        const hub = focus.hub;
                        return (
                          <g key={`f${it.id}`} className={`edge-g${hoverId && !related(it.id) ? " edge-dim" : ""}`}>
                            <LivePath a={it} b={it} build={(ax, ay) => `M${ax} ${ay + 20} L${ax} ${ay + 44}`} stroke={it.color} strokeWidth="1.4" fill="none" initial={reduce ? false : { pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.5, delay: 0.2 + k * 0.06 }} />
                            <LivePath className="march" a={it} b={hub} build={(ax, ay, bx, by) => `M${ax} ${ay + 90} C${ax} ${by - 70} ${bx} ${by - 90} ${bx} ${by - 36}`}
                              stroke={it.color} strokeOpacity={edgeOn(it.id, focus.hub.id) ? 1 : 0.6} strokeWidth="2" fill="none" initial={reduce ? false : { pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.5, delay: 0.25 + k * 0.06 }} />
                          </g>
                        );
                      })}
                    </svg>
                    {focus.items.map((it, k) => (
                      <FollowNode key={`sq${it.id}`} id={it.id}><motion.div className="fact" style={{ left: it.x, top: it.y + 44, background: it.color, boxShadow: `0 0 12px ${it.color}`, opacity: hoverId && !related(it.id) ? 0.25 : 1 }}
                        initial={reduce ? false : { opacity: 0, y: 12 }} animate={{ opacity: hoverId && !related(it.id) ? 0.25 : 1, y: 0 }} transition={{ delay: 0.3 + k * 0.06 }}>
                        {it.node?.fact}
                      </motion.div></FollowNode>
                    ))}
                    {focus.linked.map((p) => <NodeEl key={p.id} {...nodeProps(p)} />)}
                    {focus.items.map((p, k) => <NodeEl key={p.id} {...nodeProps(p)} from={{ x: focus.hub.x, y: focus.hub.y, delay: 0.1 + k * 0.06 }} />)}
                    {focus.more > 0 && <span className="micro" style={{ position: "absolute", right: 16, top: focus.items[0] ? focus.items[0].y - 8 : 0 }}>+{focus.more} MORE IN DIRECTORY</span>}
                    {focus.items.length === 0 && <p className="empty" style={{ position: "absolute", left: 0, right: 0, top: h * 0.4, textAlign: "center" }}>NO NODES IN THIS SECTOR YET</p>}
                  </motion.div>
                </AnimatePresence>
                <NodeEl {...nodeProps(focus.hub)} from={radial.hubs[idx] ? { x: radial.hubs[idx].x, y: radial.hubs[idx].y, delay: 0 } : undefined} />
                {focus.ghosts.map((p) => <NodeEl key={p.id} {...nodeProps(p)} />)}
                <div className="carousel" role="group" aria-label="Sector carousel">
                  <button className="hud-btn" style={{ borderRadius: 999, padding: "4px 10px" }} onClick={() => step(-1)} aria-label="Previous sector">‹</button>
                  <div className="pips">
                    {g.sectors.map((s, i) => (
                      <button key={s.key} className={`pip${i === idx ? " on" : ""}`} style={{ "--c": s.color } as CSSProperties} onClick={() => enterFocus(i)} aria-label={`${s.label} sector`} aria-current={i === idx} />
                    ))}
                  </div>
                  <span key={sector?.key} className={`name${reduce ? "" : " glitch"}`} style={{ color: sector?.color }} aria-live="polite">{sector?.label}</span>
                  <button className="hud-btn" style={{ borderRadius: 999, padding: "4px 10px" }} onClick={() => step(1)} aria-label="Next sector">›</button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        )}
        <Shockwave x={shock.x} y={shock.y} color={shock.color} k={shock.k} />
        {hoverP && (hoverP.node || hoverP.linked) && (
          <HoloTip key={hoverP.id} node={hoverP.node ?? { label: hoverP.label, kicker: "LINKED SOURCE", fact: `feeds ${hoverP.linked!.feeds.length} node${hoverP.linked!.feeds.length === 1 ? "" : "s"}` }}
            x={hoverP.x + hoverP.size / 2 + 8 + (hoverP.x > w - 340 ? -hoverP.size - 16 : 0)} y={hoverP.y} flip={hoverP.x > w - 340} color={hoverP.color} />
        )}
      </div>

      {g && <MobileMap g={g} />}
      <div className="home-ask"><Command greeting={false} /></div>
      </section>
      {g ? <Rail g={g} view={view} idx={idx} sel={sel} setSel={setSel} enterFocus={(i) => enterFocus(i, radial?.hubs[i])} /> : <aside className="rail" />}
    </div>
  );
}

function FollowNode({ id, children }: { id: string; children: ReactNode }) {
  const o = useOffset(id);
  return <motion.div style={{ position: "absolute", inset: 0, x: o.x, y: o.y, pointerEvents: "none" }}>{children}</motion.div>;
}

/** < 760px: core on top + vertical list of sectors. */
function MobileMap({ g }: { g: BrainGraph }) {
  const { openNote, pulseKey } = useBrain();
  return (
    <div className="mobile-map">
      <div className="orb" style={{ width: 260 }}>
        <ReactorRings />
        <ParticleCore count={g.chunks} size={224} pulseKey={pulseKey} />
      </div>
      {g.sectors.map((s) => (
        <details key={s.key} className="hud-panel" style={{ width: "100%", "--c": s.color } as CSSProperties}>
          <summary className="micro" style={{ color: s.color, cursor: "pointer" }}>{s.label} · {s.items.length} NODE{s.items.length === 1 ? "" : "S"}</summary>
          {s.items.map((n) => (
            <button key={n.id} className="src-card" style={{ width: "100%", marginTop: 8 }} onClick={() => n.noteId && openNote(n.noteId)} disabled={!n.noteId}>
              <div className="micro">{n.kicker}</div>
              <div className="t">{n.label}</div>
              <div className="x">{n.fact}</div>
            </button>
          ))}
        </details>
      ))}
    </div>
  );
}
