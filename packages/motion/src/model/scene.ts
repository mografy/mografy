// Turns a document frame into the list of things to draw: groups carry their layers along, boolean
// groups become one outline, masks become clips. The editor, the video exporter, Lottie and SVGA all
// start from this list, so they agree on what a frame looks like.
import { arrowHeads } from './arrows.ts';
import type { Frame } from './engine.ts';
import { applyM, boxMatrix, contoursBounds, contoursOfD, ellipseContours, fixWinding, invert, multiply, polyContour, polygonPoints, rectContours, roundCorners, starPoints, transformContours, trimContours, type Bounds, type Matrix } from './geom.ts';
import { contoursToD, parsePath, scaleContours, type Contour } from './path.ts';
import type { BoolOp, Layer, LineCap, LineJoin, MotionDoc, Props } from './types.ts';

// ── The geometry kit (PathKit, Skia's path operations) ───────────────────────
/** Boolean operations and stroke outlines. Loaded on demand; drawing works without it, minus booleans. */
export interface Kit {
  op(a: string, b: string, op: BoolOp): string;
  stroke(d: string, o: { width: number; cap?: LineCap; join?: LineJoin; dash?: [number, number, number] }): string;
  simplify(d: string): string;
}
let kit: Kit | null = null;
const waiting = new Set<() => void>();
export const getKit = () => kit;
export function setKit(k: Kit | null) { kit = k; boolCache.clear(); for (const fn of waiting) fn(); }
/** Calls `fn` when the kit arrives (or changes). Returns a function that stops listening. */
export function onKit(fn: () => void): () => void { waiting.add(fn); return () => { waiting.delete(fn); }; }

/* eslint-disable @typescript-eslint/no-explicit-any */
/** Wraps a PathKit module (pathkit-wasm) as a Kit. */
export function wrapPathKit(PK: any): Kit {
  const OPS: Record<BoolOp, unknown> = { union: PK.PathOp.UNION, subtract: PK.PathOp.DIFFERENCE, intersect: PK.PathOp.INTERSECT, exclude: PK.PathOp.XOR };
  const CAPS: Record<LineCap, unknown> = { round: PK.StrokeCap.ROUND, butt: PK.StrokeCap.BUTT, square: PK.StrokeCap.SQUARE };
  const JOINS: Record<LineJoin, unknown> = { round: PK.StrokeJoin.ROUND, miter: PK.StrokeJoin.MITER, bevel: PK.StrokeJoin.BEVEL };
  return {
    op(a, b, op) {
      const pa = PK.FromSVGString(a), pb = PK.FromSVGString(b);
      const r = pa && pb ? PK.MakeFromOp(pa, pb, OPS[op]) : null;
      const out = r ? r.toSVGString() : a;
      pa?.delete(); pb?.delete(); r?.delete();
      return out;
    },
    stroke(d, o) {
      const p = PK.FromSVGString(d);
      if (!p) return '';
      if (o.dash && o.dash[0] > 0) p.dash(o.dash[0], Math.max(0.01, o.dash[1]), o.dash[2]);
      p.stroke({ width: o.width, miter_limit: 4, cap: CAPS[o.cap ?? 'round'], join: JOINS[o.join ?? 'round'] });
      p.simplify();
      const out = p.toSVGString();
      p.delete();
      return out;
    },
    simplify(d) {
      const p = PK.FromSVGString(d);
      if (!p) return d;
      p.simplify();
      const out = p.toSVGString();
      p.delete();
      return out;
    },
  };
}
/* eslint-enable @typescript-eslint/no-explicit-any */

// ── One layer's outline ──────────────────────────────────────────────────────
const geoCache = new Map<string, Contour[]>();
const remember = (key: string, make: () => Contour[]) => {
  let c = geoCache.get(key);
  if (!c) { c = make(); if (geoCache.size > 4000) geoCache.clear(); geoCache.set(key, c); }
  return c;
};
const n2 = (v: number) => Math.round(v * 100) / 100;

/** The path data a path layer draws right now: its animated shape if it has one, otherwise its own. */
export const pathData = (l: Layer, p: Props) => p.d || l.path?.d || '';

/** A layer's outline in its own box (0..w × 0..h). Text and groups have none. */
export function layerContours(l: Layer, p: Props): Contour[] {
  const w = n2(p.w), h = n2(p.h);
  switch (l.kind) {
    case 'rect': case 'image': case 'film': {
      const r: [number, number, number, number] = l.corners === 'each' ? [n2(p.rtl), n2(p.rtr), n2(p.rbr), n2(p.rbl)] : [n2(p.radius), n2(p.radius), n2(p.radius), n2(p.radius)];
      return remember(`r|${w}|${h}|${r.join(',')}|${n2(p.smooth)}`, () => rectContours(w, h, r, p.smooth));
    }
    case 'ellipse':
      return remember(`e|${w}|${h}|${n2(p.arcStart)}|${n2(p.arcSweep)}|${n2(p.inner)}`, () => ellipseContours(w, h, p.arcStart, p.arcSweep, p.inner));
    case 'polygon':
      return remember(`p|${w}|${h}|${Math.round(p.sides)}|${n2(p.radius)}`, () => roundCorners([polyContour(polygonPoints(w, h, p.sides))], p.radius));
    case 'star':
      return remember(`s|${w}|${h}|${Math.round(p.sides)}|${n2(p.inner)}|${n2(p.radius)}`, () => roundCorners([polyContour(starPoints(w, h, p.sides, p.inner))], p.radius));
    case 'path': {
      const d = pathData(l, p), vw = l.path?.vw || 100, vh = l.path?.vh || 100;
      if (!d) return [];
      return remember(`d|${w}|${h}|${vw}|${vh}|${n2(p.radius)}|${d}`, () => roundCorners(scaleContours(contoursOfD(d), w / vw, h / vh), p.radius));
    }
    default: return [];
  }
}

// ── Groups carry their layers ────────────────────────────────────────────────
// A group that stretches (`stretch`) squashes its layers unevenly, which a layer's own x / y / rotation / scale
// cannot say. Such a layer keeps the closest props it can have, and the rest of the change is kept here as a
// matrix to apply on top: `placeMatrix` is where the layer really is.
const stretched = new WeakMap<Props, Matrix>();
/** The extra matrix a stretching group puts on a layer's props, if any (canvas space, applied after the box). */
export const stretchOf = (p: Props): Matrix | undefined => stretched.get(p);
/** Box → canvas for a flattened layer, with any group stretch. Use this wherever a flattened layer is placed. */
export const placeMatrix = (p: Props, pre: Matrix | undefined = stretched.get(p)): Matrix => (pre ? multiply(pre, boxMatrix(p)) : boxMatrix(p));
const isEven = (m: Matrix) => { const k = Math.abs(m[0]) + Math.abs(m[1]) + Math.abs(m[2]) + Math.abs(m[3]) || 1; return Math.abs(m[0] - m[3]) < 1e-9 * k && Math.abs(m[1] + m[2]) < 1e-9 * k; };

function carry(p: Props, m: Matrix | null, opacity: number): Props {
  if (!m && opacity === 1) return p;
  const out = { ...p };
  if (m) {
    // The pivot travels with the group; the layer turns about it.
    const ax = (p.pivotX ?? 0.5) * p.w, ay = (p.pivotY ?? 0.5) * p.h, [cx, cy] = applyM(m, p.x + ax, p.y + ay);
    out.x = cx - ax; out.y = cy - ay;
    out.rotation = p.rotation + (Math.atan2(m[1], m[0]) * 180) / Math.PI;
    if (isEven(m)) out.scale = p.scale * Math.hypot(m[0], m[1]);
    else {
      // Uneven: the props take the turn and the average size, the matrix on top takes the rest.
      const det = m[0] * m[3] - m[1] * m[2];
      out.scale = p.scale * Math.sqrt(Math.abs(det));
      if (out.scale > 1e-6) stretched.set(out, multiply(multiply(m, boxMatrix(p)), invert(boxMatrix(out))));
    }
  }
  out.opacity = p.opacity * opacity;
  return out;
}
// ── On stage: a layer's in and out time ──────────────────────────────────────
const frameTimes = new WeakMap<Frame, number>();
/** The moment a frame shows, when it was sampled from the timeline (a frame put together by hand has none). */
export const frameTime = (f: Frame): number | undefined => frameTimes.get(f);
/** Says which moment a frame shows, so layers with an in / out time know whether they are on stage. */
export const stampFrame = (f: Frame, t: number | undefined): Frame => { if (t !== undefined) frameTimes.set(f, t); return f; };
/** Whether a layer is on stage at `t` by its own in / out time (the groups above it have a say too). */
export const onStage = (l: { in?: number; out?: number }, t: number | undefined): boolean =>
  t === undefined || ((l.in === undefined || t >= l.in - 1e-6) && (l.out === undefined || t < l.out - 1e-6));
const timed = (doc: MotionDoc) => doc.layers.some(l => l.in !== undefined || l.out !== undefined || l.wiggle?.length);
/** What a layer's wiggle adds at `t`: nothing when it has none, when the moment is unknown, or at no strength. */
export function wiggleAt(l: Layer, p: Props, t: number | undefined): { x: number; y: number; rotation: number } | null {
  if (!l.wiggle?.length || t === undefined) return null;
  const k = (p.wiggle ?? 100) / 100;
  if (Math.abs(k) < 1e-6) return null;
  const add = { x: 0, y: 0, rotation: 0 };
  for (const w of l.wiggle) {
    if (!w.amp || (w.from !== undefined && t < w.from - 1e-6) || (w.to !== undefined && t >= w.to - 1e-6)) continue;
    add[w.prop] += w.amp * k * Math.sin(2 * Math.PI * (w.freq * t + (w.phase ?? 0)));
  }
  return add.x || add.y || add.rotation ? add : null;
}
const shaken = (l: Layer, p: Props, t: number | undefined): Props => { const w = wiggleAt(l, p, t); return w ? { ...p, x: p.x + w.x, y: p.y + w.y, rotation: p.rotation + w.rotation } : p; };

const sameBox = (a: Props, b: Props) => a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h && a.rotation === b.rotation && a.scale === b.scale;

/**
 * Where every group has taken its layers at this frame: the matrix from a layer's own (resting) coordinates
 * to the canvas, and the opacity handed down. `m` is null when nothing above the layer has moved.
 */
export function groupWorld(doc: MotionDoc, frame: Frame): (id: string | undefined) => { m: Matrix | null; o: number } {
  const byId = new Map(doc.layers.map(l => [l.id, l]));
  const t = frameTime(frame);
  const memo = new Map<string, { m: Matrix | null; o: number }>();
  const world = (id: string | undefined): { m: Matrix | null; o: number } => {
    if (!id) return { m: null, o: 1 };
    let w = memo.get(id);
    if (w) return w;
    const g = byId.get(id);
    if (!g) return { m: null, o: 1 };
    memo.set(id, { m: null, o: 1 });
    const up = world(g.parent), p = shaken(g, frame[id] ?? g.base, t);
    let own: Matrix | null = null;
    if (!sameBox(p, g.base)) {
      if (g.stretch && g.base.w > 0 && g.base.h > 0) {
        // A stretching group: x and y move its pivot, rotation and scale turn about it, and a wider or taller box
        // stretches what is inside around that same pivot (so width and height never move the pivot).
        const b = g.base, sx = p.w / b.w, sy = p.h / b.h, px = (p.pivotX ?? 0.5) * b.w, py = (p.pivotY ?? 0.5) * b.h;
        const rest = boxMatrix({ ...p, w: b.w, h: b.h });
        own = multiply(sx === 1 && sy === 1 ? rest : multiply(rest, [sx, 0, 0, sy, px - sx * px, py - sy * py]), invert(boxMatrix(b)));
      } else own = multiply(boxMatrix(p), invert(boxMatrix(g.base)));
    }
    // A group that is off stage takes everything inside it off stage.
    w = { m: up.m && own ? multiply(up.m, own) : up.m ?? own, o: onStage(g, t) ? up.o * p.opacity : 0 };
    memo.set(id, w);
    return w;
  };
  return world;
}

/**
 * A frame with every group's motion and opacity applied to the layers inside it. Layers keep canvas
 * coordinates, so a group moves them by the difference between where its box is now and where it rests.
 */
export function flattenFrame(doc: MotionDoc, frame: Frame): Frame {
  const t = frameTime(frame), clock = t !== undefined && timed(doc);
  if (!doc.layers.some(l => l.parent) && !clock) return frame;
  const world = groupWorld(doc, frame);
  const out: Frame = {};
  for (const l of doc.layers) {
    // Off stage (before its in time, or from its out time on): it is there, at no opacity.
    const p0 = shaken(l, frame[l.id] ?? l.base, t), p = clock && !onStage(l, t) ? { ...p0, opacity: 0 } : p0;
    if (!l.parent) { out[l.id] = p; continue; }
    const w = world(l.parent);
    // A group's own opacity is handed down to its layers, not applied to the group itself.
    out[l.id] = carry(p, w.m, l.kind === 'group' && !l.op ? 1 : w.o);
  }
  return stampFrame(out, t);
}

// ── The scene ────────────────────────────────────────────────────────────────
export interface Item {
  layer: Layer;
  p: Props;
  /** The outline in the layer's own box; null for text and images without corners. */
  geo: Contour[] | null;
  /** Mask outlines in canvas space; the item only shows inside all of them. */
  clips: Contour[][];
  /** Inside a glass group: the group is the glass, so the layer's own glass is off. */
  inGlass?: boolean;
  /** Set when a stretching group squashes the layer: the matrix to apply on top of the box matrix of `p`. */
  pre?: Matrix;
}
/** Box → canvas for an item (its props plus any group stretch). */
export const itemMatrix = (it: Item): Matrix => placeMatrix(it.p, it.pre);

const boolCache = new Map<string, Contour[]>();
function combine(parts: Contour[][], op: BoolOp): Contour[] {
  const live = parts.filter(p => p.length);
  if (!live.length || (op !== 'union' && op !== 'exclude' && !parts[0]?.length)) return [];
  if (live.length === 1 && op !== 'intersect') return live[0]!;
  const ds = parts.map(p => contoursToD(p.map(c => (c.closed ? c : { ...c, closed: true }))));
  const key = `${op}\n${ds.join('\n')}`;
  let out = boolCache.get(key);
  if (out) return out;
  if (!kit) return op === 'union' ? live.flat() : parts[0]!;
  let acc = ds[0]!;
  for (let i = 1; i < ds.length; i++) acc = kit.op(acc, ds[i]!, op);
  try { out = fixWinding(parsePath(acc)); } catch { out = []; }
  if (boolCache.size > 600) boolCache.clear();
  boolCache.set(key, out);
  return out;
}

const boxRect = (p: Props): Contour[] => rectContours(p.w, p.h, [0, 0, 0, 0]);

// ── Geometry caches ──────────────────────────────────────────────────────────
// A layer object stays the same until that layer is edited (an edit copies what it touches), so while a
// timeline plays, layers that do not move reuse their outlines and boolean groups of still shapes skip the
// boolean work entirely. The signature holds every prop the outline depends on.
const GEO_KEYS = ['x', 'y', 'w', 'h', 'rotation', 'scale', 'pivotX', 'pivotY', 'radius', 'smooth', 'rtl', 'rtr', 'rbr', 'rbl', 'sides', 'inner', 'arcStart', 'arcSweep', 'd'] as const;
const geoSig = (p: Props) => { let s = ''; for (const k of GEO_KEYS) s += p[k] + ','; return s; };
const placedCache = new WeakMap<Layer, { sig: string; out: Contour[] }>();
const localCache = new WeakMap<Layer, { sig: string; out: Contour[] }>();
function localContours(l: Layer, p: Props): Contour[] {
  const sig = `${l.kind}|${l.corners ?? ''}|${l.path ? `${l.path.vw}x${l.path.vh}:${l.path.d.length}` : ''}|${geoSig(p)}`, hit = localCache.get(l);
  if (hit && hit.sig === sig) return hit.out;
  const out = layerContours(l, p);
  localCache.set(l, { sig, out });
  return out;
}

/** Everything a frame draws, bottom first. `frame` is the raw frame (group motion not applied yet). */
export function buildScene(doc: MotionDoc, frame: Frame): Item[] {
  const flat = flattenFrame(doc, frame);
  const kids = new Map<string | undefined, Layer[]>();
  for (const l of doc.layers) { const a = kids.get(l.parent); if (a) a.push(l); else kids.set(l.parent, [l]); }
  const propsOf = (l: Layer) => flat[l.id] ?? l.base;
  /** A layer's outline on the canvas, with a signature of everything it depends on (see `placedCache`). */
  const placed = (l: Layer): { sig: string; out: Contour[] } => {
    const p = propsOf(l);
    if (l.kind === 'group') {
      const parts = (kids.get(l.id) ?? []).filter(k => !k.hidden).map(placed);
      const sig = `${l.op ?? ''}(${parts.map(x => x.sig).join(';')})`;
      const hit = placedCache.get(l);
      if (hit && hit.sig === sig) return hit;
      const out = l.op ? combine(parts.map(x => x.out), l.op) : parts.flatMap(x => x.out);
      const entry = { sig, out };
      // A boolean drawn before the geometry kit arrived is a stand-in; keep it out of the cache.
      if (!l.op || kit) placedCache.set(l, entry);
      return entry;
    }
    const pre = stretched.get(p);
    const sig = `${l.kind}|${l.corners ?? ''}|${l.path ? `${l.path.vw}x${l.path.vh}:${l.path.d.length}` : ''}|${geoSig(p)}${pre ? '|' + pre.join(',') : ''}`;
    const hit = placedCache.get(l);
    if (hit && hit.sig === sig) return hit;
    const geo = l.kind === 'text' ? boxRect(p) : localContours(l, p);
    const entry = { sig, out: transformContours(geo, placeMatrix(p, pre)) };
    placedCache.set(l, entry);
    return entry;
  };
  const onCanvas = (l: Layer): Contour[] => placed(l).out;
  const items: Item[] = [];
  // Glass groups are one surface: the outline of every shape inside, which melt together where they meet.
  const shapesOf = (l: Layer): Contour[] => (kids.get(l.id) ?? []).filter(k => !k.hidden && !k.mask && k.kind !== 'text' && k.kind !== 'image').flatMap(k => (k.kind === 'group' && !k.op ? shapesOf(k) : onCanvas(k)));
  const walk = (parent: string | undefined, clipsIn: Contour[][], inGlass: boolean) => {
    let clips = clipsIn;
    for (const l of kids.get(parent) ?? []) {
      if (l.hidden) continue;
      const p = propsOf(l), pre = stretched.get(p);
      const flag = { ...(inGlass ? { inGlass: true } : {}), ...(pre ? { pre } : {}) };
      if (l.mask) { clips = [...clips, onCanvas(l)]; continue; }
      if (l.kind === 'group') {
        if (l.op) items.push({ layer: l, p, geo: transformContours(onCanvas(l), invert(placeMatrix(p, pre))), clips, ...flag });
        else {
          const container = !!l.glass && !inGlass;
          if (container) { const geo = shapesOf(l); if (geo.length) items.push({ layer: l, p, geo: transformContours(geo, invert(placeMatrix(p, pre))), clips, ...(pre ? { pre } : {}) }); }
          walk(l.id, clips, inGlass || container);
        }
      } else items.push({ layer: l, p, geo: l.kind === 'text' ? null : localContours(l, p), clips, ...flag });
    }
  };
  walk(undefined, [], false);
  return items;
}

/** One layer's item (its outline with groups and booleans resolved), or null when it draws nothing itself. */
export function itemOf(doc: MotionDoc, frame: Frame, id: string): Item | null {
  return buildScene(doc, frame).find(i => i.layer.id === id) ?? null;
}

// ── Strokes as outlines (exporters and "outline stroke") ─────────────────────
/** The part of the outline the stroke follows: all of it, or the trimmed piece. */
export function strokeSource(geo: Contour[], p: Props): Contour[] {
  if (p.trimStart <= 0 && p.trimEnd >= 100 && !p.trimOffset) return geo;
  return trimContours(geo, p.trimStart / 100, p.trimEnd / 100, p.trimOffset / 100);
}
/** The stroke as a filled outline, in the layer's own box. Needs the kit; null without it. */
export function strokeOutline(l: Layer, p: Props, geo: Contour[]): Contour[] | null {
  if (!kit || p.strokeWidth <= 0) return null;
  const src = strokeSource(geo, p);
  if (!src.length) return [];
  const align = l.strokeAlign ?? 'center', d = contoursToD(src);
  const dash: [number, number, number] | undefined = p.dash > 0 ? [p.dash, p.gap > 0 ? p.gap : p.dash, p.dashOffset] : undefined;
  let out = kit.stroke(d, { width: align === 'center' ? p.strokeWidth : p.strokeWidth * 2, cap: l.cap, join: l.join, dash });
  if (align !== 'center') out = kit.op(out, contoursToD(geo), align === 'inside' ? 'intersect' : 'subtract');
  const heads = arrowHeads(src, l.arrowStart, l.arrowEnd, p.strokeWidth);
  if (heads.length) out = kit.op(out, contoursToD(heads), 'union');
  try { return fixWinding(parsePath(out)); } catch { return []; }
}

/** How far a layer's paint reaches beyond its outline, in its own units: stroke, shadow and blur. */
export function paintReach(l: Layer, p: Props): number {
  const align = l.strokeAlign ?? 'center';
  const stroke = p.strokeWidth > 0 ? (align === 'inside' ? 0 : align === 'outside' ? p.strokeWidth : p.strokeWidth / 2) * (l.join === 'miter' ? 4 : 1) * (l.arrowStart || l.arrowEnd ? 8 : 1) : 0;
  const shadow = p.shadow !== 'transparent' ? Math.max(Math.abs(p.shadowX), Math.abs(p.shadowY)) + p.shadowBlur * 1.5 : 0;
  return Math.max(stroke, shadow) + p.blur * 3;
}

/** The canvas box an item can paint into. */
export function itemBounds(it: Item): Bounds {
  const m = itemMatrix(it), local: Bounds = (it.geo && contoursBounds(it.geo)) || { x: 0, y: 0, w: it.p.w, h: it.p.h };
  const r = paintReach(it.layer, it.p);
  const pts = [[local.x - r, local.y - r], [local.x + local.w + r, local.y - r], [local.x + local.w + r, local.y + local.h + r], [local.x - r, local.y + local.h + r]].map(([x, y]) => applyM(m, x!, y!));
  const xs = pts.map(q => q[0]), ys = pts.map(q => q[1]);
  const x = Math.min(...xs), y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}
