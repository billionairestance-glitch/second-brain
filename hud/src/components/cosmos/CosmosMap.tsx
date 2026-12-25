"use client";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent, type SyntheticEvent } from "react";
import { useBrain } from "@/lib/brain/BrainProvider";
import type { BrainGraph, SectorKey } from "@/lib/brain/graph";
import { buildLayout, mapInput, type MapInput, type MapView } from "./layout";
import type { Area, Box } from "./fit";
import { MapPoints } from "./MapPoints";
import { HOME, startScene, TOP, type Scene, type SceneState } from "./render";

const VIEWS: [MapView, string][] = [["galaxy", "Galaxy"], ["planetary", "Planetary"]];

/** The part of the window the map can use: right of the menu, under the top bar, clear of the greeting, panel and controls. */
function freeArea(map: HTMLElement): Area | null {
  const W = map.clientWidth, H = map.clientHeight, GAP = 12, BEHIND = 90;
  if (!W || !H) return null;
  const page = (s: string) => [...document.querySelectorAll<HTMLElement>(s)].map((x) => { const r = x.getBoundingClientRect(); return [r.left, r.top + scrollY, r.right, r.bottom + scrollY] as Box; });
  const at = (x: HTMLElement): Box => [x.offsetLeft, x.offsetTop, x.offsetLeft + x.offsetWidth, x.offsetTop + x.offsetHeight];
  const fixed = [...document.querySelectorAll<HTMLElement>(".o-hud.bl, .o-hud.br")].map(at);
  const room = (list: Box[]) => list.filter((b) => b[2] > b[0] && b[3] > b[1]).map(([a, b, c, d]) => [a - GAP, b - GAP, c + GAP, d + GAP] as Box);
  const rest = [...page(".hello > *, .hello h1, .shell-col > .top > *"), ...fixed], panel = [...document.querySelectorAll<HTMLElement>(".map-p")].map(at);
  const box = map.getBoundingClientRect(), left = box.left, up = box.top + scrollY;
  const side = page(".shell > .side")[0], ctl = map.querySelector<HTMLElement>(".o-hud.br"), hello = page(".hello")[0];
  const from = Math.max(0, side?.[2] ?? 0), to = panel[0]?.[0] ?? W;
  const stage: Box | null = ctl && hello && W >= 1100 && to - from > 480 ? [from, hello[3] + 10, to, ctl.offsetTop - 8] : null;
  return { stage, bound: [from + 6, 6, W - 6, H - 6], blocks: room([...rest, ...panel]), loose: room([...rest, ...panel.map(([a, b, c, d]) => [a + BEHIND, b, c, d - BEHIND / 2] as Box)]), boxes: page(".map-p, .o-hud").map(([a, b, c, d]) => [a - left, b - up, c - left, d - up]) };
}

/** The knowledge map (Galaxy / Planetary), full size behind the Deck. The selected note is owned by the page. */
export function CosmosMap({ graph, view, onView, sel, onSel }: { graph: BrainGraph | null; view: MapView; onView: (v: MapView) => void; sel: string | null; onSel: (id: string | null) => void }) {
  const { cited } = useBrain();
  const input = useMemo(() => (graph ? JSON.stringify(mapInput(graph)) : ""), [graph]);
  // same notes and links → same layout object, so a data refresh doesn't rebuild the scene
  const m = useMemo(() => (input ? buildLayout(JSON.parse(input) as MapInput) : null), [input]);

  const root = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const scene = useRef<Scene | null>(null);
  /** camera, spin angle and whether this view's intro has run; survives data refreshes */
  const kept = useRef<{ cam: number[]; angle: number; played: boolean; view: MapView | null }>({ cam: HOME, angle: 0, played: false, view: null });
  const press = useRef<{ x: number; y: number; moved: boolean; id: number } | null>(null);
  const swallowClick = useRef(false);
  const [spin, setSpin] = useState(true);
  const [drag, setDrag] = useState(false);
  const [focus, setFocus] = useState<SectorKey | null>(null);
  const [hover, setHover] = useState<SectorKey | null>(null);

  const group = hover ?? focus;
  const selKey = m?.nodes.find((n) => n.id === sel)?.key ?? null;
  const focused = m?.groups.find((g) => g.key === focus) ?? null;

  const live = useRef<SceneState>({ spin, drag, focus, group, selKey, calm: false });
  useLayoutEffect(() => { live.current = { spin, drag, focus: focused ? focus : null, group, selKey, calm: live.current.calm }; });
  useEffect(() => {
    const q = matchMedia("(prefers-reduced-motion: reduce)"), f = () => { live.current.calm = q.matches; };
    f();
    q.addEventListener("change", f);
    return () => q.removeEventListener("change", f);
  }, []);

  // each view starts with its intro; new notes arriving later redraw the same view without replaying it
  useEffect(() => {
    const el = root.current, k = kept.current;
    if (!el || !canvas.current || !m) return;
    k.played = k.view === view;
    k.view = view;
    if (!k.played) k.cam = HOME; // a view always opens the right way up
    const s = startScene(canvas.current, [...el.querySelectorAll<HTMLElement>(".nd")], m, view, () => live.current, () => freeArea(el), k);
    scene.current = s;
    // the greeting, panel and controls load or wrap at their own pace; a selected note must not move the map
    const ro = new ResizeObserver(() => { if (!live.current.selKey) s.refit(); });
    document.querySelectorAll(".hello, .map-p, .shell-col > .top").forEach((x) => ro.observe(x));
    return () => { ro.disconnect(); s.stop(); };
  }, [m, view]);

  // mark what the hovered group, zoomed group or selected note touches; cosmos.css dims the other notes, render.ts the lines
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    const want: string[] = [];
    if (group) want.push(`.gp-${group}`);
    if (selKey) want.push(`.n-${selKey}`);
    else if (group) want.push(`.cat-${group}`);
    const on = want.length ? el.querySelectorAll(want.join(",")) : [];
    on.forEach((x) => x.classList.add("lit"));
    return () => on.forEach((x) => x.classList.remove("lit"));
  }, [group, selKey, m, view]);

  // notes cited by the last answer flash
  useEffect(() => {
    const el = root.current;
    if (!el || !m || !cited.length || !graph) return;
    const ids = graph.sectors.flatMap((s) => s.items).filter((n) => n.noteId && cited.includes(n.noteId)).map((n) => n.id);
    const hit = ids.flatMap((id) => [...el.querySelectorAll(`.star[data-id="${CSS.escape(id)}"]`)]);
    hit.forEach((x) => x.classList.add("flash"));
    const off = setTimeout(() => hit.forEach((x) => x.classList.remove("flash")), 3200);
    return () => { clearTimeout(off); hit.forEach((x) => x.classList.remove("flash")); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a data refresh must not flash the same answer again
  }, [cited]);

  const overview = () => { setFocus(null); onSel(null); };
  const pick = (v: MapView) => { if (v === view) return; overview(); setHover(null); onView(v); };

  function onMove(e: PointerEvent<HTMLDivElement>) {
    const p = press.current;
    if (!p) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    if (!p.moved) {
      if (Math.abs(dx) + Math.abs(dy) < 5) return;
      p.moved = true;
      setDrag(true);
      setHover(null);
      try { e.currentTarget.setPointerCapture(p.id); } catch { /* the pointer is already gone */ }
    }
    p.x = e.clientX; p.y = e.clientY;
    scene.current?.turn(dx, dy);
  }
  function onUp() {
    if (!press.current) return;
    swallowClick.current = press.current.moved;
    press.current = null;
    setDrag(false);
  }
  function onClick(e: MouseEvent<HTMLDivElement>) {
    if (swallowClick.current) { swallowClick.current = false; return; }
    const t = e.target as HTMLElement;
    if (t.closest(".o-hud")) return;
    const g = t.closest<HTMLElement>("[data-g]")?.dataset.g as SectorKey | undefined, id = t.closest<HTMLElement>("[data-id]")?.dataset.id;
    if (g) { setFocus(g === focus ? null : g); onSel(null); }
    else if (id) onSel(id === sel ? null : id);
    else overview();
  }
  const onOver = (e: SyntheticEvent) => { if (!press.current?.moved) setHover(((e.target as HTMLElement).closest<HTMLElement>("[data-g]")?.dataset.g as SectorKey) ?? null); };

  const planetary = view === "planetary";
  const cls = ["gx", `v-${view}`, spin ? "m-spin" : "m-still", drag && "drag", group && "has-g", focused && "has-f", selKey && "has-sel"].filter(Boolean).join(" ");

  return (
    <div className={cls} ref={root} role="group" aria-label="Knowledge map. Drag to turn it, choose a group to zoom in, choose a note to see its links. Escape returns to the overview."
      onPointerDown={(e) => { if (e.button === 0 && !(e.target as HTMLElement).closest(".o-hud")) { swallowClick.current = false; press.current = { x: e.clientX, y: e.clientY, moved: false, id: e.pointerId }; } }}
      onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onPointerLeave={() => { if (!press.current?.moved) press.current = null; setHover(null); }}
      onPointerOver={onOver} onFocus={onOver} onBlur={() => setHover(null)} onClick={onClick}
      onKeyDown={(e: KeyboardEvent) => { if (e.key === "Escape") overview(); }}>
      <div className="gx-sky" aria-hidden />
      <canvas ref={canvas} className="gx-c" aria-hidden />
      {m && <MapPoints key={view} m={m} planetary={planetary} />}
      {!m && <p className="gx-wait" aria-live="polite">Linking memory core…</p>}

      {focused && (
        <div className="o-hud fb hud-f">
          <button type="button" className="btn-s" onClick={overview}>Back to map</button>
          <span><b>{focused.label}</b><small>{focused.key === "agents" ? `${focused.count} department${focused.count === 1 ? "" : "s"}` : `${focused.count} star${focused.count === 1 ? "" : "s"} · ${focused.links} connection${focused.links === 1 ? "" : "s"}`} · drag to turn around it</small></span>
        </div>
      )}
      {m && (
        <div className="o-hud bl hud-f">
          <span><b>{m.groups.length}</b> groups</span><span><b>{m.nodes.length}</b> stars</span><span><b>{m.links}</b> connections</span>
        </div>
      )}
      <div className="o-hud br hud-f">
        <div className="seg-s" role="radiogroup" aria-label="Map view">
          {VIEWS.map(([k, t]) => <button key={k} type="button" role="radio" aria-checked={view === k} className={view === k ? "on" : ""} onClick={() => pick(k)}>{t}</button>)}
        </div>
        <div className="seg-s" role="radiogroup" aria-label="Motion">
          <button type="button" role="radio" aria-checked={spin} className={spin ? "on" : ""} onClick={() => setSpin(true)}>Spin</button>
          <button type="button" role="radio" aria-checked={!spin} className={spin ? "" : "on"} onClick={() => setSpin(false)}>Pause</button>
        </div>
        <button type="button" className="btn-s" onClick={() => scene.current?.look(TOP)}>Top</button>
        <button type="button" className="btn-s" onClick={() => { scene.current?.look(HOME); setSpin(true); }}>Reset view</button>
      </div>
    </div>
  );
}
