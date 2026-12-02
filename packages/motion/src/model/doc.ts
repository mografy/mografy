import { boxMatrix } from './geom.ts';
import { sampleTrack, snapTime, trackOf, upsertKey, writeKeyed, type WriteCtx } from './timeline.ts';
import { CORE_KEYS, DEFAULT_PROPS, type BoolOp, type Constraint, type Keyframe, type Layer, type LayerKind, type MotionDoc, type PropKey, type Props, type SpringSpec, type State, type TextSpec, type Transition } from './types.ts';

let seq = 0;
export const uid = (p: string) => `${p}_${Date.now().toString(36)}${(seq++).toString(36)}${Math.random().toString(36).slice(2, 5)}`;

export { DEFAULT_PROPS };
export const DEFAULT_SPRING: SpringSpec = { scheme: 'expressive', speed: 'default' };
export const DEFAULT_FONT = 'Inter';

export function layer(kind: LayerKind, name: string, p: Partial<Props>, extra: Partial<Layer> = {}): Layer {
  return { id: extra.id ?? uid('l'), name, kind, base: { ...DEFAULT_PROPS, ...p }, ...extra };
}

export function blankDoc(name = 'Untitled', width = 375, height = 375): MotionDoc {
  return {
    format: 'mografy-motion', version: 3, name, width, height, background: '#ffffff', mode: 'keyframes',
    layers: [], timeline: { duration: 2, fps: 60, loop: 'loop', tracks: {} },
    states: [{ id: 'default', name: 'Default', overrides: {} }], initial: 'default', transitions: [],
  };
}

export function state(id: string, name: string, overrides: State['overrides'] = {}): State { return { id, name, overrides }; }
export function transition(from: string, to: string, trigger: Transition['trigger'], spring: SpringSpec = DEFAULT_SPRING, stagger = 0, extra: Partial<Transition> = {}): Transition {
  return { id: extra.id ?? uid('t'), from, to, trigger, spring, stagger, ...extra };
}

// ── Groups ───────────────────────────────────────────────────────────────────
// Layers stay one flat list, bottom first. A group is a layer of kind 'group'; the layers inside it
// carry `parent` and sit right before it. Layers inside keep canvas coordinates: a group that
// animates moves them by the difference between its animated box and its resting box.
export const childrenOf = (d: MotionDoc, id: string | undefined) => d.layers.filter(l => (l.parent ?? undefined) === id);
export function descendants(d: MotionDoc, id: string): Layer[] {
  const out: Layer[] = [];
  const walk = (pid: string) => { for (const l of d.layers) if (l.parent === pid) { if (l.kind === 'group') walk(l.id); out.push(l); } };
  walk(id);
  return out;
}
export function ancestors(d: MotionDoc, id: string): Layer[] {
  const out: Layer[] = [];
  let cur = d.layers.find(l => l.id === id);
  for (let guard = 0; cur?.parent && guard < 64; guard++) { const p = d.layers.find(l => l.id === cur!.parent); if (!p) break; out.push(p); cur = p; }
  return out;
}
/** The outermost group a layer sits in, or the layer itself. */
export const rootOf = (d: MotionDoc, id: string) => { const a = ancestors(d, id); return a.length ? a[a.length - 1]!.id : id; };

/** Puts every group's layers right before it, keeping the order they had. Drops parents that do not exist. */
export function orderLayers(layers: Layer[]): Layer[] {
  const ids = new Set(layers.filter(l => l.kind === 'group').map(l => l.id));
  const kids = new Map<string, Layer[]>(), roots: Layer[] = [];
  for (const l of layers) {
    if (l.parent && ids.has(l.parent) && l.parent !== l.id) { const a = kids.get(l.parent) ?? []; a.push(l); kids.set(l.parent, a); }
    else { if (l.parent) delete l.parent; roots.push(l); }
  }
  const out: Layer[] = [], seen = new Set<string>();
  const emit = (l: Layer) => { if (seen.has(l.id)) return; seen.add(l.id); for (const c of kids.get(l.id) ?? []) emit(c); out.push(l); };
  for (const r of roots) emit(r);
  // Anything left sits in a cycle of parents: bring it back to the top level.
  for (const l of layers) if (!seen.has(l.id)) { delete l.parent; out.push(l); }
  return out;
}

type M6 = [number, number, number, number, number, number];
const boxM = (p: Props): M6 => boxMatrix(p) as M6;
/** The four corners of a layer's box on the canvas. */
export function boxCorners(p: Props): [number, number][] {
  const m = boxM(p);
  return ([[0, 0], [p.w, 0], [p.w, p.h], [0, p.h]] as const).map(([x, y]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]);
}

const has = (d: MotionDoc, id: string, keys: PropKey[]) => keys.some(k => d.timeline.tracks[id]?.[k]?.length);

/** Makes a group's box hug what is inside it. A group whose box animates keeps its box (the box is its pivot). */
export function fitGroup(d: MotionDoc, id: string) {
  const g = d.layers.find(l => l.id === id);
  // (A stretching group whose width or height animates keeps its box too: the stretch is measured against it.)
  if (!g || g.kind !== 'group' || has(d, id, ['x', 'y', 'rotation', 'scale']) || (g.stretch && has(d, id, ['w', 'h']))) return;
  const kids = descendants(d, id).filter(l => l.kind !== 'group');
  if (!kids.length) return;
  const th = (-g.base.rotation * Math.PI) / 180, cos = Math.cos(th), sin = Math.sin(th);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const k of kids) for (const [x, y] of boxCorners(k.base)) {
    const rx = x * cos - y * sin, ry = x * sin + y * cos;
    x0 = Math.min(x0, rx); y0 = Math.min(y0, ry); x1 = Math.max(x1, rx); y1 = Math.max(y1, ry);
  }
  const s = g.base.scale || 1, w = Math.max(1, (x1 - x0) / s), h = Math.max(1, (y1 - y0) / s);
  const cxr = (x0 + x1) / 2, cyr = (y0 + y1) / 2, cx = cxr * cos + cyr * sin, cy = -cxr * sin + cyr * cos;
  const r = (v: number) => +v.toFixed(3);
  g.base.w = r(w); g.base.h = r(h); g.base.x = r(cx - w / 2); g.base.y = r(cy - h / 2);
}
/** After any edit: buttons hug their text, then groups hug their layers. Inner groups first, so outer ones see the new boxes. */
export function settle(d: MotionDoc) {
  if (d.layers.some(l => l.hug)) hugButtons(d);
  if (!d.layers.some(l => l.kind === 'group')) return;
  for (const l of d.layers) if (l.kind === 'group') fitGroup(d, l.id);
}

// ── Buttons: a shape that wraps a text layer ────────────────────────────────
/** How large a text layer's words are. Set by the app (it needs a canvas); without it buttons follow the text box as it is. */
let measure: ((t: TextSpec) => { w: number; h: number }) | null = null;
export function setTextMeasure(fn: (t: TextSpec) => { w: number; h: number }) { measure = fn; }
const animatedBox = (d: MotionDoc, id: string) => (['x', 'y', 'w', 'h'] as const).some(k => trackOf(d, id, k)?.length);

/** Fits each button's text box to its words (keeping the side it is aligned to), then wraps the shape around it. */
function hugButtons(d: MotionDoc) {
  for (const bg of d.layers) {
    if (!bg.hug) continue;
    const t = d.layers.find(l => l.id === bg.hug!.layer);
    if (!t) { delete bg.hug; continue; }
    const p = t.base;
    if (t.text && measure && !animatedBox(d, t.id)) {
      const m = measure(t.text);
      if (Math.abs(m.w - p.w) > 0.5 || Math.abs(m.h - p.h) > 0.5) {
        const a = t.text.align;
        p.x = +(a === 'left' ? p.x : a === 'right' ? p.x + p.w - m.w : p.x + (p.w - m.w) / 2).toFixed(2);
        p.y = +(p.y + (p.h - m.h) / 2).toFixed(2);
        p.w = m.w; p.h = m.h;
      }
    }
    if (animatedBox(d, bg.id)) continue;
    const [pt, pr, pb, pl] = hugPad(bg.hug), b = bg.base, h = +(p.h + pt + pb).toFixed(2);
    // A pill stays a pill as the button grows taller.
    if (Math.abs(b.radius - b.h / 2) < 0.5) b.radius = h / 2;
    b.x = +(p.x - pl).toFixed(2); b.y = +(p.y - pt).toFixed(2); b.w = +(p.w + pl + pr).toFixed(2); b.h = h;
  }
}

/** A button's room around its words: top, right, bottom, left. */
export const hugPad = (h: NonNullable<Layer['hug']>): [number, number, number, number] =>
  h.pad ?? [h.padY ?? 0, h.padX ?? 0, h.padY ?? 0, h.padX ?? 0];

/** Light text gets a blue button, dark text a white one. */
const isLight = (fill: string) => { const m = /^#([0-9a-f]{6})/i.exec(fill); if (!m) return true; const n = parseInt(m[1]!, 16); return ((n >> 16) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000 > 150; };

/**
 * Turns a text layer into a button: a pill behind it that wraps the words with padding and follows every change
 * to them, grouped with the text as "Button". Returns the group's id.
 */
export function makeButton(d: MotionDoc, textId: string): string | null {
  const t = d.layers.find(l => l.id === textId);
  if (!t || t.kind !== 'text' || !t.text) return null;
  if (d.layers.some(l => l.hug?.layer === textId)) return t.parent ?? null;
  if (measure && !animatedBox(d, t.id)) { const m = measure(t.text), p = t.base; p.x += (p.w - m.w) / 2; p.y += (p.h - m.h) / 2; p.w = m.w; p.h = m.h; }
  const size = t.text.size, padX = Math.round(size * 1.1), padY = Math.round(size * 0.55), p = t.base;
  const h = p.h + padY * 2;
  const light = isLight(p.fill);
  // Light words sit on blue and turn white so they read; dark words get a white button.
  const textFill = p.fill;
  if (light && typeof p.fill === 'string') p.fill = '#ffffff';
  const bg = layer('rect', 'Button', { x: p.x - padX, y: p.y - padY, w: p.w + padX * 2, h, radius: h / 2, fill: light ? '#2f6bff' : '#ffffff', stroke: 'transparent', strokeWidth: 0 }, { hug: { layer: t.id, pad: [padY, padX, padY, padX], ...(textFill !== p.fill ? { textFill } : {}) } });
  if (t.parent) bg.parent = t.parent;
  d.layers.splice(d.layers.indexOf(t), 0, bg);
  const g = groupLayers(d, [bg.id, t.id], undefined, 'Button');
  // The words' fade, pop and turn now belong to the whole button, so the box comes in with them.
  const gl = g ? d.layers.find(l => l.id === g) : undefined;
  if (gl) {
    const from = d.timeline.tracks[t.id];
    for (const k of ['opacity', 'scale', 'rotation', 'blur'] as const) {
      (gl.base[k] as number) = t.base[k]; (t.base[k] as number) = DEFAULT_PROPS[k];
      if (from?.[k]) { (d.timeline.tracks[gl.id] ??= {})[k] = from[k]; delete from[k]; }
    }
  }
  hugButtons(d);
  return g;
}

/** A layer that is a button made from text, or part of one. */
export const isButton = (d: MotionDoc, l: Layer) => !!l.hug || d.layers.some(x => x.hug && (x.parent === l.id || x.hug.layer === l.id));

/** Undoes makeButton: the box goes, the words stay where they are with their own look and motion. Returns the text id. */
export function unmakeButton(d: MotionDoc, id: string): string | null {
  const l = d.layers.find(x => x.id === id);
  if (!l) return null;
  const bg = l.hug ? l : d.layers.find(x => x.hug && (x.parent === id || x.hug.layer === id));
  if (!bg?.hug) return null;
  const t = d.layers.find(x => x.id === bg.hug!.layer);
  const g = bg.parent ? d.layers.find(x => x.id === bg.parent) : undefined;
  if (t && bg.hug.textFill !== undefined) t.base.fill = bg.hug.textFill;
  // The button's fade, pop and turn go back to the words.
  if (t && g && g.kind === 'group' && t.parent === g.id) {
    const from = d.timeline.tracks[g.id];
    for (const k of ['opacity', 'scale', 'rotation', 'blur'] as const) {
      if (d.timeline.tracks[t.id]?.[k]?.length || t.base[k] !== DEFAULT_PROPS[k]) continue;
      (t.base[k] as number) = g.base[k]; (g.base[k] as number) = DEFAULT_PROPS[k];
      if (from?.[k]) { (d.timeline.tracks[t.id] ??= {})[k] = from[k]; delete from[k]; }
    }
  }
  const lone = g && g.kind === 'group' && childrenOf(d, g.id).length === 2 && !Object.keys(d.timeline.tracks[g.id] ?? {}).length;
  removeLayer(d, bg.id);
  if (lone && d.layers.some(x => x.id === g!.id)) ungroup(d, g!.id);
  settle(d);
  return t?.id ?? null;
}

/** Maps a position through `fn` on the layer's base and on every x / y keyframe (both tracks get the same times). */
function mapCentre(d: MotionDoc, l: Layer, fn: (cx: number, cy: number) => [number, number], w = l.base.w, h = l.base.h, w0 = l.base.w, h0 = l.base.h) {
  const kx = trackOf(d, l.id, 'x'), ky = trackOf(d, l.id, 'y');
  if (kx?.length || ky?.length) {
    const times = [...new Set([...(kx ?? []), ...(ky ?? [])].map(k => +k.t.toFixed(4)))].sort((a, b) => a - b);
    const at = times.map(t => ({ t, x: kx?.length ? (sampleTrack(kx, t) as number) : l.base.x, y: ky?.length ? (sampleTrack(ky, t) as number) : l.base.y,
      ex: kx?.find(k => Math.abs(k.t - t) < 1e-4)?.ease ?? ky?.find(k => Math.abs(k.t - t) < 1e-4)?.ease }));
    for (const k of at) {
      const [nx, ny] = fn(k.x + w0 / 2, k.y + h0 / 2);
      upsertKey(d, l.id, 'x', k.t, +(nx - w / 2).toFixed(3), k.ex); upsertKey(d, l.id, 'y', k.t, +(ny - h / 2).toFixed(3), k.ex);
    }
  }
  const [nx, ny] = fn(l.base.x + w0 / 2, l.base.y + h0 / 2);
  l.base.x = +(nx - w / 2).toFixed(3); l.base.y = +(ny - h / 2).toFixed(3);
}
const mapKeys = (d: MotionDoc, id: string, key: PropKey, fn: (v: number) => number) => { for (const k of trackOf(d, id, key) ?? []) k.v = +fn(k.v as number).toFixed(4); };

/** Moves, turns and scales everything inside a group, for good: `m` is a move + rotation + even scale. */
export function transformInside(d: MotionDoc, groupId: string, m: M6) {
  const s = Math.hypot(m[0], m[1]), deg = (Math.atan2(m[1], m[0]) * 180) / Math.PI;
  for (const l of descendants(d, groupId)) {
    // The pivot is the point that travels: the layer turns and scales about it.
    const pw = 2 * (l.base.pivotX ?? 0.5) * l.base.w, ph = 2 * (l.base.pivotY ?? 0.5) * l.base.h;
    mapCentre(d, l, (cx, cy) => [m[0] * cx + m[2] * cy + m[4], m[1] * cx + m[3] * cy + m[5]], pw, ph, pw, ph);
    if (Math.abs(deg) > 1e-6) { l.base.rotation = +(l.base.rotation + deg).toFixed(3); mapKeys(d, l.id, 'rotation', v => v + deg); }
    if (Math.abs(s - 1) > 1e-6) { l.base.scale = +(l.base.scale * s).toFixed(4); mapKeys(d, l.id, 'scale', v => v * s); }
  }
}
/** Stretches everything inside a group from the point (ox, oy). Direct children with constraints keep their margins. */
export function stretchInside(d: MotionDoc, groupId: string, ox: number, oy: number, sx: number, sy: number) {
  const g = d.layers.find(l => l.id === groupId);
  const pinned = g && Math.abs(g.base.rotation % 360) < 0.01 && Math.abs(g.base.scale - 1) < 1e-6 ? childrenOf(d, groupId).filter(k => k.constraints) : [];
  const skip = new Set(pinned.flatMap(k => [k.id, ...descendants(d, k.id).map(x => x.id)]));
  for (const l of descendants(d, groupId)) {
    if (skip.has(l.id)) continue;
    const quarter = Math.abs(Math.round(l.base.rotation / 90)) % 2 === 1;
    const kw = quarter ? sy : sx, kh = quarter ? sx : sy, w0 = l.base.w, h0 = l.base.h;
    const w = +Math.max(0.01, w0 * kw).toFixed(3), h = +Math.max(0.01, h0 * kh).toFixed(3);
    mapCentre(d, l, (cx, cy) => [ox + (cx - ox) * sx, oy + (cy - oy) * sy], w, h, w0, h0);
    l.base.w = w; l.base.h = h;
    mapKeys(d, l.id, 'w', v => v * kw); mapKeys(d, l.id, 'h', v => v * kh);
    if (l.text && Math.abs(sx - sy) < 1e-3) l.text.size = +Math.max(1, l.text.size * sx).toFixed(2);
  }
  if (!g || !pinned.length) return;
  // The group's box before and after, on each axis.
  const before = { x: g.base.x, y: g.base.y, w: g.base.w, h: g.base.h };
  const after = { x: ox + (before.x - ox) * sx, y: oy + (before.y - oy) * sy, w: before.w * sx, h: before.h * sy };
  for (const k of pinned) {
    const c = k.constraints!;
    const axis = (mode: Constraint, p0: number, s0: number, g0: number, gs0: number, g1: number, gs1: number, k1: number): [number, number] => {
      switch (mode) {
        case 'start': return [g1 + (p0 - g0), s0];
        case 'end': return [g1 + gs1 - (g0 + gs0 - p0), s0];
        case 'center': return [g1 + gs1 / 2 + (p0 + s0 / 2 - (g0 + gs0 / 2)) - s0 / 2, s0];
        case 'both': return [g1 + (p0 - g0), Math.max(0.01, s0 + (gs1 - gs0))];
        default: return [g1 + (p0 - g0) * k1, s0 * k1];
      }
    };
    const [x, w] = axis(c.h ?? 'scale', k.base.x, k.base.w, before.x, before.w, after.x, after.w, sx);
    const [y, h] = axis(c.v ?? 'scale', k.base.y, k.base.h, before.y, before.h, after.y, after.h, sy);
    const dx = x - k.base.x, dy = y - k.base.y;
    if (k.kind === 'group') {
      // A pinned group resizes as a whole (its own children follow their constraints), then moves into place.
      const kx = w / Math.max(0.01, k.base.w), ky = h / Math.max(0.01, k.base.h);
      if (Math.abs(kx - 1) > 1e-6 || Math.abs(ky - 1) > 1e-6) { stretchInside(d, k.id, k.base.x, k.base.y, kx, ky); k.base.w = w; k.base.h = h; }
      transformInside(d, k.id, [1, 0, 0, 1, dx, dy]);
      k.base.x = +x.toFixed(3); k.base.y = +y.toFixed(3);
    } else {
      mapCentre(d, k, (cx, cy) => [cx + dx + (w - k.base.w) / 2, cy + dy + (h - k.base.h) / 2], w, h);
      const kw = w / Math.max(0.01, k.base.w), kh = h / Math.max(0.01, k.base.h);
      mapKeys(d, k.id, 'w', v => v * kw); mapKeys(d, k.id, 'h', v => v * kh);
      k.base.w = +w.toFixed(3); k.base.h = +h.toFixed(3);
    }
  }
}

const mul = (a: M6, b: M6): M6 => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
const inv = (m: M6): M6 => { const det = m[0] * m[3] - m[1] * m[2] || 1e-9; return [m[3] / det, -m[1] / det, -m[2] / det, m[0] / det, (m[2] * m[5] - m[3] * m[4]) / det, (m[1] * m[4] - m[0] * m[5]) / det]; };
/** How a group's layers move when its box goes from `from` to `to`. */
export const groupDelta = (from: Props, to: Props): M6 => mul(boxM(to), inv(boxM(from)));

/**
 * Wraps layers in a new group and returns its id. `op` makes it a boolean group: one shape made
 * from the shapes inside, styled like the bottom one.
 */
export function groupLayers(d: MotionDoc, ids: string[], op?: BoolOp, name?: string): string | null {
  // Work with whole branches: a layer picked together with its group is already covered by the group.
  const picked = new Set(ids);
  const tops = d.layers.filter(l => picked.has(l.id) && !ancestors(d, l.id).some(a => picked.has(a.id)));
  if (!tops.length) return null;
  const parent = tops[tops.length - 1]!.parent;
  const g = layer('group', name ?? (op ? { union: 'Union', subtract: 'Subtract', intersect: 'Intersect', exclude: 'Exclude' }[op] : 'Group'), { fill: 'transparent' });
  if (parent) g.parent = parent;
  if (op) {
    g.op = op;
    const src = tops.find(l => l.kind !== 'group' && l.kind !== 'text' && l.kind !== 'image') ?? tops[0]!;
    const { x: _x, y: _y, w: _w, h: _h, rotation: _r, scale: _s, opacity: _o, d: _d, ...style } = src.base;
    Object.assign(g.base, style);
    if (src.glass) g.glass = true;
    if (src.strokeAlign) g.strokeAlign = src.strokeAlign;
  }
  for (const t of tops) t.parent = g.id;
  const at = d.layers.indexOf(tops[tops.length - 1]!);
  d.layers.splice(at + 1, 0, g);
  d.layers = orderLayers(d.layers);
  fitGroup(d, g.id);
  return g.id;
}

/** Removes a group and keeps what was inside it. Returns the layers that were inside. */
export function ungroup(d: MotionDoc, id: string): string[] {
  const g = d.layers.find(l => l.id === id);
  if (!g || g.kind !== 'group') return [];
  const kids = childrenOf(d, id);
  for (const k of kids) {
    if (g.parent) k.parent = g.parent; else delete k.parent;
    if (g.base.opacity < 1) { k.base.opacity = +(k.base.opacity * g.base.opacity).toFixed(4); mapKeys(d, k.id, 'opacity', v => v * g.base.opacity); }
  }
  d.layers = d.layers.filter(l => l.id !== id);
  for (const s of d.states) delete s.overrides[id];
  delete d.timeline.tracks[id];
  d.layers = orderLayers(d.layers);
  return kids.map(k => k.id);
}

/** Moves a layer (and what is inside it) next to `targetId`, into the same group as the target. */
export function moveLayer(d: MotionDoc, id: string, targetId: string, above: boolean) {
  const l = d.layers.find(x => x.id === id), target = d.layers.find(x => x.id === targetId);
  if (!l || !target || id === targetId || ancestors(d, targetId).some(a => a.id === id)) return;
  const block = new Set([id, ...descendants(d, id).map(x => x.id)]);
  const moving = d.layers.filter(x => block.has(x.id));
  d.layers = d.layers.filter(x => !block.has(x.id));
  if (target.parent) l.parent = target.parent; else delete l.parent;
  // Below a group means below everything inside it too.
  let at = d.layers.indexOf(target);
  if (above) at += 1; else at -= descendants(d, targetId).length;
  d.layers.splice(Math.max(0, at), 0, ...moving);
  d.layers = orderLayers(d.layers);
}
/** Puts a layer inside a group, on top of what is already there. */
export function moveInto(d: MotionDoc, id: string, groupId: string) {
  const l = d.layers.find(x => x.id === id), g = d.layers.find(x => x.id === groupId);
  if (!l || !g || g.kind !== 'group' || id === groupId || ancestors(d, groupId).some(a => a.id === id)) return;
  const block = new Set([id, ...descendants(d, id).map(x => x.id)]);
  const moving = d.layers.filter(x => block.has(x.id));
  d.layers = d.layers.filter(x => !block.has(x.id));
  l.parent = groupId;
  d.layers.splice(d.layers.indexOf(g), 0, ...moving);
  d.layers = orderLayers(d.layers);
}
/** One step up or down among the layers of the same group. */
export function restack(d: MotionDoc, id: string, dir: 1 | -1 | 'top' | 'bottom') {
  const l = d.layers.find(x => x.id === id);
  if (!l) return;
  const sibs = childrenOf(d, l.parent), i = sibs.indexOf(l);
  const j = dir === 'top' ? sibs.length - 1 : dir === 'bottom' ? 0 : i + dir;
  if (j < 0 || j >= sibs.length || j === i) return;
  moveLayer(d, id, sibs[j]!.id, j > i);
}

// ── Reading and writing files ────────────────────────────────────────────────
/** Reject files that would crash the editor; upgrade older files; fill fields that are missing. */
/** Colours are strings; anything else (a hand-written object, a number) falls back to the default so drawing never breaks. */
function cleanPaints(p: Props): Props {
  for (const k of ['fill', 'stroke'] as const) if (typeof p[k] !== 'string') p[k] = DEFAULT_PROPS[k];
  return p;
}

export function normalizeDoc(raw: unknown): MotionDoc {
  const d = raw as Omit<Partial<MotionDoc>, 'format'> & { format?: string };
  const v1 = d?.format === 'mografy-app-motion';
  if (!d || (d.format !== 'mografy-motion' && !v1) || !Array.isArray(d.layers))
    throw new Error('This is not a Mografy Motion file (.mografy)');
  const blank = blankDoc();
  const doc = { ...blank, ...d, format: 'mografy-motion', version: 3 } as MotionDoc;
  if (v1) doc.mode = 'states';
  if (doc.mode !== 'states' && doc.mode !== 'keyframes') doc.mode = 'keyframes';
  if (typeof doc.background !== 'string' || !doc.background) doc.background = '#ffffff';
  doc.layers = orderLayers(doc.layers.filter(l => l && typeof l.id === 'string').map(l => cleanStage({ ...l, base: cleanPaints({ ...DEFAULT_PROPS, ...l.base }) })));
  if (doc.audio && (typeof doc.audio.src !== 'string' || !doc.audio.src)) delete doc.audio;
  if (!Array.isArray(doc.styles) || !doc.styles.length) delete doc.styles;
  else doc.styles = doc.styles.filter(x => x && typeof x.id === 'string' && (x.kind === 'paint' ? typeof x.value === 'string' : x.kind === 'glass' && typeof x.value === 'object'));
  if (!Array.isArray(doc.states) || doc.states.length === 0) doc.states = blank.states;
  for (const s of doc.states) s.overrides ??= {};
  if (!doc.states.some(s => s.id === doc.initial)) doc.initial = doc.states[0]!.id;
  doc.transitions = (doc.transitions ?? []).filter(t => doc.states.some(s => s.id === t.to));
  const tl = { ...blank.timeline, ...(d.timeline ?? {}) };
  tl.duration = Math.min(120, Math.max(0.1, +tl.duration || 2));
  tl.fps = [24, 30, 60].includes(tl.fps) ? tl.fps : 60;
  if (!['once', 'loop', 'pingpong'].includes(tl.loop)) tl.loop = 'loop';
  const tracks: MotionDoc['timeline']['tracks'] = {};
  for (const l of doc.layers) {
    const src = tl.tracks?.[l.id];
    if (!src) continue;
    const out: Partial<Record<PropKey, Keyframe[]>> = {};
    for (const [k, keys] of Object.entries(src)) {
      if (!(k in DEFAULT_PROPS) || !Array.isArray(keys)) continue;
      const want = typeof DEFAULT_PROPS[k as PropKey];
      const clean = keys.filter(x => x && Number.isFinite(x.t) && typeof x.v === want).map(x => ({ t: Math.max(0, x.t), v: x.v, ease: x.ease ?? 'inOut' })).sort((a, b) => a.t - b.t);
      if (clean.length) out[k as PropKey] = clean;
    }
    if (Object.keys(out).length) tracks[l.id] = out;
  }
  tl.tracks = tracks;
  doc.timeline = tl;
  return doc;
}

/** Drops in / out times and wiggle waves that make no sense, so the rest of the code can trust them. */
function cleanStage<T extends Layer>(l: T): T {
  if (l.in !== undefined && !(Number.isFinite(l.in) && l.in > 0)) delete l.in;
  if (l.out !== undefined && !(Number.isFinite(l.out) && l.out > (l.in ?? 0))) delete l.out;
  if (l.wiggle !== undefined) {
    const ok = Array.isArray(l.wiggle) ? l.wiggle.filter(w => w && (w.prop === 'x' || w.prop === 'y' || w.prop === 'rotation') && Number.isFinite(w.amp) && Number.isFinite(w.freq) && w.freq > 0) : [];
    if (ok.length) l.wiggle = ok; else delete l.wiggle;
  }
  return l;
}

/**
 * When a layer is on stage: `side` 'in' sets the moment it comes on, 'out' the moment it leaves. A time at the very
 * start (or end) of the film, or none, drops the limit: the layer is simply there.
 */
export function setStage(d: MotionDoc, id: string, side: 'in' | 'out', t: number | undefined) {
  const l = d.layers.find(x => x.id === id);
  if (!l) return;
  const dur = d.timeline.duration, step = 1 / d.timeline.fps, r = (v: number) => Math.round(v * 1e4) / 1e4;
  if (side === 'in') { const v = t === undefined ? 0 : Math.min(Math.max(0, t), (l.out ?? dur) - step); if (v <= 1e-6) delete l.in; else l.in = r(v); }
  else { const v = t === undefined ? dur : Math.max(Math.min(dur, t), (l.in ?? 0) + step); if (v >= dur - 1e-6) delete l.out; else l.out = r(v); }
}

/** The document as it is written to disk: props that still have their default value are left out. */
export function compactDoc(doc: MotionDoc): MotionDoc {
  return {
    ...doc,
    layers: doc.layers.map(l => {
      const base: Record<string, number | string> = {};
      for (const k of Object.keys(l.base) as PropKey[]) if (CORE_KEYS.includes(k) || l.base[k] !== DEFAULT_PROPS[k]) base[k] = l.base[k];
      return { ...l, base: base as unknown as Props };
    }),
  };
}

/**
 * Where an edit in a state lands: an existing override stays an override; the initial state edits the
 * layer's base (shared by every state that does not override it); other states get a new override.
 */
export function writeProp(d: MotionDoc, stateId: string, layerId: string, key: PropKey, value: Props[PropKey]) {
  const l = d.layers.find(x => x.id === layerId);
  const st = d.states.find(s => s.id === stateId);
  if (!l || !st) return;
  const ov = st.overrides[layerId] ?? {};
  if (key in ov || stateId !== d.initial) {
    if (l.base[key] === value && stateId !== d.initial) delete (ov as Record<string, unknown>)[key];
    else (ov as Record<string, unknown>)[key] = value;
    if (Object.keys(ov).length) st.overrides[layerId] = ov; else delete st.overrides[layerId];
  } else (l.base as unknown as Record<string, unknown>)[key] = value;
}
export function isOverridden(d: MotionDoc, stateId: string, layerId: string, key: PropKey) {
  return key in (d.states.find(s => s.id === stateId)?.overrides[layerId] ?? {});
}

const GROUP_BOX: PropKey[] = ['x', 'y', 'w', 'h', 'rotation', 'scale'];
/** The single entry point for "the user changed this property". */
export function writeLayerProp(d: MotionDoc, ctx: WriteCtx, layerId: string, key: PropKey, value: Props[PropKey]) {
  if (d.mode === 'states') { writeProp(d, ctx.stateId, layerId, key, value); return; }
  const l = d.layers.find(x => x.id === layerId);
  if (l?.kind === 'group' && GROUP_BOX.includes(key) && typeof value === 'number') {
    // Designing (no keyframes involved): the layers inside take the change themselves and the group's box follows.
    // Animating: the group gets the keyframe and carries its layers along.
    // (Width and height only animate on a group that squashes and stretches; on any other group they are a design change.)
    const animating = (l.stretch || (key !== 'w' && key !== 'h')) && (!!trackOf(d, layerId, key)?.length || (ctx.autoKey && snapTime(d, ctx.time) > 0));
    if (!animating) {
      const from = { ...l.base }, to = { ...l.base, [key]: value } as Props;
      if (from[key] === value) return;
      if (key === 'w' || key === 'h') {
        const c = boxCorners(from)[0]!;
        if (Math.abs(from.rotation % 360) < 0.01) stretchInside(d, layerId, c[0], c[1], key === 'w' ? value / Math.max(0.01, from.w) : 1, key === 'h' ? value / Math.max(0.01, from.h) : 1);
        else { const k = value / Math.max(0.01, from[key]); stretchInside(d, layerId, from.x + from.w / 2, from.y + from.h / 2, k, k); }
        (l.base as unknown as Record<string, number>)[key] = value;
        // The stretch started from the unscaled corner: put the box where the layers ended up.
        fitGroup(d, layerId);
      } else {
        transformInside(d, layerId, groupDelta(from, to));
        (l.base as unknown as Record<string, number>)[key] = value;
      }
      return;
    }
  }
  writeKeyed(d, ctx, layerId, key, value);
}

export function removeLayer(d: MotionDoc, layerId: string) {
  const gone = new Set([layerId, ...descendants(d, layerId).map(l => l.id)]);
  const parent = d.layers.find(l => l.id === layerId)?.parent;
  d.layers = d.layers.filter(x => !gone.has(x.id));
  for (const id of gone) {
    for (const s of d.states) delete s.overrides[id];
    delete d.timeline.tracks[id];
  }
  d.transitions = d.transitions.filter(t => !(t.trigger.type === 'tap' && gone.has(t.trigger.layer)));
  // A group with nothing left in it goes too.
  if (parent && !d.layers.some(l => l.parent === parent)) removeLayer(d, parent);
}

export function duplicateLayer(d: MotionDoc, layerId: string, offset = 12): string | null {
  const src = d.layers.find(x => x.id === layerId);
  if (!src) return null;
  const block = [...descendants(d, layerId), src];
  const ids = new Map(block.map(l => [l.id, uid('l')]));
  const copies = block.map(l => {
    const c = structuredClone(l);
    c.id = ids.get(l.id)!;
    if (l === src) c.name += ' copy'; else c.parent = ids.get(l.parent!)!;
    c.base.x += offset; c.base.y += offset;
    for (const s of d.states) if (s.overrides[l.id]) s.overrides[c.id] = structuredClone(s.overrides[l.id]!);
    const tr = d.timeline.tracks[l.id];
    if (tr) {
      const copy = structuredClone(tr);
      for (const k of ['x', 'y'] as const) for (const key of copy[k] ?? []) key.v = (key.v as number) + offset;
      d.timeline.tracks[c.id] = copy;
    }
    return c;
  });
  d.layers.splice(d.layers.indexOf(src) + 1, 0, ...copies);
  d.layers = orderLayers(d.layers);
  return ids.get(layerId)!;
}

/** Lengths in px that grow and shrink with a layer when the canvas is resized (sizes come separately). */
const LENGTH_KEYS: readonly PropKey[] = ['radius', 'rtl', 'rtr', 'rbr', 'rbl', 'strokeWidth', 'dash', 'gap', 'blur', 'shadowX', 'shadowY', 'shadowBlur', 'insetX', 'insetY', 'insetBlur', 'glassBlur', 'glassRefract', 'glassDepth', 'glassMelt'];
function scaleLengths(d: MotionDoc, l: Layer, s: number) {
  if (l.hug) { const { padX: _x, padY: _y, ...h } = l.hug; l.hug = { ...h, pad: hugPad(l.hug).map(v => +(v * s).toFixed(2)) as [number, number, number, number] }; }
  for (const k of LENGTH_KEYS) {
    const v = l.base[k];
    if (typeof v === 'number' && v !== 0) (l.base as unknown as Record<string, number>)[k] = +(v * s).toFixed(3);
    mapKeys(d, l.id, k, x => x * s);
  }
}

/**
 * Resizes the canvas and lays the animation out again for the new size (16:9 → 9:16 and so on).
 * Backgrounds that fill the canvas stretch to fill the new one. Everything else is the composition: it is scaled
 * evenly about the canvas centre, as large as fits the new canvas (never larger than the canvas area grew), and
 * centred again, so nothing is squashed or cut off. Layers that already reach past the old canvas (glows, things
 * that fly in) follow along but do not limit the size. Keyframes move with their layers.
 */
export function reflowCanvas(d: MotionDoc, width: number, height: number) {
  const W0 = d.width, H0 = d.height;
  width = Math.round(width); height = Math.round(height);
  if (width === W0 && height === H0) return;
  const sx = width / W0, sy = height / H0;
  const tops = d.layers.filter(x => !x.parent);
  const fills = new Set(tops.filter(l => { const b = l.base; return Math.abs(b.rotation % 180) < 0.01 && b.w * b.scale >= W0 * 0.95 && b.h * b.scale >= H0 * 0.95; }).map(l => l.id));
  // How large the composition can be: each layer inside the old canvas must stay inside the new one, with a small margin.
  let g = Math.sqrt(sx * sy);
  const room = 0.96;
  for (const l of tops) {
    if (fills.has(l.id) || l.hidden) continue;
    const b = l.base, hw = (b.w * b.scale) / 2, hh = (b.h * b.scale) / 2, cx = b.x + b.w / 2, cy = b.y + b.h / 2;
    if (cx - hw < -1 || cy - hh < -1 || cx + hw > W0 + 1 || cy + hh > H0 + 1) continue;
    const ex = Math.abs(cx - W0 / 2) + hw, ey = Math.abs(cy - H0 / 2) + hh;
    if (ex > 0) g = Math.min(g, ((width / 2) * room) / ex);
    if (ey > 0) g = Math.min(g, ((height / 2) * room) / ey);
  }
  g = Math.max(0.05, g);
  /**
   * Where a centre goes. The composition gathers about the canvas centre; a layer that reaches past one edge of the
   * old canvas (a glow along the bottom, a bar on the left) stays the same scaled distance from that edge.
   */
  const placer = (l: Layer) => {
    const b = l.base, hw = (b.w * b.scale) / 2, hh = (b.h * b.scale) / 2, cx0 = b.x + b.w / 2, cy0 = b.y + b.h / 2;
    const axis = (c0: number, half: number, size0: number, size1: number) => {
      const lo = c0 - half < -1, hi = c0 + half > size0 + 1;
      if (lo && !hi) return (c: number) => c * g;
      if (hi && !lo) return (c: number) => size1 - (size0 - c) * g;
      return (c: number) => size1 / 2 + (c - size0 / 2) * g;
    };
    const fx = axis(cx0, hw, W0, width), fy = axis(cy0, hh, H0, height);
    return (cx: number, cy: number): [number, number] => [fx(cx), fy(cy)];
  };
  for (const l of tops) {
    const b = l.base, w0 = b.w, h0 = b.h, fill = fills.has(l.id), place = placer(l);
    const kw = fill ? sx : g, kh = fill ? sy : g;
    if (l.kind === 'group') {
      const cx = b.x + w0 / 2, cy = b.y + h0 / 2, [nx, ny] = fill ? [cx * sx, cy * sy] : place(cx, cy);
      stretchInside(d, l.id, cx, cy, kw, kh);
      for (const k of descendants(d, l.id)) {
        scaleLengths(d, k, Math.min(kw, kh));
        // An even stretch already resized the text; a background group that stretches unevenly keeps type even.
        if (k.text && kw !== kh) k.text.size = +Math.max(1, k.text.size * Math.min(kw, kh)).toFixed(2);
      }
      transformInside(d, l.id, [1, 0, 0, 1, nx - cx, ny - cy]);
    } else {
      scaleLengths(d, l, Math.min(kw, kh));
      if (l.text) l.text.size = +Math.max(1, l.text.size * Math.min(kw, kh)).toFixed(2);
    }
    const w = +Math.max(0.01, w0 * kw).toFixed(3), h = +Math.max(0.01, h0 * kh).toFixed(3);
    mapCentre(d, l, fill ? (cx, cy) => [cx * sx, cy * sy] : place, w, h, w0, h0);
    l.base.w = w; l.base.h = h;
    mapKeys(d, l.id, 'w', v => v * kw); mapKeys(d, l.id, 'h', v => v * kh);
  }
  d.width = width; d.height = height;
  settle(d);
}
