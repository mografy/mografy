// A Mografy film → editable Motion layers with keyframes. The film is first played frame by frame through a recorder
// (see record.ts and capture.ts), which notes every drawing call per timeline layer; this file follows each drawn
// object through the frames and writes it as a Motion layer with as few keyframes as it can. Layers that cannot be
// followed reliably (pictures, pixel filters, particles) stay film layers.
/* eslint-disable */
import { importSvg } from '../model/svg.ts';
import { cubicBezier, easeFn } from '../model/ease.ts';
import { sampleTimeline, sampleTrack } from '../model/timeline.ts';
import { flattenFrame } from '../model/scene.ts';
import { settle } from '../model/doc.ts';
import { DEFAULT_PROPS, type Ease, type Keyframe, type Layer, type Props, type Wave } from '../model/types.ts';

/** What the recorder saw: for each timeline layer of the film (or `film` when it has none), every frame's drawing calls. */
export interface FilmCapture { out: Record<string, { items: unknown[]; defs: string[]; clipKeys?: unknown; skipped?: unknown }[]>; w: number; h: number; fps: number; /** Layers cut around what cannot be followed (see capture.ts), by layer id. */ split?: Record<string, { below?: string; with: string; above?: string }> }
export interface EditableResult {
  /** The .mografy file (mografy.json with `motion`) with its film layers replaced where they could be followed. */
  file: any;
  layers: number; keys: number;
  /** Film layers that stayed film (pictures, filters, particles). */
  filmLayersKept: string[];
  report: Record<string, unknown>[];
  seconds: number;
}
/**
 * `file` is a packed film (`mografy export --format mografy`): its `motion.layers` are film layers of `motion.films.main`.
 * `switches` turn single steps off (for testing); `log` receives progress and diagnostics.
 */
export function filmToEditable(cap: FilmCapture & Record<string, any>, file: unknown, switches: Record<string, string | undefined> = {}, log: (...a: unknown[]) => void = () => {}): EditableResult {
const process = { env: { ...switches } as Record<string, string | undefined> };
const console = { log, table: log };
const src = JSON.parse(JSON.stringify(file));
const W: number = cap.w, H: number = cap.h, FPS: number = cap.fps, film = src.motion.films[src.motion.layers.find((l: any) => l.kind === 'film' && l.film)?.film.id ?? 'main'] ?? src.motion.films.main;
const ONLY = process.env.ONLY?.split(','), KEEP_FILM = new Set((process.env.FILM ?? '').split(',').filter(Boolean));
const DENSE = !!process.env.DENSE, TOL = +(process.env.TOL ?? 0.3);
const r2 = (v: number) => Math.round(v * 100) / 100, r3 = (v: number) => Math.round(v * 1000) / 1000;

type M = [number, number, number, number, number, number];
const ID: M = [1, 0, 0, 1, 0, 0];
interface Item { k: string; /** `k` as recorded (see tellApart). */ k0?: string; fn: string; clip: string[]; xml: string; ch?: string[]; pv?: string[] }
interface Sample { i: number; xml: string; defs: string[]; pts: number[]; struct: string; cur?: M | null; ch?: string[]; piv?: [number, number] | null }
interface Obj { key: string; kind: 'shape' | 'text' | 'image' | 'mask'; samples: Sample[]; chain: string[] }

// ── matrices ───────────────────────────────────────────────────────────────
const mul = (a: M, b: M): M => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
const inv = (m: M): M => { const d = m[0] * m[3] - m[1] * m[2] || 1e-12; return [m[3] / d, -m[1] / d, -m[2] / d, m[0] / d, (m[2] * m[5] - m[3] * m[4]) / d, (m[1] * m[4] - m[0] * m[5]) / d]; };
const ap = (m: M | null, x: number, y: number): [number, number] => (m ? [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]] : [x, y]);
const apAll = (m: M, p: number[]) => { const o = new Array<number>(p.length); for (let i = 0; i < p.length; i += 2) { o[i] = m[0] * p[i]! + m[2] * p[i + 1]! + m[4]; o[i + 1] = m[1] * p[i]! + m[3] * p[i + 1]! + m[5]; } return o; };
const isId = (m: M) => Math.abs(m[0] - 1) < 1e-6 && Math.abs(m[1]) < 1e-6 && Math.abs(m[2]) < 1e-6 && Math.abs(m[3] - 1) < 1e-6 && Math.abs(m[4]) < 1e-3 && Math.abs(m[5]) < 1e-3;

// ── reading one recorded element ───────────────────────────────────────────
const NUM = /-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/g;
const attr = (xml: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(xml)?.[1];
const matrixOf = (xml: string): M | null => { const m = /transform="matrix\(([^)]+)\)"/.exec(xml); return m ? (m[1]!.trim().split(/[\s,]+/).map(Number) as M) : null; };
function pointsOf(xml: string): { pts: number[]; struct: string } {
  const m = matrixOf(xml);
  if (xml.startsWith('<path')) {
    const d = attr(xml, 'd') ?? '', nums = (d.match(NUM) ?? []).map(Number), pts: number[] = [];
    for (let i = 0; i + 1 < nums.length; i += 2) pts.push(...ap(m, nums[i]!, nums[i + 1]!));
    return { pts, struct: d.replace(/[^a-zA-Z]/g, '') };
  }
  const x = +(attr(xml, 'x') ?? 0), y = +(attr(xml, 'y') ?? 0);
  if (xml.startsWith('<text')) return { pts: [...ap(m, x, y), ...ap(m, x + 100, y), ...ap(m, x, y + 100)], struct: 'T' };
  const w = +(attr(xml, 'width') ?? 0), h = +(attr(xml, 'height') ?? 0);
  return { pts: [...ap(m, x, y), ...ap(m, x + w, y), ...ap(m, x, y + h)], struct: 'I' };
}
const defsFor = (xml: string, defs: string[]) => { const ids = [...xml.matchAll(/url\(#([^)]+)\)/g)].map(m => m[1]); return defs.filter(d => ids.some(id => d.includes(`id="${id}"`))); };
/** One element as a Motion layer, seen from inside its group (`gi` undoes the group's motion). */
const toLayer = (s: Sample, gi: M): Layer | undefined => {
  // A stop that fades to nothing keeps its colour (Motion writes alpha 0 as plain "transparent", which greys the fade).
  const defs = s.defs.join('').replace(/stop-opacity="0"/g, 'stop-opacity="0.004"');
  const body = isId(gi) ? s.xml : `<g transform="matrix(${gi.map(v => +v.toFixed(6)).join(' ')})">${s.xml}</g>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><defs>${defs}</defs>${body}</svg>`;
  try {
    const l = importSvg(svg).layers.find(l => l.kind !== 'group');
    // Motion sets a line by its middle; the import guesses where that is, the film measured it.
    if (l?.kind === 'text' && l.text) { const mid = +(attr(s.xml, 'data-mid') ?? 0.35); l.base.y = r2(l.base.y - (mid - 0.35) * l.text.size); const ls = +(attr(s.xml, 'data-ls') ?? 0), m = matrixOf(s.xml) ?? ID; if (ls) l.text.spacing = r2(ls * Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) * Math.sqrt(Math.abs(gi[0] * gi[3] - gi[1] * gi[2]))); }
    // Inside a stretching group the line is squashed by the group itself, so the layer keeps the width the pen had there.
    const lw = attr(s.xml, 'data-lw'), dm = attr(s.xml, 'data-m');
    if (l && lw && dm && l.base.strokeWidth > 0 && (Math.abs(Math.hypot(gi[0], gi[1]) - Math.hypot(gi[2], gi[3])) > 1e-4 || Math.abs(gi[0] * gi[2] + gi[1] * gi[3]) > 1e-4)) {
      const A = dm.split(' ').map(Number), dA = A[0]! * A[3]! - A[1]! * A[2]!, B = [gi[0] * A[0]! + gi[2] * A[1]!, gi[1] * A[0]! + gi[3] * A[1]!, gi[0] * A[2]! + gi[2] * A[3]!, gi[1] * A[2]! + gi[3] * A[3]!], dB = Math.abs(B[0]! * B[3]! - B[1]! * B[2]!);
      const n = ((attr(s.xml, 'd') ?? '').match(/-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/g) ?? []).map(Number); let sum = 0, len = 0;
      if (dA) for (let i = 2; i + 1 < n.length; i += 2) { const ux = n[i]! - n[i - 2]!, uy = n[i + 1]! - n[i - 1]!; if (!ux && !uy) continue; const lx = (A[3]! * ux - A[2]! * uy) / dA, ly = (-A[1]! * ux + A[0]! * uy) / dA; sum += dB * Math.hypot(lx, ly); len += Math.hypot(gi[0] * ux + gi[2] * uy, gi[1] * ux + gi[3] * uy); }
      l.base.strokeWidth = r2(len ? (+lw * sum) / len : +lw * Math.sqrt(dB));
    }
    return l;
  } catch { return undefined; }
};

// ── fitting how a shape moved ──────────────────────────────────────────────
const resid = (A: number[], B: number[], m: M) => { let r = 0; for (let i = 0; i < A.length; i += 2) { const p = ap(m, A[i]!, A[i + 1]!); r = Math.max(r, Math.hypot(p[0] - B[i]!, p[1] - B[i + 1]!)); } return r; };
function simFit(A: number[], B: number[]): { m: M; res: number } {
  const n = A.length / 2; let ax = 0, ay = 0, bx = 0, by = 0;
  for (let i = 0; i < n; i++) { ax += A[2 * i]!; ay += A[2 * i + 1]!; bx += B[2 * i]!; by += B[2 * i + 1]!; }
  ax /= n; ay /= n; bx /= n; by /= n;
  let sxx = 0, sxy = 0, d = 0;
  for (let i = 0; i < n; i++) { const px = A[2 * i]! - ax, py = A[2 * i + 1]! - ay, qx = B[2 * i]! - bx, qy = B[2 * i + 1]! - by; sxx += px * qx + py * qy; sxy += px * qy - py * qx; d += px * px + py * py; }
  const a = d < 1e-9 ? 1 : sxx / d, b = d < 1e-9 ? 0 : sxy / d;
  const m: M = [a, b, -b, a, bx - (a * ax - b * ay), by - (b * ax + a * ay)];
  return { m, res: resid(A, B, m) };
}
function affFit(A: number[], B: number[]): { m: M; res: number } | null {
  const n = A.length / 2; let Sxx = 0, Sxy = 0, Syy = 0, Sx = 0, Sy = 0; const bx = [0, 0, 0], by = [0, 0, 0];
  for (let i = 0; i < n; i++) { const x = A[2 * i]!, y = A[2 * i + 1]!; Sxx += x * x; Sxy += x * y; Syy += y * y; Sx += x; Sy += y; bx[0]! += x * B[2 * i]!; bx[1]! += y * B[2 * i]!; bx[2]! += B[2 * i]!; by[0]! += x * B[2 * i + 1]!; by[1]! += y * B[2 * i + 1]!; by[2]! += B[2 * i + 1]!; }
  const Mx = [[Sxx, Sxy, Sx], [Sxy, Syy, Sy], [Sx, Sy, n]];
  const det = (q: number[][]) => q[0]![0]! * (q[1]![1]! * q[2]![2]! - q[1]![2]! * q[2]![1]!) - q[0]![1]! * (q[1]![0]! * q[2]![2]! - q[1]![2]! * q[2]![0]!) + q[0]![2]! * (q[1]![0]! * q[2]![1]! - q[1]![1]! * q[2]![0]!);
  const D = det(Mx); if (Math.abs(D) < 1e-6) return null;
  const solve = (b: number[]) => [0, 1, 2].map(c => det(Mx.map((r, i) => r.map((v, j) => (j === c ? b[i]! : v)))) / D);
  const [a, c, e] = solve(bx), [b2, d2, f2] = solve(by), m: M = [a!, b2!, c!, d2!, e!, f2!];
  return { m, res: resid(A, B, m) };
}
const extent = (p: number[]) => { let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (let i = 0; i < p.length; i += 2) { x0 = Math.min(x0, p[i]!); x1 = Math.max(x1, p[i]!); y0 = Math.min(y0, p[i + 1]!); y1 = Math.max(y1, p[i + 1]!); } return Math.hypot(x1 - x0, y1 - y0); };

// ── keyframes: as few as the motion allows ─────────────────────────────────
// A run of frames becomes one keyframe pair when a single easing curve between them reproduces every
// frame in between within the tolerance. `V` rows are already divided by their tolerance (so 1 = the limit).
const bezCache = new Map<string, (p: number) => number>();
const bez = (b: number[]) => { const k = b.join(','); let f = bezCache.get(k); if (!f) { if (bezCache.size > 20000) bezCache.clear(); f = cubicBezier(b as [number, number, number, number]); bezCache.set(k, f); } return f; };
const PRESETS: [Ease, number[]][] = [['in', [0.42, 0, 1, 1]], ['out', [0, 0, 0.58, 1]], ['inOut', [0.33, 0, 0.67, 1]]];
// Motion blends outlines and colours only between their two keys (never past them), so their curves may not overshoot.
let noOvershoot = false;
function fitSeg(t: number[], V: number[][], a: number, b: number): Ease | null {
  if (b === a + 1) return 'linear';
  const Va = V[a]!, Vb = V[b]!, dims = Va.length, D = new Array<number>(dims); let len2 = 0, dmax = 0;
  for (let k = 0; k < dims; k++) { D[k] = Vb[k]! - Va[k]!; len2 += D[k]! * D[k]!; dmax = Math.max(dmax, Math.abs(D[k]!)); }
  const n = b - a - 1, p = new Float64Array(n), u = new Float64Array(n), r = new Float64Array(n), span = t[b]! - t[a]!;
  for (let i = 0; i < n; i++) {
    const Vi = V[a + 1 + i]!; let dot = 0;
    for (let k = 0; k < dims; k++) dot += (Vi[k]! - Va[k]!) * D[k]!;
    const ui = len2 > 1e-12 ? dot / len2 : 0; let rm = 0;
    for (let k = 0; k < dims; k++) rm = Math.max(rm, Math.abs(Vi[k]! - Va[k]! - D[k]! * ui));
    if (rm > 1) return null;
    p[i] = (t[a + 1 + i]! - t[a]!) / span; u[i] = ui; r[i] = rm;
  }
  if (dmax < 1e-9) return 'linear';
  const err = (f: (p: number) => number, stop = Infinity) => { let e = 0; for (let i = 0; i < n; i++) { e = Math.max(e, r[i]! + dmax * Math.abs(u[i]! - f(p[i]!))); if (e > stop) return e; } return e; };
  if (err(q => q, 1) <= 1) return 'linear';
  if (DENSE) return null;
  let best: number[] | null = null, bestE = Infinity, bestName: Ease | null = null;
  for (const [name, c] of PRESETS) { const e = err(bez(c), bestE); if (e < bestE) { bestE = e; best = c; bestName = name; } }
  if (bestE <= 1) return bestName;
  // Motion's springs: one bouncy arrival instead of a key at every swing (only worth it over a few frames)
  if (n >= 4 && process.env.SPRING) for (const name of ['springOut', 'springPop', 'springCamera', 'spring'] as Ease[]) if (err(easeFn(name), 1) <= 1) return name;
  // A cubic in time (what a film's own splines, cubic and quadratic eases are): the handles sit at one and two thirds
  // of the way, and their heights come straight from the frames (least squares). One key per key the film itself has.
  if (n >= 2 && !process.env.NOCUBIC) {
    let a11 = 0, a12 = 0, a22 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < n; i++) { const q = p[i]!, A = 3 * (1 - q) * (1 - q) * q, B = 3 * (1 - q) * q * q, rest = u[i]! - q * q * q; a11 += A * A; a12 += A * B; a22 += B * B; b1 += A * rest; b2 += B * rest; }
    const det = a11 * a22 - a12 * a12;
    if (det > 1e-12) {
      const lim = (v: number) => Math.round((noOvershoot ? Math.min(1, Math.max(0, v)) : Math.min(8, Math.max(-7, v))) * 1e4) / 1e4;
      const c = [0.33333, lim((b1 * a22 - b2 * a12) / det), 0.66667, lim((a11 * b2 - a12 * b1) / det)], e = err(bez(c), bestE);
      if (e < bestE) { bestE = e; best = c; }
      if (bestE <= 1) return best as unknown as Ease;
    }
  }
  const s0 = u[0]! / p[0]!, s1 = (1 - u[n - 1]!) / (1 - p[n - 1]!), cl = (v: number) => (noOvershoot ? Math.min(1, Math.max(0, v)) : Math.min(3, Math.max(-2, v)));
  for (const x1 of [0.1, 0.25, 0.4, 0.6, 0.8]) for (const x2 of [0.2, 0.4, 0.6, 0.75, 0.9]) {
    const c = [x1, r3(cl(s0 * x1)), x2, r3(cl(1 - s1 * (1 - x2)))], e = err(bez(c), bestE);
    if (e < bestE) { bestE = e; best = c; }
  }
  if (bestE > 6 || !best) return null;
  for (const step of [0.08, 0.03, 0.01]) {
    for (let pass = 0; pass < 2 && bestE > 0.5; pass++) for (let k = 0; k < 4; k++) for (const s of [-step, step]) {
      const c: number[] = best!.slice(); c[k] = r3(k % 2 ? cl(c[k]! + s) : Math.min(1, Math.max(0, c[k]! + s)));
      const e = err(bez(c), bestE); if (e < bestE) { bestE = e; best = c; }
    }
  }
  return bestE <= 1 ? (best as unknown as Ease) : null;
}
/** Which frames become keyframes, and the easing out of each. Null when nothing changes. */
function fitTrack(t: number[], V: number[][]): { at: number; ease: Ease }[] | null {
  const n = V.length, V0 = V[0]!;
  let moving = false;
  for (let i = 1; i < n && !moving; i++) for (let k = 0; k < V0.length; k++) if (Math.abs(V[i]![k]! - V0[k]!) > 0.5) { moving = true; break; }
  if (!moving) return null;
  const out: { at: number; ease: Ease }[] = []; let a = 0;
  while (a < n - 1) {
    let good = a + 1, ease: Ease = 'linear', step = 2, bad = -1;
    while (a + step <= n - 1) { const e = fitSeg(t, V, a, a + step); if (e) { good = a + step; ease = e; step *= 2; } else { bad = a + step; break; } }
    if (bad < 0 && good < n - 1) { const e = fitSeg(t, V, a, n - 1); if (e) { good = n - 1; ease = e; } else bad = n - 1; }
    let lo = good, hi = bad < 0 ? good : bad;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1, e = fitSeg(t, V, a, mid); if (e) { lo = mid; ease = e; } else hi = mid; }
    out.push({ at: a, ease }); a = lo;
  }
  out.push({ at: n - 1, ease: 'linear' });
  return out;
}
/**
 * Keys that change nothing go: the ones inside a run where the value stays put, a lead-in and a tail that only repeat
 * the value next to them, and the first of two keys one frame apart after such a run (the key before holds instead).
 * `same(i, j)` says whether two keys hold the same value. `lead: false` keeps the first key (its time matters).
 */
const FRAME = 1 / FPS + 2e-4;
function prune<K extends { t: number; ease: Ease }>(keys: K[], same: (a: K, b: K) => boolean, lead = true): K[] {
  if (process.env.NOPRUNE || keys.length < 2) return keys;
  const k = keys.map(q => ({ ...q }));
  for (let i = 1; i < k.length - 1; i++) {
    if (!same(k[i - 1]!, k[i]!)) continue;
    if (same(k[i - 1]!, k[i + 1]!) && same(k[i]!, k[i + 1]!)) { k[i - 1]!.ease = 'linear'; k.splice(i, 1); i--; }
    else if (k[i + 1]!.t - k[i]!.t <= FRAME) { k[i - 1]!.ease = 'hold'; k.splice(i, 1); i--; }
  }
  const head = k[0]!, tail = k[k.length - 1]!; // compared with the ends as they were, so a slow drift is never dropped key by key
  while (lead && k.length > 1 && same(head, k[1]!)) k.shift();
  while (k.length > 1 && same(tail, k[k.length - 2]!)) k.pop();
  return k;
}
const SAME = 0.34; // of the tolerance
type NumKey = { t: number; v: number; ease: Ease };
const numKeys = (t: number[], v: number[], tol: number): Keyframe[] => {
  const f = fitTrack(t, v.map(x => [x / tol])); if (!f) return [];
  const keys = prune<NumKey>(f.map(k => ({ t: t[k.at]!, v: r3(v[k.at]!), ease: k.ease })), (a, b) => Math.abs(a.v - b.v) <= tol * SAME);
  return keys.length > 1 ? keys : [];
};
/**
 * Opacity over the whole film (0 while the layer is not drawn). A sudden change is a switch: the key before it holds.
 * Whether a big step is a switch or the start of a quick fade is tried both ways; the fewer keys win.
 */
function opacityKeys(t: number[], v: number[], tol: number): Keyframe[] {
  let best: NumKey[] | null = null;
  for (const jump of [0.2, 0.5, 0.9, 2]) {
    const keys: NumKey[] = []; let a = 0;
    for (let i = 1; i <= v.length; i++) if (i === v.length || Math.abs(v[i]! - v[i - 1]!) > jump) {
      const tt = t.slice(a, i), vv = v.slice(a, i), f = i - a > 1 ? fitTrack(tt, vv.map(x => [x / tol])) : null;
      if (f) { f.forEach((k, q) => keys.push({ t: tt[k.at]!, v: r3(vv[k.at]!), ease: q === f.length - 1 ? 'hold' : k.ease })); } else keys.push({ t: tt[0]!, v: r3(vv[0]!), ease: 'hold' });
      a = i;
    }
    const got = prune(keys, (x, y) => Math.abs(x.v - y.v) <= tol * SAME);
    if (!best || got.length < best.length) best = got;
  }
  return best && best.length > 1 ? best : [];
}
/** Text values (paints, outlines): the numbers inside them are followed like any other track. */
function textKeys(t: number[], v: string[], kind: 'paint' | 'd', lead = true): Keyframe[] {
  if (v.every(x => x === v[0])) return [];
  const TOKEN = kind === 'paint' ? /#[0-9a-f]{3,8}\b|-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi : NUM;
  const rows: number[][] = []; let shape = '', ok = true;
  for (const s of v) {
    if (kind === 'paint' && /transparent/.test(s)) { ok = false; break; }
    const row: number[] = [];
    const sh = s.replace(TOKEN, m => {
      if (m[0] === '#') { const h = m.length <= 5 ? [...m.slice(1)].map(c => c + c).join('') : m.slice(1); for (let i = 0; i < 8; i += 2) row.push((i < h.length ? parseInt(h.slice(i, i + 2), 16) : 255) / 1.5); return '#'; }
      row.push(+m / (kind === 'paint' ? 0.004 : TOL)); return 'n';
    });
    if (!rows.length) shape = sh; else if (sh !== shape) { ok = false; break; }
    rows.push(row);
  }
  if (!ok) { // different make-up from frame to frame: switch at each change
    const out: Keyframe[] = [];
    for (let i = 0; i < v.length; i++) if (i === 0 || v[i] !== v[i - 1]) out.push({ t: t[i]!, v: v[i]!, ease: 'hold' });
    return out;
  }
  noOvershoot = true; const f = fitTrack(t, rows); noOvershoot = false;
  if (!f) return [];
  const lim = kind === 'paint' ? 1 : SAME, keys = prune(f.map(k => ({ t: t[k.at]!, v: v[k.at]!, ease: k.ease, at: k.at })), (a, b) => { const A = rows[a.at]!, B = rows[b.at]!; for (let i = 0; i < A.length; i++) if (Math.abs(A[i]! - B[i]!) > lim) return false; return true; }, lead);
  return keys.length > 1 || !lead ? keys.map(k => ({ t: k.t, v: k.v, ease: k.ease })) : [];
}
const r1 = (v: number) => Math.round(v * 10) / 10, r5 = (v: number) => Math.round(v * 1e5) / 1e5;
const scaleD = (d: string, kx: number, ky: number) => { let n = 0; return d.replace(NUM, s => String(r1(+s * (n++ % 2 ? ky : kx)))); };
const isGrad = (p: string) => /gradient|linear|radial/i.test(p);

// ── one timeline layer ─────────────────────────────────────────────────────
let uidN = 0; const uid = (p: string) => `${p}${(++uidN).toString(36)}`;
const report: Record<string, unknown>[] = [];
const outLayers: Layer[] = [], tracks: Record<string, Record<string, Keyframe[]>> = {};
const N = Math.round(film.duration * FPS), timeOf = (i: number) => Math.floor((i / FPS) * 1e4 + 1e-6) / 1e4; // never later than the frame itself

interface Built { layers: Layer[]; tracks: Record<string, Record<string, Keyframe[]>>; keys: number; modes: Record<string, number>; bytes: number; clipGroups: number }

/**
 * Puts the film's own translate / rotate / scale on a group as they are: the pivot is the point the film turns and
 * scales about, so x and y are its position, rotation its turn, and width and height (or scale) its size.
 * `T` are the film's matrices, `G` the same seen from the resting frame (identity there), `pts` what the group holds.
 */
function rideGroup(group: Layer, G: M[], T: M[], pts: number[], t: number[], known?: [number, number]): Record<string, Keyframe[]> {
    const r0 = Math.max(0, G.findIndex(isId));
    const dec = T.map(m => { const a = Math.hypot(m[0], m[1]); return { a, b: (m[0] * m[3] - m[1] * m[2]) / a, rot: (Math.atan2(m[1], m[0]) * 180) / Math.PI }; });
    const d0 = dec[r0]!;
    let bx0 = 1e9, by0 = 1e9, bx1 = -1e9, by1 = -1e9; for (let i = 0; i < pts.length; i += 2) { bx0 = Math.min(bx0, pts[i]!); bx1 = Math.max(bx1, pts[i]!); by0 = Math.min(by0, pts[i + 1]!); by1 = Math.max(by1, pts[i + 1]!); }
    if (bx1 < bx0) { bx0 = 0; by0 = 0; bx1 = W; by1 = H; }
    const mid: [number, number] = [(bx0 + bx1) / 2, (by0 + by1) / 2], size = Math.hypot(bx1 - bx0, by1 - by0) || 1;
    // the pivot: the point that travels most smoothly while the group turns and stretches (a wrong one would jerk with every squash)
    let A11 = 0, A12 = 0, A22 = 0, B1 = 0, B2 = 0;
    for (let i = 1; i + 1 < G.length; i++) { const p = G[i - 1]!, q = G[i]!, n = G[i + 1]!, d = [0, 1, 2, 3, 4, 5].map(j => (process.env.PIV1 ? q[j]! - p[j]! : n[j]! - 2 * q[j]! + p[j]!)); A11 += d[0]! * d[0]! + d[1]! * d[1]!; A12 += d[0]! * d[2]! + d[1]! * d[3]!; A22 += d[2]! * d[2]! + d[3]! * d[3]!; B1 -= d[0]! * d[4]! + d[1]! * d[5]!; B2 -= d[2]! * d[4]! + d[3]! * d[5]!; }
    const lam = 1e-4 * (A11 + A22) + 1e-12; A11 += lam; A22 += lam; B1 += lam * mid[0]; B2 += lam * mid[1];
    const dt = A11 * A22 - A12 * A12; let piv: [number, number] = dt ? [(B1 * A22 - B2 * A12) / dt, (A11 * B2 - A12 * B1) / dt] : mid;
    if (Math.hypot(piv[0] - mid[0], piv[1] - mid[1]) > size * 1.5) piv = mid;
    if (known) piv = known;
    if (process.env.CHECK) console.log('PIVOT', group.id, piv.map(v => v.toFixed(1)).join(','), 'mid', mid.map(v => v.toFixed(1)).join(','));
    // the resting box: around everything in the group, turned the way the film has it there, and holding the pivot
    const th = (-d0.rot * Math.PI) / 180, co = Math.cos(th), si = Math.sin(th); let x0 = 0, y0 = 0, x1 = 0, y1 = 0;
    for (let i = 0; i < pts.length; i += 2) { const dx = pts[i]! - piv[0], dy = pts[i + 1]! - piv[1], u = co * dx - si * dy, v = si * dx + co * dy; x0 = Math.min(x0, u); x1 = Math.max(x1, u); y0 = Math.min(y0, v); y1 = Math.max(y1, v); }
    const w0 = Math.max(1, x1 - x0), h0 = Math.max(1, y1 - y0), fx = -x0 / w0, fy = -y0 / h0;
    const uniform = dec.every(d => Math.abs(d.a / d0.a - d.b / d0.b) <= 0.002 * Math.max(1, d.a / d0.a));
    const xs: number[] = [], ys: number[] = [], rots: number[] = [], ws: number[] = [], hs: number[] = [], scs: number[] = []; let prev = d0.rot, far = 1;
    // turns are kept continuous from the resting frame outwards
    const turn: number[] = new Array(G.length).fill(d0.rot);
    for (let i = r0 + 1; i < G.length; i++) { let rot = dec[i]!.rot; while (rot - prev > 180) rot -= 360; while (rot - prev < -180) rot += 360; prev = rot; turn[i] = rot; }
    prev = d0.rot; for (let i = r0 - 1; i >= 0; i--) { let rot = dec[i]!.rot; while (rot - prev > 180) rot -= 360; while (rot - prev < -180) rot += 360; prev = rot; turn[i] = rot; }
    G.forEach((m, i) => { const c = ap(m, piv[0], piv[1]), d = dec[i]!, ka = d.a / d0.a, kb = d.b / d0.b; xs.push(c[0] - fx * w0); ys.push(c[1] - fy * h0); rots.push(turn[i]!); ws.push(w0 * ka); hs.push(h0 * kb); scs.push(ka); far = Math.max(far, ka, kb); });
    const reach = Math.max(8, Math.hypot(Math.max(fx, 1 - fx) * w0, Math.max(fy, 1 - fy) * h0)), half = TOL / 2;
    Object.assign(group.base, { x: r3(xs[r0]!), y: r3(ys[r0]!), w: r3(w0), h: r3(h0), rotation: r3(d0.rot), pivotX: r5(fx), pivotY: r5(fy) });
    const tr: Record<string, Keyframe[]> = {};
    const add = (k: string, v: number[], tol: number) => { const keys = numKeys(t, v, tol); if (keys.length) tr[k] = keys; };
    add('x', xs, half); add('y', ys, half); add('rotation', rots, (Math.atan(half / (reach * far)) * 180) / Math.PI);
    if (uniform) add('scale', scs, half / reach);
    else {
      // Squash and stretch. A size change both ways at once (the whole thing growing) can go on `scale` once, leaving
      // only the uneven part on the width or the height: whichever way of splitting it takes the fewest keys is kept.
      group.stretch = true;
      const tw = half / Math.max(fx, 1 - fx), th2 = half / Math.max(fy, 1 - fy), ka = ws.map(w => w / w0), kb = hs.map(h => h / h0);
      const make = (sc: number[] | null) => { const o: Record<string, Keyframe[]> = {}, put = (k: string, v: number[], tol: number) => { const keys = numKeys(t, v, tol); if (keys.length) o[k] = keys; };
        if (!sc) { put('w', ws, tw); put('h', hs, th2); return o; }
        put('scale', sc, half / 2 / reach); put('w', ws.map((w, i) => w / sc[i]!), tw / 2 / far); put('h', hs.map((h, i) => h / sc[i]!), th2 / 2 / far); return o; };
      const count = (o: Record<string, Keyframe[]>) => Object.values(o).reduce((n, k) => n + k.length, 0);
      let best = make(null);
      if (!process.env.NOSPLIT) for (const sc of [ka, kb, ka.map((a, i) => Math.sqrt(a * kb[i]!))]) { const alt = make(sc); if (process.env.CHECK) console.log('SPLIT', group.id, 'plain', JSON.stringify(Object.fromEntries(Object.entries(best).map(([k, v]) => [k, v.length]))), 'alt', JSON.stringify(Object.fromEntries(Object.entries(alt).map(([k, v]) => [k, v.length])))); if (count(alt) < count(best) * 0.9) best = alt; }
      Object.assign(tr, best);
    }
    return tr;
}
/** True when a matrix is a turn and a stretch along its own axes (no skew, no flip). */
const isTurnStretch = (m: M) => { const a = Math.hypot(m[0], m[1]), det = m[0] * m[3] - m[1] * m[2]; return a > 1e-6 && det > 1e-9 && Math.abs(m[0] * m[2] + m[1] * m[3]) <= 2e-3 * det; };

/** The transform a layer's shapes ride on, read from the film itself (see `rideOf`), one per frame. */
interface Ride { T: M[]; /** Where the film turns and stretches it about, in the resting frame. */ piv?: [number, number]; /** Shapes the film draws outside that transform (a shadow on the ground): they stay beside the moving group. */ outside?: Set<string> }
/** For each object: the clip chains of whatever the film draws right after it, over all frames. */
let FOLLOW = new Map<string, Set<string>>();
/** How much flatter than a circle a radial fill is drawn (height over width); 1 when it is round, turned or skewed. */
function squashOf(s: Sample, og: M): number {
  const id = /fill="url\(#([^)]+)\)"/.exec(s.xml)?.[1], def = id && s.defs.find(d => d.includes(`id="${id}"`)), m = def && /gradientTransform="matrix\(([^)]+)\)"/.exec(def)?.[1];
  if (!m) return 1;
  const q = mul(og, m.split(/[ ,]+/).map(Number) as unknown as M);
  // (Under about a degree is what a camera move leaves over; nobody sees a soft oval turned that little.)
  return q[0] > 0 && q[3] > 0 && Math.abs(q[1]) < 0.02 * q[0] && Math.abs(q[2]) < 0.02 * q[3] ? q[3] / q[0] : 1;
}
function buildLayer(L: string, name: string, ordered: Obj[], G: M[] | null, stretch = false, ride?: Ride): Built {
  const top = 'g-' + L, outs = ride?.outside ?? new Set<string>(), gid = outs.size ? top + '-ride' : top, made = new Map<string, Layer>(), groupOf = new Map<string, string>(), tr0: Built['tracks'] = {}, modes: Record<string, number> = {};
  const GI = G ? G.map(inv) : null, gi = (i: number) => (GI ? GI[i]! : ID);
  const squashed = new Map<string, number>(); let nKeys = 0; const nameN: Record<string, number> = {}, nameIt = (w: string) => `${w} ${(nameN[w] = (nameN[w] ?? 0) + 1)}`;
  // Shapes the film draws one after another under the very same matrix (a coin's rim, face and shine; an ear and its
  // inside) become a group that carries that matrix once, instead of every shape carrying its own copy.
  interface Sub { layer: Layer; inv: Map<number, M>; members: Obj[]; chain: string[] }
  const subOf = new Map<string, Sub>(), subs: Sub[] = [];
  if (!process.env.NOSUB) {
    const sigOf = (o: Obj) => (o.kind === 'shape' && !outs.has(o.key) && o.samples.length > 1 && o.samples.every(s => s.cur) ? o.chain.join('>') + '|' + o.samples.map(s => s.i + ':' + s.cur!.join(' ')).join(',') : '');
    const makeSub = (run: Obj[]) => {
      const S = run[0]!.samples, Q = S.map(s => mul(gi(s.i), s.cur!));
      if (!Q.every(isTurnStretch) || Q.every(q => q.every((v, j) => Math.abs(v - Q[0]![j]!) < 1e-6))) return;
      const back = inv(Q[0]!), Hs = Q.map((q, k) => (k ? mul(q, back) : ID)), pts: number[] = [];
      for (const o of run) for (const v of apAll(gi(o.samples[0]!.i), o.samples[0]!.pts)) pts.push(v);
      const layer: Layer = { id: uid('g'), name: nameIt('Group'), kind: 'group', base: { ...DEFAULT_PROPS, fill: 'transparent' } };
      let known: [number, number] | undefined;
      if (S.every(s => s.piv) && !process.env.NOPIV) { const pg = S.map(s => ap(gi(s.i), s.piv![0], s.piv![1])); if (pg.every((q, k) => { const at = ap(Hs[k]!, pg[0]![0], pg[0]![1]); return Math.hypot(at[0] - q[0], at[1] - q[1]) <= 0.5; })) known = pg[0]; }
      const tr = rideGroup(layer, Hs, Q, pts, S.map(s => timeOf(s.i)), known);
      for (const k in tr) nKeys += tr[k]!.length;
      if (Object.keys(tr).length) tr0[layer.id] = tr;
      const sub: Sub = { layer, inv: new Map(S.map((s, k) => [s.i, mul(inv(Hs[k]!), gi(s.i))])), members: run, chain: run[0]!.chain };
      subs.push(sub); for (const o of run) subOf.set(o.key, sub);
    };
    let run: Obj[] = [], lastSig = '';
    for (const o of ordered) { if (o.kind === 'mask') continue; const sg = sigOf(o); if (sg && sg === lastSig) run.push(o); else { if (run.length >= 2) makeSub(run); run = sg ? [o] : []; lastSig = sg; } }
    if (run.length >= 2) makeSub(run);
  }
  // A shape drawn and then used as the clip for what comes next (a body and its stripes) is kept once: as the mask.
  // The drawn copy becomes a plain colour block inside that clip group, so the outline is not keyed (or edited) twice.
  const twin = new Set<string>();
  const twinMask = new Map<string, Obj>(), movedTo = new Map<string, string[]>();
  if (!process.env.NOTWIN) for (const m of ordered) {
    if (m.kind !== 'mask') continue;
    const a = ordered.find(a => a.kind === 'shape' && !twin.has(a.key) && !subOf.has(a.key) && !outs.has(a.key) && m.chain.length === a.chain.length + 1 && a.chain.every((c, k) => c === m.chain[k])
      && a.samples.length === m.samples.length && a.samples.every((sa, k) => { const sm = m.samples[k]!; return sa.i === sm.i && sa.pts.length === sm.pts.length && sa.pts.every((v, q) => Math.abs(v - sm.pts[q]!) <= 0.05); }));
    // and nothing is drawn between it and what the clip holds
    const key = m.chain.join('>');
    if (a && [...(FOLLOW.get(a.key) ?? [])].every(f => f === key || f.startsWith(key + '>'))) { twin.add(a.key); twinMask.set(a.key, m); }
  }
  for (const o of ordered) {
    const S = o.samples, n = S.length, t = S.map(s => timeOf(s.i));
    const sub = subOf.get(o.key), og = (i: number) => (outs.has(o.key) ? ID : sub ? sub.inv.get(i)! : gi(i));
    const P = S.map(s => (GI || sub ? apAll(og(s.i), s.pts) : s.pts));
    const cache = new Map<Sample, Layer>();
    // the biggest frame is the model (a shape that grows from nothing keeps its detail)
    let ref = 0, big = -1; P.forEach((p, k) => { const e = extent(p); if (e > big + 1e-6) { big = e; ref = k; } });
    // The shape's own matrix in the film (its translate / rotate / scale), seen from inside the group. When the shape
    // is rigid under it, the layer takes that turn and stretch as they are: no fitting, and no outline per frame.
    const Q = process.env.NOOWN || o.kind !== 'shape' ? null : S.map(s => (s.cur ? mul(og(s.i), s.cur) : null));
    let own: { rot: number; sx: number; sy: number; cx: number; cy: number; px?: number; py?: number }[] | null = null, ownBase: Layer | undefined, ownPiv: [number, number] | null = null;
    if (Q && Q.every(q => q) && S.every(s => s.pts.length === S[ref]!.pts.length && s.pts.length >= 4)) {
      const dq = Q.map(q => { const a = Math.hypot(q![0], q![1]), det = q![0] * q![3] - q![1] * q![2]; return { a, b: det / (a || 1), det, skew: Math.abs(q![0] * q![2] + q![1] * q![3]) }; });
      const qr = Q[ref]!, dr = dq[ref]!, back = inv(qr), L0 = apAll(back, P[ref]!);
      let ok = dq.every(d => d.a > 1e-6 && d.det > 1e-9 && d.skew <= 2e-3 * d.det) && !Q.every(q => q!.every((v, j) => Math.abs(v - qr[j]!) < 1e-6));
      // rigid: where the matrix puts the resting outline is where the film drew it
      for (let k = 0; ok && k < n; k++) { const at = apAll(Q[k]!, L0), p = P[k]!; for (let j = 0; j < p.length; j++) if (Math.abs(at[j]! - p[j]!) > TOL * 0.6) { ok = false; break; } }
      if (ok) {
        // the resting frame: the outline as the film has it at rest, turned upright
        const th = Math.atan2(qr[1], qr[0]), co = Math.cos(th), si = Math.sin(th), up: M = [co, -si, si, co, 0, 0];
        ownBase = toLayer(S[ref]!, mul(up, og(S[ref]!.i)));
        if (ownBase) {
          const cF: [number, number] = [ownBase.base.x + ownBase.base.w / 2, ownBase.base.y + ownBase.base.h / 2], cG = ap(inv(up), cF[0], cF[1]), cL = ap(back, cG[0], cG[1]);
          let prevRot = (th * 180) / Math.PI; own = new Array(n);
          const one = (k: number) => { const q = Q[k]!, d = dq[k]!; let rot = (Math.atan2(q[1], q[0]) * 180) / Math.PI; while (rot - prevRot > 180) rot -= 360; while (rot - prevRot < -180) rot += 360; prevRot = rot; const c = ap(q, cL[0], cL[1]); own![k] = { rot, sx: d.a / dr.a, sy: d.b / dr.b, cx: c[0], cy: c[1] }; };
          for (let k = ref; k < n; k++) one(k);
          prevRot = (th * 180) / Math.PI; for (let k = ref - 1; k >= 0; k--) one(k);
          // the film's pivot for this shape, when it is one point of the shape throughout: the layer turns about it
          if (S.every(s => s.piv) && !process.env.NOPIV && ownBase.base.w > 0.5 && ownBase.base.h > 0.5) {
            const pg = S.map(s => ap(og(s.i), s.piv![0], s.piv![1])), loc = ap(back, pg[ref]![0], pg[ref]![1]);
            if (pg.every((q, k) => { const at = ap(Q[k]!, loc[0], loc[1]); return Math.hypot(at[0] - q[0], at[1] - q[1]) <= 0.3; })) {
              const pF = ap(up, pg[ref]![0], pg[ref]![1]), fx = (pF[0] - ownBase.base.x) / ownBase.base.w, fy = (pF[1] - ownBase.base.y) / ownBase.base.h;
              if (Math.abs(fx) <= 40 && Math.abs(fy) <= 40) { ownPiv = [r5(fx), r5(fy)]; pg.forEach((q, k) => { own![k]!.px = q[0]; own![k]!.py = q[1]; }); }
            }
          }
        }
      }
    }
    const base = own && ownBase ? ownBase : toLayer(S[ref]!, og(S[ref]!.i));
    if (!base) { modes.failed = (modes.failed ?? 0) + 1; continue; }
    if (!own) cache.set(S[ref]!, base);
    const per = (k: number) => { let l = cache.get(S[k]!); if (!l) { l = toLayer(S[k]!, og(S[k]!.i)) ?? base; cache.set(S[k]!, l); } return l; };
    const id = uid('t'), tr: Record<string, Keyframe[]> = {};
    const sameStruct = S.every(s => s.struct === S[ref]!.struct && s.pts.length === S[ref]!.pts.length);
    const R = Math.max(8, big / 2), tolRot = (Math.atan(TOL / R) * 180) / Math.PI, tolScale = TOL / R;
    let mode: 'still' | 'move' | 'reshape' = 'move'; const fit: { rot: number; sx: number; sy: number; cx: number; cy: number; px?: number; py?: number }[] = [];
    const c0: [number, number] = [base.base.x + base.base.w / 2, base.base.y + base.base.h / 2], P0 = P[ref]!;
    if (own) { fit.push(...own); modes.own = (modes.own ?? 0) + 1; }
    else if (!sameStruct || (o.kind === 'shape' && P0.length === 4 && !process.env.NOLINE && (() => { const len = P.map(q => Math.hypot(q[2]! - q[0]!, q[3]! - q[1]!)), mx = Math.max(...len); return Math.min(...len) < mx * 0.7; })())) mode = 'reshape'; // a line that grows or shrinks keeps its two ends

    else {
      let prevRot = 0;
      for (let k = 0; k < n; k++) {
        let f = P0.length >= 4 ? simFit(P0, P[k]!) : { m: [1, 0, 0, 1, (P[k]![0] ?? 0) - (P0[0] ?? 0), (P[k]![1] ?? 0) - (P0[1] ?? 0)] as M, res: 0 };
        let aff = false;
        if (f.res > TOL * 2 && P0.length >= 6) { const a = affFit(P0, P[k]!); if (a && a.res < f.res) { f = a; aff = true; } }
        const m = f.m, sx = Math.hypot(m[0], m[1]), det = m[0] * m[3] - m[1] * m[2], sy = det / (sx || 1);
        const skew = sx && sy ? Math.abs((m[0] * m[2] + m[1] * m[3]) / (sx * sy)) : 0;
        if (f.res > TOL * 2 || (aff && (skew * R > TOL * 2 || sy <= 0))) { mode = 'reshape'; break; }
        let rot = (Math.atan2(m[1], m[0]) * 180) / Math.PI; while (rot - prevRot > 180) rot -= 360; while (rot - prevRot < -180) rot += 360; prevRot = rot;
        const c = ap(m, c0[0], c0[1]);
        fit.push({ rot, sx, sy: aff ? sy : sx, cx: c[0], cy: c[1] });
      }
    }
    const paintIsGrad = isGrad(base.base.fill) || isGrad(base.base.stroke);
    if (mode === 'move' && paintIsGrad && fit.some(f => Math.abs(f.rot) > 0.5 || Math.abs(f.sx - f.sy) > 0.004)) mode = 'reshape';
    const layer: Layer = { ...base, base: { ...base.base }, id, name: o.kind === 'mask' ? 'Mask' : o.kind === 'text' ? (base.text?.content ?? 'Text').slice(0, 24) : nameIt(base.base.fill === 'transparent' && base.base.strokeWidth > 0 ? 'Line' : 'Shape') };
    const set = (k: string, v: number[], tol: number) => { (layer.base as unknown as Record<string, number>)[k] = r3(v[0]!); const keys = numKeys(t, v, tol); if (keys.length) tr[k] = keys; };
    let fade: number[] | null = null;
    const paints = () => {
      // The canvas draws a shadow as see-through as what casts it; a layer's shadow has its own strength.
      const cast = (b: Layer['base']) => { const c = b.fill !== 'transparent' ? b.fill : b.stroke; return /^#[0-9a-f]{8}$/i.test(c) ? parseInt(c.slice(7), 16) / 255 : 1; };
      const sh = S.map((_, k) => { const b = per(k).base, a = cast(b), c = b.shadow; return a >= 0.998 || !/^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(c) ? c : c.slice(0, 7) + Math.max(1, Math.round((c.length === 9 ? parseInt(c.slice(7), 16) : 255) * a)).toString(16).padStart(2, '0'); });
      if (sh.some(v => v !== 'transparent')) {
        const col = sh.find(v => v !== 'transparent')!.slice(0, 7), shs = sh.map(v => (v === 'transparent' ? col + '01' : v.length === 7 ? v + 'ff' : v)), ks = textKeys(t, shs, 'paint');
        layer.base.shadow = shs[0]!; if (ks.length) tr.shadow = ks;
        for (const key of ['shadowX', 'shadowY', 'shadowBlur'] as const) { const firstOn = sh.findIndex(v => v !== 'transparent'), v = S.map((_, k) => (sh[k] === 'transparent' ? per(firstOn).base[key] : per(k).base[key])); layer.base[key] = v[0]!; const kk = numKeys(t, v, 0.3); if (kk.length) tr[key] = kk; }
      }
      // A colour that fades to nothing stays that colour at zero strength, so the fade is two keys and not one per frame.
      const solid = /^#[0-9a-f]{6}([0-9a-f]{2})?$/i, faded = (v: string[]) => {
        if (!v.includes('transparent') || !v.some(x => x !== 'transparent') || !v.every(x => x === 'transparent' || solid.test(x))) return v;
        const out = v.slice(); let last = ''; for (let k = 0; k < out.length; k++) { if (out[k] !== 'transparent') last = out[k]!.slice(0, 7); else if (last) out[k] = last + '00'; }
        last = ''; for (let k = out.length - 1; k >= 0; k--) { if (out[k] !== 'transparent') last = out[k]!.slice(0, 7); else if (last) out[k] = last + '00'; }
        return out;
      };
      let fills = faded(S.map((_, k) => per(k).base.fill)), strokes = faded(S.map((_, k) => per(k).base.stroke));
      // One colour that only gets stronger or weaker is a fade: it goes on the layer's opacity (with when it shows),
      // and the colour itself stays put. Only when the layer has nothing else that the fade would wrongly take along.
      const strength = (v: string[]) => {
        if (!v.every(x => solid.test(x))) return null;
        const rgb = v[0]!.slice(0, 7).toLowerCase(); if (!v.every(x => x.slice(0, 7).toLowerCase() === rgb)) return null;
        const a = v.map(x => (x.length === 9 ? parseInt(x.slice(7), 16) / 255 : 1)), mx = Math.max(...a);
        return mx - Math.min(...a) < 0.012 || mx <= 0 ? null : { rgb, a, mx };
      };
      const none = (v: string[]) => v.every(x => x === 'transparent'), noShadow = sh.every(v => v === 'transparent');
      if (!process.env.NOFADE && o.kind !== 'mask' && noShadow) {
        const sws = S.map((_, k) => per(k).base.strokeWidth);
        const fF = none(strokes) || sws.every(w => w <= 0) ? strength(fills) : null, fS = none(fills) ? strength(strokes) : null, got = fF ?? fS;
        if (got) {
          const col = got.rgb + (got.mx >= 0.998 ? '' : Math.round(got.mx * 255).toString(16).padStart(2, '0'));
          fade = got.a.map(a => a / got.mx);
          if (fF) fills = fills.map(() => col); else strokes = strokes.map(() => col);
        }
      }
      const f = textKeys(t, fills, 'paint'), st = textKeys(t, strokes, 'paint');
      layer.base.fill = fills[0]!; layer.base.stroke = strokes[0]!;
      if (f.length) tr.fill = f; if (st.length) tr.stroke = st;
    };
    if (mode === 'move') {
      const uniform = fit.every(f => Math.abs(f.sx - f.sy) <= 0.004 * Math.max(1, f.sx));
      const sw0 = base.base.strokeWidth, sws = S.map((_, k) => per(k).base.strokeWidth);
      const strokeFollows = sw0 <= 0 || sws.every((w, k) => Math.abs(w / sw0 - fit[k]!.sx) < 0.03 * Math.max(1, fit[k]!.sx));
      const asScale = o.kind === 'text' || (uniform && strokeFollows);
      const xs: number[] = [], ys: number[] = [], ws: number[] = [], hs: number[] = [];
      const pivoted = !!ownPiv && own === null ? false : !!ownPiv && fit.every(f => f.px !== undefined);
      if (pivoted) { layer.base.pivotX = ownPiv![0]; layer.base.pivotY = ownPiv![1]; }
      fit.forEach(f => { const w = asScale ? base.base.w : base.base.w * f.sx, h = asScale ? base.base.h : base.base.h * f.sy; xs.push(pivoted ? f.px! - ownPiv![0] * w : f.cx - w / 2); ys.push(pivoted ? f.py! - ownPiv![1] * h : f.cy - h / 2); ws.push(w); hs.push(h); });
      set('x', xs, TOL); set('y', ys, TOL); set('w', ws, TOL); set('h', hs, TOL); set('rotation', fit.map(f => f.rot), tolRot); set('scale', fit.map(f => (asScale ? f.sx : 1)), tolScale);
      if (!asScale) set('strokeWidth', sws, 0.15);
      paints();
      if (!Object.keys(tr).length) mode = 'still';
    } else {
      // every frame's own outline, in one shared box size so they blend point to point
      let vw = 1, vh = 1; for (let k = 0; k < n; k++) { const l = per(k); vw = Math.max(vw, l.path?.vw ?? l.base.w); vh = Math.max(vh, l.path?.vh ?? l.base.h); }
      const num = (key: 'x' | 'y' | 'w' | 'h' | 'strokeWidth', tol: number) => {
        const v = S.map((_, k) => per(k).base[key]);
        (layer.base as unknown as Record<string, number>)[key] = v[0]!;
        const keys = numKeys(t, v, tol); if (keys.length) tr[key] = keys;
      };
      num('x', TOL); num('y', TOL); num('w', TOL); num('h', TOL); num('strokeWidth', 0.15);
      if (base.path) {
        // the outline blends point to point while its make-up stays the same, and switches where it changes
        const outlineKeys = (ds: string[]) => {
          const keys: Keyframe[] = [], shapeOf = ds.map(d => d.replace(/[^a-zA-Z]/g, '')); let a = 0;
          for (let k = 1; k <= n; k++) if (k === n || shapeOf[k] !== shapeOf[a]) {
            const got = k - a > 1 ? textKeys(t.slice(a, k), ds.slice(a, k), 'd', a === 0) : [];
            if (got.length > 1) { got[got.length - 1]!.ease = 'hold'; keys.push(...got); } else keys.push({ t: t[a]!, v: ds[a]!, ease: 'hold' });
            a = k;
          }
          return keys;
        };
        const ds = S.map((_, k) => { const l = per(k); return l.path ? scaleD(l.path.d, vw / (l.path.vw || 1), vh / (l.path.vh || 1)) : ''; });
        layer.path = { ...base.path, d: ds[0]!, vw: r2(vw), vh: r2(vh) };
        const keys = outlineKeys(ds);
        if (keys.length > 1) tr.d = keys;
        // Or: one box that never moves, with all the change in the outline. Kept when that takes fewer keyframes
        // (a body that swells and wobbles in place would otherwise key its box and its outline separately).
        const boxKeys = (tr.x?.length ?? 0) + (tr.y?.length ?? 0) + (tr.w?.length ?? 0) + (tr.h?.length ?? 0);
        const plain = S.every((_, k) => { const l = per(k); return !!l.path && !isGrad(l.base.fill) && !isGrad(l.base.stroke) && !l.base.rotation && l.base.scale === 1; });
        if (boxKeys && plain && !process.env.NOFIXBOX) {
          let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
          for (let k = 0; k < n; k++) { const b = per(k).base; x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h); }
          x0 = Math.floor(x0); y0 = Math.floor(y0); const uw = Math.max(1, Math.ceil(x1 - x0)), uh = Math.max(1, Math.ceil(y1 - y0));
          const ds2 = S.map((_, k) => { const l = per(k), b = l.base, kx = b.w / (l.path!.vw || 1), ky = b.h / (l.path!.vh || 1); let i = 0; return l.path!.d.replace(NUM, v => String(r1(i++ % 2 ? +v * ky + b.y - y0 : +v * kx + b.x - x0))); });
          const keys2 = outlineKeys(ds2);
          if (process.env.CHECK) for (const [nm, kk, dd] of [['box', keys, ds], ['fixed', keys2, ds2]] as const) { let worst = 0, at = 0; for (let k = 0; k < n; k++) { const got = (String(kk.length > 1 ? sampleTrack(kk as Keyframe[], t[k]!, 'd') : dd[0]).match(NUM) ?? []).map(Number), want = (dd[k]!.match(NUM) ?? []).map(Number); let e = got.length === want.length ? 0 : 999; for (let j = 0; j < want.length && j < got.length; j++) e = Math.max(e, Math.abs(got[j]! - want[j]!)); if (e > worst) { worst = e; at = S[k]!.i; } } if (worst > 1) console.log('CHECK', id, nm, 'worst', worst.toFixed(2), 'at frame', at, 'keys', kk.length); }
          if (keys2.length < keys.length + boxKeys) {
            for (const k of ['x', 'y', 'w', 'h'] as const) delete tr[k];
            Object.assign(layer.base, { x: x0, y: y0, w: uw, h: uh });
            layer.path = { ...base.path, d: ds2[0]!, vw: uw, vh: uh };
            if (keys2.length > 1) tr.d = keys2; else delete tr.d;
            modes.fixedBox = (modes.fixedBox ?? 0) + 1;
          }
        }
      }
      paints();
    }
    // Its own see-through-ness and when it shows, as one track over the whole film: 0 while the film does not draw it.
    {
      const tolO = +(process.env.OPTOL ?? 0.02), full = new Array<number>(N + 1).fill(0), tt = full.map((_, i) => timeOf(i));
      S.forEach((s, k) => { let v = per(k).base.opacity * (fade ? fade[k]! : 1); if (v <= tolO * 1.5) v = 0; else if (v >= 1 - tolO * 1.5) v = 1; if (s.i <= N) full[s.i] = v; });
      const keys = opacityKeys(tt, full, tolO);
      layer.base.opacity = r3(keys.length ? (keys[0]!.v as number) : full[0]!);
      if (keys.length) tr.opacity = keys;
      // a mask only matters while what it clips shows, and that has its own track
      if (o.kind === 'mask' && !process.env.NOMASKOP) { delete tr.opacity; layer.base.opacity = 1; }
    }
    if (twin.has(o.key)) {
      const plainPaint = S.every((_, k) => { const b = per(k).base; return (b.strokeWidth <= 0 || b.stroke === 'transparent') && b.shadow === 'transparent' && !isGrad(b.fill) && b.fill !== 'transparent'; });
      if (plainPaint) {
        let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const pp of P) for (let q = 0; q < pp.length; q += 2) { x0 = Math.min(x0, pp[q]!); x1 = Math.max(x1, pp[q]!); y0 = Math.min(y0, pp[q + 1]!); y1 = Math.max(y1, pp[q + 1]!); }
        for (const k of ['x', 'y', 'w', 'h', 'rotation', 'scale', 'd', 'strokeWidth']) delete tr[k];
        delete layer.path; layer.kind = 'rect'; layer.name = 'Background';
        Object.assign(layer.base, { x: Math.floor(x0) - 2, y: Math.floor(y0) - 2, w: Math.ceil(x1 - x0) + 4, h: Math.ceil(y1 - y0) + 4, rotation: 0, scale: 1, pivotX: 0.5, pivotY: 0.5, strokeWidth: 0 });
        movedTo.set(o.key, twinMask.get(o.key)!.chain); modes.twin = (modes.twin ?? 0) + 1;
      }
    }
    if (o.kind === 'shape' && layer.path && layer.base.fill.startsWith('radial(') && layer.base.strokeWidth <= 0 && !((tr.w || tr.h) && (tr.scale || tr.rotation || layer.base.rotation || layer.base.scale !== 1))) {
      // The oval may change shape as it plays, as long as the drawing around it stretches along.
      const oval = S.map(s => squashOf(s, og(s.i))), fit = (i: number) => { const { w, h } = per(i).base; return (oval[i]! * Math.max(w, .01)) / Math.max(h, .01); }, f0 = fit(0);
      if (oval.some(k => Math.abs(k - 1) > 0.01) && S.every((_, i) => Math.abs(fit(i) - f0) < 0.02 * f0)) squashed.set(id, oval[0]!);
    }
    if (o.kind === 'mask') layer.mask = true;
    modes[mode] = (modes[mode] ?? 0) + 1;
    for (const k in tr) nKeys += tr[k]!.length;
    if (Object.keys(tr).length) tr0[id] = tr;
    made.set(o.key, layer);
  }
  // groups: the timeline layer, and one inside it for everything under the same clip
  const emit: Layer[] = [], clipGroup = (chain: string[]): string => {
    if (!chain.length) return gid;
    const key = chain.join('>'); let g = groupOf.get(key);
    if (!g) { g = uid('c'); groupOf.set(key, g); }
    return g;
  };
  const kids = new Map<string, Layer[]>(), under: Layer[] = [], over: Layer[] = [], firstIn = ordered.findIndex(o => !outs.has(o.key));
  for (const o of ordered) {
    const l = made.get(o.key); if (!l) continue;
    if (outs.has(o.key)) { l.parent = top; (ordered.indexOf(o) < firstIn ? under : over).push(l); continue; }
    const sub = subOf.get(o.key), parent = sub ? sub.layer.id : clipGroup(movedTo.get(o.key) ?? o.chain);
    l.parent = parent;
    if (sub && !sub.layer.parent) sub.layer.parent = clipGroup(o.chain);
    if (!kids.has(parent)) kids.set(parent, []);
    if (o.kind === 'mask') kids.get(parent)!.unshift(l); else kids.get(parent)!.push(l);
  }
  const subById = new Map(subs.map(x => [x.layer.id, x]));
  const parentOf = new Map<string, string>();
  for (const [key, g] of [...groupOf]) { const chain = key.split('>'); parentOf.set(g, clipGroup(chain.slice(0, -1))); }
  const firstSeen = new Map<string, number>(); ordered.forEach((o, n) => { const l = made.get(o.key); for (let g = l?.parent && subById.has(l.parent) ? subById.get(l.parent)!.layer.parent : l?.parent; g && g !== gid; g = parentOf.get(g)) if (!firstSeen.has(g)) firstSeen.set(g, n); });
  const walk = (g: string) => {
    const direct: { at: number; put: () => void }[] = [];
    for (const l of kids.get(g) ?? []) direct.push({ at: l.mask ? -1 : ordered.findIndex(o => made.get(o.key) === l), put: () => emit.push(l) });
    for (const x of subs) if (x.layer.parent === g && (kids.get(x.layer.id)?.length ?? 0) > 0) direct.push({ at: ordered.findIndex(o => made.get(o.key) === kids.get(x.layer.id)![0]), put: () => { for (const l of kids.get(x.layer.id)!) emit.push(l); emit.push(x.layer); } });
    for (const [child, par] of parentOf) if (par === g) direct.push({ at: firstSeen.get(child) ?? 0, put: () => { walk(child); emit.push({ id: child, name: 'Clip group', kind: 'group', base: { ...DEFAULT_PROPS, fill: 'transparent' }, parent: g }); } });
    direct.sort((a, b) => a.at - b.at).forEach(d => d.put());
  };
  walk(gid);
  const group: Layer = { id: gid, name, kind: 'group', base: { ...DEFAULT_PROPS, x: 0, y: 0, w: W, h: H, fill: 'transparent' } };
  if (G && ride) {
    // every point in the group, as it lies in the resting frame
    const pts: number[] = []; for (const o of ordered) { const s0 = o.samples[0]; if (s0 && !outs.has(o.key)) for (const v of apAll(GI![s0.i]!, s0.pts)) pts.push(v); }
    const tr = rideGroup(group, G, ride.T, pts, G.map((_, i) => timeOf(i)), ride.piv);
    for (const k in tr) nKeys += tr[k]!.length;
    if (Object.keys(tr).length) tr0[gid] = tr;
  } else if (G) { // the motion everything in the layer shares sits on the group
    const t = G.map((_, i) => timeOf(i)), R = Math.hypot(W, H) / 2, xs: number[] = [], ys: number[] = [], rots: number[] = [], scs: number[] = []; let prev = 0;
    for (const m of G) { const c = ap(m, W / 2, H / 2); xs.push(c[0] - W / 2); ys.push(c[1] - H / 2); let rot = (Math.atan2(m[1], m[0]) * 180) / Math.PI; while (rot - prev > 180) rot -= 360; while (rot - prev < -180) rot += 360; prev = rot; rots.push(rot); scs.push(Math.hypot(m[0], m[1])); }
    const tr: Record<string, Keyframe[]> = {};
    const add = (k: string, v: number[], tol: number) => { const keys = numKeys(t, v, tol); if (keys.length) tr[k] = keys; };
    if (stretch) {
      // Squash and stretch: the group's box takes the uneven part (Motion stretches what is inside a `stretch` group).
      const ws = G.map((m, i) => W * scs[i]!), hs = G.map((m, i) => (H * (m[0] * m[3] - m[1] * m[2])) / scs[i]!);
      group.stretch = true;
      add('x', xs, TOL / 2); add('y', ys, TOL / 2); add('w', ws, TOL / 2); add('h', hs, TOL / 2); add('rotation', rots, (Math.atan(TOL / R) * 180) / Math.PI);
    } else { add('x', xs, TOL); add('y', ys, TOL); add('rotation', rots, (Math.atan(TOL / R) * 180) / Math.PI); add('scale', scs, TOL / R); }
    for (const k in tr) nKeys += tr[k]!.length;
    if (Object.keys(tr).length) tr0[gid] = tr;
  }
  emit.push(group);
  if (outs.size) { // the moving part, with what stays put under and over it
    group.parent = top; group.name = name + ' (body)';
    emit.unshift(...under); emit.push(...over, { id: top, name, kind: 'group', base: { ...DEFAULT_PROPS, x: 0, y: 0, w: W, h: H, fill: 'transparent' } });
  }
  // When everything in a group switches on and off together, the group does the switching, once.
  if (!process.env.NOHOIST) {
    const inside = new Map<string, Layer[]>(); for (const l of emit) if (l.parent) { if (!inside.has(l.parent)) inside.set(l.parent, []); inside.get(l.parent)!.push(l); }
    const isSwitch = (k: Keyframe[]) => k.every((q, i) => (q.v === 0 || q.v === 1) && (i === k.length - 1 || q.ease === 'hold' || k[i + 1]!.v === q.v || k[i + 1]!.t - q.t <= FRAME));
    for (const g of emit) {
      const ks = inside.get(g.id)?.filter(l => !l.mask); if (g.kind !== 'group' || !ks || ks.length < 2 || tr0[g.id]?.opacity || g.base.opacity !== 1) continue;
      const sig = (l: Layer) => { const k = tr0[l.id]?.opacity; return k && isSwitch(k) ? JSON.stringify(k) : ''; }, s0 = sig(ks[0]!);
      if (!s0 || !ks.every(l => sig(l) === s0)) continue;
      (tr0[g.id] ??= {}).opacity = tr0[ks[0]!.id]!.opacity!; g.base.opacity = ks[0]!.base.opacity;
      for (const l of ks) { delete tr0[l.id]!.opacity; if (!Object.keys(tr0[l.id]!).length) delete tr0[l.id]; l.base.opacity = 1; }
      modes.hoisted = (modes.hoisted ?? 0) + 1;
    }
    // Neighbours that switch on and off together (three or more in a row) get a group of their own that does it for them.
    if (!process.env.NORUNS) {
      const sigOf = (l: Layer) => { const k = tr0[l.id]?.opacity; return !l.mask && k && isSwitch(k) ? JSON.stringify(k) : ''; };
      for (let a = 0; a < emit.length; a++) {
        const first = emit[a]!, sg = sigOf(first); if (!sg) continue;
        // the run: siblings in a row (each one's own layers sit right before it in the list)
        const run: Layer[] = [first]; let b = a + 1;
        while (b < emit.length) { let e = b; while (e < emit.length && emit[e]!.parent !== first.parent && emit[e]!.id !== first.parent) e++; if (e >= emit.length || emit[e]!.id === first.parent || sigOf(emit[e]!) !== sg) break; run.push(emit[e]!); b = e + 1; }
        if (run.length < 3) continue;
        const g: Layer = { id: uid('g'), name: nameIt('Group'), kind: 'group', base: { ...DEFAULT_PROPS, x: 0, y: 0, w: W, h: H, fill: 'transparent', opacity: first.base.opacity }, ...(first.parent ? { parent: first.parent } : {}) };
        tr0[g.id] = { opacity: tr0[first.id]!.opacity! };
        for (const l of run) { delete tr0[l.id]!.opacity; if (!Object.keys(tr0[l.id]!).length) delete tr0[l.id]; l.base.opacity = 1; l.parent = g.id; }
        emit.splice(emit.indexOf(run[run.length - 1]!) + 1, 0, g); modes.runs = (modes.runs ?? 0) + 1;
        a = emit.indexOf(g);
      }
    }
    nKeys = 0; for (const id in tr0) for (const k in tr0[id]) nKeys += tr0[id]![k]!.length;
  }
  // An oval glow: a radial fill is a circle, so the layer keeps the circle and a stretching group around it squashes it.
  for (const [id, k] of squashed) {
    const at = emit.findIndex(l => l.id === id), l = emit[at]; if (!l) continue;
    // A group moves what is inside from how both rest, so the layer keeps its own turn and scale. The group turns and
    // scales about the layer's own pivot; a box that changes size is held at its corner instead.
    const { x, y, w, h } = l.base, tall = Math.max(1, h / k), own = tr0[id] ?? {}, moved: Record<string, Keyframe[]> = {}, resizes = !!(own.w || own.h);
    const px = resizes ? 0 : l.base.pivotX, py = resizes ? 0 : l.base.pivotY, up = py * (h - tall);
    for (const key of ['x', 'y', 'w', 'h', 'scale', 'rotation']) if (own[key]) { moved[key] = key === 'y' && up ? own[key]!.map(q => ({ ...q, v: r3(Number(q.v) + up) })) : own[key]!; delete own[key]; }
    if (!moved.h) { moved.h = [{ t: 0, v: r3(h) } as Keyframe]; nKeys++; }
    const g: Layer = { id: uid('g'), name: nameIt('Group'), kind: 'group', stretch: true, base: { ...DEFAULT_PROPS, x, y: r3(y + up), w, h: r3(tall), scale: l.base.scale, rotation: l.base.rotation, pivotX: px, pivotY: py, fill: 'transparent' }, ...(l.parent ? { parent: l.parent } : {}) };
    l.base.y = r3(y + up); l.base.h = r3(tall); l.parent = g.id; tr0[g.id] = moved; if (!Object.keys(own).length) delete tr0[id];
    emit.splice(at + 1, 0, g); modes.squashed = (modes.squashed ?? 0) + 1;
  }
  return { layers: emit, tracks: tr0, keys: nKeys, modes, bytes: JSON.stringify(tr0).length + JSON.stringify(emit).length, clipGroups: groupOf.size };
}

/** The motion the whole layer shares (a shake, a jump, a camera move): one fit over every point in it. */
/** The nearest "turn, then stretch along the group's own axes" to a matrix (no skew), keeping where `c` lands. */
function asStretch(m: M, cx: number, cy: number): M | null {
  const a = Math.hypot(m[0], m[1]), det = m[0] * m[3] - m[1] * m[2];
  if (a < 1e-6 || det <= 0 || det / a / a < 0.02 || det / a / a > 50) return null;
  const b = det / a, c = m[0] / a, sn = m[1] / a, to = ap(m, cx, cy);
  return [a * c, a * sn, -b * sn, b * c, to[0] - (a * c * cx - b * sn * cy), to[1] - (a * sn * cx + b * c * cy)];
}
/**
 * The transform the layer's shapes ride on, read from the film's own canvas calls. Every draw call carries the
 * matrices of the save() scopes it sits in; the deepest one that at least half the shapes of a frame share is the
 * character's own translate / rotate / scale. Null when it is not a plain "turn and stretch along its own axes".
 */
function rideOf(frames: { items: Item[] }[]): { ride: Ride; G: M[]; keys: (string | null)[] } | null {
  const keys: (string | null)[] = [], pivs: ([number, number] | null)[] = [];
  const T: (M | null)[] = frames.map(fr => {
    if (!fr.items.length || fr.items.some(it => !it.ch)) { keys.push(null); pivs.push(null); return null; }
    const seen = new Map<string, { n: number; depth: number }>();
    for (const it of fr.items) it.ch!.forEach((v, d) => { const e = seen.get(v); if (e) { e.n++; e.depth = Math.max(e.depth, d); } else seen.set(v, { n: 1, depth: d }); });
    let best: string | null = null, bd = -1, bn = 0;
    for (const [v, e] of seen) if (e.n * 2 >= fr.items.length && (e.depth > bd || (e.depth === bd && e.n > bn))) { best = v; bd = e.depth; bn = e.n; }
    keys.push(best); let pv = ''; if (best) for (const it of fr.items) { const at = it.ch!.indexOf(best); if (at >= 0) { pv = it.pv?.[at] ?? ''; break; } }
    pivs.push(pv ? (pv.split(' ').map(Number) as [number, number]) : null);
    return best ? (best.split(' ').map(Number) as unknown as M) : null;
  });
  const first = T.findIndex(m => m);
  if (first < 0) return null;
  // frames where the layer draws nothing keep the last transform
  const full: M[] = []; let last = T[first]!; for (let i = 0; i < T.length; i++) { last = T[i] ?? last; full.push(i < first ? T[first]! : last); }
  for (const m of full) { const a = Math.hypot(m[0], m[1]), det = m[0] * m[3] - m[1] * m[2]; if (a < 1e-6 || det <= 1e-9 || Math.abs(m[0] * m[2] + m[1] * m[3]) > 2e-3 * det) return null; }
  const back = inv(full[first]!), G = full.map(m => { const g = mul(m, back); return isId(g) ? ID : g; });
  if (G.every(isId)) return null;
  G[first] = ID;
  // the film's own pivot, when it is the same point of the group in every frame
  let piv = pivs[first] ?? undefined;
  if (piv) for (let i = 0; i < G.length; i++) { const p = pivs[i]; if (!p) continue; const at = ap(G[i]!, piv[0], piv[1]); if (Math.hypot(at[0] - p[0], at[1] - p[1]) > 0.5) { piv = undefined; break; } }
  return { ride: { T: full, ...(piv && !process.env.NOPIV ? { piv } : {}) }, G, keys };
}
function sharedMotion(objs: Obj[], frames: number, stretch = false): M[] | null {
  const at: Map<number, number[]>[] = [];
  for (const o of objs) if (o.kind !== 'mask') { const m = new Map<number, number[]>(); for (const s of o.samples) if (s.pts.length >= 4) m.set(s.i, s.pts); at.push(m); }
  const pair = (i: number, j: number) => { const A: number[] = [], B: number[] = []; for (const m of at) { const p = m.get(i), q = m.get(j); if (p && q && p.length === q.length) { for (const v of p) A.push(v); for (const v of q) B.push(v); } } if (A.length < 8) return null; if (!stretch) return ((process.env.AFFINE ? affFit(A, B) : null) ?? simFit(A, B)).m;
    const f = affFit(A, B); if (!f) return simFit(A, B).m; let cx = 0, cy = 0; for (let k = 0; k < A.length; k += 2) { cx += A[k]!; cy += A[k + 1]!; } const st = asStretch(f.m, cx / (A.length / 2), cy / (A.length / 2)); if (!st) bad = true; return st ?? simFit(A, B).m; };
  let bad = false;
  let first = 0; while (first < frames && !at.some(m => m.has(first))) first++;
  const G: M[] = []; let any = false;
  for (let i = 0; i < frames; i++) {
    if (i <= first) { G.push(ID); continue; }
    const direct = pair(first, i), step = direct ? null : pair(i - 1, i);
    let g = direct ?? (step ? mul(step, G[i - 1]!) : G[i - 1]!);
    if (stretch && !direct && step) { const st = asStretch(g, W / 2, H / 2); if (st) g = st; else bad = true; }
    if (!isId(g)) any = true;
    G.push(g);
  }
  if (stretch && (bad || !G.some(m => Math.abs(Math.hypot(m[0], m[1]) - Math.hypot(m[2], m[3])) > 0.004))) return null; // nothing uneven: the plain group does it
  return any ? G : null;
}

/**
 * A drawing is known by the place in the code that makes it and its turn there (`site#0`, `site#1` …). Where a loop
 * draws one thing now and two a moment later (the ring that leaves one card while the next card gets its own), the turn
 * says nothing: from frame to frame each drawing then stays with the nearest one before it, in drawing order.
 */
function tellApart(frames: { items: Item[] }[]) {
  const bySite = new Map<string, Item[][]>();
  frames.forEach((fr, i) => { for (const it of fr.items) { it.k0 ??= it.k; const site = it.k0.replace(/#\d+$/, ''); let list = bySite.get(site); if (!list) bySite.set(site, list = frames.map(() => [])); list[i]!.push(it); } });
  interface Seen { k: string; text: string; x: number; y: number; w: number; h: number }
  const look = (it: Item): Omit<Seen, 'k'> => { const p = pointsOf(it.xml).pts, xs = p.filter((_, i) => !(i % 2)), ys = p.filter((_, i) => i % 2), x0 = xs.reduce((a, v) => Math.min(a, v), Infinity), y0 = ys.reduce((a, v) => Math.min(a, v), Infinity), w = xs.reduce((a, v) => Math.max(a, v), -Infinity) - x0, h = ys.reduce((a, v) => Math.max(a, v), -Infinity) - y0; return { ...(p.length ? { x: x0 + w / 2, y: y0 + h / 2, w, h } : { x: 0, y: 0, w: 0, h: 0 }), text: it.xml.startsWith('<text') ? it.xml.replace(/^[^>]*>/, '') : '' }; };
  const far = (a: Omit<Seen, 'k'>, b: Omit<Seen, 'k'>) => (a.text === b.text ? 0 : 1e5) + Math.hypot(a.x - b.x, a.y - b.y) + Math.abs(a.w - b.w) + Math.abs(a.h - b.h);
  for (const [site, list] of bySite) {
    if (new Set(list.map(x => x.length).filter(Boolean)).size < 2 || list.some(x => x.length > 60)) { for (const items of list) for (const it of items) it.k = it.k0!; continue; }
    let live: Seen[] = [], made = 0; const gone: Seen[] = [];
    for (const items of list) {
      if (!items.length) continue;
      const now = items.map(look), n = live.length, m = now.length, keys = new Array<string | undefined>(m);
      if (n === m) now.forEach((_, j) => { keys[j] = live[j]!.k; });
      else if (n) {
        // The cheapest pairing that keeps the order; the shorter side is paired whole.
        const cost = Array.from({ length: n + 1 }, () => new Float64Array(m + 1)), skipOld = n > m;
        for (let a = 0; a <= n; a++) for (let b = 0; b <= m; b++) {
          if (!a && !b) continue;
          let c = Infinity;
          if (a && b) c = cost[a - 1]![b - 1]! + far(live[a - 1]!, now[b - 1]!);
          if (skipOld ? a : b) c = Math.min(c, skipOld ? cost[a - 1]![b]! : cost[a]![b - 1]!);
          cost[a]![b] = c;
        }
        for (let a = n, b = m; a && b;) {
          if (cost[a]![b] === (skipOld ? cost[a - 1]![b] : cost[a]![b - 1])) { if (skipOld) a--; else b--; }
          else { a--; b--; keys[b] = live[a]!.k; }
        }
      }
      for (const old of live) if (!keys.includes(old.k)) gone.push(old);
      // One that was here before, in the same place, comes back as itself; any other is new.
      now.forEach((s, j) => { if (keys[j]) return; const at = gone.findIndex(g => far(g, s) < 2 && !keys.includes(g.k)); keys[j] = at >= 0 ? gone.splice(at, 1)[0]!.k : `${site}#${made++}`; });
      live = now.map((s, j) => ({ ...s, k: keys[j]! }));
      items.forEach((it, j) => { it.k = keys[j]!; });
    }
  }
}
function convertLayer(L: string, name: string): boolean {
  const frames: { items: Item[]; defs: string[]; clipKeys: Record<string, string>; skipped: Record<string, number> }[] = cap.out[L] as never;
  tellApart(frames);
  const objs = new Map<string, Obj>(); let order: string[] = [], pictures = 0; const skipped: Record<string, number> = {};
  const follow = new Map<string, Set<string>>(); FOLLOW = follow; let nHidden = 0;
  frames.forEach((fr, i) => {
    for (const k in fr.skipped) skipped[k] = (skipped[k] ?? 0) + fr.skipped[k]!;
    let prev: string | null = null;
    const see = (key: string, kind: Obj['kind'], xml: string, chain: string[], cur: M | null = null, ch?: string[], piv: [number, number] | null = null) => {
      let o = objs.get(key);
      if (!o) { o = { key, kind, samples: [], chain }; objs.set(key, o); const at = prev ? order.indexOf(prev) : -1; order.splice(at + 1, 0, key); }
      if (kind !== 'mask') prev = key;
      if (o.samples.length && o.samples[o.samples.length - 1]!.i === i) return;
      o.samples.push({ i, xml, defs: defsFor(xml, fr.defs), ...pointsOf(xml), cur, ch, piv });
    };
    let before: string | null = null;
    // What the film paints over completely, with the very same outline, in the same frame (a grey cat under the
    // ginger one once the colour has filled it) is not there for that frame: nothing of it shows.
    const hidden = new Set<Item>(); let partly = false;
    if (!process.env.NOHIDE) {
      const geo = (x: string) => ['d', 'transform', 'stroke-width', 'stroke-dasharray', 'stroke-dashoffset', 'stroke-linecap', 'stroke-linejoin'].map(a => attr(x, a) ?? '').join('|');
      const has = (x: string, w: string) => { const c = attr(x, w); return !!c && c !== 'none'; };
      const solidPaint = (x: string, w: string) => /^#[0-9a-f]{6}$/i.test(attr(x, w) ?? '') && +(attr(x, w + '-opacity') ?? 1) >= 0.999;
      const clipD = (id: string) => /<path[^>]*\sd="([^"]*)"/.exec(fr.defs.find(d => d.startsWith(`<clipPath id="${id}"`)) ?? '')?.[1] ?? null;
      const byGeo = new Map<string, number[]>(); fr.items.forEach((it, q) => { if (it.xml.startsWith('<path')) { const g = geo(it.xml); if (!byGeo.has(g)) byGeo.set(g, []); byGeo.get(g)!.push(q); } });
      // is the box (x0, y0)–(x1, y1) wholly inside this clip? (a straight-edged, convex clip: the colour level's rectangle, turned or not)
      const holds = (d: string, x0: number, y0: number, x1: number, y1: number) => {
        if (/[CQASTcqast]/.test(d)) return false;
        const n = (d.match(NUM) ?? []).map(Number), m = n.length / 2; if (m < 3 || m > 8) return false;
        let sign = 0;
        for (let i = 0; i < m; i++) { const ax = n[i * 2]!, ay = n[i * 2 + 1]!, bx = n[((i + 1) % m) * 2]!, by = n[((i + 1) % m) * 2 + 1]!;
          for (const [px, py] of [[x0, y0], [x1, y0], [x1, y1], [x0, y1]] as const) { const cr = (bx - ax) * (py - ay) - (by - ay) * (px - ax); if (Math.abs(cr) < 1e-6) continue; const sg = cr > 0 ? 1 : -1; if (!sign) sign = sg; else if (sg !== sign) return false; } }
        return sign !== 0;
      };
      const box = (pa: number[], pad: number) => { let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (let q = 0; q < pa.length; q += 2) { x0 = Math.min(x0, pa[q]!); x1 = Math.max(x1, pa[q]!); y0 = Math.min(y0, pa[q + 1]!); y1 = Math.max(y1, pa[q + 1]!); } return [x0 - pad, y0 - pad, x1 + pad, y1 + pad] as const; };
      const covers = (B: Item, same: (string | null)[], bx: readonly [number, number, number, number]) => +(attr(B.xml, 'opacity') ?? 1) >= 0.999 && !/filter=/.test(B.xml) && B.clip.every(id => { const d = clipD(id); return d !== null && (same.includes(d) || holds(d, bx[0], bx[1], bx[2], bx[3])); });
      for (const list of byGeo.values()) if (list.length > 1) for (let a = 0; a < list.length - 1; a++) {
        const A = fr.items[list[a]!]!; if (attr(A.xml, 'data-shadow')) continue;
        const bx = box(pointsOf(A.xml).pts, +(attr(A.xml, 'stroke-width') ?? 0) / 2 + 1), aClips = A.clip.map(clipD);
        for (let b = a + 1; b < list.length; b++) {
          const B = fr.items[list[b]!]!;
          if ((has(A.xml, 'fill') && !solidPaint(B.xml, 'fill')) || (has(A.xml, 'stroke') && !solidPaint(B.xml, 'stroke'))) continue;
          if (covers(B, aClips, bx)) { hidden.add(A); break; } else partly = true;
        }
      }
      // and what is clipped to an outline that is later filled solid, whole (a sheen on the grey body, under the ginger body)
      fr.items.forEach((A, q) => {
        if (hidden.has(A) || !A.clip.length || attr(A.xml, 'data-shadow')) return;
        const aClips = A.clip.map(clipD);
        for (const d0 of aClips) { if (!d0) continue; const bx = box((d0.match(NUM) ?? []).map(Number), 1);
          for (let b = q + 1; b < fr.items.length; b++) { const B = fr.items[b]!; if (B.xml.startsWith('<path') && attr(B.xml, 'd') === d0 && !attr(B.xml, 'transform') && solidPaint(B.xml, 'fill')) { if (covers(B, aClips, bx)) { hidden.add(A); return; } partly = true; } } }
      });
      // All of it or none of it: while the cover is still on its way across, everything under it stays (so the parts
      // of one figure leave together, at one time, and not each at the frame it happens to be reached).
      if (partly && !process.env.HIDEEACH) hidden.clear();
      nHidden += hidden.size;
    }
    for (const it of fr.items) {
      if (hidden.has(it)) continue;
      const chain = it.clip.map(id => 'clip:' + fr.clipKeys[id]);
      // a clip is a mask layer at the bottom of the group holding what it clips
      it.clip.forEach((id, n) => { const def = fr.defs.find(d => d.startsWith(`<clipPath id="${id}"`)); const inner = def && /<path[^>]*\/>/.exec(def)?.[0]; if (inner) see('mask|' + chain.slice(0, n + 1).join('>'), 'mask', inner.replace('<path', '<path fill="#000000"'), chain.slice(0, n + 1)); });
      const kind: Obj['kind'] = it.xml.startsWith('<text') ? 'text' : it.xml.startsWith('<image') ? 'image' : 'shape';
      if (kind === 'image') pictures++;
      const key = chain.join('>') + '|' + (kind === 'text' ? it.k + '|' + it.xml.replace(/^[^>]*>/, '').replace(/<\/text>$/, '') : it.k);
      if (before) { if (!follow.has(before)) follow.set(before, new Set()); follow.get(before)!.add(chain.join('>')); } before = key;
      see(key, kind, it.xml, chain, it.ch?.length ? (it.ch[it.ch.length - 1]!.split(' ').map(Number) as unknown as M) : null, it.ch, it.pv?.length && it.pv[it.pv.length - 1] ? (it.pv[it.pv.length - 1]!.split(' ').map(Number) as [number, number]) : null);
    }
  });
  if (!objs.size) { report.push({ layer: name, result: 'empty' }); return true; }
  // Loops that draw a changing number of things lose track of which is which (particles).
  const perSite = new Map<string, Set<number>>();
  frames.forEach(fr => { if (!fr.items.length) return; const c: Record<string, number> = {}; for (const it of fr.items) { const s = it.k.replace(/#\d+$/, ''); c[s] = (c[s] ?? 0) + 1; } for (const s in c) { if (!perSite.has(s)) perSite.set(s, new Set()); perSite.get(s)!.add(c[s]!); } });
  const drawn = new Set<string>(); for (const fr of frames) for (const it of fr.items) if (!it.xml.startsWith('<text') && !it.xml.startsWith('<image')) drawn.add(it.clip.map(id => fr.clipKeys[id]).join('>') + '|' + (it.k0 ?? it.k));
  let unstable = 0; const shapes = drawn.size; for (const k of drawn) if ((perSite.get(k.replace(/^.*\|/, '').replace(/#\d+$/, ''))?.size ?? 1) > 1) unstable++;
  const reason = pictures ? 'draws pictures' : skipped.filter || skipped.pixels || skipped.erase ? 'uses filters or pixels' : unstable > shapes * 0.3 && !process.env.FORCE ? 'particles (count changes every frame)' : '';
  if (reason || KEEP_FILM.has(L)) { report.push({ layer: name, result: 'kept as film', why: reason || 'asked', objects: objs.size, unstable }); return false; }

  const ordered = order.map(k => objs.get(k)!);
  let best = buildLayer(L, name, ordered, null), shared = false;
  const before = best.keys;
  let how = '';
  if (!process.env.NOGROUP) { const G = sharedMotion(ordered, frames.length); if (G) { const mark = uidN, alt = buildLayer(L, name, ordered, G); if (alt.bytes < best.bytes * 0.9) { best = alt; shared = true; how = 'group'; } else uidN = mark; } }
  if (!process.env.NOGROUP && !process.env.NORIDE) { const x = rideOf(frames); if (x) {
    // what the film draws outside the character's transform, at the very bottom or top, stays out of the moving group
    const inside = (o: Obj) => o.kind === 'mask' || o.chain.length > 0 || o.samples.every(s => !x.keys[s.i] || !!s.ch?.includes(x.keys[s.i]!));
    const outside = new Set<string>(); if (!process.env.NOOUT) { for (const o of ordered) { if (inside(o)) break; outside.add(o.key); } for (let k = ordered.length - 1; k >= 0 && !inside(ordered[k]!); k--) outside.add(ordered[k]!.key); }
    if (outside.size && outside.size < ordered.length) x.ride.outside = outside;
    const mark = uidN, alt = buildLayer(L, name, ordered, x.G, false, x.ride); if (alt.bytes < best.bytes * 0.9) { best = alt; shared = true; how = alt.layers.some(l => l.stretch && !l.parent || l.id === 'g-' + L + '-ride' && l.stretch) ? 'film transform (stretch)' : 'film transform'; } else uidN = mark; } }
  if (!process.env.NOGROUP && !process.env.NOSTRETCH) { const G = sharedMotion(ordered, frames.length, true); if (G) { const mark = uidN, alt = buildLayer(L, name, ordered, G, true); if (alt.bytes < best.bytes * 0.9) { best = alt; shared = true; how = 'stretch group'; } else uidN = mark; } }
  outLayers.push(...best.layers); Object.assign(tracks, best.tracks);
  report.push({ layer: name, result: 'converted', objects: objs.size, ...(nHidden ? { hiddenDraws: nHidden } : {}), layers: best.layers.length, keys: best.keys, ...(shared ? { keysNoGroup: before, how } : {}), ...best.modes, unstable, clipGroups: best.clipGroups, kb: Math.round(best.bytes / 1024) });
  return true;
}

// ── the document ───────────────────────────────────────────────────────────
const t0 = Date.now();
const doc = src.motion, kept: Layer[] = [];
for (const l of doc.layers as Layer[]) {
  const ids = l.kind === 'film' ? l.film?.layers ?? (cap.out.film ? ['film'] : undefined) : undefined;
  if (!ids || ids.length !== 1 || !cap.out[ids[0]!] || (ONLY && !ONLY.includes(ids[0]!))) { outLayers.push(l); kept.push(l); continue; }
  const before = outLayers.length;
  if (!convertLayer(ids[0]!, l.name)) { outLayers.length = before; outLayers.push(l); kept.push(l); }
}
// ── Wiggle ───────────────────────────────────────────────────────────────────
// A steady shake (a sine at one speed, growing or dying away) costs a key on nearly every frame. Motion can
// hold it as a wave on the layer instead: what stays in the track is the motion under the shake, and how strong
// the shake is at each moment goes in the layer's `wiggle` track.
function solve(A: number[][], b: number[]): number[] | null {
  const n = b.length, M = A.map((r, i) => [...r, b[i]!]);
  for (let c = 0; c < n; c++) {
    let piv = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r]![c]!) > Math.abs(M[piv]![c]!)) piv = r;
    if (Math.abs(M[piv]![c]!) < 1e-12) return null;
    [M[c], M[piv]] = [M[piv]!, M[c]!];
    for (let r = c + 1; r < n; r++) { const f = M[r]![c]! / M[c]![c]!; if (f) for (let k = c; k <= n; k++) M[r]![k]! -= f * M[c]![k]!; }
  }
  const x = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) { let v = M[r]![n]!; for (let k = r + 1; k < n; k++) v -= M[r]![k]! * x[k]!; x[r] = v / M[r]![r]!; }
  return x;
}
/** v ≈ S + A·sin(2π f t + φ) over frames a … b, with S and A changing slowly. Null when it does not hold. */
function shakeFit(v: number[], tt: number[], a: number, b: number, f: number, KS = 6, KA = 4, fixed?: number): { S: number[]; A: number[]; phase: number; err: number } | null {
  // With the phase still open the wave is C·sin + D·cos (two strengths); once it is known, one strength A is left,
  // which can then follow the shake much more closely.
  const n = b - a + 1, ks = Math.max(2, Math.ceil((n - 1) / KS) + 1), ka = Math.max(2, Math.ceil((n - 1) / KA) + 1), parts = fixed === undefined ? 2 : 1, m = ks + parts * ka;
  if (n < m + 3) return null;
  const hat = (i: number, k: number, cnt: number) => Math.max(0, 1 - Math.abs((i * (cnt - 1)) / (n - 1) - k));
  const ATA = Array.from({ length: m }, () => new Array<number>(m).fill(0)), ATb = new Array<number>(m).fill(0);
  const row = (i: number) => {
    const w = 2 * Math.PI * f * tt[a + i]!, r = new Array<number>(m).fill(0);
    for (let k = 0; k < ks; k++) r[k] = hat(i, k, ks);
    for (let k = 0; k < ka; k++) { const h = hat(i, k, ka); if (!h) continue; if (fixed === undefined) { r[ks + k] = h * Math.sin(w); r[ks + ka + k] = h * Math.cos(w); } else r[ks + k] = h * Math.sin(w + fixed); }
    return r;
  };
  for (let i = 0; i < n; i++) { const r = row(i); for (let p = 0; p < m; p++) if (r[p]) { ATb[p]! += r[p]! * v[a + i]!; for (let q = 0; q < m; q++) if (r[q]) ATA[p]![q]! += r[p]! * r[q]!; } }
  for (let p = 0; p < m; p++) ATA[p]![p]! += 1e-7;
  const x = solve(ATA, ATb); if (!x) return null;
  let ph = fixed ?? 0;
  if (fixed === undefined) {
    // one phase for the whole stretch: the direction (C, D) points in, weighted by how strong the shake is there
    let sx = 0, sy = 0; for (let k = 0; k < ka; k++) { const C = x[ks + k]!, D = x[ks + ka + k]!, th = 2 * Math.atan2(D, C); sx += (C * C + D * D) * Math.cos(th); sy += (C * C + D * D) * Math.sin(th); }
    ph = Math.atan2(sy, sx) / 2;
  }
  const Ak = (k: number) => (fixed === undefined ? x[ks + k]! * Math.cos(ph) + x[ks + ka + k]! * Math.sin(ph) : x[ks + k]!);
  let pos = 0; for (let k = 0; k < ka; k++) pos += Ak(k);
  const flip = pos < 0 ? -1 : 1; if (flip < 0) ph += Math.PI;
  const S: number[] = [], A: number[] = []; let err = 0;
  for (let i = 0; i < n; i++) {
    let s0 = 0, a0 = 0; for (let k = 0; k < ks; k++) s0 += hat(i, k, ks) * x[k]!; for (let k = 0; k < ka; k++) { const h = hat(i, k, ka); if (h) a0 += h * Ak(k) * flip; }
    S.push(s0); A.push(a0); err = Math.max(err, Math.abs(v[a + i]! - (s0 + a0 * Math.sin(2 * Math.PI * f * tt[a + i]! + ph))));
  }
  return { S, A, phase: ph / (2 * Math.PI), err };
}
/** The same, in two steps: speed and phase from a loose fit, then the strength followed frame by frame. */
function shakeFit2(v: number[], tt: number[], a: number, b: number, f: number): ReturnType<typeof shakeFit> {
  const rough = shakeFit(v, tt, a, b, f); if (!rough) return null;
  let best: ReturnType<typeof shakeFit> = null;
  for (let d = -0.04; d <= 0.0401; d += 0.01) { const q = shakeFit(v, tt, a, b, f, 6, 2, (rough.phase + d) * 2 * Math.PI); if (q && (!best || q.err < best.err)) best = q; }
  return best;
}
let nWaves = 0, wiggleSaved = 0;
if (!process.env.NOWIGGLE) {
  const tt = Array.from({ length: N + 1 }, (_, i) => i / FPS), tk = tt.map((_, i) => timeOf(i));
  const LIMIT: Record<string, number> = { x: +(process.env.WTOL ?? 0.45), y: +(process.env.WTOL ?? 0.45), rotation: 0.12 }, KEYTOL: Record<string, number> = { x: 0.3, y: 0.3, rotation: 0.08 };
  type Found = { prop: 'x' | 'y' | 'rotation'; a: number; b: number; f: number; S: number[]; A: number[]; phase: number };
  const seriesOf: Record<string, Record<string, number[]>> = {};
  /** The best speed near f0 for the frames a … b, then the close fit at that speed. */
  const tune = (v: number[], a: number, b: number, f0: number, wide: number) => {
    let fB = f0, eB = Infinity;
    for (let f = f0 - wide; f <= f0 + wide + 1e-9; f += 0.02) { const q = shakeFit(v, tt, a, b, f); if (q && q.err < eB) { eB = q.err; fB = f; } }
    const f1 = fB; for (let f = f1 - 0.016; f <= f1 + 0.0161; f += 0.004) { const q = shakeFit(v, tt, a, b, f); if (q && q.err < eB) { eB = q.err; fB = f; } }
    const fit = shakeFit2(v, tt, a, b, fB); return fit ? { fit, f: fB } : null;
  };
  const detect = (l: Layer, hints: Record<string, number[]>): Found[] => {
    const tr = tracks[l.id]!, found: Found[] = [], series: Record<string, number[]> = (seriesOf[l.id] = {});
    for (const prop of ['x', 'y', 'rotation'] as const) {
      const keys = tr[prop]; if (!keys || keys.length < 8) continue;
      const v = tk.map(t => sampleTrack(keys, t, prop) as number); series[prop] = v;
      // stretches where keys sit on (nearly) every frame
      const at = keys.map(k => Math.round(k.t * FPS)), runs: [number, number][] = []; let s0 = 0;
      for (let i = 1; i <= at.length; i++) if (i === at.length || at[i]! - at[i - 1]! > 3) { if (i - s0 >= 6) runs.push([Math.max(0, at[s0]! - 1), Math.min(N, at[i - 1]! + 1)]); s0 = i; }
      for (const [a, b] of runs) {
        if (b - a < 12) continue;
        // the speed: where the second difference (which a steady motion does not have) is strongest; the ends are
        // left out, a shake that starts dead would drown everything else there
        let bestF = 0, bestP = 0;
        for (let f = 3; f <= 29; f += 0.05) { let re = 0, im = 0; for (let i = a + 4; i < b - 3; i++) { const d2 = v[i + 1]! - 2 * v[i]! + v[i - 1]!, w = 2 * Math.PI * f * tt[i]!; re += d2 * Math.cos(w); im -= d2 * Math.sin(w); } const pw = re * re + im * im; if (pw > bestP) { bestP = pw; bestF = f; } }
        const cands: [number, number][] = [...(hints[prop] ?? []).map(f => [f, 0.03] as [number, number]), [bestF, 0.5]];
        let fit: ReturnType<typeof shakeFit> = null, fBest = bestF, a1 = a, b1 = b;
        // a shake that starts or stops dead: the frames before and after it stay as keys
        search: for (let cut = 0; cut <= 9; cut++) for (let da = 0; da <= Math.min(cut, 5); da++) {
          const db = cut - da; if (db > 5 || b - db - (a + da) < 12) continue;
          for (const [f0, wide] of cands) {
            const q = tune(v, a + da, b - db, f0, wide); if (!q) continue;
            if (!fit || q.fit!.err < fit.err) { fit = q.fit; fBest = q.f; a1 = a + da; b1 = b - db; }
            if (q.fit!.err <= LIMIT[prop]!) { fit = q.fit; fBest = q.f; a1 = a + da; b1 = b - db; break search; }
          }
        }
        if (process.env.CHECK) console.log('WIGGLE?', l.id, l.name, prop, 'frames', a1, b1, 'Hz', fBest.toFixed(3), 'rad/s', (fBest * 2 * Math.PI).toFixed(2), 'err', fit?.err.toFixed(3), 'amp', fit ? Math.max(...fit.A.map(Math.abs)).toFixed(2) : '');
        if (!fit || fit.err > LIMIT[prop]! || Math.max(...fit.A.map(Math.abs)) < LIMIT[prop]! * 3 || ((b1 - a1) / FPS) * fBest < 2.5) continue;
        found.push({ prop, a: a1, b: b1, f: fBest, S: fit.S, A: fit.A, phase: fit.phase });
      }
    }
    // a shake in x usually comes with one in y over the same frames, also where y kept too few keys to stand out
    for (const w of [...found]) for (const q of ['x', 'y'] as const) {
      const v = series[q]; if (q === w.prop || w.prop === 'rotation' || !v) continue;
      if (found.some(o => o.prop === q && Math.min(o.b, w.b) - Math.max(o.a, w.a) > (w.b - w.a) / 2)) continue;
      twin: for (let db = 0; db <= 10 && w.b - db - w.a >= 12; db += 2) for (const f0 of hints[q] ?? []) {
        const r = tune(v, w.a, w.b - db, f0, 0.03); if (!r || r.fit!.err > LIMIT[q]!) continue;
        if (Math.max(...r.fit!.A.map(Math.abs)) < LIMIT[q]! * 3 || ((w.b - db - w.a) / FPS) * r.f < 2.5) continue;
        if (process.env.CHECK) console.log('WIGGLE+', l.id, l.name, q, 'frames', w.a, w.b - db, 'rad/s', (r.f * 2 * Math.PI).toFixed(2), 'err', r.fit!.err.toFixed(3), 'amp', Math.max(...r.fit!.A.map(Math.abs)).toFixed(2));
        found.push({ prop: q, a: w.a, b: w.b - db, f: r.f, S: r.fit!.S, A: r.fit!.A, phase: r.fit!.phase }); break twin;
      }
    }
    return found;
  };
  // the same shake usually runs through several layers (a camera shake): a speed found cleanly on one is tried on the rest
  const hints: Record<string, number[]> = {}, quiet = process.env.CHECK; delete process.env.CHECK;
  for (const l of outLayers) { const tr = tracks[l.id]; if (!tr || l.kind === 'film' || tr.wiggle) continue; for (const w of detect(l, {})) { const h = (hints[w.prop] ??= []); if (!h.some(f => Math.abs(f - w.f) < 0.03)) h.push(w.f); } }
  if (quiet) { process.env.CHECK = quiet; console.log('WIGGLE speeds', JSON.stringify(hints)); }
  for (const l of outLayers) {
    const tr = tracks[l.id]; if (!tr || l.kind === 'film' || tr.wiggle) continue;
    const found = detect(l, hints), series = seriesOf[l.id]!;
    if (!found.length) continue;
    // one strength for the layer: the first wave of each stretch sets it, a wave that overlaps it has to follow it
    const E = new Array<number>(N + 1).fill(NaN), waves: (Wave & { src: Found })[] = [];
    for (const w of found.sort((p, q) => (q.b - q.a) - (p.b - p.a) || p.a - q.a)) {
      const idx = w.A.map((_, i) => w.a + i), taken = idx.filter(i => !Number.isNaN(E[i]!)), amp0 = Math.max(...w.A.map(Math.abs));
      if (!taken.length) { idx.forEach((i, k) => { E[i] = w.A[k]! / amp0; }); waves.push({ prop: w.prop, amp: amp0, freq: w.f, phase: w.phase, from: tt[w.a]!, to: tt[w.b]! + 0.5 / FPS, src: w }); continue; }
      if (taken.length < 6) continue;                          // barely touches another stretch: left as keys
      let num = 0, den = 0; idx.forEach((i, k) => { if (!Number.isNaN(E[i]!)) { num += w.A[k]! * E[i]!; den += E[i]! * E[i]!; } });
      const amp = den > 1e-9 ? num / den : 0;
      if (!amp || idx.some((i, k) => !Number.isNaN(E[i]!) && Math.abs(w.A[k]! - amp * E[i]!) > LIMIT[w.prop]! * 0.8)) continue;
      idx.forEach((i, k) => { if (Number.isNaN(E[i]!)) E[i] = w.A[k]! / amp; });
      waves.push({ prop: w.prop, amp, freq: w.f, phase: w.phase, from: tt[w.a]!, to: tt[w.b]! + 0.5 / FPS, src: w });
    }
    if (!waves.length) continue;
    let last = E.find(v => !Number.isNaN(v)) ?? 0; const E100 = E.map(v => { if (!Number.isNaN(v)) last = v; return r2(last * 100); });
    const ampMax = Math.max(...waves.map(w => Math.abs(w.amp) / (w.prop === 'rotation' ? 0.25 : 1)));
    const sKeys = numKeys(tk, E100, Math.max(0.4, Math.min(4, 30 / ampMax)));
    const next: Record<string, Keyframe[]> = {}; let before = 0, after = sKeys.length, ok = true;
    for (const prop of new Set(waves.map(w => w.prop))) {
      const v = series[prop]!, S = v.slice();
      for (const w of waves) if (w.prop === prop) w.src.S.forEach((x, k) => { S[w.src.a + k] = x; });
      const kk = numKeys(tk, S, KEYTOL[prop]!); next[prop] = kk; before += tr[prop]!.length; after += kk.length;
      // what Motion will show, against what the keys showed
      for (let i = 0; i <= N && ok; i++) {
        const st = (sKeys.length ? (sampleTrack(sKeys, tk[i]!, 'wiggle') as number) : E100[0]!) / 100; let val = kk.length ? (sampleTrack(kk, tk[i]!, prop) as number) : S[0]!;
        for (const w of waves) if (w.prop === prop && tt[i]! >= w.from! - 1e-6 && tt[i]! < w.to! - 1e-6) val += w.amp * st * Math.sin(2 * Math.PI * (w.freq * tt[i]! + (w.phase ?? 0)));
        if (Math.abs(val - v[i]!) > LIMIT[prop]! * 1.6) ok = false;
      }
    }
    if (process.env.CHECK) console.log('WIGGLE', l.id, l.name, waves.map(w => `${w.prop} ${w.amp.toFixed(1)} @ ${(w.freq * 2 * Math.PI).toFixed(1)} rad/s ${w.from!.toFixed(2)}–${w.to!.toFixed(2)}`).join('; '), 'keys', before, '→', after, ok ? '' : 'REJECTED (drifts)');
    if (!ok || after > before - 2) continue;
    for (const prop in next) { if (next[prop]!.length) tr[prop] = next[prop]!; else { delete tr[prop]; } (l.base as unknown as Record<string, number>)[prop] = next[prop]!.length ? (next[prop]![0]!.v as number) : r3(series[prop]![0]!); }
    if (sKeys.length) tr.wiggle = sKeys;
    (l.base as Props).wiggle = sKeys.length ? (sKeys[0]!.v as number) : E100[0]!;
    l.wiggle = waves.map(w => ({ prop: w.prop, amp: r3(w.amp), freq: r5(w.freq), phase: r5(((w.phase ?? 0) % 1 + 1) % 1), from: r3(w.from!), to: r3(w.to!) }));
    nWaves += waves.length; wiggleSaved += before - after;
  }
  if (nWaves) console.log('wiggle waves', nWaves, 'keys saved', wiggleSaved);
}
// On and off without keyframes: a layer that is simply not there before some moment, or gone after one, gets an
// in / out time. Its opacity track keeps only what really is a fade.
let nStage = 0;
if (!process.env.NOSTAGE) for (const l of outLayers) {
  const tr = tracks[l.id], op = tr?.opacity;
  if (!op || op.length < 2 || l.kind === 'film' || l.mask) continue;
  const keys = op.map(k => ({ ...k }));
  if (keys[0]!.v === 0 && keys[0]!.ease === 'hold' && keys[0]!.t <= 1e-6) { l.in = keys[1]!.t; keys.shift(); nStage++; }
  const n = keys.length;
  if (n >= 2 && keys[n - 1]!.v === 0 && keys[n - 2]!.ease === 'hold') { l.out = keys[n - 1]!.t; keys.pop(); nStage++; }
  if (keys.length === op.length) continue;
  if (keys.every(k => k.v === keys[0]!.v)) { (l.base as Props).opacity = keys[0]!.v as number; delete tr!.opacity; if (!Object.keys(tr!).length) delete tracks[l.id]; }
  else { tr!.opacity = keys; (l.base as Props).opacity = keys[0]!.v as number; }
}
if (nStage) console.log('in / out times', nStage);
// Groups that do not move get the box Motion would give them at the first edit: one that hugs what is inside.
if (!process.env.NOFIT) { const tmp = { ...doc, layers: outLayers, timeline: { ...doc.timeline, tracks: { ...doc.timeline.tracks, ...tracks } } }; settle(tmp as never); }
// A film's glow is in screen pixels; Motion's grows and shrinks with the layer and the groups it is in. So the
// number written is the film's, divided by the size the layer has on screen at that moment.
if (!process.env.NOGLOW) {
  const lit = outLayers.filter(l => l.kind !== 'film' && l.kind !== 'group' && (((l.base as Props).shadow && (l.base as Props).shadow !== 'transparent') || tracks[l.id]?.shadow?.length));
  if (lit.length) {
    const tmp = { ...doc, layers: outLayers, timeline: { ...doc.timeline, tracks: { ...doc.timeline.tracks, ...tracks } } };
    const tt = Array.from({ length: N + 1 }, (_, i) => timeOf(i)), KEYS = ['shadowBlur', 'shadowX', 'shadowY'] as const;
    const rows = lit.map(() => ({ sc: [] as number[], on: [] as boolean[], v: KEYS.map(() => [] as number[]) }));
    for (const t of tt) {
      const fr = sampleTimeline(tmp as never, t), flat = flattenFrame(tmp as never, fr);
      lit.forEach((l, i) => { const own = (fr[l.id] ?? l.base) as Props, p = (flat[l.id] ?? own) as Props, r = rows[i]!; r.sc.push(p.scale); r.on.push(p.opacity > 0.001 && p.scale > 1e-3 && !/^#[0-9a-f]{6}0[0-2]$/i.test(String(own.shadow))); KEYS.forEach((k, j) => r.v[j]!.push(own[k] as number)); });
    }
    let nGlow = 0;
    lit.forEach((l, i) => {
      const r = rows[i]!; if (!r.on.some(Boolean)) return;
      const top = Math.max(...r.sc.filter((_, k) => r.on[k])), sc = r.sc.map(v => Math.max(v, top * 0.35));
      if (r.sc.every((v, k) => !r.on[k] || Math.abs(v - 1) < 0.02)) return;
      KEYS.forEach((key, j) => {
        const raw = r.v[j]!; if (raw.every(v => Math.abs(v) < 0.01)) return;
        const loc = raw.map((v, k) => r2(v / sc[k]!));
        let last = loc[r.on.indexOf(true)]!; for (let k = 0; k < loc.length; k++) { if (r.on[k]) last = loc[k]!; else loc[k] = last; }
        const mid = loc.filter((_, k) => r.on[k]).sort((a, b) => a - b), tol = Math.max(0.3, Math.abs(mid[mid.length >> 1]!) * 0.04);
        const kk = numKeys(tt, loc, tol), tr = (tracks[l.id] ??= {});
        (l.base as unknown as Record<string, number>)[key] = loc[0]!;
        if (kk.length) tr[key] = kk; else delete tr[key];
        nGlow++;
      });
    });
    if (nGlow) console.log('glow sizes rewritten', nGlow);
  }
}
// only what differs from the defaults is written (Motion fills the rest in when it opens the file)
const CORE = ['x', 'y', 'w', 'h', 'rotation', 'scale', 'opacity', 'radius', 'fill', 'stroke', 'strokeWidth'];
if (!process.env.FULLBASE) for (const l of outLayers) { const b = l.base as unknown as Record<string, unknown>, out: Record<string, unknown> = {}; for (const k in b) if (CORE.includes(k) || b[k] !== (DEFAULT_PROPS as unknown as Record<string, unknown>)[k]) out[k] = b[k]; l.base = out as unknown as Props; }
// straight edges are written as lines (a third of the text; Motion reads both the same way)
const lineD = (d: string): string => {
  if (process.env.NOLINED || /[^MCZ0-9eE.,\s+-]/.test(d)) return d;
  let out = '', x = 0, y = 0, sx = 0, sy = 0;
  for (const m of d.matchAll(/([MCZ])([^MCZ]*)/g)) {
    const n = (m[2]!.match(NUM) ?? []).map(Number);
    if (m[1] === 'Z') { out += 'Z'; x = sx; y = sy; continue; }
    if (m[1] === 'M') { if (n.length !== 2) return d; out += `M${n[0]} ${n[1]}`; x = sx = n[0]!; y = sy = n[1]!; continue; }
    if (n.length % 6) return d;
    for (let i = 0; i < n.length; i += 6) {
      const [a, b, c, e, f, g] = n.slice(i, i + 6) as [number, number, number, number, number, number], E = 0.08;
      const straight = Math.hypot(f - x, g - y) > 0.3 && Math.abs(a - (x + (f - x) / 3)) < E && Math.abs(b - (y + (g - y) / 3)) < E && Math.abs(c - (x + (2 * (f - x)) / 3)) < E && Math.abs(e - (y + (2 * (g - y)) / 3)) < E;
      out += straight ? `L${f} ${g}` : `C${a} ${b} ${c} ${e} ${f} ${g}`; x = f; y = g;
    }
  }
  return out;
};
for (const l of outLayers) { if (l.path?.d) l.path = { ...l.path, d: lineD(l.path.d) }; if (typeof (l.base as Props).d === 'string' && (l.base as Props).d) (l.base as Props).d = lineD((l.base as Props).d as string); const k = tracks[l.id]?.d; if (k) for (const q of k) q.v = lineD(q.v as string); }
doc.layers = outLayers;
doc.timeline.tracks = { ...doc.timeline.tracks, ...tracks };
if (!kept.some(l => l.kind === 'film')) { /* TODO fonts must move to the document before the film is dropped */ }
const total = report.reduce((s: { layers: number; keys: number }, r) => ({ layers: s.layers + ((r.layers as number) ?? 0), keys: s.keys + ((r.keys as number) ?? 0) }), { layers: 0, keys: 0 });
let allKeys = 0; for (const id in doc.timeline.tracks) for (const k in doc.timeline.tracks[id]) allKeys += doc.timeline.tracks[id][k].length;
return { file: src, layers: outLayers.length, keys: allKeys, filmLayersKept: kept.filter(l => l.kind === 'film').map(l => l.name), report: report as Record<string, unknown>[], seconds: (Date.now() - t0) / 1000 };
}
