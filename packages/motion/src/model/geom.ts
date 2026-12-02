// Geometry: every vector layer becomes cubic contours here, so the editor, the video exporter,
// Lottie and SVGA all draw exactly the same outline.
import { contoursToD, parsePath, type Contour } from './path.ts';

export type Seg = Contour['segs'][number];
export type Pt = [number, number];
export type Matrix = [number, number, number, number, number, number];
const KAPPA = 0.5522847498307936;
const rad = (deg: number) => (deg * Math.PI) / 180;

const pathCache = new Map<string, Contour[]>();
/** parsePath with a cache; bad path data reads as an empty path. */
export function contoursOfD(d: string): Contour[] {
  let c = pathCache.get(d);
  if (!c) { try { c = parsePath(d); } catch { c = []; } if (pathCache.size > 3000) pathCache.clear(); pathCache.set(d, c); }
  return c;
}

const lineSeg = (x0: number, y0: number, x1: number, y1: number): Seg => [x0 + (x1 - x0) / 3, y0 + (y1 - y0) / 3, x0 + (2 * (x1 - x0)) / 3, y0 + (2 * (y1 - y0)) / 3, x1, y1];

class Pen {
  out: Contour[] = []; cur: Contour | null = null; x = 0; y = 0;
  move(x: number, y: number) { this.cur = { start: [x, y], segs: [], closed: false }; this.out.push(this.cur); this.x = x; this.y = y; }
  line(x: number, y: number) { if (Math.abs(x - this.x) < 1e-9 && Math.abs(y - this.y) < 1e-9) return; this.cur!.segs.push(lineSeg(this.x, this.y, x, y)); this.x = x; this.y = y; }
  cubic(a: number, b: number, c: number, d: number, x: number, y: number) { this.cur!.segs.push([a, b, c, d, x, y]); this.x = x; this.y = y; }
  close() { const c = this.cur; if (!c) return; this.line(c.start[0], c.start[1]); c.closed = true; this.x = c.start[0]; this.y = c.start[1]; }
}

// ── Rectangles: plain round corners, or Apple-style smooth corners (the Figma "corner smoothing" curve) ──
interface Corner { a: number; b: number; c: number; d: number; p: number; arc: number; r: number; sweep: number }
function cornerParams(r: number, smooth: number, budget: number): Corner {
  r = Math.max(0, Math.min(r, budget));
  if (r <= 0) return { a: 0, b: 0, c: 0, d: 0, p: 0, arc: 0, r: 0, sweep: 90 };
  let s = Math.min(1, Math.max(0, smooth));
  s = Math.min(s, Math.max(0, budget / r - 1));
  const p = Math.min((1 + s) * r, budget);
  const sweep = 90 * (1 - s), arc = Math.sin(rad(sweep / 2)) * r * Math.SQRT2;
  const alpha = (90 - sweep) / 2, p3p4 = r * Math.tan(rad(alpha / 2)), beta = 45 * s;
  const c = p3p4 * Math.cos(rad(beta)), d = c * Math.tan(rad(beta));
  const b = (p - arc - c - d) / 3, a = 2 * b;
  return { a, b, c, d, p, arc, r, sweep };
}

/** A rectangle with corner radii [top-left, top-right, bottom-right, bottom-left] and corner smoothing 0..1. */
export function rectContours(w: number, h: number, radii: [number, number, number, number], smooth = 0): Contour[] {
  const budget = Math.min(w, h) / 2;
  const [tl, tr, br, bl] = radii.map(r => cornerParams(r, smooth, budget)) as [Corner, Corner, Corner, Corner];
  const pen = new Pen();
  // Each corner is drawn in the top-right corner's frame and turned into place.
  const corner = (k: Corner, turn: 0 | 1 | 2 | 3) => {
    if (k.r <= 0) return;
    const R = (x: number, y: number): Pt => (turn === 0 ? [x, y] : turn === 1 ? [-y, x] : turn === 2 ? [-x, -y] : [y, -x]);
    const rel = (c1x: number, c1y: number, c2x: number, c2y: number, ex: number, ey: number) => {
      const p1 = R(c1x, c1y), p2 = R(c2x, c2y), e = R(ex, ey);
      pen.cubic(pen.x + p1[0], pen.y + p1[1], pen.x + p2[0], pen.y + p2[1], pen.x + e[0], pen.y + e[1]);
    };
    if (k.a + k.b + k.c > 1e-6) rel(k.a, 0, k.a + k.b, 0, k.a + k.b + k.c, k.d);
    // The circular middle: an arc of `sweep` degrees from (0,0) to (arc, arc), leaving at the tangent the lead-in arrived on.
    const hl = (4 / 3) * Math.tan(rad(k.sweep) / 4) * k.r, t0 = rad((90 - k.sweep) / 2);
    rel(Math.cos(t0) * hl, Math.sin(t0) * hl, k.arc - Math.sin(t0) * hl, k.arc - Math.cos(t0) * hl, k.arc, k.arc);
    if (k.a + k.b + k.c > 1e-6) rel(k.d, k.c, k.d, k.b + k.c, k.d, k.a + k.b + k.c);
  };
  pen.move(tl.p, 0);
  pen.line(w - tr.p, 0); corner(tr, 0);
  pen.line(w, h - br.p); corner(br, 1);
  pen.line(bl.p, h); corner(bl, 2);
  pen.line(0, tl.p); corner(tl, 3);
  pen.close();
  return pen.out;
}

// ── Ellipses, arcs and rings ─────────────────────────────────────────────────
function arcInto(pen: Pen, cx: number, cy: number, rx: number, ry: number, a0: number, a1: number) {
  const n = Math.max(1, Math.ceil(Math.abs(a1 - a0) / (Math.PI / 2) - 1e-9)), step = (a1 - a0) / n, k = (4 / 3) * Math.tan(step / 4);
  for (let i = 0; i < n; i++) {
    const s = a0 + step * i, e = s + step;
    pen.cubic(cx + rx * (Math.cos(s) - k * Math.sin(s)), cy + ry * (Math.sin(s) + k * Math.cos(s)), cx + rx * (Math.cos(e) + k * Math.sin(e)), cy + ry * (Math.sin(e) - k * Math.cos(e)), cx + rx * Math.cos(e), cy + ry * Math.sin(e));
  }
}
/** An ellipse in a w × h box. `start` and `sweep` are degrees clockwise from 12 o'clock; `inner` (0..1) cuts a hole. */
export function ellipseContours(w: number, h: number, start = 0, sweep = 360, inner = 0): Contour[] {
  const cx = w / 2, cy = h / 2, rx = w / 2, ry = h / 2, pen = new Pen();
  inner = Math.min(0.999, Math.max(0, inner));
  const full = Math.abs(sweep) >= 359.999;
  const a0 = rad(start - 90), a1 = a0 + rad(Math.max(-360, Math.min(360, sweep)));
  if (full) {
    pen.move(cx + rx * Math.cos(a0), cy + ry * Math.sin(a0)); arcInto(pen, cx, cy, rx, ry, a0, a0 + Math.PI * 2); pen.cur!.closed = true;
    if (inner > 0) { pen.move(cx + rx * inner * Math.cos(a0), cy + ry * inner * Math.sin(a0)); arcInto(pen, cx, cy, rx * inner, ry * inner, a0, a0 - Math.PI * 2); pen.cur!.closed = true; }
    return pen.out;
  }
  if (Math.abs(sweep) < 1e-3) return [];
  pen.move(cx + rx * Math.cos(a0), cy + ry * Math.sin(a0));
  arcInto(pen, cx, cy, rx, ry, a0, a1);
  if (inner > 0) { pen.line(cx + rx * inner * Math.cos(a1), cy + ry * inner * Math.sin(a1)); arcInto(pen, cx, cy, rx * inner, ry * inner, a1, a0); }
  else pen.line(cx, cy);
  pen.close();
  return pen.out;
}

// ── Polygons and stars ───────────────────────────────────────────────────────
function fitPoints(pts: Pt[], w: number, h: number): Pt[] {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of pts) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  const sx = w / Math.max(1e-9, x1 - x0), sy = h / Math.max(1e-9, y1 - y0);
  return pts.map(([x, y]) => [(x - x0) * sx, (y - y0) * sy]);
}
export function polygonPoints(w: number, h: number, sides: number): Pt[] {
  const n = Math.max(3, Math.min(60, Math.round(sides)));
  return fitPoints(Array.from({ length: n }, (_, i): Pt => { const a = -Math.PI / 2 + (i * 2 * Math.PI) / n; return [Math.cos(a), Math.sin(a)]; }), w, h);
}
export function starPoints(w: number, h: number, points: number, inner: number): Pt[] {
  const n = Math.max(3, Math.min(60, Math.round(points))), k = Math.min(1, Math.max(0.02, inner));
  return fitPoints(Array.from({ length: n * 2 }, (_, i): Pt => { const a = -Math.PI / 2 + (i * Math.PI) / n, r = i % 2 ? k : 1; return [Math.cos(a) * r, Math.sin(a) * r]; }), w, h);
}
export function polyContour(pts: Pt[], closed = true): Contour {
  const pen = new Pen();
  pen.move(pts[0]![0], pts[0]![1]);
  for (let i = 1; i < pts.length; i++) pen.line(pts[i]![0], pts[i]![1]);
  if (closed) pen.close();
  return pen.out[0]!;
}

// ── Rounding the sharp corners of any outline ────────────────────────────────
const isLine = (x0: number, y0: number, s: Seg) => {
  const dx = s[4] - x0, dy = s[5] - y0, len = Math.hypot(dx, dy);
  if (len < 1e-9) return true;
  const off = (x: number, y: number) => Math.abs((x - x0) * dy - (y - y0) * dx) / len;
  return off(s[0], s[1]) < 1e-3 * Math.max(1, len) && off(s[2], s[3]) < 1e-3 * Math.max(1, len);
};
/** Round every corner where two straight edges meet. Curved joins are left as drawn. */
export function roundCorners(cs: Contour[], radius: number): Contour[] {
  if (!(radius > 0)) return cs;
  return cs.map(c => {
    const pts: Pt[] = [c.start, ...c.segs.map((s): Pt => [s[4], s[5]])];
    const n = c.segs.length;
    if (n < 2) return c;
    const straight = c.segs.map((s, i) => isLine(pts[i]![0], pts[i]![1], s));
    const closed = c.closed && Math.hypot(pts[n]![0] - pts[0]![0], pts[n]![1] - pts[0]![1]) < 1e-6;
    // Vertex i sits between segment i-1 (arriving) and segment i (leaving).
    const cut: ({ p1: Pt; p2: Pt; c1: Pt; c2: Pt } | null)[] = [];
    for (let i = 0; i <= (closed ? n - 1 : n); i++) {
      const inSeg = i === 0 ? (closed ? n - 1 : -1) : i - 1, outSeg = i === n ? -1 : i;
      if (inSeg < 0 || outSeg < 0 || !straight[inSeg] || !straight[outSeg]) { cut.push(null); continue; }
      const V = pts[i]!, A = pts[inSeg]!, B = pts[outSeg + 1]!;
      const la = Math.hypot(V[0] - A[0], V[1] - A[1]), lb = Math.hypot(B[0] - V[0], B[1] - V[1]);
      if (la < 1e-6 || lb < 1e-6) { cut.push(null); continue; }
      const u: Pt = [(V[0] - A[0]) / la, (V[1] - A[1]) / la], v: Pt = [(B[0] - V[0]) / lb, (B[1] - V[1]) / lb];
      const cos = Math.max(-1, Math.min(1, -(u[0] * v[0] + u[1] * v[1]))), theta = Math.acos(cos);
      if (theta < 1e-3 || theta > Math.PI - 1e-3) { cut.push(null); continue; }
      const t = Math.min(radius / Math.tan(theta / 2), la / 2, lb / 2), r = t * Math.tan(theta / 2), hl = (4 / 3) * Math.tan((Math.PI - theta) / 4) * r;
      const p1: Pt = [V[0] - u[0] * t, V[1] - u[1] * t], p2: Pt = [V[0] + v[0] * t, V[1] + v[1] * t];
      cut.push({ p1, p2, c1: [p1[0] + u[0] * hl, p1[1] + u[1] * hl], c2: [p2[0] - v[0] * hl, p2[1] - v[1] * hl] });
    }
    const pen = new Pen();
    const first = cut[0];
    pen.move(first ? first.p2[0] : pts[0]![0], first ? first.p2[1] : pts[0]![1]);
    for (let i = 0; i < n; i++) {
      const end = cut[i + 1 === n && closed ? 0 : i + 1] ?? null, s = c.segs[i]!;
      if (straight[i]) {
        if (end) { pen.line(end.p1[0], end.p1[1]); pen.cubic(end.c1[0], end.c1[1], end.c2[0], end.c2[1], end.p2[0], end.p2[1]); }
        else pen.line(s[4], s[5]);
      } else pen.cubic(s[0], s[1], s[2], s[3], s[4], s[5]);
    }
    const out = pen.out[0]!;
    out.closed = c.closed;
    return out;
  });
}

// ── Transforms and bounds ────────────────────────────────────────────────────
export const applyM = (m: Matrix, x: number, y: number): Pt => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
export function multiply(a: Matrix, b: Matrix): Matrix {
  return [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
}
export function invert(m: Matrix): Matrix {
  const det = m[0] * m[3] - m[1] * m[2] || 1e-12;
  return [m[3] / det, -m[1] / det, -m[2] / det, m[0] / det, (m[2] * m[5] - m[3] * m[4]) / det, (m[1] * m[4] - m[0] * m[5]) / det];
}
export function transformContours(cs: Contour[], m: Matrix): Contour[] {
  return cs.map(c => ({ closed: c.closed, start: applyM(m, c.start[0], c.start[1]), segs: c.segs.map((s): Seg => { const a = applyM(m, s[0], s[1]), b = applyM(m, s[2], s[3]), e = applyM(m, s[4], s[5]); return [a[0], a[1], b[0], b[1], e[0], e[1]]; }) }));
}

function cubicExtrema(p0: number, p1: number, p2: number, p3: number): number[] {
  const a = -p0 + 3 * p1 - 3 * p2 + p3, b = 2 * (p0 - 2 * p1 + p2), c = p1 - p0, out: number[] = [];
  if (Math.abs(a) < 1e-12) { if (Math.abs(b) > 1e-12) out.push(-c / b); }
  else { const disc = b * b - 4 * a * c; if (disc >= 0) { const r = Math.sqrt(disc); out.push((-b + r) / (2 * a), (-b - r) / (2 * a)); } }
  return out.filter(t => t > 0 && t < 1);
}
const cubicAt = (p0: number, p1: number, p2: number, p3: number, t: number) => { const u = 1 - t; return u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3; };
export interface Bounds { x: number; y: number; w: number; h: number }
/** The exact box around the curves (not their control points). */
export function contoursBounds(cs: Contour[]): Bounds | null {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const add = (x: number, y: number) => { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); };
  for (const c of cs) {
    let [px, py] = c.start;
    add(px, py);
    for (const s of c.segs) {
      add(s[4], s[5]);
      for (const t of cubicExtrema(px, s[0], s[2], s[4])) add(cubicAt(px, s[0], s[2], s[4], t), cubicAt(py, s[1], s[3], s[5], t));
      for (const t of cubicExtrema(py, s[1], s[3], s[5])) add(cubicAt(px, s[0], s[2], s[4], t), cubicAt(py, s[1], s[3], s[5], t));
      px = s[4]; py = s[5];
    }
  }
  return x0 === Infinity ? null : { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

// ── Lengths, splitting and trimming ──────────────────────────────────────────
const STEPS = 20;
function segLengths(x0: number, y0: number, s: Seg): number[] {
  const out = [0];
  let px = x0, py = y0, len = 0;
  for (let i = 1; i <= STEPS; i++) {
    const t = i / STEPS, x = cubicAt(x0, s[0], s[2], s[4], t), y = cubicAt(y0, s[1], s[3], s[5], t);
    len += Math.hypot(x - px, y - py); out.push(len); px = x; py = y;
  }
  return out;
}
export const segLength = (x0: number, y0: number, s: Seg) => segLengths(x0, y0, s)[STEPS]!;
function tAtLength(table: number[], len: number): number {
  if (len <= 0) return 0;
  if (len >= table[STEPS]!) return 1;
  let i = 1;
  while (i < STEPS && table[i]! < len) i++;
  const a = table[i - 1]!, b = table[i]!;
  return (i - 1 + (len - a) / Math.max(1e-9, b - a)) / STEPS;
}
/** Split a cubic at t: [first half, second half]. */
export function splitSeg(x0: number, y0: number, s: Seg, t: number): [Seg, Seg] {
  const l = (a: number, b: number) => a + (b - a) * t;
  const ax = l(x0, s[0]), ay = l(y0, s[1]), bx = l(s[0], s[2]), by = l(s[1], s[3]), cx = l(s[2], s[4]), cy = l(s[3], s[5]);
  const dx = l(ax, bx), dy = l(ay, by), ex = l(bx, cx), ey = l(by, cy), fx = l(dx, ex), fy = l(dy, ey);
  return [[ax, ay, dx, dy, fx, fy], [ex, ey, cx, cy, s[4], s[5]]];
}
function subSeg(x0: number, y0: number, s: Seg, t0: number, t1: number): { start: Pt; seg: Seg } {
  if (t0 <= 0 && t1 >= 1) return { start: [x0, y0], seg: s };
  let sx = x0, sy = y0, cur = s;
  if (t0 > 0) { const [a, b] = splitSeg(x0, y0, s, t0); sx = a[4]; sy = a[5]; cur = b; }
  if (t1 < 1) cur = splitSeg(sx, sy, cur, (t1 - t0) / Math.max(1e-9, 1 - t0))[0];
  return { start: [sx, sy], seg: cur };
}
export function contourLength(c: Contour): number {
  let [x, y] = c.start, len = 0;
  for (const s of c.segs) { len += segLength(x, y, s); x = s[4]; y = s[5]; }
  return len;
}
function slice(c: Contour, from: number, to: number): Contour | null {
  if (to - from < 1e-6) return null;
  let [x, y] = c.start, at = 0;
  let out: Contour | null = null;
  for (const s of c.segs) {
    const table = segLengths(x, y, s), len = table[STEPS]!, a = at, b = at + len;
    if (b > from && a < to && len > 1e-9) {
      const part = subSeg(x, y, s, tAtLength(table, from - a), tAtLength(table, to - a));
      if (!out) out = { start: part.start, segs: [], closed: false };
      out.segs.push(part.seg);
    }
    at = b; x = s[4]; y = s[5];
  }
  return out && out.segs.length ? out : null;
}
/** Keep the part of every contour between `start` and `end` (fractions of its length), shifted by `offset` turns. */
export function trimContours(cs: Contour[], start: number, end: number, offset = 0): Contour[] {
  let s = Math.min(start, end), e = Math.max(start, end);
  s = Math.min(1, Math.max(0, s)); e = Math.min(1, Math.max(0, e));
  if (e - s >= 1 - 1e-6) return cs;
  if (e - s < 1e-6) return [];
  const off = ((offset % 1) + 1) % 1;
  s += off; e += off;
  const out: Contour[] = [];
  for (const c of cs) {
    const len = contourLength(c);
    if (len < 1e-9) continue;
    const parts: [number, number][] = e <= 1 ? [[s, e]] : s >= 1 ? [[s - 1, e - 1]] : [[s, 1], [0, e - 1]];
    const pieces = parts.map(([a, b]) => slice(c, a * len, b * len)).filter((x): x is Contour => !!x);
    // A piece that runs over the seam of a closed outline is one stroke, not two.
    if (pieces.length === 2 && c.closed) out.push({ start: pieces[0]!.start, segs: [...pieces[0]!.segs, ...pieces[1]!.segs], closed: false });
    else out.push(...pieces);
  }
  return out;
}

// ── Editing: outlines as nodes with handles ──────────────────────────────────
/** A point on a path. `ix,iy` and `ox,oy` are the handles (absolute); a handle on the point itself means "none". */
export interface PathNode { x: number; y: number; ix: number; iy: number; ox: number; oy: number }
export interface NodePath { nodes: PathNode[]; closed: boolean }
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) <= eps;

export function toNodes(c: Contour): NodePath {
  const nodes: PathNode[] = [{ x: c.start[0], y: c.start[1], ix: c.start[0], iy: c.start[1], ox: c.start[0], oy: c.start[1] }];
  let [px, py] = c.start;
  for (const s of c.segs) {
    const prev = nodes[nodes.length - 1]!, line = isLine(px, py, s);
    if (!line) { prev.ox = s[0]; prev.oy = s[1]; }
    nodes.push({ x: s[4], y: s[5], ix: line ? s[4] : s[2], iy: line ? s[5] : s[3], ox: s[4], oy: s[5] });
    px = s[4]; py = s[5];
  }
  const last = nodes[nodes.length - 1]!, first = nodes[0]!;
  if (c.closed && nodes.length > 1 && near(last.x, first.x, 1e-4) && near(last.y, first.y, 1e-4)) { first.ix = last.ix === last.x && last.iy === last.y ? first.x : last.ix; first.iy = last.ix === last.x && last.iy === last.y ? first.y : last.iy; nodes.pop(); }
  return { nodes, closed: c.closed };
}
export function fromNodes(np: NodePath): Contour {
  const { nodes, closed } = np, first = nodes[0]!;
  const c: Contour = { start: [first.x, first.y], segs: [], closed };
  const link = (a: PathNode, b: PathNode) => {
    const noA = near(a.ox, a.x) && near(a.oy, a.y), noB = near(b.ix, b.x) && near(b.iy, b.y);
    c.segs.push(noA && noB ? lineSeg(a.x, a.y, b.x, b.y) : [a.ox, a.oy, b.ix, b.iy, b.x, b.y]);
  };
  for (let i = 1; i < nodes.length; i++) link(nodes[i - 1]!, nodes[i]!);
  if (closed && nodes.length > 1) link(nodes[nodes.length - 1]!, first);
  return c;
}
/** Path data that keeps straight edges as lines, so files stay small and readable. */
export function nodesToD(paths: NodePath[]): string {
  const f = (n: number) => +n.toFixed(2);
  return paths.filter(p => p.nodes.length).map(np => {
    const { nodes, closed } = np;
    let d = `M${f(nodes[0]!.x)} ${f(nodes[0]!.y)}`;
    const link = (a: PathNode, b: PathNode) => {
      const noA = near(a.ox, a.x) && near(a.oy, a.y), noB = near(b.ix, b.x) && near(b.iy, b.y);
      d += noA && noB ? `L${f(b.x)} ${f(b.y)}` : `C${f(a.ox)} ${f(a.oy)} ${f(b.ix)} ${f(b.iy)} ${f(b.x)} ${f(b.y)}`;
    };
    for (let i = 1; i < nodes.length; i++) link(nodes[i - 1]!, nodes[i]!);
    if (closed && nodes.length > 1) { const a = nodes[nodes.length - 1]!, b = nodes[0]!; if (!(near(a.ox, a.x) && near(a.oy, a.y) && near(b.ix, b.x) && near(b.iy, b.y))) link(a, b); d += 'Z'; }
    return d;
  }).join('');
}
export const dToNodes = (d: string): NodePath[] => contoursOfD(d).map(toNodes);
export function contoursToCompactD(cs: Contour[]): string { return nodesToD(cs.map(toNodes)); }

// ── Morphing: blending one outline into another ──────────────────────────────
function subdivide(c: Contour, count: number): Contour {
  const segs = c.segs.map(s => s.slice() as Seg), starts: Pt[] = [];
  let [x, y] = c.start;
  for (const s of segs) { starts.push([x, y]); x = s[4]; y = s[5]; }
  const lens = segs.map((s, i) => segLength(starts[i]![0], starts[i]![1], s));
  while (segs.length < count) {
    let k = 0;
    for (let i = 1; i < segs.length; i++) if (lens[i]! > lens[k]!) k = i;
    const [a, b] = splitSeg(starts[k]![0], starts[k]![1], segs[k]!, 0.5);
    segs.splice(k, 1, a, b); starts.splice(k + 1, 0, [a[4], a[5]]); lens.splice(k, 1, lens[k]! / 2, lens[k]! / 2);
  }
  return { start: c.start, segs, closed: c.closed };
}
function centre(c: Contour): Pt {
  let x = c.start[0], y = c.start[1];
  for (const s of c.segs) { x += s[4]; y += s[5]; }
  return [x / (c.segs.length + 1), y / (c.segs.length + 1)];
}
const dot = (c: Pt, n: number, closed: boolean): Contour => ({ start: c, segs: Array.from({ length: Math.max(1, n) }, (): Seg => [c[0], c[1], c[0], c[1], c[0], c[1]]), closed });
/** Give two outlines the same number of contours and segments so they can be blended point for point. */
export function equalize(a: Contour[], b: Contour[]): [Contour[], Contour[]] {
  const n = Math.max(a.length, b.length), oa: Contour[] = [], ob: Contour[] = [];
  for (let i = 0; i < n; i++) {
    const ca = a[i], cb = b[i];
    if (ca && cb) { const k = Math.max(ca.segs.length, cb.segs.length); oa.push(subdivide(ca, k)); ob.push(subdivide(cb, k)); }
    else if (ca) { oa.push(ca); ob.push(dot(centre(ca), ca.segs.length, ca.closed)); }
    else if (cb) { oa.push(dot(centre(cb), cb.segs.length, cb.closed)); ob.push(cb); }
  }
  return [oa, ob];
}
/** Make every frame's outline share one structure (Lottie needs that for animated paths). */
export function equalizeAll(frames: Contour[][]): Contour[][] {
  const n = Math.max(0, ...frames.map(f => f.length));
  const counts = Array.from({ length: n }, (_, i) => Math.max(1, ...frames.map(f => f[i]?.segs.length ?? 0)));
  return frames.map(f => counts.map((k, i) => {
    const c = f[i];
    if (c && c.segs.length) return subdivide(c, k);
    const ref = frames.find(x => x[i]?.segs.length)?.[i];
    return dot(ref ? centre(ref) : [0, 0], k, ref?.closed ?? true);
  }));
}
export const sameShape = (a: Contour[], b: Contour[]) => a.length === b.length && a.every((c, i) => c.segs.length === b[i]!.segs.length && c.closed === b[i]!.closed);
export function mixContours(a: Contour[], b: Contour[], p: number): Contour[] {
  const l = (x: number, y: number) => x + (y - x) * p;
  return a.map((c, i) => { const o = b[i]!; return { closed: p < 0.5 ? c.closed : o.closed, start: [l(c.start[0], o.start[0]), l(c.start[1], o.start[1])], segs: c.segs.map((s, k): Seg => s.map((v, j) => l(v, o.segs[k]![j]!)) as Seg) }; });
}
const mixCache = new Map<string, [Contour[], Contour[]]>();
/** Blend path data `a` into `b`. */
export function mixPath(a: string, b: string, p: number): string {
  if (a === b || p <= 0) return a;
  if (p >= 1) return b;
  const key = `${a}\n${b}`;
  let pair = mixCache.get(key);
  if (!pair) {
    const ca = contoursOfD(a), cb = contoursOfD(b);
    pair = sameShape(ca, cb) ? [ca, cb] : equalize(ca, cb);
    if (mixCache.size > 200) mixCache.clear();
    mixCache.set(key, pair);
  }
  return contoursToD(mixContours(pair[0], pair[1], p));
}

/** Closest point on an outline to (x, y): which segment, where on it, and how far. */
export function nearestOnContours(cs: Contour[], x: number, y: number): { contour: number; seg: number; t: number; dist: number; x: number; y: number } | null {
  let best: { contour: number; seg: number; t: number; dist: number; x: number; y: number } | null = null;
  cs.forEach((c, ci) => {
    let [px, py] = c.start;
    c.segs.forEach((s, si) => {
      for (let i = 0; i <= 40; i++) {
        const t = i / 40, qx = cubicAt(px, s[0], s[2], s[4], t), qy = cubicAt(py, s[1], s[3], s[5], t), d = Math.hypot(qx - x, qy - y);
        if (!best || d < best.dist) best = { contour: ci, seg: si, t, dist: d, x: qx, y: qy };
      }
      px = s[4]; py = s[5];
    });
  });
  return best;
}

// ── Boxes ────────────────────────────────────────────────────────────────────
/** Box → canvas matrix: the box's own 0..w × 0..h space, rotated and scaled about its centre. */
export function boxMatrix(p: { x: number; y: number; w: number; h: number; rotation: number; scale: number; pivotX?: number; pivotY?: number }): Matrix {
  const th = (p.rotation * Math.PI) / 180, cos = Math.cos(th) * p.scale, sin = Math.sin(th) * p.scale;
  // The pivot stays where it is: it is the point (x + ax·w, y + ay·h) both before and after turning.
  const ax = (p.pivotX ?? 0.5) * p.w, ay = (p.pivotY ?? 0.5) * p.h;
  return [cos, sin, -sin, cos, p.x + ax - cos * ax + sin * ay, p.y + ay - sin * ax - cos * ay];
}
/** Where the pivot sits on the canvas. */
export const pivotPoint = (p: { x: number; y: number; w: number; h: number; pivotX?: number; pivotY?: number }): [number, number] => [p.x + (p.pivotX ?? 0.5) * p.w, p.y + (p.pivotY ?? 0.5) * p.h];
/**
 * The x / y a layer with a pivot needs to sit exactly where it would sit if it turned about its
 * middle with top-left (xc, yc). Lets box edits keep working in the simpler middle-pivot terms.
 */
export function pivotXY(p: { w: number; h: number; rotation: number; scale: number; pivotX?: number; pivotY?: number }, xc: number, yc: number): [number, number] {
  const ax = (p.pivotX ?? 0.5) * p.w, ay = (p.pivotY ?? 0.5) * p.h, dx = p.w / 2 - ax, dy = p.h / 2 - ay;
  if (Math.abs(dx) < 1e-9 && Math.abs(dy) < 1e-9) return [xc, yc];
  const th = (p.rotation * Math.PI) / 180, cos = Math.cos(th) * p.scale, sin = Math.sin(th) * p.scale;
  return [xc + dx - (cos * dx - sin * dy), yc + dy - (sin * dx + cos * dy)];
}

// ── Winding ──────────────────────────────────────────────────────────────────
/** Points along a contour, `n` per segment. */
export function flattenContour(c: Contour, n = 8): Pt[] {
  const out: Pt[] = [c.start];
  let [x, y] = c.start;
  for (const s of c.segs) {
    for (let i = 1; i <= n; i++) { const t = i / n; out.push([cubicAt(x, s[0], s[2], s[4], t), cubicAt(y, s[1], s[3], s[5], t)]); }
    x = s[4]; y = s[5];
  }
  return out;
}
const areaOf = (pts: Pt[]) => { let a = 0; for (let i = 0; i < pts.length; i++) { const p = pts[i]!, q = pts[(i + 1) % pts.length]!; a += p[0] * q[1] - q[0] * p[1]; } return a / 2; };
const inside = (pts: Pt[], x: number, y: number) => {
  let hit = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i]!, b = pts[j]!;
    if ((a[1] > y) !== (b[1] > y) && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) hit = !hit;
  }
  return hit;
};
export function reverseContour(c: Contour): Contour {
  const pts: Pt[] = [c.start, ...c.segs.map((s): Pt => [s[4], s[5]])];
  const segs: Seg[] = [];
  for (let i = c.segs.length - 1; i >= 0; i--) { const s = c.segs[i]!; segs.push([s[2], s[3], s[0], s[1], pts[i]![0], pts[i]![1]]); }
  return { start: pts[pts.length - 1]!, segs, closed: c.closed };
}
/**
 * Turns the contours of an outline that does not cross itself (the result of a boolean operation) so that
 * holes run the other way from the shapes they cut. The outline then fills the same with either fill rule,
 * which matters for players that only know the non-zero one.
 */
export function fixWinding(cs: Contour[]): Contour[] {
  if (cs.length < 2) return cs;
  const polys = cs.map(c => flattenContour(c, 6));
  return cs.map((c, i) => {
    // A point just inside this contour's first edge would be ideal; the midpoint of a segment is good enough
    // because contours of a boolean result never touch each other.
    const s = c.segs[0]!, mx = cubicAt(c.start[0], s[0], s[2], s[4], 0.5), my = cubicAt(c.start[1], s[1], s[3], s[5], 0.5);
    let depth = 0;
    for (let j = 0; j < cs.length; j++) if (j !== i && inside(polys[j]!, mx, my)) depth++;
    const wantPositive = depth % 2 === 0;
    return (areaOf(polys[i]!) > 0) === wantPositive ? c : reverseContour(c);
  });
}

/** The point `f` (0 … 1) of the way along the outlines, and the direction of travel there in degrees. */
export function pointAlong(cs: Contour[], f: number): { x: number; y: number; angle: number } | null {
  const pts = cs.flatMap(c => { const p = flattenContour(c, 16); return c.closed ? [...p, c.start] : p; });
  if (pts.length < 2) return null;
  const lens = [0];
  for (let i = 1; i < pts.length; i++) lens.push(lens[i - 1]! + Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]));
  const total = lens[lens.length - 1]!;
  if (total < 1e-6) return { x: pts[0]![0], y: pts[0]![1], angle: 0 };
  const at = Math.min(1, Math.max(0, f)) * total;
  let i = 1;
  while (i < lens.length - 1 && lens[i]! < at) i++;
  const a = pts[i - 1]!, b = pts[i]!, seg = lens[i]! - lens[i - 1]!, u = seg > 1e-9 ? (at - lens[i - 1]!) / seg : 0;
  // The direction comes from a slightly longer stretch so tiny segments do not make it jitter.
  const j = Math.min(pts.length - 1, i + 2), k = Math.max(0, i - 3), dir = [pts[j]![0] - pts[k]![0], pts[j]![1] - pts[k]![1]];
  return { x: a[0] + (b[0] - a[0]) * u, y: a[1] + (b[1] - a[1]) * u, angle: (Math.atan2(dir[1]!, dir[0]!) * 180) / Math.PI };
}
