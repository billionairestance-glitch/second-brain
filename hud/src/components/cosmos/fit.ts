import type { V3 } from "./layout";

/** Screen rectangle: left, top, right, bottom (px). */
export type Box = [number, number, number, number];
/**
 * Where the map may be drawn: inside `bound`, clear of `blocks` (top bar, greeting, system panel, controls). `loose` = the same
 * blocks for the notes and the globe's rim, which may pass a little behind the solid system panel; group names may not.
 * `boxes` = the panels no name may slide under. `stage` = the open middle of a wide window: menu to system panel, greeting to controls
 * (null when the window is too narrow for one).
 */
export type Area = { bound: Box; blocks: Box[]; loose: Box[]; boxes: Box[]; stage: Box | null };
/** Centre, scale, how far apart everything sits (dots keep their size) and how far the map is spread sideways on top (1 = as designed). Nothing lands further than `lim` px beside the centre (0 = no limit). */
export type Fit = { x: number; y: number; s: number; apart: number; wide: number; lim: number };
/** A point of the map and the room it needs around it (left, top, right, bottom, before scaling). `name`: a group with its name. */
export type Mark = { at: V3; pad: Box; name: boolean };

const DIRS = 90, TURNS = 40;
const dirOf = (x: number, y: number) => (Math.round((Math.atan2(y, x) / (Math.PI * 2)) * DIRS) + DIRS) % DIRS;

/** How far the map reaches in every direction over a full spin, at scale 1. */
function outline(marks: Mark[], cam: number[], eye: number, wide: number) {
  const reach = new Float64Array(DIRS);
  for (let t = 0; t < TURNS; t++) {
    const a = (t / TURNS) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
    for (const { at, pad } of marks) {
      const x = ca * at[0] + sa * at[2], y = at[1], z = -sa * at[0] + ca * at[2];
      const Z = cam[6] * x + cam[7] * y + cam[8] * z, k = eye / Math.max(eye - Z, 200);
      const X = (cam[0] * x + cam[1] * y + cam[2] * z) * k * wide, Y = (cam[3] * x + cam[4] * y + cam[5] * z) * k;
      for (const px of [-pad[0], pad[2]]) for (const py of [-pad[1], pad[3]]) {
        const qx = X + px * k, qy = Y + py * k, d = dirOf(qx, qy);
        reach[d] = Math.max(reach[d], Math.hypot(qx, qy));
      }
    }
  }
  // fill directions no point landed in, with a little slack from the neighbours
  return reach.map((_, i) => { let m = 60; for (let j = -3; j <= 3; j++) m = Math.max(m, reach[(i + j + DIRS) % DIRS] * (1 - 0.03 * Math.abs(j))); return m; });
}

function edge([x1, y1, x2, y2]: Box) {
  const out: [number, number][] = [], nx = Math.max(1, Math.ceil((x2 - x1) / 24)), ny = Math.max(1, Math.ceil((y2 - y1) / 24));
  for (let i = 0; i <= nx; i++) { const x = x1 + ((x2 - x1) * i) / nx; out.push([x, y1], [x, y2]); }
  for (let i = 1; i < ny; i++) { const y = y1 + ((y2 - y1) * i) / ny; out.push([x1, y], [x2, y]); }
  return out;
}

/** The largest scale (up to `want.s`) and nearest centre to `want` at which the spinning map touches none of the blocks. */
export function fitMap(marks: Mark[], cam: number[], eye: number, { bound, blocks, loose }: Area, want: Fit): Fit {
  const parts = [{ name: true, around: blocks }, { name: false, around: loose }].map((p) => ({ reach: outline(marks.filter((m) => m.name === p.name), cam, eye, want.wide), rim: [bound, ...p.around].flatMap(edge) }));
  const [x1, y1, x2, y2] = bound;
  let best: Fit = want, top = -Infinity;
  for (let i = 0; i <= 26; i++) for (let j = 0; j <= 20; j++) {
    const x = i === 26 ? want.x : x1 + ((x2 - x1) * (i + 3)) / 32, y = j === 20 ? want.y : y1 + ((y2 - y1) * (j + 3)) / 26;
    let s = want.s;
    for (const { reach, rim } of parts) for (const [rx, ry] of rim) { s = Math.min(s, Math.hypot(rx - x, ry - y) / reach[dirOf(rx - x, ry - y)]); if (s < 0.2) break; }
    const score = s - Math.hypot(x - want.x, y - want.y) / 9000;
    if (score > top) { top = score; best = { ...want, x, y, s }; }
  }
  return { ...best, s: Math.max(best.s, 0.42) };
}

/** Planet: one place and size for the window, whichever way it is turned. `rim` = the globe's radius at scale 1. */
export function framePlanet([x1, , x2]: Box, W: number, H: number, rim: number): Fit {
  const r = Math.min(H * 0.407, (x2 - x1) / 2 - 10);
  return { x: Math.max(Math.min(W * 0.507, x2 - 8 - r), x1 + 12 + r), y: H * 0.539, s: r / rim, apart: 1, wide: 1, lim: 0 };
}

/** Galaxy: a full spin fills the stage from top to bottom and side to side, and no star reaches the menu or the system panel. */
export function frameGalaxy(marks: Mark[], cam: number[], eye: number, [x1, y1, x2, y2]: Box): Fit {
  let lo = 0, hi = 0;
  let far = 1, pad = 0;
  for (let t = 0; t < TURNS; t++) {
    const a = (t / TURNS) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
    for (const { at, pad: edge } of marks) {
      const x = ca * at[0] + sa * at[2], y = at[1], z = -sa * at[0] + ca * at[2];
      const k = eye / Math.max(eye - (cam[6] * x + cam[7] * y + cam[8] * z), 200), Y = (cam[3] * x + cam[4] * y + cam[5] * z) * k;
      lo = Math.min(lo, Y - edge[1] * k); hi = Math.max(hi, Y + edge[3] * k);
      const X = Math.abs(cam[0] * x + cam[1] * y + cam[2] * z) * k;
      if (X > far) { far = X; pad = edge[2] * k; }
    }
  }
  const half = (x2 - x1) / 2 - 10;
  let s = (y2 - y1) / (hi - lo || 1), wide = (half / s - pad) / far;
  if (wide < 1) { wide = 1; s = half / (far + pad); }
  // spread it further than the few outermost stars allow; `hold` eases those in
  wide *= 1.3;
  const spare = (y2 - y1 - (hi - lo) * s) / 2;
  return { x: (x1 + x2) / 2, y: y1 + spare - lo * s, s, apart: 1.07, wide: Math.min(wide, 2.4), lim: half };
}

/** Eases a sideways distance so that it never passes `lim`; the inner 65% stays as it is. */
export function hold(v: number, lim: number) {
  const free = lim * 0.65, a = Math.abs(v);
  return !lim || a <= free ? v : Math.sign(v) * (free + (lim - free) * Math.tanh((a - free) / (lim - free)));
}
