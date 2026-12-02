// Edits that change what a layer is: turning shapes into paths, outlining strokes, editing points,
// lining layers up. They work on a draft document (inside an undo step).
import { boxCorners, descendants, layer, orderLayers, uid } from './doc.ts';
import type { Frame } from './engine.ts';
import { applyM, boxMatrix, contoursBounds, contoursToCompactD, multiply, transformContours, type Matrix } from './geom.ts';
import { scaleContours, type Contour } from './path.ts';
import { contoursOfD } from './geom.ts';
import { parseColor } from './color.ts';
import { paintColor, paintIsEmpty } from './paint.ts';
import { buildScene, layerContours, pathData, strokeOutline } from './scene.ts';
import { trackOf } from './timeline.ts';
import { lineHeightOf, textLines } from './text.ts';
import { DEFAULT_PROPS, GLASS_KEYS, type Layer, type MotionDoc, type PropKey, type Props } from './types.ts';

const r2 = (v: number) => +v.toFixed(2);

/** A box and path that draw `geo` (given in the box of `base`) exactly where it is now. */
export function boxFromLocal(base: Props, geo: Contour[]): { path: { d: string; vw: number; vh: number }; x: number; y: number; w: number; h: number } | null {
  const b = contoursBounds(geo);
  if (!b) return null;
  const w = Math.max(0.01, r2(b.w)), h = Math.max(0.01, r2(b.h));
  const [cx, cy] = applyM(boxMatrix(base), b.x + b.w / 2, b.y + b.h / 2);
  const d = contoursToCompactD(transformContours(geo, [1, 0, 0, 1, -b.x, -b.y]));
  return { path: { d, vw: w, vh: h }, x: r2(cx - w / 2), y: r2(cy - h / 2), w, h };
}

function shiftKeys(doc: MotionDoc, id: string, dx: number, dy: number) {
  for (const k of trackOf(doc, id, 'x') ?? []) k.v = r2((k.v as number) + dx);
  for (const k of trackOf(doc, id, 'y') ?? []) k.v = r2((k.v as number) + dy);
}
const dropTracks = (doc: MotionDoc, id: string, keys: PropKey[]) => { const tr = doc.timeline.tracks[id]; if (!tr) return; for (const k of keys) delete tr[k]; if (!Object.keys(tr).length) delete doc.timeline.tracks[id]; };
const SHAPE_KEYS: PropKey[] = ['radius', 'smooth', 'rtl', 'rtr', 'rbr', 'rbl', 'sides', 'inner', 'arcStart', 'arcSweep', 'd'];

/**
 * Turns a shape (or a boolean group) into a plain path with the outline it shows in `frame`.
 * Returns the id of the path layer, or null when the layer has no outline.
 */
export function toPath(doc: MotionDoc, frame: Frame, id: string): string | null {
  const l = doc.layers.find(x => x.id === id);
  if (!l) return null;
  if (l.kind === 'path' && !l.base.d && !(l.base.radius > 0)) return id;
  const item = buildScene(doc, frame).find(i => i.layer.id === id);
  const geo = item?.geo;
  if (!item || !geo?.length || l.kind === 'text' || l.kind === 'image') return null;
  // What the layer shows right now becomes its shape; position keyframes keep their offsets.
  const fit = boxFromLocal(item.p, geo);
  if (!fit) return null;
  if (l.kind === 'group') {
    const gone = new Set(descendants(doc, id).map(x => x.id));
    doc.layers = doc.layers.filter(x => !gone.has(x.id));
    for (const g of gone) { delete doc.timeline.tracks[g]; for (const s of doc.states) delete s.overrides[g]; }
    delete l.op;
    dropTracks(doc, id, ['x', 'y', 'rotation', 'scale']);
    Object.assign(l.base, { x: fit.x, y: fit.y, rotation: r2(item.p.rotation), scale: item.p.scale });
  } else {
    const dx = fit.x - item.p.x, dy = fit.y - item.p.y;
    shiftKeys(doc, id, dx, dy);
    l.base.x = r2(l.base.x + dx); l.base.y = r2(l.base.y + dy);
  }
  l.kind = 'path'; l.path = fit.path;
  l.base.w = fit.w; l.base.h = fit.h;
  for (const k of SHAPE_KEYS) (l.base as unknown as Record<string, number | string>)[k] = DEFAULT_PROPS[k];
  delete l.corners;
  dropTracks(doc, id, [...SHAPE_KEYS, 'w', 'h']);
  return id;
}

/** Turns a layer's stroke into a shape of its own, right above it. Needs the geometry kit. */
export function outlineStroke(doc: MotionDoc, frame: Frame, id: string): string | null {
  const l = doc.layers.find(x => x.id === id);
  const item = buildScene(doc, frame).find(i => i.layer.id === id);
  if (!l || !item?.geo?.length || !(item.p.strokeWidth > 0)) return null;
  const out = strokeOutline(l, item.p, item.geo);
  if (!out?.length) return null;
  const fit = boxFromLocal(item.p, out);
  if (!fit) return null;
  const s = layer('path', `${l.name} stroke`, { x: fit.x, y: fit.y, w: fit.w, h: fit.h, rotation: item.p.rotation, scale: item.p.scale, opacity: l.base.opacity, fill: item.p.stroke }, { path: fit.path, id: uid('l') });
  if (l.parent) s.parent = l.parent;
  l.base.strokeWidth = 0; l.base.stroke = 'transparent';
  dropTracks(doc, id, ['stroke', 'strokeWidth', 'dash', 'gap', 'dashOffset', 'trimStart', 'trimEnd', 'trimOffset']);
  doc.layers.splice(doc.layers.indexOf(l) + 1, 0, s);
  return s.id;
}

/**
 * Turns a text layer into a path of its glyph outlines (`d` is in the layer's own box, from textOutlineD).
 * It keeps its place, paint and effects; size keyframes are dropped because they sized the text box.
 */
export function textToPath(doc: MotionDoc, id: string, d: string): string | null {
  const l = doc.layers.find(x => x.id === id);
  if (!l || l.kind !== 'text' || !d.trim()) return null;
  const fit = boxFromLocal(l.base, contoursOfD(d));
  if (!fit) return null;
  const dx = fit.x - l.base.x, dy = fit.y - l.base.y;
  // Keep each animated position's offset, and turn about the same point as before.
  shiftKeys(doc, id, dx, dy);
  l.kind = 'path'; l.path = fit.path; delete l.text;
  Object.assign(l.base, { x: fit.x, y: fit.y, w: fit.w, h: fit.h });
  dropTracks(doc, id, ['w', 'h']);
  return id;
}

// ── Editing a path's points ──────────────────────────────────────────────────
/** Path space (the `vw` × `vh` box the path data is written in) → canvas. */
export function pathMatrix(l: Layer, p: Props): Matrix {
  const vw = l.path?.vw || 100, vh = l.path?.vh || 100;
  return multiply(boxMatrix(p), [p.w / vw, 0, 0, p.h / vh, 0, 0]);
}
export const pathAnimated = (doc: MotionDoc, id: string) => !!trackOf(doc, id, 'd')?.length;

/**
 * After its points moved, make a path's box hug its outline again without anything moving on the canvas.
 * A path whose shape or box animates keeps its box: the keyframes are written in it.
 */
export function fitPathBox(doc: MotionDoc, id: string) {
  const l = doc.layers.find(x => x.id === id);
  if (!l || l.kind !== 'path' || !l.path || l.base.d) return;
  if ((['d', 'x', 'y', 'w', 'h'] as const).some(k => trackOf(doc, id, k)?.length)) return;
  const local = scaleContours(contoursOfD(l.path.d), l.base.w / l.path.vw, l.base.h / l.path.vh);
  const fit = boxFromLocal(l.base, local);
  if (!fit) return;
  l.path = fit.path;
  Object.assign(l.base, { x: fit.x, y: fit.y, w: fit.w, h: fit.h });
}
/** The path data a path layer shows in `p`, for editing. */
export const editableD = (l: Layer, p: Props) => pathData(l, p);

// ── Lining layers up ─────────────────────────────────────────────────────────
export type AlignMode = 'left' | 'centerX' | 'right' | 'top' | 'centerY' | 'bottom';
export interface Box { x: number; y: number; w: number; h: number }
/** The upright box a layer covers on the canvas. */
export function visualBox(p: Props): Box {
  const c = boxCorners(p), xs = c.map(q => q[0]), ys = c.map(q => q[1]);
  const x = Math.min(...xs), y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}
export function unionBox(boxes: Box[]): Box {
  const x = Math.min(...boxes.map(b => b.x)), y = Math.min(...boxes.map(b => b.y));
  return { x, y, w: Math.max(...boxes.map(b => b.x + b.w)) - x, h: Math.max(...boxes.map(b => b.y + b.h)) - y };
}
/** How far each layer has to move to line up. One layer lines up with the canvas, several with each other. */
export function alignMoves(boxes: Record<string, Box>, mode: AlignMode, canvas: Box): Record<string, { dx: number; dy: number }> {
  const ids = Object.keys(boxes), to = ids.length > 1 ? unionBox(ids.map(i => boxes[i]!)) : canvas;
  const out: Record<string, { dx: number; dy: number }> = {};
  for (const id of ids) {
    const b = boxes[id]!;
    out[id] = {
      dx: mode === 'left' ? to.x - b.x : mode === 'centerX' ? to.x + to.w / 2 - (b.x + b.w / 2) : mode === 'right' ? to.x + to.w - (b.x + b.w) : 0,
      dy: mode === 'top' ? to.y - b.y : mode === 'centerY' ? to.y + to.h / 2 - (b.y + b.h / 2) : mode === 'bottom' ? to.y + to.h - (b.y + b.h) : 0,
    };
  }
  return out;
}
/** Even gaps between three or more layers along one axis; the outer two stay where they are. */
export function distributeMoves(boxes: Record<string, Box>, axis: 'x' | 'y'): Record<string, { dx: number; dy: number }> {
  const size = axis === 'x' ? 'w' : 'h';
  const ids = Object.keys(boxes).sort((a, b) => boxes[a]![axis] + boxes[a]![size] / 2 - (boxes[b]![axis] + boxes[b]![size] / 2));
  const out: Record<string, { dx: number; dy: number }> = {};
  if (ids.length < 3) return out;
  const first = boxes[ids[0]!]!, last = boxes[ids[ids.length - 1]!]!;
  const total = ids.reduce((n, i) => n + boxes[i]![size], 0), gap = (last[axis] + last[size] - first[axis] - total) / (ids.length - 1);
  let at = first[axis];
  for (const id of ids) {
    const b = boxes[id]!, d = at - b[axis];
    out[id] = axis === 'x' ? { dx: d, dy: 0 } : { dx: 0, dy: d };
    at += b[size] + gap;
  }
  return out;
}
/** The outline of a layer on the canvas, for outlines and hover highlights. */
export function canvasOutline(l: Layer, p: Props): Contour[] {
  return transformContours(layerContours(l, p), boxMatrix(p));
}

// ── Copying layers ───────────────────────────────────────────────────────────
export interface LayerClip { layers: Layer[]; tracks: MotionDoc['timeline']['tracks'] }
/** The picked layers with everything inside them, ready to paste into this or another file. */
export function copyLayers(doc: MotionDoc, ids: string[]): LayerClip {
  const picked = new Set<string>();
  for (const id of ids) { picked.add(id); for (const k of descendants(doc, id)) picked.add(k.id); }
  const layers = structuredClone(doc.layers.filter(l => picked.has(l.id)));
  // A layer copied without its group stands on its own.
  for (const l of layers) if (l.parent && !picked.has(l.parent)) delete l.parent;
  const tracks: LayerClip['tracks'] = {};
  for (const l of layers) if (doc.timeline.tracks[l.id]) tracks[l.id] = structuredClone(doc.timeline.tracks[l.id]!);
  return { layers, tracks };
}
/** Adds copied layers on top (or on top of a group's layers) and returns the ids of the outermost ones. */
export function pasteLayers(doc: MotionDoc, clip: LayerClip, offset = 12, parent?: string | null): string[] {
  const ids = new Map(clip.layers.map(l => [l.id, uid('l')]));
  const tops: string[] = [];
  const copies = clip.layers.map(l => {
    const c = structuredClone(l);
    c.id = ids.get(l.id)!;
    if (l.parent) c.parent = ids.get(l.parent)!; else { tops.push(c.id); if (parent) c.parent = parent; }
    c.base.x += offset; c.base.y += offset;
    const tr = clip.tracks[l.id];
    if (tr) {
      const copy = structuredClone(tr);
      for (const k of ['x', 'y'] as const) for (const key of copy[k] ?? []) key.v = (key.v as number) + offset;
      for (const keys of Object.values(copy)) for (let i = keys!.length - 1; i >= 0; i--) if (keys![i]!.t > doc.timeline.duration) keys!.splice(i, 1);
      doc.timeline.tracks[c.id] = copy;
    }
    return c;
  });
  doc.layers.push(...copies);
  doc.layers = orderLayers(doc.layers);
  return tops;
}

// ── Liquid Glass ─────────────────────────────────────────────────────────────
export interface GlassPreset { id: string; name: string; hint: string; props: Partial<Props> }
export const GLASS_PRESETS: GlassPreset[] = [
  { id: 'clear', name: 'Clear', hint: 'Barely frosted, strong bend at the rim', props: { glassBlur: 2, glassRefract: 34, glassDepth: 26, glassDisperse: 35, glassTint: '#ffffff14', glassLight: 70, glassSat: 150, glassMelt: 0, glassProg: 0 } },
  { id: 'frosted', name: 'Frosted', hint: 'Soft blur, good behind text', props: { glassBlur: 22, glassRefract: 14, glassDepth: 16, glassDisperse: 10, glassTint: '#ffffff2e', glassLight: 50, glassSat: 160, glassMelt: 0, glassProg: 0 } },
  { id: 'lens', name: 'Lens', hint: 'No blur, thick curved edge with colour fringes', props: { glassBlur: 0, glassRefract: 60, glassDepth: 48, glassDisperse: 60, glassTint: '#ffffff08', glassLight: 80, glassSat: 120, glassMelt: 0, glassProg: 0 } },
  { id: 'tinted', name: 'Tinted', hint: 'Frosted with a wash of the brand colour', props: { glassBlur: 16, glassRefract: 22, glassDepth: 20, glassDisperse: 20, glassTint: '#2dd4bf40', glassLight: 60, glassSat: 150, glassMelt: 0, glassProg: 0 } },
  { id: 'smoke', name: 'Smoke', hint: 'Dark glass for light backgrounds', props: { glassBlur: 20, glassRefract: 18, glassDepth: 18, glassDisperse: 15, glassTint: '#0a0a0b66', glassLight: 45, glassSat: 130, glassMelt: 0, glassProg: 0 } },
  { id: 'fade', name: 'Fade', hint: 'Clear at the top, frosted at the bottom', props: { glassBlur: 26, glassRefract: 16, glassDepth: 18, glassDisperse: 12, glassTint: '#ffffff1a', glassLight: 55, glassSat: 150, glassMelt: 0, glassProg: 100, glassProgAngle: 90 } },
];
/** Layers that can be glass: shapes, text (its letters), and groups (every shape inside as one surface). */
export const canGlass = (l: Layer) => l.kind !== 'image';
/** Turns a shape, text or group into glass (or back). A solid fill would hide the glass, so it becomes the glass tint. */
export function setGlass(l: Layer, on: boolean, d?: MotionDoc) {
  if (!on) {
    delete l.glass;
    // Turning glass on moved a solid fill into the tint. Without glass the shape would be invisible, so the colour comes back.
    const back = /^#[0-9a-f]{6}/i.test(l.base.glassTint) ? l.base.glassTint.slice(0, 7) : '#ffffff';
    if (l.kind === 'group' && !l.op) { if (d) for (const x of descendants(d, l.id)) if (x.kind !== 'group' && x.kind !== 'text' && x.kind !== 'image' && !x.mask && paintIsEmpty(x.base.fill) && !(x.base.strokeWidth > 0 && !paintIsEmpty(x.base.stroke))) x.base.fill = back; }
    else if (l.kind !== 'text' && l.kind !== 'image' && paintIsEmpty(l.base.fill) && !(l.base.strokeWidth > 0 && !paintIsEmpty(l.base.stroke))) l.base.fill = back;
    return;
  }
  l.glass = true;
  // A glass group melts its shapes together where they come close. Solid fills inside would cover the glass,
  // so they become its tint (the first one) and the shapes inside go clear.
  if (l.kind === 'group' && !l.op) {
    if (!(l.base.glassMelt > 0)) l.base.glassMelt = 18;
    if (d) {
      let tinted = false;
      for (const x of descendants(d, l.id)) {
        if (x.kind === 'group' || x.kind === 'text' || x.kind === 'image') continue;
        const c = paintColor(x.base.fill);
        if (paintIsEmpty(x.base.fill) || parseColor(c)[3] <= 0.5) continue;
        if (!tinted) { l.base.glassTint = `${c.slice(0, 7)}26`; tinted = true; }
        x.base.fill = 'transparent';
      }
    }
    return;
  }
  const c = paintColor(l.base.fill);
  if (!paintIsEmpty(l.base.fill) && parseColor(c)[3] > 0.5) { l.base.glassTint = `${c.slice(0, 7)}26`; l.base.fill = 'transparent'; }
}

/**
 * Splits a text layer into one text layer per letter, inside a group that takes the text's place (and its
 * keyframes). `measure` gives the width of a string in the layer's font. Returns the letters' ids, in reading order.
 */
export function splitLetters(d: MotionDoc, id: string, measure: (s: string) => number): string[] {
  const t = d.layers.find(l => l.id === id);
  if (!t || t.kind !== 'text' || !t.text) return [];
  const spec = t.text, p = t.base, spacing = spec.spacing ?? 0, lh = lineHeightOf(spec) * spec.size;
  const letters: Layer[] = [];
  for (const ln of textLines(t, p.h)) {
    const chars = [...ln.s];
    const width = measure(ln.s) + spacing * chars.length;
    let x0 = spec.align === 'left' ? 0 : spec.align === 'right' ? p.w - width : p.w / 2 - width / 2;
    chars.forEach((ch, i) => {
      const before = measure(chars.slice(0, i).join('')) + spacing * i, w = measure(ch);
      if (ch.trim()) {
        letters.push(layer('text', ch, { ...p, x: +(p.x + x0 + before).toFixed(2), y: +(p.y + ln.y - lh / 2).toFixed(2), w: +Math.max(1, w + 1).toFixed(2), h: +lh.toFixed(2), rotation: 0, scale: 1, opacity: 1, pivotX: 0.5, pivotY: 0.5 },
          { parent: t.id, text: { ...spec, content: ch, align: 'left' }, ...(t.glass ? { glass: true } : {}) }));
      }
    });
  }
  if (!letters.length) return [];
  // The text becomes the group: its place in the stack, its name and its keyframes stay.
  t.kind = 'group';
  delete t.text;
  // Liquid Glass stays on the letters themselves (a group of letters has no outline to bend light through).
  if (t.glass) {
    delete t.glass;
    const tracks = d.timeline.tracks[t.id];
    if (tracks) for (const k of GLASS_KEYS) {
      const keys = tracks[k];
      if (!keys) continue;
      for (const l of letters) (d.timeline.tracks[l.id] ??= {})[k] = keys.map(x => ({ ...x }));
      delete tracks[k];
    }
  }
  t.base = { ...t.base, fill: 'transparent' };
  const at = d.layers.indexOf(t);
  d.layers.splice(at, 0, ...letters);
  return letters.map(l => l.id);
}
