import type { BrainGraph, SectorKey } from "@/lib/brain/graph";

/**
 * Pure geometry for the map: where every note, link, group, light and dot goes in both views.
 * Everything is seeded, so the same notes always land in the same places.
 */
export type V3 = [number, number, number];
export type MapView = "galaxy" | "planetary";
export type StarKind = "call" | "person" | "client" | "offer" | "task" | "late" | "department";

export type MapNode = { key: string; id: string; label: string; group: SectorKey; kind: StarKind; deg: number; /** shown after the name instead of the number of links */ size?: number; hot: boolean; g: V3; p: V3; delay: number };
export type MapGroup = { key: SectorKey; label: string; color: string; count: number; links: number; g: V3; p: V3; delay: number; /** degrees the camera turns while flying to the group (Galaxy) */ turn: { ry: number; rx: number } };
export type EdgeStyle = "" | "o" | "w";
/** One straight piece of light. `rev`: the intro draws it from b to a, because b is nearer the core. */
export type Line = { a: V3; b: V3; keys: string[]; groups: SectorKey[]; style: EdgeStyle; color: string; delay: number; dur: number; rev: boolean; pulse: number };
export type Chord = { a: V3; b: V3; keys: string[]; groups: SectorKey[]; red: boolean };
/** A disc lying on the globe: `dir` is its outward normal, `u`/`v` its own axes. Dots are [x, y, r, colour, alpha] in disc units. */
export type Dot = [number, number, number, string, number];
export type Disc = { dir: V3; u: V3; v: V3; size: number; dots: Dot[]; key?: string; group?: SectorKey; hot: boolean; ring: "data" | "orbit" | "none" };
export type Dust = { at: V3; delay: number; size: number; tint: number; alpha: number };
export type Speck = { at: V3; size: number; big: boolean };
export type MapLayout = {
  nodes: MapNode[]; groups: MapGroup[]; links: number;
  edges: Line[]; tethers: Line[]; dust: Dust[];
  /** stardust beyond the galaxy; `at` counts in window sizes (1 = from the middle to the farthest corner) */
  field: Dust[];
  chords: Chord[]; discs: Disc[]; fans: { a: V3; b: V3 }[]; specks: Speck[];
};
export const DUST_TINTS = ["176,160,255", "110,215,255", "255,150,205", "255,190,225", "220,215,255"];

/** The part of the graph the layout depends on. Serialised, it doubles as the cache key. */
export type MapInput = { groups: { key: SectorKey; label: string; color: string }[]; nodes: { id: string; label: string; group: SectorKey; kind: StarKind; size?: number }[]; links: { a: number; b: number; style: EdgeStyle }[] };

export function mapInput(g: BrainGraph): MapInput {
  const nodes: MapInput["nodes"] = [];
  const at = new Map<string, number>();
  for (const s of g.sectors)
    for (const n of s.items) {
      at.set(n.id, nodes.length);
      const kind: StarKind = n.kind === "framework" ? "offer" : n.kind === "task" || n.kind === "action" ? (n.overdue ? "late" : "task") : n.kind;
      nodes.push({ id: n.id, label: n.label, group: s.key, kind, ...(n.kind === "department" ? { size: n.weight } : {}) });
    }
  const links = new Map<string, MapInput["links"][number]>();
  for (const e of g.edges) {
    const a = at.get(e.a), b = at.get(e.b);
    if (a === undefined || b === undefined || a === b) continue;
    const k = a < b ? `${a}:${b}` : `${b}:${a}`;
    const style: EdgeStyle = e.kind === "shared-topic" ? "w" : e.kind.includes("framework") || e.kind.includes("offer") ? "o" : "";
    // a direct link wins over "shared topic" when the same pair has both
    if (!links.has(k) || links.get(k)!.style === "w") links.set(k, { a, b, style });
  }
  return { groups: g.sectors.map(({ key, label, color }) => ({ key, label, color })), nodes, links: [...links.values()] };
}

// ---------- small maths ----------
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const hash = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };
const len = (v: V3) => Math.hypot(v[0], v[1], v[2]);
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const unit = (v: V3): V3 => mul(v, 1 / (len(v) || 1));
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

// ---------- galaxy ----------
/** Group points and the turn the camera makes when it flies to each (from the design). */
const ANCHOR: Record<SectorKey, { g: V3; ry: number; rx: number }> = {
  calls: { g: [126, -156, 193], ry: 30, rx: -16 },
  people: { g: [-119, -163, 203], ry: -30, rx: -16 },
  clients: { g: [265, -57, 60], ry: 34, rx: 12 },
  offers: { g: [-45, -102, -226], ry: -28, rx: 14 },
  actions: { g: [27, -265, -228], ry: 26, rx: -12 },
  agents: { g: [-262, -60, -70], ry: -34, rx: 12 },
};

/** Departments surround the Agents star on all sides, so the cluster looks the same from everywhere: the i-th of n, `r` away. */
function around(c: V3, i: number, n: number, r: number): V3 {
  const y = 0.85 - (1.7 * (i + 0.5)) / n, q = Math.sqrt(1 - y * y), a = 0.6 + i * 2.4;
  return [c[0] + Math.cos(a) * q * r, c[1] + y * r, c[2] + Math.sin(a) * q * r];
}
/** The same on the globe: a ring on its surface around `c`. */
function ringOn(c: V3, i: number, n: number, r: number): V3 {
  const a = ((i + 0.25) / n) * Math.PI * 2, side = unit(cross([0, 1, 0], c)), up = cross(c, side);
  return unit([0, 1, 2].map((k) => c[k] + (side[k] * Math.cos(a) + up[k] * Math.sin(a)) * r) as V3);
}

/** Notes start around their group's side of the disc, then links pull and neighbours push until they settle. */
function settle(inp: MapInput): V3[] {
  const total: Partial<Record<SectorKey, number>> = {}, seen: Partial<Record<SectorKey, number>> = {};
  for (const n of inp.nodes) total[n.group] = (total[n.group] ?? 0) + 1;
  const home: V3[] = inp.nodes.map((n) => {
    const r = rng(hash(n.id)), i = (seen[n.group] = (seen[n.group] ?? 0) + 1) - 1, c = total[n.group]!;
    if (n.group === "agents") return around(ANCHOR.agents.g, i, c, 98);
    const az = Math.atan2(ANCHOR[n.group].g[2], ANCHOR[n.group].g[0]) + (c > 1 ? ((i + 0.5) / c - 0.5) * 2 : 0) + (r() - 0.5) * 0.35;
    const rad = 215 + 215 * ((i * 0.618034 + r() * 0.25) % 1);
    return [Math.cos(az) * rad, (r() - 0.5) * 250, Math.sin(az) * rad];
  });
  const pos = home.map((v) => [...v] as V3);
  const anchors = inp.groups.map((g) => ANCHOR[g.key]);
  const steps = pos.length > 220 ? 40 : 140;
  for (let s = 0; s < steps; s++) {
    const f = pos.map((v, i) => mul(sub(home[i], v), 0.012));
    const push = (i: number, d: V3, k: number) => { f[i][0] += d[0] * k; f[i][1] += d[1] * k; f[i][2] += d[2] * k; };
    for (const l of inp.links) {
      const d = sub(pos[l.b], pos[l.a]), L = len(d) || 1, k = ((L - 190) / L) * 0.008;
      push(l.a, d, k); push(l.b, d, -k);
    }
    for (let i = 0; i < pos.length; i++) {
      for (let j = i + 1; j < pos.length; j++) {
        const d = sub(pos[j], pos[i]), L = len(d) || 1;
        if (L < 120) { const k = ((120 - L) / L) * 0.1; push(i, d, -k); push(j, d, k); }
      }
      for (const a of anchors) {
        const d = sub(pos[i], a.g), L = len(d) || 1;
        if (L < 90) push(i, d, ((90 - L) / L) * 0.12);
      }
    }
    pos.forEach((v, i) => {
      if (inp.nodes[i].group === "agents") { v.splice(0, 3, ...home[i]); return; }
      v[0] += f[i][0]; v[1] = Math.max(-190, Math.min(150, v[1] + f[i][1])); v[2] += f[i][2];
      const r = Math.hypot(v[0], v[2]) || 1, k = r < 135 ? 135 / r : r > 455 ? 455 / r : 1;
      v[0] *= k; v[2] *= k;
    });
  }
  return pos;
}

// ---------- planetary ----------
export const R = 330;

/** Where the Agents star sits on the globe. */
const TEAM_SIDE = unit([-170, -190, -210]);

/** Evenly spread points; each group takes the free ones nearest its own side of the globe. */
function globeSpots(inp: MapInput): V3[] {
  const team = inp.nodes.flatMap((n, i) => (n.group === "agents" ? [i] : [])), N = inp.nodes.length - team.length;
  // the departments sit together around the Agents star; the other notes share the rest of the globe
  const T = team.length ? Math.ceil(N * 1.12) + 1 : N;
  const pts: V3[] = Array.from({ length: T }, (_, i) => {
    const y = 1 - (2 * i + 1) / T, r = Math.sqrt(1 - y * y), a = i * Math.PI * (3 - Math.sqrt(5));
    return [Math.cos(a) * r, y, Math.sin(a) * r];
  });
  const centre: Record<SectorKey, V3> = { calls: unit([50, -236, 253]), people: unit([-344, 51, 39]), clients: unit([337, -56, -74]), offers: unit([254, 168, 172]), actions: unit([110, 120, -310]), agents: TEAM_SIDE };
  const near = team.length ? [...pts.keys()].sort((a, b) => dot(pts[b], TEAM_SIDE) - dot(pts[a], TEAM_SIDE)).slice(0, T - N) : [];
  const free = new Set([...pts.keys()].filter((i) => !near.includes(i))), out: V3[] = [];
  team.forEach((i, k) => { out[i] = ringOn(TEAM_SIDE, k, team.length, 0.4); });
  const queues = inp.groups.filter((g) => g.key !== "agents").map((g) => inp.nodes.map((n, i) => ({ n, i })).filter((x) => x.n.group === g.key).map((x) => ({ i: x.i, c: centre[g.key] })));
  // round-robin, so a big group can't take every spot near a small one
  for (let k = 0; k < N; k++)
    for (const q of queues) {
      const it = q[k];
      if (!it) continue;
      let best = -1, bd = -2;
      for (const f of free) { const d = dot(pts[f], it.c); if (d > bd) { bd = d; best = f; } }
      free.delete(best);
      out[it.i] = pts[best];
    }
  return out;
}

function dots(size: number, count: number, red: number, r: () => number, max = 2.6): Dot[] {
  return Array.from({ length: count }, () => {
    const a = r() * Math.PI * 2, q = Math.sqrt(r()) * size * 0.45;
    const c = r() < red ? "#ff5a7e" : r() < 0.55 ? "#bdb2ff" : "#ffffff";
    return [Math.cos(a) * q, Math.sin(a) * q, 0.7 + r() * r() * (max - 0.7), c, 0.45 + r() * 0.4];
  });
}
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
function disc(dir: V3, size: number): Pick<Disc, "dir" | "u" | "v" | "size"> {
  const u = unit(Math.abs(dir[1]) > 0.98 ? [1, 0, 0] : cross([0, 1, 0], dir));
  return { dir, u, v: cross(dir, u), size };
}
const onSphere = (r: () => number): V3 => { const y = r() * 2 - 1, a = r() * Math.PI * 2, q = Math.sqrt(1 - y * y); return [Math.cos(a) * q, y, Math.sin(a) * q]; };

// ---------- everything ----------
export function buildLayout(inp: MapInput): MapLayout {
  const N = inp.nodes.length;
  const degree = new Array<number>(N).fill(0);
  for (const l of inp.links) { degree[l.a]++; degree[l.b]++; }
  const gpos = settle(inp), spots = globeSpots(inp);
  const gmax = Math.max(1, ...gpos.map(len), ...inp.groups.map((g) => len(ANCHOR[g.key].g)));
  const starDelay = (v: V3) => Math.round(700 + (len(v) / gmax) * 2000);

  const nodes: MapNode[] = inp.nodes.map((n, i) => ({
    key: `n${i}`, id: n.id, label: n.label, group: n.group, kind: n.kind, deg: degree[i], size: n.size, hot: n.kind === "client" || n.kind === "late",
    g: gpos[i], p: mul(spots[i], R * 1.01), delay: starDelay(gpos[i]),
  }));

  const groups: MapGroup[] = inp.groups.map((g) => {
    const mine = nodes.filter((n) => n.group === g.key), a = ANCHOR[g.key];
    const mean = mine.reduce<V3>((s, n) => [s[0] + n.p[0], s[1] + n.p[1], s[2] + n.p[2]], [0, 0, 0]);
    return {
      ...g, count: mine.length, links: inp.links.filter((l) => inp.nodes[l.a].group === g.key || inp.nodes[l.b].group === g.key).length,
      g: a.g, p: mul(unit(mean), R * 1.06), delay: starDelay(a.g),
      turn: { ry: a.ry, rx: a.rx },
    };
  }).filter((g) => g.count > 0);

  const seg = (a: V3, b: V3, rest: Pick<Line, "keys" | "groups" | "style" | "color" | "pulse">): Line => {
    const inner = Math.min(len(a), len(b));
    return { a, b, ...rest, rev: len(a) > len(b), delay: 820 + (inner / gmax) * 2000, dur: 450 + (len(sub(b, a)) / gmax) * 700 };
  };
  const COLOR: Record<EdgeStyle, string> = { "": "200,190,255", o: "255,184,107", w: "200,195,230" };
  const edges = inp.links.flatMap((l, i) => {
    const a = nodes[l.a], b = nodes[l.b];
    const mid = mul([a.g[0] + b.g[0], a.g[1] + b.g[1], a.g[2] + b.g[2]], 0.43); // half way, pulled 14% towards the core
    const rest = { keys: [a.key, b.key], groups: [a.group, b.group], style: l.style, color: COLOR[l.style], pulse: l.style === "w" ? 0 : 3200 + (i % 7) * 150 };
    return [seg(a.g, mid, rest), seg(mid, b.g, rest)];
  });
  const rgb = (hex: string) => [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16)).join(",");
  const tethers = groups.flatMap((g) => nodes.filter((n) => n.group === g.key).map((n) => seg(g.g, n.g, { keys: [n.key], groups: [g.key], style: "", color: rgb(g.color), pulse: 0 })));

  const r = rng(20261207);
  const SHARE = [0.27, 0.54, 0.76, 0.89, 1];
  const raw = Array.from({ length: 530 }, () => {
    const q = 12 + 420 * Math.pow(r(), 1.45), a = r() * Math.PI * 2;
    return [Math.cos(a) * q, (r() < 0.5 ? -1 : 1) * Math.pow(r(), 5) * 220 + (r() - 0.5) * 24, Math.sin(a) * q] as V3;
  });
  const dmax = Math.max(...raw.map(len));
  const dust: Dust[] = raw.map((at) => {
    const t = r();
    return { at, delay: 500 + (len(at) / dmax) * 2300, size: 4 + Math.floor(r() * 5), tint: SHARE.findIndex((x) => t <= x), alpha: 0.25 + r() * 0.65 };
  });

  const chords: Chord[] = inp.links.map((l) => {
    const a = nodes[l.a], b = nodes[l.b];
    return { a: a.p, b: b.p, keys: [a.key, b.key], groups: [a.group, b.group], red: a.kind === "client" || b.kind === "client" };
  });
  // the Agents star is tied to its departments on the globe too
  const star = groups.find((g) => g.key === "agents");
  if (star) for (const n of nodes) if (n.group === "agents") chords.push({ a: star.p, b: n.p, keys: [n.key], groups: ["agents"], red: false });
  const discs: Disc[] = nodes.map((n, i) => {
    const size = 2 * R * Math.sin(Math.min(0.11 + 0.013 * n.deg, 0.3));
    return { ...disc(spots[i], size), key: n.key, group: n.group, hot: n.hot, ring: "data", dots: dots(size, Math.min(26 + 14 * n.deg, 160), n.hot ? 0.55 : 0.14, rng(hash(n.id) ^ 7)) };
  });
  for (let i = 0; i < 46; i++) { const s = 34 + r() * 32; discs.push({ ...disc(onSphere(r), s), hot: false, ring: "orbit", dots: dots(s, 16, 0.2, r) }); }
  for (let i = 0; i < 10; i++) { const s = 93 + r() * 42; discs.push({ ...disc(onSphere(r), s), hot: false, ring: "none", dots: dots(s, 70, 0.14, r, 3) }); }
  const fans = Array.from({ length: 10 }, () => {
    const at = onSphere(r), lean = onSphere(r);
    return Array.from({ length: 7 }, () => {
      const j = onSphere(r), dir = unit([0, 1, 2].map((k) => at[k] + lean[k] * 0.5 + j[k] * 0.22) as V3);
      const a = mul(at, R), l = 265 + r() * 175;
      return { a, b: [a[0] + dir[0] * l, a[1] + dir[1] * l, a[2] + dir[2] * l] as V3 };
    });
  }).flat();
  const specks: Speck[] = Array.from({ length: 650 }, () => {
    const big = r() < 0.16;
    return { size: big ? 3 : 1.5 + Math.floor(r() * 3) * 0.5, big, at: mul(onSphere(r), 329 + r() * 6) };
  });

  // most of it near the middle; it thins out towards the corners of the window
  const field: Dust[] = Array.from({ length: 1100 }, () => {
    const d = 0.14 + r() ** 1.45 * 1.16, p = onSphere(r), t = r();
    return { at: [p[0] * d, p[1] * d, p[2] * d] as V3, delay: 900 + d * 1900, size: 4 + Math.floor(r() * 5), tint: SHARE.findIndex((x) => t <= x), alpha: (0.25 + r() * 0.65) * (1 - 0.35 * Math.min(d, 1)) };
  });
  return { nodes, groups, links: inp.links.length, edges, tethers, dust, field, chords, discs, fans, specks };
}

// ---------- glowing core ----------
/** Icosahedron (0 splits) or its once-split geodesic sphere (1 split). */
export function geodesic(radius: number, splits: 0 | 1): { points: V3[]; lines: [number, number][] } {
  const p = (1 + Math.sqrt(5)) / 2;
  let v: V3[] = [];
  for (const a of [-1, 1]) for (const b of [-p, p]) v.push([a, b, 0], [0, a, b], [b, 0, a]);
  v = v.map(unit);
  const near = (d: number) => {
    const out: [number, number][] = [];
    for (let i = 0; i < v.length; i++) for (let j = i + 1; j < v.length; j++) if (len(sub(v[i], v[j])) < d) out.push([i, j]);
    return out;
  };
  let lines = near(1.1);
  if (splits) { v = [...v, ...lines.map(([i, j]) => unit([v[i][0] + v[j][0], v[i][1] + v[j][1], v[i][2] + v[j][2]]))]; lines = near(0.7); }
  return { points: v.map((q) => mul(q, radius)), lines };
}
