"use client";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { useBrain } from "@/lib/brain/BrainProvider";
import { LINKED_COLOR, useBrainGraph, type BrainGraph, type GNode, type Linked, type Sector } from "@/lib/brain/graph";
import { useSize } from "../hud/useSize";
import { GLYPH, Hex, HoloTip, Reticle } from "./HexNode";
import { Greeting } from "../deck/Center";
import { CoreArt, CoreMap, hubHome, MAP_H, MAP_W } from "./CoreMap";
import { LiveFlow, LivePath, OffsetsCtx, springHome, useOffset, useOffsets } from "./live";

type P = { x: number; y: number };
type Selection = { type: "core" } | { type: "sector"; key: string } | { type: "node"; node: GNode } | { type: "linked"; linked: Linked };
type Placed = { id: string; x: number; y: number; size: number; color: string; label: string; sub?: string; glyph: string; hub?: boolean; node?: GNode; linked?: Linked; ghost?: boolean; sectorIdx?: number; order: number };

const spring = { type: "spring" as const, stiffness: 400, damping: 22 };

// ---------- focus layout (one sector) ----------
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

/** The deck map: the Holo Core relation map (all sectors) and the one-sector focus view. */
export function HoloCore() {
  const offsets = useOffsets();
  return <OffsetsCtx.Provider value={offsets}><Home /></OffsetsCtx.Provider>;
}

function Home() {
  const g = useBrainGraph();
  const { snap, cited, openNote } = useBrain();
  const reduce = !!useReducedMotion();
  const [ref, { w, h }] = useSize<HTMLDivElement>();
  const [view, setView] = useState<"radial" | "focus">("radial");
  const [idx, setIdx] = useState(0);
  const [dir, setDir] = useState(1);
  const [phase, setPhase] = useState<"idle" | "zoom-in" | "returning">("idle");
  const [zoomTo, setZoomTo] = useState<P>({ x: 0, y: 0 });
  const [hoverId, setHoverId] = useState<string | null>(null);
  const [sel, setSel] = useState<Selection>({ type: "core" });
  const [flashIds, setFlashIds] = useState<Set<string>>(new Set());
  const [dragId, onDrag] = useState<string | null>(null);

  const focus = useMemo(() => (g && w ? focusLayout(g, idx, w, h) : null), [g, idx, w, h]);
  const sector: Sector | null = g?.sectors[idx] ?? null;
  /** a sector hub's home on the all-sectors map, in pixels (zoom origin for the focus transition) */
  const hubPx = useCallback((i: number): P | null => {
    const s = g?.sectors[i];
    if (!s || !w) return null;
    const p = hubHome(s.key);
    return { x: (p.x / MAP_W) * w, y: (p.y / MAP_H) * h };
  }, [g, w, h]);

  // adjacency for focus+context (focus view)
  const adj = useMemo(() => {
    const m = new Map<string, Set<string>>();
    const add = (a: string, b: string) => { (m.get(a) ?? m.set(a, new Set()).get(a)!).add(b); (m.get(b) ?? m.set(b, new Set()).get(b)!).add(a); };
    if (!g) return m;
    for (const e of g.edges) add(e.a, e.b);
    for (const s of g.sectors) {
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
    setIdx(i);
    if (reduce) { setView("focus"); return; }
    setZoomTo(at);
    setPhase("zoom-in");
    setTimeout(() => { setView("focus"); setPhase("idle"); }, 450);
  }, [g, view, idx, w, h, reduce]);

  const back = useCallback(() => {
    if (view !== "focus") return;
    setZoomTo(hubPx(idx) ?? { x: w / 2, y: h / 2 });
    setPhase(reduce ? "idle" : "returning");
    setView("radial");
    setHoverId(null);
  }, [view, hubPx, idx, w, h, reduce]);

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

  /** focus view clicks: hubs switch sector, items open their note */
  function clickNode(p: Placed) {
    if (p.hub && p.sectorIdx !== undefined) {
      if (p.ghost) return enterFocus(p.sectorIdx, { x: p.x, y: p.y });
      setSel({ type: "sector", key: g!.sectors[p.sectorIdx].key });
      return;
    }
    if (p.node) { setSel({ type: "node", node: p.node }); if (p.node.noteId) openNote(p.node.noteId); }
    else if (p.linked) setSel({ type: "linked", linked: p.linked });
  }

  const zoomed = { scale: 1.6, x: (w / 2 - zoomTo.x) * 0.6, y: (h / 2 - zoomTo.y) * 0.6 };
  const identity = { scale: 1, x: 0, y: 0 };
  const hoverP = dragId || view !== "focus" || !focus ? undefined : [focus.hub, ...focus.items, ...focus.linked, ...focus.ghosts].find((p) => p.id === hoverId);
  const hoveredHubKey = hoverId?.startsWith("hub:") ? hoverId.slice(4) : null;

  const nodeProps = (p: Placed) => ({
    p, hovered: hoverId === p.id,
    selected: (sel.type === "node" && sel.node.id === p.id) || (sel.type === "sector" && p.hub && !p.ghost && p.id === `hub:${sel.key}`) || (sel.type === "linked" && sel.linked.id === p.id),
    dimmed: !related(p.id), flash: flashIds.has(p.id),
    ping: !!hoveredHubKey && p.node?.sector === hoveredHubKey,
    onHover: setHoverId, onClick: clickNode, onDrag,
  });

  return (
    <section className="home" aria-label="Relation map">
      <div className="core-top">
        <Greeting />
        <div role="tablist" aria-label="Map view" style={{ display: "flex", gap: 6 }}>
          <button role="tab" aria-selected={view === "radial"} className={`hud-btn${view === "radial" ? " on" : ""}`} onClick={back}>All sectors</button>
          <button role="tab" aria-selected={view === "focus"} className={`hud-btn${view === "focus" ? " on" : ""}`} onClick={() => enterFocus(idx, hubPx(idx) ?? undefined)}>Focus</button>
        </div>
      </div>

      <div className={`map${dragId ? " dragging" : ""}`} ref={ref} onKeyDown={onKey}
        aria-label="Relation map. Drag the core or any node and it springs back. Tab through nodes; Enter opens a sector or a note; Escape returns to all sectors; arrow keys change sector.">
        {!g && <p className="empty" style={{ padding: 20, position: "relative" }}>{snap ? "Building map…" : "Linking memory core…"}</p>}
        {g && w > 0 && focus && (
          <AnimatePresence mode="wait" initial={false}>
            {view === "radial" ? (
              <motion.div key="radial" className="map-layer" initial={phase === "returning" ? { ...zoomed, opacity: 0.3 } : { opacity: 0 }}
                animate={phase === "zoom-in" ? { ...zoomed, opacity: 0.2 } : { ...identity, opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.1 } }}
                transition={{ duration: 0.45, ease: phase === "zoom-in" ? "easeIn" : "easeOut" }} onAnimationComplete={() => phase === "returning" && setPhase("idle")}>
                <CoreMap g={g} reduce={reduce} flashIds={flashIds}
                  onHub={(i, at) => enterFocus(i, { x: (at.x / MAP_W) * w, y: (at.y / MAP_H) * h })}
                  onItem={(n) => { setSel({ type: "node", node: n }); if (n.noteId) openNote(n.noteId); }} />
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
                    {focus.more > 0 && <span className="micro" style={{ position: "absolute", right: 16, top: focus.items[0] ? focus.items[0].y - 8 : 0 }}>+{focus.more} MORE</span>}
                    {focus.items.length === 0 && <p className="empty" style={{ position: "absolute", left: 0, right: 0, top: h * 0.4, textAlign: "center" }}>NO NODES IN THIS SECTOR YET</p>}
                  </motion.div>
                </AnimatePresence>
                <NodeEl {...nodeProps(focus.hub)} from={hubPx(idx) ? { ...hubPx(idx)!, delay: 0 } : undefined} />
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
        {hoverP && (hoverP.node || hoverP.linked) && (
          <HoloTip key={hoverP.id} node={hoverP.node ?? { label: hoverP.label, kicker: "LINKED SOURCE", fact: `feeds ${hoverP.linked!.feeds.length} node${hoverP.linked!.feeds.length === 1 ? "" : "s"}` }}
            x={hoverP.x + hoverP.size / 2 + 8 + (hoverP.x > w - 340 ? -hoverP.size - 16 : 0)} y={hoverP.y} flip={hoverP.x > w - 340} color={hoverP.color} />
        )}
      </div>

      {g && <MobileMap g={g} />}
    </section>
  );
}

function FollowNode({ id, children }: { id: string; children: ReactNode }) {
  const o = useOffset(id);
  return <motion.div style={{ position: "absolute", inset: 0, x: o.x, y: o.y, pointerEvents: "none" }}>{children}</motion.div>;
}

/** < 760px: the core on top + a list of sectors. */
function MobileMap({ g }: { g: BrainGraph }) {
  const { openNote } = useBrain();
  const reduce = !!useReducedMotion();
  return (
    <div className="mobile-map">
      <svg className="orb" viewBox="-30 -30 60 60" aria-label={`Holo Core: ${g.chunks} memory chunks, ${Math.round(g.embeddedPct)}% embedded`} role="img">
        <g transform="scale(1.45)"><CoreArt still={reduce} gid="core-glow-m" /></g>
      </svg>
      {g.sectors.map((s) => (
        <details key={s.key} className="hud-panel" style={{ width: "100%", "--c": s.color } as CSSProperties}>
          <summary className="micro" style={{ color: s.color, cursor: "pointer", minHeight: 38, display: "flex", alignItems: "center" }}>{s.label} · {s.items.length} node{s.items.length === 1 ? "" : "s"}</summary>
          {s.items.map((n) => (
            <button key={n.id} className="src-card" style={{ width: "100%", marginTop: 8 }} onClick={() => n.noteId && openNote(n.noteId)} disabled={!n.noteId}>
              <div className="micro" style={{ color: s.color }}>{n.kicker}</div>
              <div className="t">{n.label}</div>
              <div className="x">{n.fact}</div>
            </button>
          ))}
        </details>
      ))}
    </div>
  );
}
