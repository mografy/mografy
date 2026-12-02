// Point edits for the path editor: point types, cutting a path at a point, closing and joining open
// paths, and drawing on from an end point. Points are addressed as "contour:index".
import type { NodePath, PathNode } from './geom.ts';

export type NodeMode = 'corner' | 'mirrored' | 'asymmetric' | 'disconnected';
export const NODE_MODES: NodeMode[] = ['corner', 'mirrored', 'asymmetric', 'disconnected'];
export const refOf = (ci: number, ni: number) => `${ci}:${ni}`;
export const parseRef = (r: string) => r.split(':').map(Number) as [number, number];
const clone = (ps: NodePath[]): NodePath[] => ps.map(p => ({ closed: p.closed, nodes: p.nodes.map(n => ({ ...n })) }));
const len = (x: number, y: number) => Math.hypot(x, y);
const hasIn = (n: PathNode) => len(n.ix - n.x, n.iy - n.y) > 1e-6;
const hasOut = (n: PathNode) => len(n.ox - n.x, n.oy - n.y) > 1e-6;

/** What kind of point this is, read from its handles. */
export function nodeMode(n: PathNode): NodeMode {
  if (!hasIn(n) && !hasOut(n)) return 'corner';
  if (!hasIn(n) || !hasOut(n)) return 'disconnected';
  const ax = n.ix - n.x, ay = n.iy - n.y, bx = n.ox - n.x, by = n.oy - n.y, la = len(ax, ay), lb = len(bx, by);
  const inLine = Math.abs(ax * by - ay * bx) < 1e-3 * la * lb && ax * bx + ay * by < 0;
  if (!inLine) return 'disconnected';
  return Math.abs(la - lb) < 1e-3 * Math.max(la, lb) ? 'mirrored' : 'asymmetric';
}

/** Gives the picked points a type. Handles are made from the neighbours when a corner becomes smooth. */
export function setNodeMode(paths: NodePath[], refs: Iterable<string>, mode: NodeMode): NodePath[] {
  const next = clone(paths);
  for (const r of refs) {
    const [ci, ni] = parseRef(r), np = next[ci], n = np?.nodes[ni];
    if (!np || !n) continue;
    if (mode === 'corner') { n.ix = n.ox = n.x; n.iy = n.oy = n.y; continue; }
    if (mode === 'disconnected') continue; // the handles stay where they are and now move on their own
    const count = np.nodes.length;
    const prev = np.nodes[ni - 1] ?? (np.closed ? np.nodes[count - 1] : undefined), nx = np.nodes[ni + 1] ?? (np.closed ? np.nodes[0] : undefined);
    // The direction of the smooth tangent: the existing handles if any, else the line between the neighbours.
    let dx = 0, dy = 0;
    if (hasOut(n)) { dx += n.ox - n.x; dy += n.oy - n.y; }
    if (hasIn(n)) { dx -= n.ix - n.x; dy -= n.iy - n.y; }
    if (len(dx, dy) < 1e-6) { const a = prev ?? n, b = nx ?? n; dx = b.x - a.x; dy = b.y - a.y; }
    const d = len(dx, dy) || 1; dx /= d; dy /= d;
    let li = hasIn(n) ? len(n.ix - n.x, n.iy - n.y) : prev ? len(n.x - prev.x, n.y - prev.y) / 3 : 0;
    let lo = hasOut(n) ? len(n.ox - n.x, n.oy - n.y) : nx ? len(nx.x - n.x, nx.y - n.y) / 3 : 0;
    if (!li) li = lo; if (!lo) lo = li;
    if (mode === 'mirrored') li = lo = (li + lo) / 2;
    n.ix = n.x - dx * li; n.iy = n.y - dy * li; n.ox = n.x + dx * lo; n.oy = n.y + dy * lo;
  }
  return next;
}

/**
 * Cuts the path at a point. A closed path opens there (the point becomes both ends);
 * an open path splits in two. Returns the new paths and the refs of the two new ends.
 */
export function breakAt(paths: NodePath[], ref: string): { paths: NodePath[]; ends: string[] } | null {
  const [ci, ni] = parseRef(ref), np = paths[ci];
  if (!np || !np.nodes[ni]) return null;
  const next = clone(paths), src = next[ci]!, n = src.nodes.length;
  if (src.closed) {
    const order = [...src.nodes.slice(ni), ...src.nodes.slice(0, ni)];
    const end = { ...order[0]!, ox: order[0]!.x, oy: order[0]!.y }, start = { ...order[0]!, ix: order[0]!.x, iy: order[0]!.y };
    next[ci] = { closed: false, nodes: [start, ...order.slice(1), end] };
    return { paths: next, ends: [refOf(ci, 0), refOf(ci, n)] };
  }
  if (ni === 0 || ni === n - 1) return null; // already an end
  const a = { closed: false, nodes: src.nodes.slice(0, ni + 1) }, b = { closed: false, nodes: src.nodes.slice(ni).map(x => ({ ...x })) };
  a.nodes[ni] = { ...a.nodes[ni]!, ox: a.nodes[ni]!.x, oy: a.nodes[ni]!.y };
  b.nodes[0] = { ...b.nodes[0]!, ix: b.nodes[0]!.x, iy: b.nodes[0]!.y };
  next.splice(ci, 1, a, b);
  return { paths: next, ends: [refOf(ci, ni), refOf(ci + 1, 0)] };
}

const isEnd = (p: NodePath | undefined, ni: number) => !!p && !p.closed && (ni === 0 || ni === p.nodes.length - 1);

/**
 * Joins two end points. Ends of the same open path close it; ends of two paths become one path.
 * Returns null when the refs are not two open ends.
 */
export function joinEnds(paths: NodePath[], r1: string, r2: string): NodePath[] | null {
  const [c1, n1] = parseRef(r1), [c2, n2] = parseRef(r2);
  if (!isEnd(paths[c1], n1) || !isEnd(paths[c2], n2)) return null;
  const next = clone(paths);
  if (c1 === c2) { if (n1 === n2) return null; next[c1]!.closed = true; return next; }
  const rev = (np: NodePath) => np.nodes.reverse().map(x => ({ ...x, ix: x.ox, iy: x.oy, ox: x.ix, oy: x.iy }));
  // Line them up as a ...→end1, start2→... chain.
  const a = n1 === 0 ? rev(next[c1]!) : next[c1]!.nodes, b = n2 === 0 ? next[c2]!.nodes : rev(next[c2]!);
  const merged: NodePath = { closed: false, nodes: [...a, ...b] };
  const keep = next.filter((_, i) => i !== c1 && i !== c2);
  keep.splice(Math.min(c1, c2), 0, merged);
  return keep;
}

/** Closes every open path among the picked points' paths. */
export function closePaths(paths: NodePath[], refs: Iterable<string>): NodePath[] {
  const next = clone(paths);
  for (const r of refs) { const p = next[parseRef(r)[0]]; if (p && p.nodes.length > 2) p.closed = true; }
  return next;
}

/** Draws on from an end point: a new point after it (or before it, at the start). Returns its ref. */
export function extendFrom(paths: NodePath[], ref: string, pt: PathNode): { paths: NodePath[]; ref: string } | null {
  const [ci, ni] = parseRef(ref);
  if (!isEnd(paths[ci], ni)) return null;
  const next = clone(paths), np = next[ci]!;
  if (ni === 0 && np.nodes.length > 1) {
    np.nodes.unshift({ ...pt, ix: pt.ox, iy: pt.oy, ox: pt.ix, oy: pt.iy });
    return { paths: next, ref: refOf(ci, 0) };
  }
  np.nodes.push(pt);
  return { paths: next, ref: refOf(ci, np.nodes.length - 1) };
}

/** Every point inside a rectangle given in path space. */
export function nodesInRect(paths: NodePath[], x1: number, y1: number, x2: number, y2: number, toView: (x: number, y: number) => [number, number] = (x, y) => [x, y]): string[] {
  const out: string[] = [];
  const lx = Math.min(x1, x2), hx = Math.max(x1, x2), ly = Math.min(y1, y2), hy = Math.max(y1, y2);
  paths.forEach((p, ci) => p.nodes.forEach((n, ni) => { const [x, y] = toView(n.x, n.y); if (x >= lx && x <= hx && y >= ly && y <= hy) out.push(refOf(ci, ni)); }));
  return out;
}
