import type { SectorKey } from "@/lib/brain/graph";
import { type Area, type Box, type Fit, fitMap, frameGalaxy, framePlanet, hold, type Mark } from "./fit";
import { type Disc, DUST_TINTS, geodesic, type MapLayout, type MapView, R, type V3 } from "./layout";

/**
 * Draws the map. Lines, dust, discs and the core go on one canvas; notes and group labels stay real buttons
 * that are moved to their projected spot each frame. (As thousands of CSS 3D elements the same scene ran at 3-5 fps
 * on a laptop; this holds the display's full rate.) Camera model, timings and easings are the design's.
 */
export type M3 = number[];
export const HOME: M3 = [1, 0, 0, 0, 0.866025, 0.5, 0, -0.5, 0.866025];
export const TOP: M3 = [1, 0, 0, 0, 0, 1, 0, -1, 0];
export type SceneState = { spin: boolean; drag: boolean; focus: SectorKey | null; group: SectorKey | null; selKey: string | null; calm: boolean };

const EYE = 1500, SPIN_MS = 90_000, CENTRE_Y = 0.55;
/** Largest overview scale (the design's), and how much closer a zoomed group comes. */
const FULL = 1.12, LARGEST = 1.5, NEAR = { galaxy: 2.05 / FULL, planetary: 1.85 / FULL };

export const mul = (a: M3, b: M3): M3 => [
  a[0] * b[0] + a[1] * b[3] + a[2] * b[6], a[0] * b[1] + a[1] * b[4] + a[2] * b[7], a[0] * b[2] + a[1] * b[5] + a[2] * b[8],
  a[3] * b[0] + a[4] * b[3] + a[5] * b[6], a[3] * b[1] + a[4] * b[4] + a[5] * b[7], a[3] * b[2] + a[4] * b[5] + a[5] * b[8],
  a[6] * b[0] + a[7] * b[3] + a[8] * b[6], a[6] * b[1] + a[7] * b[4] + a[8] * b[7], a[6] * b[2] + a[7] * b[5] + a[8] * b[8],
];
export const rotY = (a: number): M3 => [Math.cos(a), 0, Math.sin(a), 0, 1, 0, -Math.sin(a), 0, Math.cos(a)];
export const rotX = (a: number): M3 => [1, 0, 0, 0, Math.cos(a), -Math.sin(a), 0, Math.sin(a), Math.cos(a)];
const rotZ = (a: number): M3 => [Math.cos(a), -Math.sin(a), 0, Math.sin(a), Math.cos(a), 0, 0, 0, 1];
export const rad = (d: number) => (d * Math.PI) / 180;
/** Gram-Schmidt, so thousands of small drags never skew the camera. */
export function ortho(m: M3): M3 {
  const n = (x: number, y: number, z: number) => { const l = Math.hypot(x, y, z) || 1; return [x / l, y / l, z / l]; };
  const a = n(m[0], m[1], m[2]), d = a[0] * m[3] + a[1] * m[4] + a[2] * m[5];
  const b = n(m[3] - d * a[0], m[4] - d * a[1], m[5] - d * a[2]);
  return [...a, ...b, a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

/** CSS cubic-bezier(x1,y1,x2,y2) */
export function bezier(x1: number, y1: number, x2: number, y2: number) {
  const at = (p1: number, p2: number, t: number) => 3 * p1 * t * (1 - t) ** 2 + 3 * p2 * t * t * (1 - t) + t ** 3;
  return (x: number) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let lo = 0, hi = 1;
    for (let i = 0; i < 18; i++) { const m = (lo + hi) / 2; if (at(x1, x2, m) < x) lo = m; else hi = m; }
    return at(y1, y2, (lo + hi) / 2);
  };
}
const easeZoom = bezier(0.45, 0.05, 0.2, 1), easeFly = bezier(0.1, 0.72, 0.16, 1), easeLine = bezier(0.3, 0.6, 0.3, 1), easeCore = bezier(0.2, 0.9, 0.25, 1.05), easeOut = bezier(0, 0, 0.58, 1);
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;

export function sprite(size: number, paint: (c: CanvasRenderingContext2D) => void) {
  const el = document.createElement("canvas");
  el.width = el.height = size;
  paint(el.getContext("2d")!);
  return el;
}
export const glow = (stops: [number, string][]) => sprite(256, (c) => {
  const g = c.createRadialGradient(128, 128, 0, 128, 128, 128);
  for (const [at, color] of stops) g.addColorStop(at, color);
  c.fillStyle = g;
  c.fillRect(0, 0, 256, 256);
});
/** All discs' dots drawn once onto one sheet (one image is much cheaper to draw from than eighty). Returns each disc's corner on it. */
function discSheet(discs: Disc[]) {
  const K = 2, WIDE = 2048, corner: [number, number, number][] = [];
  let x = 0, y = 0, row = 0;
  for (const d of discs) {
    const w = Math.ceil(d.size * K) + 2;
    if (x + w > WIDE) { x = 0; y += row; row = 0; }
    corner.push([x, y, w]);
    x += w; row = Math.max(row, w);
  }
  const img = document.createElement("canvas");
  img.width = WIDE; img.height = Math.max(1, y + row);
  const c = img.getContext("2d")!;
  discs.forEach((d, i) => {
    c.setTransform(K, 0, 0, K, corner[i][0] + corner[i][2] / 2, corner[i][1] + corner[i][2] / 2);
    for (const [px, py, r, color, alpha] of d.dots) { c.globalAlpha = alpha; c.fillStyle = color; c.beginPath(); c.arc(px, py, r, 0, 7); c.fill(); }
  });
  return { img, corner, K };
}

const OUTER = geodesic(64, 1), INNER = geodesic(30, 0);
const RINGS = [36, 47, 58, 69, 80, 91];

/** Draws the pink double sphere at the centre of the map. The two clocks (ms) turn the outer and inner wireframes. */
export function coreBrush(c: CanvasRenderingContext2D) {
  const halo = glow([[0, "rgba(255,90,160,.42)"], [0.38, "rgba(200,70,180,.17)"], [0.7, "rgba(200,70,180,0)"]]);
  const hot = glow([[0, "#fff"], [0.18, "#ffd3ea"], [0.34, "rgba(255,95,162,.75)"], [0.7, "rgba(255,95,162,0)"]]);
  return (x: number, y: number, k: number, outer: number, inner: number, alpha = 1) => {
    const stamp = (img: HTMLCanvasElement, size: number) => { c.globalAlpha = alpha; c.drawImage(img, x - size / 2, y - size / 2, size, size); };
    const wire = (shape: typeof OUTER, rot: M3, color: string, a: number) => {
      const pts = shape.points.map((p) => [x + (rot[0] * p[0] + rot[1] * p[1] + rot[2] * p[2]) * k, y + (rot[3] * p[0] + rot[4] * p[1] + rot[5] * p[2]) * k, rot[6] * p[0] + rot[7] * p[1] + rot[8] * p[2]]);
      const reach = shape === OUTER ? 64 : 30;
      c.strokeStyle = color; c.lineWidth = Math.max(0.7, 0.85 * k);
      // two depths are enough to read as a sphere: far lines fainter than near ones
      for (const front of [false, true]) {
        c.globalAlpha = a * (front ? 1 : 0.55) * Math.min(alpha, 1);
        c.beginPath();
        for (const [i, j] of shape.lines) if ((pts[i][2] + pts[j][2] > 0) === front) { c.moveTo(pts[i][0], pts[i][1]); c.lineTo(pts[j][0], pts[j][1]); }
        c.stroke();
      }
      c.fillStyle = "#ffd9ee";
      for (const p of pts) { c.globalAlpha = alpha * mix(0.45, 1, (p[2] / reach + 1) / 2); c.beginPath(); c.arc(p[0], p[1], 1.5 * k, 0, 7); c.fill(); }
    };
    stamp(halo, 340 * k);
    wire(OUTER, mul(mul(rotZ(rad(14)), rotX(rad(-18))), rotY((outer / 34_000) * Math.PI * 2)), "#ffb3da", 0.72);
    wire(INNER, mul(mul(rotZ(rad(-22)), rotX(rad(24))), rotY((-inner / 21_000) * Math.PI * 2)), "#ff8fc4", 0.8);
    stamp(hot, 52 * k);
  };
}

export type Scene = { /** glide to a camera */ look: (r: M3) => void; /** a drag, in pixels */ turn: (dx: number, dy: number) => void; /** the greeting, panel or controls changed size */ refit: () => void; stop: () => void };

/** Starts the scene with its intro. `points` are the note buttons followed by the group buttons, in layout order. */
export function startScene(canvas: HTMLCanvasElement, points: HTMLElement[], m: MapLayout, view: MapView, read: () => SceneState, area: () => Area | null, from: { cam: M3; angle: number; played: boolean }): Scene {
  const c = canvas.getContext("2d")!;
  const galaxy = view === "galaxy";
  const tints = DUST_TINTS.map((t) => glow([[0, `rgba(${t},1)`], [0.7, `rgba(${t},0)`]]));
  const nebula = glow([[0, "rgba(200,60,150,.34)"], [0.24, "rgba(130,60,200,.22)"], [0.48, "rgba(80,50,170,.11)"], [0.7, "rgba(80,50,170,0)"]]);
  const paintCore = coreBrush(c);
  const globeGlow = glow([[0, "rgba(255,70,120,.18)"], [0.26, "rgba(140,90,220,.08)"], [0.58, "rgba(60,60,130,.05)"], [0.7, "rgba(60,60,130,0)"]]);
  const sheet = discSheet(galaxy ? [] : m.discs);
  const at = [...m.nodes.map((n) => (galaxy ? n.g : n.p)), ...m.groups.map((g) => (galaxy ? g.g : g.p))];

  // eased opacity of every line and disc (hover, zoom and selection dim the rest)
  const lines = galaxy ? [...m.tethers, ...m.edges] : m.chords;
  const lit = new Float32Array(lines.length).fill(1), face = new Float32Array(m.discs.length).fill(1);
  let coreA = 1, decoA = 1;

  let cam = from.cam, glide: { a: M3; b: M3; t: number } | null = null;
  let angle = from.angle, prev = 0, born = 0, raf = 0, W = 0, H = 0, D = 1;
  // zoom: current and target of [turn y, turn x, x, y, z, view scale]
  const near = NEAR[view];
  let zoomFrom = [0, 0, 0, 0, 0, 1], zoomTo = zoomFrom, zoomNow = zoomFrom, zoomAt = -1e9, focus: SectorKey | null = null;

  // dragging spins the galaxy all the way round on its own axis and tips it a little from `base`; the planet turns freely, in place
  let base = from.played && !galaxy ? from.cam : HOME, lean = 0;
  if (galaxy) cam = HOME;
  const leaned = () => ortho(mul(rotX(rad(10) * Math.tanh(lean)), base));
  let fitted: M3 | null = null; // the camera the current fit was made for; null = fit again
  let sharp = 1.5, slow = 0; // most canvas pixels per CSS pixel; lowered once if this computer can't keep up
  const resize = () => {
    fitted = null;
    D = Math.min(window.devicePixelRatio || 1, sharp);
    W = canvas.clientWidth; H = canvas.clientHeight;
    canvas.width = Math.round(W * D); canvas.height = Math.round(H * D);
  };
  const ro = new ResizeObserver(resize);
  ro.observe(canvas);
  resize();

  // place and scale that keep the map clear of the greeting, panel and controls
  let fit: Fit = { x: W / 2, y: H * CENTRE_Y, s: FULL, apart: 1, wide: 1, lim: 0 }, spot: Fit | null = null;
  // group labels: their size and place under the point, before scaling
  const labels = m.groups.map((_, i) => points[m.nodes.length + i]?.querySelector<HTMLElement>("em") ?? null);
  let marks: Mark[] = [], text: { w: number; top: number; h: number }[] = [];
  const nudge = m.groups.map(() => 0), aside = m.groups.map(() => 0);
  // names of single notes, shown while their group is zoomed or a linked note is selected
  const names = m.nodes.map((_, i) => points[i]?.querySelector<HTMLElement>("em") ?? null);
  let nameW: number[] = [], walls: Box[] = [], edge = 0, state = "", stale = 0; // panels and sidebar, read again shortly after a zoom or selection
  const slot = m.nodes.map(() => 0), slide = m.nodes.map(() => 0);
  /** On small windows the map shrinks but its notes and names stay readable. */
  const boost = () => Math.max(1, 0.86 / fit.s);
  const measure = () => {
    text = labels.map((el) => ({ w: el?.offsetWidth ?? 0, top: (el?.offsetTop ?? 0) - 41, h: el?.offsetHeight ?? 0 }));
    nameW = names.map((el) => el?.offsetWidth ?? 0);
    const b = boost();
    marks = at.map((p, i) => {
      const l = text[i - m.nodes.length];
      return { at: p, name: !!l, pad: (l ? [l.w / 2 + 6, galaxy ? 14 : -l.top + 2, l.w / 2 + 6, l.top + l.h + 6] : [9, 9, 9, 9]).map((v) => v * b) as Box };
    });
    // the globe itself, drawn as a flat circle that does not turn
    if (!galaxy) for (let a = 0; a < 40; a++) marks.push({ at: [0, 0, 0], name: false, pad: [-Math.cos(a / 20 * Math.PI) * 336, -Math.sin(a / 20 * Math.PI) * 336, Math.cos(a / 20 * Math.PI) * 336, Math.sin(a / 20 * Math.PI) * 336] });
  };
  const refit = () => {
    const a = W ? area() : null;
    if (!a) return;
    fitted = base; stale = 1;
    if (a.stage) {
      if (!galaxy) { fit = framePlanet(a.stage, W, H, 332); measure(); }
      else for (let i = 0; i < 3; i++) { measure(); fit = frameGalaxy(marks, fitted, EYE, a.stage); }
      spot ??= fit;
      return;
    }
    // twice: the names' room depends on the scale they end up at
    const best = (wide: number) => fitMap(marks, fitted!, EYE, a, { x: W / 2, y: H * CENTRE_Y, s: LARGEST, apart: 1, wide, lim: 0 });
    for (let i = 0; i < 2; i++) { measure(); fit = best(fit.wide); }
    // a wide window has room left beside the galaxy: spread it sideways as long as that fills more of the space
    if (galaxy) for (const wide of [1, 1.2, 1.4, 1.6, 1.8]) { const f = best(wide); if (f.s * Math.sqrt(f.wide) > fit.s * Math.sqrt(fit.wide)) fit = f; }
    spot ??= fit;
  };
  document.fonts?.ready.then(refit);

  let at0: Fit = fit, M: M3 = HOME, S = 1, tilt = 0, sinT = 0, cosT = 1;
  /** world point → [screen x, screen y, size factor, depth] */
  const project = (p: V3): [number, number, number, number] => {
    const x = p[0] + zoomNow[2], y = p[1] + zoomNow[3], z = p[2] + zoomNow[4];
    const X = M[0] * x + M[1] * y + M[2] * z, Y = M[3] * x + M[4] * y + M[5] * z, Z = M[6] * x + M[7] * y + M[8] * z;
    const k = (EYE / Math.max(EYE - Z, 200)) * S;
    const far = k * at0.apart;
    return [at0.x + hold((X * cosT - Y * sinT) * far * at0.wide, at0.lim), at0.y + (X * sinT + Y * cosT) * far, k, Z];
  };
  const stroke = (x1: number, y1: number, x2: number, y2: number) => { c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.stroke(); };
  const stamp = (img: HTMLCanvasElement, x: number, y: number, size: number) => c.drawImage(img, x - size / 2, y - size / 2, size, size);

  function drawCore(t: number, calm: boolean) {
    const [x, y, k0] = project([0, 0, 0]);
    const intro = !galaxy || calm ? 1 : t < 100 ? 0.02 : t < 700 ? mix(0.02, 1.12, easeCore((t - 100) / 600)) : mix(1.12, 1, easeCore((t - 700) / 400));
    const k = k0 * intro, clock = calm ? 0 : t;
    paintCore(x, y, k, clock, clock, coreA);
    if (galaxy) {
      c.font = `500 ${14 * k * Math.max(1, 0.86 / at0.s)}px ${getComputedStyle(canvas).fontFamily}`; c.textAlign = "center"; c.fillStyle = "#ffc4e2";
      c.fillText("You", x, y + 102 * k);
    }
  }

  function drawGalaxy(t: number, calm: boolean) {
    // nebula: a glow lying in the galaxy's plane
    const o = project([0, 0, 0]), ex = project([10, 0, 0]), ez = project([0, 0, 10]);
    c.globalAlpha = calm ? 1 : easeOut((t - 400) / 1800);
    c.setTransform(D * (ex[0] - o[0]) / 10, D * (ex[1] - o[1]) / 10, D * (ez[0] - o[0]) / 10, D * (ez[1] - o[1]) / 10, D * o[0], D * o[1]);
    c.drawImage(nebula, -520, -520, 1040, 1040);
    c.setTransform(D, 0, 0, D, 0, 0);
    // the wider field turns with the galaxy, without perspective, so it covers the window from every side
    const reach = Math.hypot(Math.max(at0.x, W - at0.x), Math.max(at0.y, H - at0.y)) * (1 + (S / at0.s - 1) * 0.12);
    for (const d of m.field) {
      const a = calm ? 1 : easeOut((t - d.delay) / 900), p = d.at;
      if (a <= 0) continue;
      const x = at0.x + (M[0] * p[0] + M[1] * p[1] + M[2] * p[2]) * reach, y = at0.y + (M[3] * p[0] + M[4] * p[1] + M[5] * p[2]) * reach;
      if (x < -8 || y < -8 || x > W + 8 || y > H + 8) continue;
      const text = x < edge || walls.some((b) => x > b[0] && x < b[2] && y > b[1] && y < b[3]); // fainter behind words
      c.globalAlpha = a * d.alpha * (text ? 0.4 : 1); stamp(tints[d.tint], x, y, d.size * 0.9);
    }
    for (const d of m.dust) {
      const a = calm ? 1 : easeOut((t - d.delay) / 900);
      if (a <= 0) continue;
      const [x, y, k] = project(d.at);
      c.globalAlpha = a * d.alpha; stamp(tints[d.tint], x, y, d.size * k);
    }
    lines.forEach((l, i) => {
      if (!("delay" in l)) return;
      const p = calm ? 1 : easeLine((t - l.delay) / l.dur);
      if (p <= 0) return;
      const tether = i < m.tethers.length;
      const [ax, ay, ak] = project(l.a), [bx, by, bk] = project(l.b);
      const s0 = l.rev ? 1 - p : 0, s1 = l.rev ? 1 : p;
      const x1 = mix(ax, bx, s0), y1 = mix(ay, by, s0), x2 = mix(ax, bx, s1), y2 = mix(ay, by, s1), k = (ak + bk) / 2;
      c.lineWidth = Math.max(0.6, 0.8 * k);
      if (tether) {
        const g = c.createLinearGradient(ax, ay, bx, by);
        g.addColorStop(0, `rgba(${l.color},1)`); g.addColorStop(1, `rgba(${l.color},0)`);
        c.strokeStyle = g; c.globalAlpha = lit[i];
      } else {
        c.strokeStyle = `rgb(${l.color})`; c.globalAlpha = lit[i] * (l.style === "o" ? 0.62 : l.style === "w" ? 0.45 : 0.52);
        if (l.style === "w") c.setLineDash([4 * k, 4 * k]);
      }
      stroke(x1, y1, x2, y2);
      if (l.style === "w") c.setLineDash([]);
      if (l.pulse && p >= 1 && !calm) {
        const q = (t % l.pulse) / l.pulse, x = mix(ax, bx, q), y = mix(ay, by, q);
        c.globalAlpha = Math.min(1, lit[i]) * 0.55; stamp(tints[4], x, y, 13 * k);
        c.globalAlpha = Math.min(1, lit[i]); c.fillStyle = "#fff"; c.beginPath(); c.arc(x, y, 1.4 * k, 0, 7); c.fill();
      }
    });
  }

  function drawPlanetary(t: number, st: SceneState) {
    // flat overlay: it does not turn with the globe, and stays centred while zooming
    const cx = at0.x, cy = at0.y;
    const ring = (r: number, color: string, w: number, a: number, dash?: number[], cap: CanvasLineCap = "butt") => {
      c.globalAlpha = a; c.strokeStyle = color; c.lineWidth = w * S; c.lineCap = cap; c.setLineDash(dash ? dash.map((v) => v * S) : []);
      c.beginPath(); c.arc(cx, cy, r * S, tilt, tilt + Math.PI * 2); c.stroke();
    };
    c.globalAlpha = coreA; stamp(globeGlow, cx, cy, 760 * S);
    ring(429, "rgba(170,185,255,.16)", 1, coreA);
    ring(332, "rgba(150,160,255,.10)", 9, coreA); ring(332, "rgba(150,160,255,.18)", 4, coreA); ring(332, "rgba(195,205,255,.6)", 1.3, coreA);
    ring(314, "rgba(190,200,255,.14)", 1, coreA);
    ring(231, "rgba(215,220,255,.42)", 1, coreA, [6, 5]);
    RINGS.forEach((r, i) => ring(r, "rgba(255,170,205,.7)", 1.4, coreA * (0.7 - i * 0.1), [0.1, 5], "round"));
    c.setLineDash([]); c.lineCap = "butt";

    for (const big of [false, true]) {
      c.fillStyle = big ? "rgb(195,185,255)" : "rgb(205,200,255)"; c.globalAlpha = (big ? 0.85 : 0.45) * decoA;
      for (const s of m.specks) if (s.big === big) { const [x, y, k] = project(s.at), w = s.size * k; c.fillRect(x - w / 2, y - w / 2, w, w); }
    }
    for (const f of m.fans) {
      const [ax, ay, k] = project(f.a), [bx, by] = project(f.b), g = c.createLinearGradient(ax, ay, bx, by);
      g.addColorStop(0, "rgba(140,175,255,.5)"); g.addColorStop(1, "rgba(140,175,255,0)");
      c.strokeStyle = g; c.globalAlpha = decoA; c.lineWidth = Math.max(0.6, 0.8 * k); stroke(ax, ay, bx, by);
    }
    m.chords.forEach((l, i) => {
      const [ax, ay, ak] = project(l.a), [bx, by, bk] = project(l.b), k = (ak + bk) / 2;
      if (l.red) { c.strokeStyle = "rgb(255,60,90)"; c.globalAlpha = lit[i] * 0.12; c.lineWidth = 4 * k; stroke(ax, ay, bx, by); }
      c.strokeStyle = l.red ? "rgb(255,61,94)" : "rgb(210,202,255)";
      c.globalAlpha = l.red ? Math.min(1, lit[i]) * 0.5 : lit[i] * 0.2; c.lineWidth = Math.max(0.6, 0.85 * k); stroke(ax, ay, bx, by);
    });
    const touched = (d: Disc) => !!d.key && isLit([d.key], [d.group!], st);
    const on = !!(st.selKey || st.group);
    m.discs.forEach((d, i) => {
      const p: V3 = [d.dir[0] * R, d.dir[1] * R, d.dir[2] * R], e = 8;
      const o = project(p), u = project([p[0] + d.u[0] * e, p[1] + d.u[1] * e, p[2] + d.u[2] * e]), v = project([p[0] + d.v[0] * e, p[1] + d.v[1] * e, p[2] + d.v[2] * e]);
      // facing the eye? (outward normal against the line of sight, both in camera space)
      const nx = M[0] * d.dir[0] + M[1] * d.dir[1] + M[2] * d.dir[2], ny = M[3] * d.dir[0] + M[4] * d.dir[1] + M[5] * d.dir[2], nz = M[6] * d.dir[0] + M[7] * d.dir[1] + M[8] * d.dir[2];
      const vx = (o[0] - cx) / o[2], vy = (o[1] - cy) / o[2];
      const front = nz * (EYE - o[3]) - nx * (vx * cosT + vy * sinT) - ny * (-vx * sinT + vy * cosT) > 0;
      const a = (front ? 1 : 0.3) * face[i], r = d.size / 2;
      c.setTransform(D * (u[0] - o[0]) / e, D * (u[1] - o[1]) / e, D * (v[0] - o[0]) / e, D * (v[1] - o[1]) / e, D * o[0], D * o[1]);
      c.globalAlpha = a; const [sx, sy, sw] = sheet.corner[i], dw = sw / sheet.K; c.drawImage(sheet.img, sx, sy, sw, sw, -dw / 2, -dw / 2, dw, dw);
      if (d.ring !== "none") { c.beginPath(); c.arc(0, 0, r, 0, 7); }
      c.setTransform(D, 0, 0, D, 0, 0); // after the path, so the outline keeps an even width on a tilted disc
      if (d.ring === "none") return;
      const hot = on && touched(d) && front;
      c.strokeStyle = hot ? "#fff" : d.hot ? "rgb(255,110,140)" : "rgb(210,210,255)";
      c.globalAlpha = a * (hot ? 0.95 : d.hot ? 0.7 : d.ring === "orbit" ? 0.22 : 0.5); c.lineWidth = Math.max(0.7, 0.9 * S); c.stroke();
    });
  }

  const isLit = (keys: string[], groups: SectorKey[], st: SceneState) => (st.selKey ? keys.includes(st.selKey) || (keys.length === 1 && nearSel(keys[0], st.selKey)) : !!st.group && groups.includes(st.group));
  const pairs = new Set(m.chords.flatMap((l) => [`${l.keys[0]} ${l.keys[1]}`, `${l.keys[1]} ${l.keys[0]}`]));
  const nearSel = (a: string, b: string) => pairs.has(`${a} ${b}`);

  /** Opacity every line and disc is heading for, as in the design's hover / zoom / selection rules. */
  function settle(st: SceneState, dt: number) {
    const step = st.calm ? 1 : 1 - Math.exp(-dt / 160), sel = !!st.selKey, zoomed = !!st.focus;
    const ease = (now: number, to: number) => now + (to - now) * step;
    lines.forEach((l, i) => {
      const on = isLit(l.keys, l.groups, st) && !(sel && i < m.tethers.length && galaxy);
      let to: number;
      if (!galaxy) to = on ? ("red" in l && l.red ? 1 : 3.5) : sel ? ("red" in l && l.red ? 1 : 0.2) : st.group ? 0.06 / 0.2 * 0.3 : 1;
      else if (i < m.tethers.length) to = !sel && on ? 0.75 : zoomed ? 0.06 : st.group ? 0.12 : 0.3;
      else to = sel ? (on ? 1.8 : 0.15) : zoomed ? (on ? 1 : 0.05) : st.group ? (on ? 1 : 0.25) : 1;
      lit[i] = ease(lit[i], to);
    });
    if (!galaxy) m.discs.forEach((d, i) => { face[i] = ease(face[i], !(sel || st.group) || (d.key && isLit([d.key], [d.group!], st)) ? 1 : sel ? 0.15 : 0.12); });
    coreA = ease(coreA, zoomed ? (galaxy ? 0.25 : 0.15) : 1);
    decoA = ease(decoA, st.group || sel ? 0.3 : 1);
  }

  function frame(now: number) {
    raf = requestAnimationFrame(frame);
    const st = read();
    born ||= now;
    const t = from.played ? now - born + 60_000 : now - born, dt = prev ? Math.min(now - prev, 100) : 16;
    prev = now;
    slow = t > 5000 && dt > 22 && dt < 100 ? slow + 1 : Math.max(0, slow - 1);
    if (slow > 90 && D > 1) { sharp = 1; slow = 0; resize(); }
    if (st.spin && !st.drag && !st.calm) angle += (dt / SPIN_MS) * Math.PI * 2;
    from.angle = angle;
    if (glide) {
      glide.t = Math.min(1, glide.t + dt / 900);
      const e = st.calm ? 1 : easeZoom(glide.t);
      cam = e >= 1 ? glide.b : ortho(glide.a.map((v, i) => mix(v, glide!.b[i], e)));
      if (e >= 1) glide = null;
    }
    from.cam = cam;
    if (st.focus !== focus) {
      focus = st.focus;
      const g = m.groups.find((x) => x.key === focus), p = g && (galaxy ? g.g : g.p);
      zoomFrom = zoomNow; zoomAt = now;
      zoomTo = g && p ? [galaxy ? g.turn.ry : 0, galaxy ? g.turn.rx : 0, -p[0], -p[1], -p[2], near * Math.min(1, FULL / fit.s)] : [0, 0, 0, 0, 0, 1];
    }
    const z = st.calm ? 1 : easeZoom((now - zoomAt) / 3400);
    zoomNow = zoomFrom.map((v, i) => mix(v, zoomTo[i], z));
    if (!fitted) refit();
    if (spot) {
      const e = st.calm ? 1 : 1 - Math.exp(-dt / 260);
      // zoomed in, the greeting is hidden and the group sits just above the middle
      spot = { x: mix(spot.x, fit.x, e), y: mix(spot.y, st.focus ? H * 0.46 : fit.y, e), s: mix(spot.s, fit.s, e), apart: mix(spot.apart, fit.apart, e), wide: mix(spot.wide, st.focus ? Math.min(fit.wide, 1.3) : fit.wide, e), lim: mix(spot.lim, st.focus ? fit.lim * 5 : fit.lim, e) };
    }
    at0 = spot ?? fit;
    const far = at0.s;
    const fly = galaxy || st.calm ? 1 : easeFly(t / 3600);
    S = fly < 1 ? mix(0.03, far, fly) : far * zoomNow[5];
    tilt = rad(mix(-28, 0, fly)); sinT = Math.sin(tilt); cosT = Math.cos(tilt);
    M = mul(mul(cam, rotY(angle)), mul(rotY(rad(zoomNow[0])), rotX(rad(zoomNow[1]))));
    settle(st, dt);

    c.setTransform(D, 0, 0, D, 0, 0);
    c.clearRect(0, 0, W, H);
    if (galaxy) drawGalaxy(t, st.calm); else drawPlanetary(t, st);
    drawCore(t, st.calm);
    c.globalAlpha = 1;
    const b = Math.max(1, 0.86 / far);
    at.forEach((p, i) => {
      const [x, y, k0, d] = project(p), k = k0 * b, el = points[i];
      if (!el) return;
      el.style.transform = `translate(${x.toFixed(2)}px,${y.toFixed(2)}px) rotate(${tilt.toFixed(4)}rad) scale(${k.toFixed(4)})`;
      const layer = String(1000 + Math.round(d / 10) * 10);
      if (el.style.zIndex !== layer) el.style.zIndex = layer;
      const g = i - m.nodes.length;
      if (g >= 0) spots[g] = [x, y, k, d]; else stars[i] = [x, y, k, d];
    });
    placeLabels(now, dt, st);
  }
  /**
   * Names never cover each other: the selected note comes first, then groups (the further one slides below the nearer),
   * then the lit notes, each in the first free slot beside its star. A name without a free slot waits until there is one.
   */
  const spots: [number, number, number, number][] = [], stars: [number, number, number, number][] = [];
  const SLOTS = [0, -1, 1, -2, 2];
  function placeLabels(now: number, dt: number, st: SceneState) {
    const mode = `${st.focus} ${st.selKey}`;
    if (mode !== state) { state = mode; stale = now + 250; }
    if (stale && now > stale) { stale = 0; const a = area(); if (a) { walls = st.focus || st.selKey ? a.boxes : a.blocks; edge = a.bound[0]; } }
    // zoomed in, the rest of the map runs on behind the sidebar: hide what would show through it
    points.forEach((el, i) => { const g = i - m.nodes.length, [x, , k] = g >= 0 ? spots[g] : stars[i]; el.classList.toggle("off", (!!st.focus || (galaxy && g < 0)) && x - (g >= 0 ? text[g]?.w / 2 : 0) * k < edge); });
    const taken: Box[] = st.focus || st.selKey ? [...walls] : [], e = st.calm ? 1 : 1 - Math.exp(-dt / 120);
    const hits = (b: Box) => taken.some((t) => b[0] < t[2] && b[2] > t[0] && b[1] < t[3] && b[3] > t[1]);
    const place = (i: number) => {
      const el = names[i], [x, y, k] = stars[i], h = 17;
      if (!el) return;
      const left = x + (m.nodes[i].deg >= 5 ? 14 : 10.5) * k;
      const box = (n: number): Box => [left - 3 * k, y + (n - 0.5) * h * k, left + (nameW[i] + 3) * k, y + (n + 0.5) * h * k];
      // keep the current slot while it is free, so names do not jump about as the map turns
      const free = [slot[i], ...SLOTS].find((n) => !hits(box(n)));
      points[i].classList.toggle("mute", free === undefined);
      if (free === undefined) return;
      slot[i] = free;
      taken.push(box(free));
      const next = slide[i] + (free * h - slide[i]) * e;
      if (Math.abs(next - slide[i]) > 0.02) { slide[i] = next; el.style.transform = `translateY(calc(-50% + ${next.toFixed(2)}px))`; }
    };
    const shown = st.selKey || st.group ? stars.map((_, i) => i).filter((i) => isLit([m.nodes[i].key], st.selKey ? [] : [m.nodes[i].group], st)) : [];
    const picked = st.selKey ? shown.filter((i) => m.nodes[i].key === st.selKey) : [];
    if (galaxy) { const [x, y, k] = project([0, 0, 0]); const f = Math.max(1, 0.86 / at0.s); taken.push([x - 18 * k * f, y + (102 - 14 * f) * k, x + 18 * k * f, y + (102 + 4 * f) * k]); } // "You"
    picked.forEach(place);
    for (const g of spots.map((_, i) => i).sort((a, b) => spots[b][3] - spots[a][3])) {
      const [x0, y, k] = spots[g], l = text[g];
      if (!l) continue;
      const w = (l.w / 2 + 4) * k, h = l.h * k, y0 = y + l.top * k;
      // beside the greeting, a panel or the menu, a name moves towards the middle of the map
      let x = x0;
      if (!st.focus) {
        for (const b of walls) if (x - w < b[2] && x + w > b[0] && y0 < b[3] && y0 + h > b[1]) x = at0.x > (b[0] + b[2]) / 2 ? b[2] + w : b[0] - w;
        x = Math.max(x, edge + w);
        if (Math.abs(x - x0) > 90 * k + w) x = x0;
      }
      let top = y0;
      for (let pass = 0; pass < taken.length; pass++) for (const b of taken) if (x - w < b[2] && x + w > b[0] && top < b[3] && top + h > b[1]) top = b[3] + 1;
      taken.push([x - w, top, x + w, top + h]);
      const next = nudge[g] + ((top - y0) / k - nudge[g]) * e;
      const side = aside[g] + ((x - x0) / k - aside[g]) * e;
      if (Math.abs(next - nudge[g]) > 0.02 || Math.abs(side - aside[g]) > 0.02) { nudge[g] = next; aside[g] = side; if (labels[g]) labels[g].style.transform = `translate(${side.toFixed(2)}px, ${next.toFixed(2)}px)`; }
    }
    shown.filter((i) => !picked.includes(i)).sort((a, b) => stars[b][3] - stars[a][3]).forEach(place);
  }
  raf = requestAnimationFrame(frame);

  return {
    refit,
    look: (r) => { base = r; lean = 0; glide = { a: cam, b: r, t: 0 }; fitted = null; },
    turn: (dx, dy) => {
      glide = null;
      if (!galaxy) { base = cam = ortho(mul(rotX(-dy * 0.006), mul(rotY(dx * 0.006), cam))); return; }
      angle += dx * 0.008;
      lean = Math.max(-2, Math.min(2, lean - dy * 0.008));
      cam = leaned();
    },
    stop: () => { cancelAnimationFrame(raf); ro.disconnect(); },
  };
}
