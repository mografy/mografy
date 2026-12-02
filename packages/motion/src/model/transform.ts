// Transforms on whole selections: flipping, scaling everything (strokes, corners, type and effects
// included), and resizing or turning several layers together as if they were one box.
import { ancestors, descendants, settle, writeLayerProp } from './doc.ts';
import type { Frame } from './engine.ts';
import { contoursOfD, contoursToCompactD, transformContours } from './geom.ts';
import { formatPaints, parsePaints } from './paint.ts';
import { trackOf, type WriteCtx } from './timeline.ts';
import type { Layer, MotionDoc, PropKey, Props } from './types.ts';

export interface Box { x: number; y: number; w: number; h: number }
const r3 = (v: number) => +v.toFixed(3);
const mapTrack = (d: MotionDoc, id: string, key: PropKey, fn: (v: number | string) => number | string) => { for (const k of trackOf(d, id, key) ?? []) k.v = fn(k.v); };

/** Whole branches only: a layer picked along with its group is covered by the group. */
export const topsOf = (d: MotionDoc, ids: string[]) => d.layers.filter(l => ids.includes(l.id) && !ancestors(d, l.id).some(a => ids.includes(a.id)));

// ── Flip ─────────────────────────────────────────────────────────────────────
const mirrorD = (d: string, axis: 'x' | 'y', vw: number, vh: number) => contoursToCompactD(transformContours(contoursOfD(d), axis === 'x' ? [-1, 0, 0, 1, vw, 0] : [1, 0, 0, -1, 0, vh]));
const mirrorPaint = (v: string, axis: 'x' | 'y') => {
  if (!/\(/.test(v)) return v;
  return formatPaints(parsePaints(v).map(p => (p.type === 'solid' ? p : { ...p, a: axis === 'x' ? [1 - p.a[0], p.a[1]] : [p.a[0], 1 - p.a[1]], b: axis === 'x' ? [1 - p.b[0], p.b[1]] : [p.b[0], 1 - p.b[1]] })));
};

/** Mirrors one layer inside its own box. Returns false for what cannot mirror (text, pictures). */
function flipOwn(d: MotionDoc, l: Layer, axis: 'x' | 'y'): boolean {
  if (l.kind === 'text' || l.kind === 'image') return false;
  const p = l.base;
  // Turning the other way: a layer mirrored on the canvas has its rotation reversed.
  p.rotation = r3(-p.rotation); mapTrack(d, l.id, 'rotation', v => r3(-(v as number)));
  for (const k of ['fill', 'stroke'] as const) { p[k] = mirrorPaint(p[k], axis); mapTrack(d, l.id, k, v => mirrorPaint(v as string, axis)); }
  if (l.kind === 'group') return true;
  if (l.kind === 'path' && l.path) {
    l.path = { ...l.path, d: mirrorD(l.path.d, axis, l.path.vw, l.path.vh) };
    if (p.d) p.d = mirrorD(p.d, axis, l.path.vw, l.path.vh);
    mapTrack(d, l.id, 'd', v => mirrorD(v as string, axis, l.path!.vw, l.path!.vh));
  } else if (l.kind === 'rect') {
    const swap = axis === 'x' ? [['rtl', 'rtr'], ['rbl', 'rbr']] : [['rtl', 'rbl'], ['rtr', 'rbr']];
    for (const [a, b] of swap as [keyof Props, keyof Props][]) { const t = p[a]; (p as never as Record<string, unknown>)[a] = p[b]; (p as never as Record<string, unknown>)[b] = t; }
  } else if (l.kind === 'ellipse' && (p.arcSweep < 360 || trackOf(d, l.id, 'arcStart')?.length)) {
    // Angles run clockwise from 12 o'clock: mirroring left-right reverses them, top-bottom turns them around 180°.
    const mirror = (s: number, w: number) => (axis === 'x' ? -s - w : 180 - s - w);
    p.arcStart = r3(mirror(p.arcStart, p.arcSweep));
  } else if ((l.kind === 'polygon' || l.kind === 'star') && axis === 'y') {
    // Regular shapes point up: upside down is half a turn plus a mirror, and the mirror changes nothing.
    p.rotation = r3(p.rotation + 180); mapTrack(d, l.id, 'rotation', v => r3((v as number) + 180));
  }
  return true;
}

/**
 * Flips the picked layers across the middle of their combined box (one layer: its own middle).
 * Returns the names of layers that could not flip.
 */
export function flipLayers(d: MotionDoc, frame: Frame, ids: string[], axis: 'x' | 'y'): string[] {
  const tops = topsOf(d, ids).filter(l => !l.locked);
  if (!tops.length) return [];
  const boxes = tops.map(l => frame[l.id] ?? l.base);
  const lo = Math.min(...boxes.map(b => (axis === 'x' ? b.x : b.y))), hi = Math.max(...boxes.map(b => (axis === 'x' ? b.x + b.w : b.y + b.h))), mid = (lo + hi) / 2;
  const all = tops.flatMap(t => [t, ...descendants(d, t.id)]);
  const cant = all.filter(l => l.kind === 'text' || l.kind === 'image').map(l => l.name);
  if (cant.length) return cant;
  for (const l of all) {
    // Every layer's centre mirrors across the line; its own shape mirrors in place.
    const key = axis === 'x' ? 'x' : 'y', size = axis === 'x' ? l.base.w : l.base.h;
    l.base[key] = r3(2 * mid - l.base[key] - size);
    mapTrack(d, l.id, key, v => r3(2 * mid - (v as number) - size));
    flipOwn(d, l, axis);
  }
  settle(d);
  return [];
}

// ── Scale everything ─────────────────────────────────────────────────────────
/** Props measured in px that grow with the layer when scaling "everything". */
const SIZE_KEYS: PropKey[] = ['strokeWidth', 'radius', 'rtl', 'rtr', 'rbr', 'rbl', 'dash', 'gap', 'dashOffset', 'blur', 'shadowX', 'shadowY', 'shadowBlur', 'insetX', 'insetY', 'insetBlur', 'glassBlur', 'glassRefract', 'glassDepth', 'glassMelt'];

/**
 * Scales layers by `k` about the point (ax, ay): boxes, positions, stroke weights, corners,
 * type sizes, shadows and glass all grow together, like scaling a picture.
 */
export function scaleLayers(d: MotionDoc, ids: string[], k: number, ax: number, ay: number) {
  if (!(k > 0) || Math.abs(k - 1) < 1e-6) return;
  const all = topsOf(d, ids).filter(l => !l.locked).flatMap(t => [t, ...descendants(d, t.id)]);
  for (const l of all) {
    const p = l.base;
    const cx = p.x + p.w / 2, cy = p.y + p.h / 2;
    const ncx = ax + (cx - ax) * k, ncy = ay + (cy - ay) * k;
    const w0 = p.w, h0 = p.h;
    mapTrack(d, l.id, 'x', v => r3(ax + ((v as number) + w0 / 2 - ax) * k - (w0 * k) / 2));
    mapTrack(d, l.id, 'y', v => r3(ay + ((v as number) + h0 / 2 - ay) * k - (h0 * k) / 2));
    p.w = r3(p.w * k); p.h = r3(p.h * k);
    p.x = r3(ncx - p.w / 2); p.y = r3(ncy - p.h / 2);
    mapTrack(d, l.id, 'w', v => r3((v as number) * k)); mapTrack(d, l.id, 'h', v => r3((v as number) * k));
    for (const key of SIZE_KEYS) { (p as never as Record<string, number>)[key] = r3((p[key] as number) * k); mapTrack(d, l.id, key, v => r3((v as number) * k)); }
    if (l.text) { l.text.size = +(l.text.size * k).toFixed(2); if (l.text.spacing) l.text.spacing = +(l.text.spacing * k).toFixed(2); }
  }
  settle(d);
}

// ── Several layers as one box ────────────────────────────────────────────────
/** Resizes the picked layers as if they were one box going from `from` to `to`. */
export function resizeMany(d: MotionDoc, ctx: WriteCtx, frame: Frame, ids: string[], from: Box, to: Box) {
  const sx = to.w / Math.max(0.01, from.w), sy = to.h / Math.max(0.01, from.h);
  for (const l of topsOf(d, ids).filter(x => !x.locked)) {
    const p = frame[l.id] ?? l.base;
    // The layer's own axes: a quarter turn swaps which way it gets wider.
    const quarter = Math.abs(Math.round(p.rotation / 90)) % 2 === 1, kw = quarter ? sy : sx, kh = quarter ? sx : sy;
    const cx = p.x + p.w / 2, cy = p.y + p.h / 2;
    const ncx = to.x + (cx - from.x) * sx, ncy = to.y + (cy - from.y) * sy;
    const w = r3(Math.max(0.5, p.w * kw)), h = r3(Math.max(0.5, p.h * kh));
    if (Math.abs(w - p.w) > 1e-3) writeLayerProp(d, ctx, l.id, 'w', w);
    if (Math.abs(h - p.h) > 1e-3) writeLayerProp(d, ctx, l.id, 'h', h);
    writeLayerProp(d, ctx, l.id, 'x', r3(ncx - w / 2));
    writeLayerProp(d, ctx, l.id, 'y', r3(ncy - h / 2));
  }
}

/** Turns the picked layers by `deg` about (cx, cy): each moves around the point and turns by the same amount. */
export function rotateMany(d: MotionDoc, ctx: WriteCtx, frame: Frame, ids: string[], deg: number, cx: number, cy: number) {
  const a = (deg * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a);
  for (const l of topsOf(d, ids).filter(x => !x.locked)) {
    const p = frame[l.id] ?? l.base, lx = p.x + p.w / 2 - cx, ly = p.y + p.h / 2 - cy;
    const nx = cx + lx * cos - ly * sin, ny = cy + lx * sin + ly * cos;
    writeLayerProp(d, ctx, l.id, 'rotation', r3(p.rotation + deg));
    writeLayerProp(d, ctx, l.id, 'x', r3(nx - p.w / 2));
    writeLayerProp(d, ctx, l.id, 'y', r3(ny - p.h / 2));
  }
}
