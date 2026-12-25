import type { BrainGraph } from "@/lib/brain/graph";
import type { AgentMapLayout, MapNode, Seg } from "@/lib/agents/layout";
import { RING } from "@/lib/agents/layout";
import { DUST, GLOBE_DUST } from "@/lib/agents/dust";
import { bezier, glow, mix, rad, sprite } from "../cosmos/render";

/**
 * Draws the agent map. Dust, orbit rings, connection lines and the globe go on one canvas; departments, jobs, agents
 * and tools stay real elements that are moved to their projected spot. Timings and sizes are the design's (Agents.html).
 */
export type View = { /** open department, -1 = overview */ focus: number; sel: string | null };
export type AgentScene = {
  layout: (l: AgentMapLayout, root: HTMLElement, arriving: string[]) => void;
  view: (v: View) => void;
  hover: (section: number) => void;
  globe: (g: BrainGraph | null) => void;
  /** a bot connected (animation 16) */ arrive: (agents: string[]) => void;
  /** an agent logged something (animation 15) */ pulse: (agent: string) => void;
  stop: () => void;
};

const easeCam = bezier(0.5, 0.02, 0.16, 1), easeNet = bezier(0.2, 0.8, 0.2, 1), easeSoft = bezier(0.42, 0, 0.58, 1);
const FLY = 1500, SPIN = 48_000, TILT = rad(-16), TAU = Math.PI * 2;
/** how far the outermost circles reach, in world units */
const RIM = RING.tool + 24;
/** relative node sizes: overview, open department, its neighbours */
const Z: Record<MapNode["kind"], [number, number, number]> = { hub: [1, 0.4, 0.36], agent: [0.56, 0.4, 0.3], job: [0.6, 0.4, 0.3], tool: [0.5, 0.4, 0.3], head: [0.5, 0.4, 0.3], you: [0.5, 0.4, 0.3] };
/** line opacity [jobs, agents, tools, highlight] */
const DIM = { rest: [0.8, 0.5, 0.2, 0], hover: [0.8, 0.95, 0.5, 0], open: [1, 0.85, 0.42, 0], picked: [0.3, 0.12, 0.12, 1], aside: [0.18, 0.18, 0.18, 0] };

type Pt = [number, number, number];
/** Evenly spread points on the globe; each group of notes takes the free ones nearest to its own corner. */
function placeNotes(g: BrainGraph) {
  const fib = (n: number, i: number, r: number): Pt => { const y = 1 - (2 * (i + 0.5)) / n, q = Math.sqrt(1 - y * y), a = i * 2.399963; return [r * q * Math.cos(a), r * y, r * q * Math.sin(a)]; };
  const total = g.sectors.reduce((n, s) => n + s.items.length, 0), free = Array.from({ length: total }, (_, i) => fib(total, i, 112)), at = new Map<string, Pt>();
  const dots: { p: Pt; color: string; size: number }[] = [];
  const labels = g.sectors.map((s, i) => ({ p: fib(g.sectors.length, i, 90), text: s.label, color: s.color }));
  g.sectors.forEach((s, i) => {
    const c = labels[i].p, top = Math.max(1, ...s.items.map((n) => n.weight));
    for (const n of s.items) {
      let best = 0, d = Infinity;
      free.forEach((p, k) => { const x = Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2]); if (x < d) { d = x; best = k; } });
      const p = free.splice(best, 1)[0];
      at.set(n.id, p);
      dots.push({ p, color: s.color, size: 8.5 + 3 * (n.weight / top) });
    }
  });
  const links = g.edges.flatMap((e) => { const a = at.get(e.a), b = at.get(e.b); return a && b ? [[a, b] as const] : []; });
  return { dots, labels, links };
}

export function startAgentScene(canvas: HTMLCanvasElement, calm: () => boolean): AgentScene {
  const view2d = canvas.getContext("2d")!;
  // what does not move while the camera rests (steady dust, rings, solid lines) is kept on its own sheet
  const sheet = document.createElement("canvas"), sheet2d = sheet.getContext("2d")!;
  let c = view2d, kept = false;
  let W = 0, H = 0, D = 1, sharp = 2, slow = 0, raf = 0, last = 0, dirty = true;

  // ---------- pictures drawn once ----------
  const dust = DUST.map((d) => ({ ...d, pts: Float32Array.from(d.at.split(" ").map(Number)) }));
  const inner = Float32Array.from(GLOBE_DUST.split(" ").map(Number));
  const orb = sprite(1024, (x) => {
    x.scale(3, 3); x.translate(1024 / 6, 1024 / 6);
    const fill = x.createRadialGradient(0, 0, 0, 0, 0, 181);
    fill.addColorStop(0, "rgba(255,95,162,.32)"); fill.addColorStop(0.45, "rgba(139,124,255,.12)"); fill.addColorStop(0.72, "rgba(139,124,255,0)");
    const edge = x.createRadialGradient(0, 0, 78, 0, 0, 128);
    edge.addColorStop(0, "rgba(139,124,255,0)"); edge.addColorStop(1, "rgba(139,124,255,.2)");
    x.save(); x.shadowColor = "rgba(139,124,255,.45)"; x.shadowBlur = 26 * 3; x.fillStyle = "#000"; x.beginPath(); x.arc(0, 0, 128, 0, 7); x.fill(); x.restore();
    x.globalCompositeOperation = "destination-out"; x.beginPath(); x.arc(0, 0, 128, 0, 7); x.fill(); x.globalCompositeOperation = "source-over";
    for (const f of [fill, edge]) { x.fillStyle = f; x.beginPath(); x.arc(0, 0, 128, 0, 7); x.fill(); }
    x.strokeStyle = "rgba(201,194,255,.6)"; x.lineWidth = 1.4; x.beginPath(); x.arc(0, 0, 127.3, 0, 7); x.stroke();
  });
  /** the three orbit rings as dots, 8 units apart */
  const orbits = [RING.job, RING.agent, RING.tool].flatMap((r) => Array.from({ length: Math.round((TAU * r) / 8) }, (_, i): [number, number] => { const a = (i * 8) / r; return [r * Math.cos(a), r * Math.sin(a)]; }));
  /** Adds a round dot to the open path. Under about 2.5 screen pixels a square of the same area looks the same and is cheaper. */
  const dot = (x: number, y: number, w: number) => {
    if (w * D < 2.5) c.rect(x - w * 0.443, y - w * 0.443, w * 0.886, w * 0.886);
    else { c.moveTo(x + w / 2, y); c.arc(x, y, w / 2, 0, TAU); }
  };
  /** A straight line as a filled strip: many times cheaper than stroking a path. */
  const line = (x1: number, y1: number, x2: number, y2: number, w: number) => {
    if (Math.max(x1, x2) < 0 || Math.min(x1, x2) > W || Math.max(y1, y2) < 0 || Math.min(y1, y2) > H) return;
    const len = Math.hypot(x2 - x1, y2 - y1) || 1, cx = (x2 - x1) / len, cy = (y2 - y1) / len;
    c.setTransform(D * cx, D * cy, -D * cy, D * cx, D * x1, D * y1);
    c.fillRect(0, -w / 2, len, w);
  };
  const beads = new Map<string, HTMLCanvasElement>();
  const bead = (color: string) => {
    let b = beads.get(color);
    if (!b) beads.set(color, b = sprite(96, (x) => { x.fillStyle = x.shadowColor = color; x.shadowBlur = 24; x.beginPath(); x.arc(48, 48, 16, 0, 7); x.fill(); }));
    return b;
  };
  const spark = glow([[0, "#fff"], [0.16, "#fff"], [0.3, "rgba(210,200,255,.7)"], [0.7, "rgba(139,124,255,0)"]]);
  const word = (text: string, color: string) => {
    const font = `500 37.5px ${getComputedStyle(document.documentElement).getPropertyValue("--font-sora") || "Sora"}, sans-serif`, ruler = sprite(1, () => undefined).getContext("2d")!;
    ruler.font = font;
    const el = document.createElement("canvas");
    el.width = Math.ceil(ruler.measureText(text).width) + 72; el.height = 110;
    const x = el.getContext("2d")!;
    x.font = font; x.textAlign = "center"; x.textBaseline = "middle"; x.shadowColor = "#05050a"; x.fillStyle = color;
    for (const blur of [36, 18, 18]) { x.shadowBlur = blur; x.fillText(text, el.width / 2, 55); }
    return el;
  };
  let notes: ReturnType<typeof placeNotes> | null = null, words: HTMLCanvasElement[] = [], graph: BrainGraph | null = null, over = false;
  const makeWords = () => { words = (notes?.labels ?? []).map((l) => word(l.text, l.color)); };
  void document.fonts?.ready.then(() => { if (!over) makeWords(); });

  // ---------- what is on the map ----------
  type Sec = AgentMapLayout["sections"][number] & { box: HTMLElement; pa: Seg[]; pt: Seg[]; hot: Seg[]; a: number[]; grow: number; delay: number };
  type Item = MapNode & { el: HTMLElement; z: number; from: number; to: number };
  let secs: Sec[] = [], items: Item[] = [], step = 60, view: View = { focus: -1, sel: null }, over1 = -1;
  // camera: turn, zoom, shift down, 0..1 = overview..open department
  const cam = { rot: 0, s: 0, ty: 0, f: 0 }, from = { ...cam }, to = { ...cam };
  let flight = -1; // when it started, -1 = resting
  /** Zoom, shift and node size of both views, for the room there is right now. */
  const fits = { all: { s: 1.06, ty: 0, z: 1 }, one: { s: 2.5, ty: 606, z: 1 } };
  const page = canvas.closest<HTMLElement>(".ag-page"), head = page?.querySelector<HTMLElement>(".ph");
  function measure() {
    if (!page || !head || !W || !H) return;
    const place = (el: HTMLElement) => { let x = 0, y = 0; for (let e: HTMLElement | null = el; e && e !== page; e = e.offsetParent as HTMLElement | null) { x += e.offsetLeft; y += e.offsetTop; } return { x, y, w: el.offsetWidth, h: el.offsetHeight }; };
    page.style.setProperty("--hd", `${head.offsetHeight + 10}px`);
    // overview: the largest circle that stays inside the window and clear of the title, the buttons and New arrivals
    const me = place(canvas.parentElement!), blocks = [...head.children, ...page.querySelectorAll(".ag-full, .ag-lost")].map((e) => { const b = place(e as HTMLElement); return { ...b, x: b.x - me.x, y: b.y - me.y }; });
    let best = 0, cy = H / 2;
    for (let y = H * 0.35; y < H * 0.75; y += 2) {
      let r = Math.min(W / 2 - 4, y - 4, H - y - 4);
      for (const b of blocks) r = Math.min(r, Math.hypot(Math.max(b.x - W / 2, 0, W / 2 - b.x - b.w), Math.max(b.y - y, 0, y - b.y - b.h)) - 8);
      if (r > best) { best = r; cy = y; }
    }
    const s = Math.min(1.35, Math.max(0.4, best / RIM));
    Object.assign(fits.all, { s, ty: cy - H / 2, z: Math.min(1.25, Math.max(1, 0.95 / s)) });
    // a department: its outer row under the title, its hub above the switcher; in a low window the switcher moves to the corner
    const top = head.offsetHeight + 10, room = H - top, low = room < 700, k = Math.min(1.15, Math.max(0.5, Math.min((room - (low ? 178 : 240)) / 472, W / 816)));
    canvas.parentElement!.toggleAttribute("data-low", low);
    Object.assign(fits.one, { s: 2.5 * k, ty: top + 110 + 359 * 2.5 * k - H / 2, z: Math.max(1, k ** -0.5) });
  }
  const home = (focus: number) => { const { s, ty } = focus < 0 ? fits.all : fits.one; return { s, ty, f: focus < 0 ? 0 : 1 }; };
  const zOf = (n: MapNode) => Z[n.kind][view.focus < 0 ? 0 : n.sec === view.focus ? 1 : 2] * (view.focus < 0 ? fits.all : fits.one).z;

  /** Where an element sits for a camera position; `k` below 1 = still growing out of the centre. */
  const spot = (n: Item, at: typeof cam, z: number, k = 1) => {
    const a = rad(at.rot), cos = Math.cos(a) * at.s * k, sin = Math.sin(a) * at.s * k;
    return `translate(${(W / 2 + n.x * cos - n.y * sin).toFixed(2)}px,${(H / 2 + at.ty + n.x * sin + n.y * cos).toFixed(2)}px) scale(${(z * at.s * k).toFixed(4)})`;
  };
  const between = (e: number) => ({ rot: mix(from.rot, to.rot, e), s: mix(from.s, to.s, e), ty: mix(from.ty, to.ty, e), f: mix(from.f, to.f, e) });
  let trips: Animation[] = [];
  const land = () => { trips.forEach((a) => a.cancel()); trips = []; };

  function fly(jump = false) {
    land();
    const target = -view.focus * step;
    Object.assign(from, cam);
    // always the shortest way round
    Object.assign(to, home(view.focus), { rot: view.focus < 0 ? 360 * Math.round(cam.rot / 360) : target + 360 * Math.round((cam.rot - target) / 360) });
    for (const n of items) { n.from = n.z; n.to = zOf(n); }
    if (jump || calm()) { Object.assign(cam, to); for (const n of items) n.z = n.to; flight = -1; dirty = true; }
    else {
      flight = performance.now();
      if (secs.some((x) => x.grow)) return; // a net that is still growing is moved frame by frame
      // the browser moves the elements along ready-made paths: setting 100+ positions by hand costs more than all the drawing
      const steps = Array.from({ length: 41 }, (_, i) => easeCam(i / 40)), cams = steps.map(between);
      trips = items.map((n) => {
        const a = n.el.animate(cams.map((at, i) => ({ transform: spot(n, at, mix(n.from, n.to, steps[i])) })), { duration: FLY, fill: "both" });
        a.startTime = flight;
        return a;
      });
    }
  }
  const pick = () => {
    kept = false; // another agent of the same department: same brightness, other lines
    for (const s of secs) {
      const mine = view.sel ? [...s.toJob, ...s.toTool].filter(([a]) => a === view.sel).map(([, l]) => l) : [];
      if (mine.length) s.hot = mine; // kept while it fades out
    }
  };

  const resize = () => {
    D = Math.min(window.devicePixelRatio || 1, sharp);
    W = canvas.clientWidth; H = canvas.clientHeight;
    canvas.width = sheet.width = Math.round(W * D); canvas.height = sheet.height = Math.round(H * D);
    refit();
  };
  function refit() {
    kept = false;
    measure();
    Object.assign(to, home(view.focus));
    for (const n of items) { n.to = zOf(n); if (flight < 0) n.z = n.to; }
    land(); // paths were made for the old size; a flight under way goes on frame by frame
    if (flight < 0) Object.assign(cam, to);
    dirty = true;
  }
  const ro = new ResizeObserver(resize);
  ro.observe(canvas);
  if (head) for (const e of [head, ...head.children]) ro.observe(e); // more or fewer buttons leave another corner free
  resize();

  // ---------- light that runs along lines ----------
  type Run = { at: number; agent: string; kind: "arrive" | "pulse" };
  let runs: Run[] = [];
  const place = (agent: string) => { for (const s of secs) { const n = items.find((x) => x.agent === agent && x.kind === "agent" && secs[x.sec] === s); if (n) return { s, n }; } return null; };

  // ---------- one frame ----------
  function frame(now: number) {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(now - (last || now), 100), still = calm();
    // a computer that can't keep up gets fewer pixels, once
    if (last && document.visibilityState === "visible") { slow = now - last > 26 ? slow + 1 : Math.max(0, slow - 1); if (slow > 45 && sharp > 1) { sharp = Math.max(1, Math.min(D, sharp) * 0.7); slow = 0; resize(); } }
    last = now;
    if (!W || !H) return;

    if (flight >= 0) {
      const e = easeCam((now - flight) / FLY);
      Object.assign(cam, between(e));
      for (const n of items) n.z = mix(n.from, n.to, e);
      if (e >= 1) flight = -1;
      dirty = true;
    }
    const t = still ? 0 : now, { s, f } = cam, turn = rad(cam.rot), cos = Math.cos(turn), sin = Math.sin(turn), ox = W / 2, oy = H / 2 + cam.ty;
    const X = (x: number, y: number) => ox + (x * cos - y * sin) * s, Y = (x: number, y: number) => oy + (x * sin + y * cos) * s;
    const flat = () => c.setTransform(D, 0, 0, D, 0, 0);

    // each department grows out of the centre, and its lines ease to how bright they should be
    let calmLines = true;
    const grown = secs.map((x, i) => {
      if (x.grow < 0) x.grow = now;
      const p = still || !x.grow ? 1 : easeNet((now - x.grow - x.delay) / 900);
      if (x.grow) { dirty = true; x.box.style.opacity = String(p); if (p >= 1) x.grow = 0; }
      const goal = view.focus < 0 ? (over1 === i ? DIM.hover : DIM.rest) : view.focus !== i ? DIM.aside : view.sel ? DIM.picked : DIM.open;
      for (let j = 0; j < 4; j++) {
        const d = goal[j] - x.a[j];
        if (!d) continue;
        x.a[j] = still || Math.abs(d) < 0.004 ? goal[j] : x.a[j] + d * (1 - Math.exp(-dt / 120));
        calmLines = false;
      }
      return p;
    });

    const specks = (d: (typeof dust)[number]) => {
      const w = mix(d.size, d.near, f) * s, q = d.twinkle ? ((t / 1000 + (d.late ?? 0)) / d.twinkle) % 2 : 0;
      c.globalAlpha = d.twinkle && !still ? mix(d.alpha, 0.22, easeSoft(q < 1 ? q : 2 - q)) : d.alpha;
      c.fillStyle = d.color; c.beginPath();
      for (let i = 0; i < d.pts.length; i += 2) {
        const x = X(d.pts[i], d.pts[i + 1]), y = Y(d.pts[i], d.pts[i + 1]);
        if (x > -4 && y > -4 && x < W + 4 && y < H + 4) dot(x, y, w);
      }
      c.fill();
    };
    const lines = (list: Seg[], k: number, w: number, a: number) => {
      if (a <= 0.004) return;
      c.globalAlpha = a;
      for (const [x1, y1, x2, y2] of list) line(X(x1 * k, y1 * k), Y(x1 * k, y1 * k), X(x2 * k, y2 * k), Y(x2 * k, y2 * k), w * s * k);
    };
    const steady = () => {
      flat(); c.clearRect(0, 0, W, H);
      for (const d of dust) if (!d.twinkle) specks(d);
      if (secs.length) {
        const w = mix(1.5, 0.6, f) * s;
        c.globalAlpha = 1; c.fillStyle = "rgba(200,195,255,.14)"; c.beginPath();
        for (const [x, y] of orbits) { const px = X(x, y), py = Y(x, y); if (px > -2 && py > -2 && px < W + 2 && py < H + 2) dot(px, py, w); }
        c.fill();
      }
      secs.forEach((x, i) => {
        const p = grown[i], k = mix(0.3, 1, p);
        c.fillStyle = x.color;
        lines(x.pt, k, mix(0.8, 0.4, f), x.a[2] * p);
        lines(x.pa, k, mix(1.1, 0.65, f), x.a[1] * p);
        lines(x.hot, k, 0.9, x.a[3] * p);
      });
      flat();
    };
    if (flight >= 0 || dirty || !calmLines) { kept = false; steady(); }
    else {
      if (!kept) { c = sheet2d; steady(); c = view2d; kept = true; }
      c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, canvas.width, canvas.height); c.globalAlpha = 1; c.drawImage(sheet, 0, 0); flat();
    }
    for (const d of dust) if (d.twinkle) specks(d);

    // dots flowing from each department to its jobs, one step every .7 s
    const gap = mix(5.1, 2.65, f) * s, phase = ((t / 700) % 1) * gap;
    secs.forEach((x, i) => {
      const k = mix(0.3, 1, grown[i]), w = mix(2, 1.1, f) * s * k;
      c.globalAlpha = x.a[0] * grown[i]; c.fillStyle = x.color; c.beginPath();
      for (const [x1, y1, x2, y2] of x.jobLines) {
        const ax = X(x1 * k, y1 * k), ay = Y(x1 * k, y1 * k), dx = X(x2 * k, y2 * k) - ax, dy = Y(x2 * k, y2 * k) - ay, len = Math.hypot(dx, dy);
        if (Math.max(ax, ax + dx) < 0 || Math.min(ax, ax + dx) > W || Math.max(ay, ay + dy) < 0 || Math.min(ay, ay + dy) > H) continue;
        for (let d = phase; d <= len; d += gap * k) dot(ax + (dx * d) / len, ay + (dy * d) / len, w);
      }
      c.fill();
    });

    drawGlobe(t);
    c.setTransform(D, 0, 0, D, 0, 0);
    runs = runs.filter((r) => drawRun(r, now, X, Y));

    // elements only move while the camera flies or a department grows
    if (dirty && !(trips.length && flight >= 0)) {
      dirty = false;
      for (const n of items) {
        const g = secs[n.sec].grow, k = still || !g ? 1 : g < 0 ? 0.3 : mix(0.3, 1, easeNet((now - g - secs[n.sec].delay) / 900));
        n.el.style.transform = spot(n, cam, n.z, k);
      }
      if (trips.length) land();
    }
  }

  let globeA = 1, wordA = 1;
  function drawGlobe(t: number) {
    const s = cam.s, oy = H / 2 + cam.ty, R = 170 * s, k = 1 - Math.exp(-16 / 260);
    globeA = calm() ? (view.focus < 0 ? 1 : 0.6) : globeA + ((view.focus < 0 ? 1 : 0.6) - globeA) * k;
    wordA = calm() ? (view.focus < 0 ? 1 : 0) : wordA + ((view.focus < 0 ? 1 : 0) - wordA) * k;
    if (oy - R > H) return;
    c.setTransform(D, 0, 0, D, (D * W) / 2, D * oy);
    c.globalAlpha = globeA;
    const half = (1024 / 6) * s;
    c.drawImage(orb, -half, -half, half * 2, half * 2);
    // turns once in 48 s, tilted; it also rolls with the world while the camera flies
    const a = (t / SPIN) * TAU, ca = Math.cos(a), sa = Math.sin(a), cx = Math.cos(TILT), sx = Math.sin(TILT), r = rad(cam.rot), cr = Math.cos(r) * s, sr = Math.sin(r) * s;
    const at = (x: number, y: number, z: number): [number, number] => { const X = x * ca + z * sa, Y = y * cx - (z * ca - x * sa) * sx; return [X * cr - Y * sr, X * sr + Y * cr]; };
    c.globalAlpha = globeA * 0.55; c.fillStyle = "rgb(214,205,255)"; c.beginPath();
    for (let i = 0; i < inner.length; i += 3) { const [x, y] = at(inner[i], inner[i + 1], inner[i + 2]); dot(x, y, 2 * s); }
    c.fill();
    if (!notes) return;
    c.globalAlpha = globeA; c.fillStyle = "rgba(255,150,195,.38)";
    for (const [p, q] of notes.links) { const [ax, ay] = at(...p), [bx, by] = at(...q); line(ax + W / 2, ay + oy, bx + W / 2, by + oy, s); }
    c.setTransform(D, 0, 0, D, (D * W) / 2, D * oy);
    for (const n of notes.dots) { const [x, y] = at(...n.p), w = n.size * 3 * s; c.drawImage(bead(n.color), x - w / 2, y - w / 2, w, w); }
    if (wordA > 0.01) { c.globalAlpha = globeA * wordA; notes.labels.forEach((l, i) => { const img = words[i]; if (!img) return; const [x, y] = at(...l.p), w = (img.width / 3) * s, h = (img.height / 3) * s; c.drawImage(img, x - w / 2, y - h / 2, w, h); }); }
  }

  /** Draws one moving light; false when it is over. */
  function drawRun(r: Run, now: number, X: (x: number, y: number) => number, Y: (x: number, y: number) => number) {
    const t = now - r.at, found = place(r.agent);
    if (!found) return t < 3000;
    if (t < 0) return true;
    const { s: sec, n } = found, shown = view.focus < 0 || view.focus === n.sec;
    if (!shown || calm()) return t < 2400;
    const size = mix(15, 24, cam.f), light = (x: number, y: number, a = 1) => { c.globalAlpha = a; c.drawImage(spark, X(x, y) - size / 2, Y(x, y) - size / 2, size, size); };
    const out = sec.toTool.filter(([a]) => a === r.agent).map(([, l]) => l), back = sec.toJob.filter(([a]) => a === r.agent).map(([, l]) => l);
    const drawn = (list: Seg[], p: number, a: number) => {
      c.globalAlpha = a; c.strokeStyle = sec.color; c.lineWidth = mix(1.6, 2.2, cam.f); c.beginPath();
      for (const [x1, y1, x2, y2] of list) { c.moveTo(X(x1, y1), Y(x1, y1)); c.lineTo(X(mix(x1, x2, p), mix(y1, y2, p)), Y(mix(x1, x2, p), mix(y1, y2, p))); }
      c.stroke();
    };
    if (r.kind === "pulse") {
      const p = easeSoft(t / 900), fade = 1 - Math.max(0, (t - 700) / 500);
      if (t > 1200) return t < 2000;
      drawn([...out, ...back.map(([a, b, x, y]) => [x, y, a, b] as Seg)], p, 0.8 * fade);
      for (const [x1, y1, x2, y2] of out) light(mix(x1, x2, p), mix(y1, y2, p), fade);
      for (const [x1, y1, x2, y2] of back) light(mix(x2, x1, p), mix(y2, y1, p), fade);
      return true;
    }
    // globe edge -> hub -> job -> agent
    const hub = sec.hub, stops: [number, number][] = [[hub.x * (128 / RING.hub), hub.y * (128 / RING.hub)], [hub.x, hub.y], ...(back[0] ? [[back[0][0], back[0][1]] as [number, number]] : []), [n.x, n.y]];
    if (t < 900) {
      const long = stops.slice(1).map((p, i) => Math.hypot(p[0] - stops[i][0], p[1] - stops[i][1])), whole = long.reduce((a, b) => a + b, 0);
      for (let tail = 0; tail < 6; tail++) {
        let d = easeCam(Math.max(0, t - tail * 16) / 900) * whole, i = 0;
        while (i < long.length - 1 && d > long[i]) d -= long[i++];
        const q = Math.min(1, d / (long[i] || 1));
        light(mix(stops[i][0], stops[i + 1][0], q), mix(stops[i][1], stops[i + 1][1], q), 1 - tail / 6);
      }
    } else if (t > 1400) drawn(out, easeNet((t - 1400) / 600), 0.9 * (1 - Math.max(0, (t - 2000) / 500)));
    return t < 2500;
  }

  const mark = (agent: string, name: "arr" | "glow", delay: number, ms: number) => {
    const el = place(agent)?.n.el;
    if (!el) return;
    el.style.setProperty("--d", `${delay}ms`); delete el.dataset[name]; void el.offsetWidth; el.dataset[name] = "";
    setTimeout(() => { delete el.dataset[name]; }, delay + ms);
  };

  raf = requestAnimationFrame(frame);
  return {
    layout(l, root, arriving) {
      const first = !secs.length, was = new Map(items.map((n) => [n.key, n.z])), els = new Map([...root.querySelectorAll<HTMLElement>("[data-k]")].map((e) => [e.dataset.k!, e])), boxes = [...root.querySelectorAll<HTMLElement>("[data-sec]")];
      const before = new Map(secs.map((x) => [x.id, x]));
      step = l.step;
      // a bot arriving redraws only its own department; anything else spreads the whole net again
      const only = arriving.length ? new Set(arriving) : null;
      secs = l.sections.map((x, i) => {
        const plays = !calm() && (first || !only || x.nodes.some((n) => n.kind === "agent" && only.has(n.agent!)));
        return { ...x, box: boxes[i], pa: x.toJob.map(([, y]) => y), pt: x.toTool.map(([, y]) => y), hot: [], a: before.get(x.id)?.a ?? [...DIM.rest], grow: plays ? -1 : 0, delay: only && !first ? 0 : 250 + i * 90 };
      });
      secs.forEach((x) => { x.box.style.opacity = x.grow ? "0" : ""; });
      items = l.sections.flatMap((x) => x.nodes).flatMap((n) => { const el = els.get(n.key); return el ? [{ ...n, el, z: was.get(n.key) ?? zOf(n), from: 0, to: 0 }] : []; });
      measure(); pick(); fly(first); dirty = true;
    },
    view(v) { const moved = v.focus !== view.focus; view = v; pick(); if (moved) fly(); },
    hover(i) { over1 = i; },
    globe(g) { if (g === graph) return; graph = g; notes = g ? placeNotes(g) : null; makeWords(); },
    arrive(list) {
      if (calm()) return;
      const now = performance.now(), wait = secs.some((x) => x.grow) ? 700 : 0;
      list.forEach((agent, i) => { const d = wait + i * 150; runs.push({ at: now + d, agent, kind: "arrive" }); mark(agent, "arr", d, 2700); });
    },
    pulse(agent) { if (calm()) return; runs.push({ at: performance.now(), agent, kind: "pulse" }); mark(agent, "glow", 0, 2000); },
    stop() { over = true; land(); cancelAnimationFrame(raf); ro.disconnect(); },
  };
}
