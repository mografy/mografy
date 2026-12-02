// Keyframe timeline: sampling and the edits the editor makes to tracks.
import { easeFn } from './ease.ts';
import { boxMatrix, mixPath, pointAlong, transformContours } from './geom.ts';
import { layerContours, stampFrame } from './scene.ts';
import { mixPaints } from './paint.ts';
import type { Frame } from './engine.ts';
import { PROP_KEYS, PROP_LABELS, type Ease, type Keyframe, type Layer, type LayerKind, type MotionDoc, type PropKey, type Props, type TimelineSpec } from './types.ts';

const EPS = 1e-4;

/** Blend two string values: path data morphs point to point, everything else is a paint or a colour. */
export function mixValue(key: string, a: string, b: string, p: number): string {
  if (a === b) return a;
  return key === 'd' ? mixPath(a, b, p) : mixPaints(a, b, Math.min(1, Math.max(0, p)));
}

export function sampleTrack(keys: Keyframe[], t: number, key = ''): number | string {
  const first = keys[0]!;
  if (t <= first.t) return first.v;
  const last = keys[keys.length - 1]!;
  if (t >= last.t) return last.v;
  let i = 0;
  while (i < keys.length - 2 && keys[i + 1]!.t <= t) i++;
  const a = keys[i]!, b = keys[i + 1]!;
  const p = easeFn(a.ease)((t - a.t) / Math.max(EPS, b.t - a.t));
  if (typeof a.v === 'number' && typeof b.v === 'number') return a.v + (b.v - a.v) * p;
  return mixValue(key, String(a.v), String(b.v), p);
}

const NON_NEGATIVE: PropKey[] = ['scale', 'w', 'h', 'radius', 'strokeWidth', 'rtl', 'rtr', 'rbr', 'rbl', 'dash', 'gap', 'blur', 'shadowBlur', 'insetBlur', 'glassBlur', 'glassDepth', 'glassMelt', 'glassSat'];
const UNIT: PropKey[] = ['opacity', 'smooth', 'inner'];
const PERCENT: PropKey[] = ['trimStart', 'trimEnd', 'glassDisperse', 'glassLight', 'glassProg'];
/** Keeps values an overshooting ease or a hand-edited file could push out of range drawable. */
export function tidy(p: Props): Props {
  const q = p as unknown as Record<string, number>;
  for (const k of NON_NEGATIVE) if (q[k]! < 0) q[k] = 0;
  for (const k of UNIT) q[k] = Math.min(1, Math.max(0, q[k]!));
  for (const k of PERCENT) q[k] = Math.min(100, Math.max(0, q[k]!));
  if (p.sides < 3) p.sides = 3;
  return p;
}

/** Every layer's props at timeline time `t` (seconds). */
export function sampleTimeline(doc: MotionDoc, t: number): Frame {
  const out: Frame = {};
  for (const l of doc.layers) {
    const tr = doc.timeline.tracks[l.id];
    if (!tr && l.kind !== 'film') { out[l.id] = l.base; continue; }
    const p = { ...l.base } as Props & Record<string, number | string>;
    for (const k in tr ?? {}) { const keys = tr![k as PropKey]; if (keys?.length) p[k] = sampleTrack(keys, t, k); }
    // A film layer follows the timeline unless its time is keyframed (or pinned in the design).
    if (l.kind === 'film' && (p.filmTime as number) < 0) p.filmTime = Math.max(0, t - (l.film?.start ?? 0));
    out[l.id] = tr ? tidy(p) : p;
  }
  return stampFrame(ridePaths(doc, out), t);
}

/** Layers on a motion path: their pivot sits on the path layer's outline, `pathProgress` of the way along. */
export function ridePaths(doc: MotionDoc, out: Frame): Frame {
  for (const l of doc.layers) {
    if (!l.motionPath) continue;
    const path = doc.layers.find(x => x.id === l.motionPath!.layer), p = out[l.id];
    if (!path || !p || path.kind === 'text' || path.kind === 'image' || path.kind === 'group') continue;
    const pp = out[path.id] ?? path.base;
    let geo;
    try { geo = transformContours(layerContours(path, pp), boxMatrix(pp)); } catch { continue; }
    const at = pointAlong(geo, p.pathProgress / 100);
    if (!at) continue;
    out[l.id] = { ...p, x: +(at.x - p.pivotX * p.w).toFixed(3), y: +(at.y - p.pivotY * p.h).toFixed(3), rotation: l.motionPath.orient ? +(p.rotation + at.angle).toFixed(3) : p.rotation };
  }
  return out;
}

/** Seconds since play started → timeline time, following the loop mode. */
export function loopTime(tl: TimelineSpec, clock: number): number {
  const d = Math.max(EPS, tl.duration);
  if (tl.loop === 'once') return Math.min(clock, d);
  if (tl.loop === 'loop') return clock % d;
  const c = clock % (2 * d);
  return c <= d ? c : 2 * d - c;
}

export const snapTime = (doc: MotionDoc, t: number) => {
  const fps = doc.timeline.fps || 60;
  return Math.min(doc.timeline.duration, Math.max(0, Math.round(t * fps) / fps));
};
export const sameTime = (a: number, b: number) => Math.abs(a - b) < EPS;

export const trackOf = (doc: MotionDoc, layerId: string, key: PropKey): Keyframe[] | undefined => doc.timeline.tracks[layerId]?.[key];
export const keyIndexAt = (keys: Keyframe[] | undefined, t: number) => (keys ? keys.findIndex(k => sameTime(k.t, t)) : -1);
export const animatedProps = (doc: MotionDoc, layerId: string): PropKey[] => Object.keys(doc.timeline.tracks[layerId] ?? {}).filter(k => doc.timeline.tracks[layerId]![k as PropKey]?.length) as PropKey[];

export const DEFAULT_EASE: Ease = 'inOut';

export function upsertKey(doc: MotionDoc, layerId: string, key: PropKey, t: number, v: number | string, ease?: Ease) {
  const tr = (doc.timeline.tracks[layerId] ??= {});
  const keys = (tr[key] ??= []);
  const i = keyIndexAt(keys, t);
  if (i >= 0) { keys[i]!.v = v; if (ease) keys[i]!.ease = ease; return; }
  let prev: Keyframe | undefined;
  for (const k of keys) if (k.t < t) prev = k;
  keys.push({ t, v, ease: ease ?? prev?.ease ?? DEFAULT_EASE });
  keys.sort((a, b) => a.t - b.t);
}

function prune(doc: MotionDoc, layerId: string, key: PropKey) {
  const tr = doc.timeline.tracks[layerId];
  if (!tr) return;
  if (!tr[key]?.length) delete tr[key];
  if (!Object.keys(tr).length) delete doc.timeline.tracks[layerId];
}

/** Removes a keyframe. Removing the last one keeps the value it had (like turning the stopwatch off). */
export function removeKey(doc: MotionDoc, layerId: string, key: PropKey, t: number) {
  const keys = trackOf(doc, layerId, key);
  const i = keyIndexAt(keys, t);
  if (!keys || i < 0) return;
  const [gone] = keys.splice(i, 1);
  if (!keys.length) {
    const l = doc.layers.find(x => x.id === layerId);
    if (l && gone) (l.base as unknown as Record<string, number | string>)[key] = gone.v;
  }
  prune(doc, layerId, key);
}

/** Stopwatch off: drop the whole track and keep the value shown at `t`. */
export function clearTrack(doc: MotionDoc, layerId: string, key: PropKey, t: number) {
  const keys = trackOf(doc, layerId, key);
  const l = doc.layers.find(x => x.id === layerId);
  if (!keys?.length || !l) return;
  (l.base as unknown as Record<string, number | string>)[key] = sampleTrack(keys, t, key);
  delete doc.timeline.tracks[layerId]![key];
  prune(doc, layerId, key);
}

export interface WriteCtx { stateId: string; time: number; autoKey: boolean }

/**
 * Where an edit lands in keyframes mode.
 *  - A property that already animates gets a keyframe at the playhead (After Effects).
 *  - With auto-key on, a change made after the start of the timeline starts animating: the old
 *    value is pinned at 0 and the new one lands at the playhead, so the change reads as motion.
 *  - At 0 s (or with auto-key off) a property that does not animate just changes: that is designing.
 */
export function writeKeyed(doc: MotionDoc, ctx: WriteCtx, layerId: string, key: PropKey, value: number | string) {
  const l = doc.layers.find(x => x.id === layerId);
  if (!l) return;
  const t = snapTime(doc, ctx.time);
  const keys = trackOf(doc, layerId, key);
  if (keys?.length) { upsertKey(doc, layerId, key, t, value); return; }
  if (ctx.autoKey && t > 0) {
    // A path that has not been reshaped yet keeps its points on the layer: that shape is where the morph starts.
    const from = key === 'd' && !l.base.d ? (l.path?.d ?? '') : l.base[key];
    if (from === value) return;
    upsertKey(doc, layerId, key, 0, from);
    upsertKey(doc, layerId, key, t, value);
    return;
  }
  (l.base as unknown as Record<string, number | string>)[key] = value;
}

/** One layer's props at time `t`. */
export function sampleLayer(doc: MotionDoc, layerId: string, t: number): Props | undefined {
  const l = doc.layers.find(x => x.id === layerId);
  if (!l) return undefined;
  const tr = doc.timeline.tracks[layerId];
  if (!tr) return l.base;
  const p = { ...l.base } as Props & Record<string, number | string>;
  for (const k in tr) { const keys = tr[k as PropKey]; if (keys?.length) p[k] = sampleTrack(keys, t, k); }
  return tidy(p);
}

// What the "animate" menus offer: properties people think of as one thing are keyed together.
export interface PropGroup { id: string; label: string; keys: PropKey[]; kinds?: LayerKind[] }
const SHAPES: LayerKind[] = ['rect', 'ellipse', 'polygon', 'star', 'path', 'group'];
export const PROP_GROUPS: PropGroup[] = [
  { id: 'position', label: 'Position', keys: ['x', 'y'] },
  { id: 'scale', label: 'Scale', keys: ['scale'] },
  { id: 'rotation', label: 'Rotation', keys: ['rotation'] },
  { id: 'opacity', label: 'Opacity', keys: ['opacity'] },
  { id: 'size', label: 'Size', keys: ['w', 'h'], kinds: ['rect', 'ellipse', 'polygon', 'star', 'path', 'text', 'image'] },
  { id: 'radius', label: 'Corner radius', keys: ['radius'], kinds: ['rect', 'polygon', 'star', 'path', 'image'] },
  { id: 'corners', label: 'Each corner', keys: ['rtl', 'rtr', 'rbr', 'rbl'], kinds: ['rect'] },
  { id: 'smooth', label: 'Corner smoothing', keys: ['smooth'], kinds: ['rect'] },
  { id: 'points', label: 'Points', keys: ['sides', 'inner'], kinds: ['polygon', 'star'] },
  { id: 'arc', label: 'Arc', keys: ['arcStart', 'arcSweep', 'inner'], kinds: ['ellipse'] },
  { id: 'path', label: 'Path shape', keys: ['d'], kinds: ['path'] },
  { id: 'fill', label: 'Fill', keys: ['fill'], kinds: [...SHAPES, 'text'] },
  { id: 'stroke', label: 'Stroke', keys: ['stroke', 'strokeWidth'], kinds: SHAPES },
  { id: 'dash', label: 'Dashes', keys: ['dash', 'gap', 'dashOffset'], kinds: SHAPES },
  { id: 'trim', label: 'Trim path', keys: ['trimStart', 'trimEnd', 'trimOffset'], kinds: SHAPES },
  { id: 'shadow', label: 'Shadow', keys: ['shadow', 'shadowX', 'shadowY', 'shadowBlur'] },
  { id: 'inset', label: 'Inner shadow', keys: ['inset', 'insetX', 'insetY', 'insetBlur'], kinds: SHAPES },
  { id: 'blur', label: 'Layer blur', keys: ['blur'] },
  { id: 'glass', label: 'Liquid Glass', keys: ['glassBlur', 'glassRefract', 'glassDepth', 'glassDisperse', 'glassTint', 'glassLight', 'glassAngle', 'glassSat', 'glassMelt', 'glassProg', 'glassProgAngle'], kinds: SHAPES },
];
export const groupsFor = (kind: LayerKind) => PROP_GROUPS.filter(g => !g.kinds || g.kinds.includes(kind));
/** "X" + "Y" reads as "Position" and so on; anything left over keeps its own label. */
export function describeProps(keys: Iterable<PropKey>, say: (s: string) => string = s => s): string {
  const left = new Set(keys), out: string[] = [];
  for (const g of PROP_GROUPS) if (g.keys.length > 1 && g.keys.every(k => left.has(k))) { out.push(say(g.label)); for (const k of g.keys) left.delete(k); }
  for (const k of PROP_KEYS) if (left.has(k)) out.push(say(PROP_LABELS[k]));
  return out.join(say(', '));
}

/** Keyframes that exist in `b` but not in `a`, on tracks that gained keyframes (moving one does not count). */
export function addedKeys(a: MotionDoc, b: MotionDoc): { layerId: string; key: PropKey; t: number; started: boolean }[] {
  const out: { layerId: string; key: PropKey; t: number; started: boolean }[] = [];
  if (a.timeline.tracks === b.timeline.tracks) return out;
  for (const [layerId, tr] of Object.entries(b.timeline.tracks)) {
    if (!a.layers.some(l => l.id === layerId)) continue;
    for (const [key, keys] of Object.entries(tr) as [PropKey, Keyframe[]][]) {
      const before = a.timeline.tracks[layerId]?.[key] ?? [];
      if (!keys || keys.length <= before.length) continue;
      for (const k of keys) if (!before.some(x => sameTime(x.t, k.t))) out.push({ layerId, key, t: k.t, started: before.length === 0 });
    }
  }
  return out;
}

// ── Copy and paste ───────────────────────────────────────────────────────────
export interface KeyClip { layerId: string; key: PropKey; dt: number; v: number | string; ease: Ease }
export function copyKeys(doc: MotionDoc, refs: Iterable<string>): KeyClip[] {
  const found = [...refs].map(parseKeyRef).map(r => ({ r, k: trackOf(doc, r.layerId, r.key)?.find(x => sameTime(x.t, r.t)) })).filter(x => x.k);
  const t0 = Math.min(...found.map(x => x.r.t));
  return found.map(({ r, k }) => ({ layerId: r.layerId, key: r.key, dt: +(r.t - t0).toFixed(4), v: k!.v, ease: k!.ease }));
}
/** Pastes at `t`. Keyframes copied from one layer land on `target` when one is given. Returns the new selection. */
export function pasteKeys(doc: MotionDoc, clip: KeyClip[], t: number, target?: string | null): Set<string> {
  const out = new Set<string>();
  const oneLayer = new Set(clip.map(c => c.layerId)).size === 1;
  for (const c of clip) {
    const layerId = oneLayer && target ? target : c.layerId;
    if (!doc.layers.some(l => l.id === layerId)) continue;
    const at = snapTime(doc, t + c.dt);
    if (t + c.dt > doc.timeline.duration + EPS) continue;
    upsertKey(doc, layerId, c.key, at, c.v, c.ease);
    out.add(keyRef(layerId, c.key, at));
  }
  return out;
}

// A selected keyframe is addressed by where it sits.
export const keyRef = (layerId: string, key: PropKey, t: number) => `${layerId}|${key}|${t.toFixed(4)}`;
export function parseKeyRef(ref: string): { layerId: string; key: PropKey; t: number } {
  const i = ref.lastIndexOf('|'), j = ref.lastIndexOf('|', i - 1);
  return { layerId: ref.slice(0, j), key: ref.slice(j + 1, i) as PropKey, t: parseFloat(ref.slice(i + 1)) };
}

/** Move the selected keyframes by `dt`, starting from `base` (the document when the drag began). Returns the new selection. */
export function moveKeys(doc: MotionDoc, base: MotionDoc, refs: Iterable<string>, dt: number): Set<string> {
  const sel = [...refs].map(parseKeyRef);
  let min = Infinity, max = -Infinity;
  for (const r of sel) { min = Math.min(min, r.t); max = Math.max(max, r.t); }
  const shift = Math.min(doc.timeline.duration - max, Math.max(-min, dt));
  const out = new Set<string>();
  const groups = new Map<string, typeof sel>();
  for (const r of sel) { const g = `${r.layerId}|${r.key}`; groups.set(g, [...(groups.get(g) ?? []), r]); }
  for (const [, rs] of groups) {
    const { layerId, key } = rs[0]!;
    const src = trackOf(base, layerId, key);
    if (!src) continue;
    const moving = src.filter(k => rs.some(r => sameTime(r.t, k.t))).map(k => ({ ...k, t: snapTime(doc, k.t + shift) }));
    const staying = src.filter(k => !rs.some(r => sameTime(r.t, k.t)) && !moving.some(m => sameTime(m.t, k.t))).map(k => ({ ...k }));
    (doc.timeline.tracks[layerId] ??= {})[key] = [...staying, ...moving].sort((a, b) => a.t - b.t);
    for (const m of moving) out.add(keyRef(layerId, key, m.t));
  }
  return out;
}

/** The selected keys grouped by track, each with its keyframes in time order. */
function selectedTracks(doc: MotionDoc, refs: Iterable<string>) {
  const groups = new Map<string, { layerId: string; key: PropKey; times: number[] }>();
  for (const r of [...refs].map(parseKeyRef)) { const g = `${r.layerId}|${r.key}`; const e = groups.get(g); if (e) e.times.push(r.t); else groups.set(g, { layerId: r.layerId, key: r.key, times: [r.t] }); }
  return [...groups.values()].map(g => ({ ...g, keys: trackOf(doc, g.layerId, g.key) ?? [] }));
}
/** The same curve run backwards: easing in becomes easing out. */
export const reverseEase = (e: Ease): Ease => (Array.isArray(e) ? [1 - e[2], 1 - e[3], 1 - e[0], 1 - e[1]] : e === 'in' ? 'out' : e === 'out' ? 'in' : e);

/**
 * Stretches or squeezes the selected keyframes in time about `pivot` (the first selected key by default).
 * Keys that would land on an unselected key replace it. Returns the new selection.
 */
export function scaleKeys(doc: MotionDoc, base: MotionDoc, refs: Iterable<string>, k: number, pivot?: number): Set<string> {
  const tracks = selectedTracks(base, refs), out = new Set<string>();
  const p = pivot ?? Math.min(...tracks.flatMap(g => g.times));
  for (const g of tracks) {
    const moving = g.keys.filter(x => g.times.some(t => sameTime(t, x.t))).map(x => ({ ...x, t: snapTime(doc, Math.min(doc.timeline.duration, Math.max(0, p + (x.t - p) * k))) }));
    // Two keys squeezed onto one frame: the later one wins.
    const merged = new Map<string, Keyframe>(); for (const m of moving) merged.set(m.t.toFixed(4), m);
    const staying = g.keys.filter(x => !g.times.some(t => sameTime(t, x.t)) && ![...merged.values()].some(m => sameTime(m.t, x.t))).map(x => ({ ...x }));
    (doc.timeline.tracks[g.layerId] ??= {})[g.key] = [...staying, ...merged.values()].sort((a, b) => a.t - b.t);
    for (const m of merged.values()) out.add(keyRef(g.layerId, g.key, m.t));
  }
  return out;
}

/** Plays the selected keyframes backwards over the same span: values swap ends and curves turn around. */
export function reverseKeys(doc: MotionDoc, refs: Iterable<string>): Set<string> {
  const out = new Set<string>();
  for (const g of selectedTracks(doc, refs)) {
    const lo = Math.min(...g.times), hi = Math.max(...g.times);
    const inside = g.keys.filter(x => x.t >= lo - EPS && x.t <= hi + EPS);
    if (inside.length < 2) { inside.forEach(x => out.add(keyRef(g.layerId, g.key, x.t))); continue; }
    // A key's ease shapes the way to the next key; backwards, that way belongs to the key that now comes first.
    const flipped = inside.map((x, i) => ({ t: snapTime(doc, lo + hi - x.t), v: x.v, ease: i > 0 ? reverseEase(inside[i - 1]!.ease) : inside[inside.length - 1]!.ease })).reverse();
    const outside = g.keys.filter(x => x.t < lo - EPS || x.t > hi + EPS);
    (doc.timeline.tracks[g.layerId] ??= {})[g.key] = [...outside, ...flipped].sort((a, b) => a.t - b.t);
    flipped.forEach(x => out.add(keyRef(g.layerId, g.key, x.t)));
  }
  return out;
}

export function allKeyTimes(doc: MotionDoc, layerId?: string | null): number[] {
  const ts = new Set<number>();
  for (const [id, tr] of Object.entries(doc.timeline.tracks)) {
    if (layerId && id !== layerId) continue;
    for (const keys of Object.values(tr)) for (const k of keys ?? []) ts.add(+k.t.toFixed(4));
  }
  return [...ts].sort((a, b) => a - b);
}

// ── Animation presets: write ready-made keyframes at the playhead ─────────────
export type PresetKind = 'in' | 'out' | 'emphasis' | 'glass';
export interface Preset {
  id: string; name: string; hint: string; kind?: PresetKind;
  apply: (doc: MotionDoc, layerId: string, t0: number, cur: Props) => void;
  /** Offered only for layers like this. */
  when?: (l: Layer, cur: Props) => boolean;
  /** Splits text into letters first, then runs this preset on each letter, one after another. */
  letters?: string;
}
const put = (doc: MotionDoc, id: string, key: PropKey, pts: [number, number | string, Ease?][]) => {
  for (const [t, v, e] of pts) if (t <= doc.timeline.duration + EPS) upsertKey(doc, id, key, snapTime(doc, t), v, e);
};
export const PRESETS: Preset[] = [
  { id: 'fadeIn', kind: 'in', name: 'Fade in', hint: '0.4 s', apply: (d, id, t, c) => put(d, id, 'opacity', [[t, 0, 'out'], [t + 0.4, c.opacity || 1]]) },
  { id: 'fadeOut', kind: 'out', name: 'Fade out', hint: '0.4 s', apply: (d, id, t, c) => put(d, id, 'opacity', [[t, c.opacity, 'in'], [t + 0.4, 0]]) },
  { id: 'slideUp', kind: 'in', name: 'Slide up', hint: 'Move + fade in', apply: (d, id, t, c) => { put(d, id, 'y', [[t, c.y + 40, 'out'], [t + 0.5, c.y]]); put(d, id, 'opacity', [[t, 0, 'out'], [t + 0.3, c.opacity || 1]]); } },
  { id: 'slideIn', kind: 'in', name: 'Slide in', hint: 'From the left', apply: (d, id, t, c) => { put(d, id, 'x', [[t, c.x - 60, 'out'], [t + 0.5, c.x]]); put(d, id, 'opacity', [[t, 0, 'out'], [t + 0.3, c.opacity || 1]]); } },
  { id: 'blurIn', kind: 'in', name: 'Blur in', hint: 'Soft focus', apply: (d, id, t, c) => { put(d, id, 'blur', [[t, 16, 'out'], [t + 0.6, c.blur]]); put(d, id, 'opacity', [[t, 0, 'out'], [t + 0.35, c.opacity || 1]]); } },
  { id: 'slideDown', kind: 'out', name: 'Slide down', hint: 'Move + fade out', apply: (d, id, t, c) => { put(d, id, 'y', [[t, c.y, 'in'], [t + 0.4, c.y + 40]]); put(d, id, 'opacity', [[t, c.opacity, 'in'], [t + 0.4, 0]]); } },
  { id: 'pop', kind: 'in', name: 'Pop', hint: 'Spring scale', apply: (d, id, t, c) => { put(d, id, 'scale', [[t, 0, 'spring'], [t + 0.6, c.scale || 1]]); put(d, id, 'opacity', [[t, 0, 'out'], [t + 0.15, c.opacity || 1]]); } },
  { id: 'shrink', kind: 'out', name: 'Shrink out', hint: '0.3 s', apply: (d, id, t, c) => { put(d, id, 'scale', [[t, c.scale, 'in'], [t + 0.3, 0]]); put(d, id, 'opacity', [[t + 0.1, c.opacity, 'in'], [t + 0.3, 0]]); } },
  { id: 'pulse', kind: 'emphasis', name: 'Pulse', hint: 'Scale up and back', apply: (d, id, t, c) => put(d, id, 'scale', [[t, c.scale, 'out'], [t + 0.18, c.scale * 1.15, 'inOut'], [t + 0.45, c.scale]]) },
  { id: 'spin', kind: 'emphasis', name: 'Spin', hint: '360°', apply: (d, id, t, c) => put(d, id, 'rotation', [[t, c.rotation, 'inOut'], [t + 0.8, c.rotation + 360]]) },
  { id: 'shake', kind: 'emphasis', name: 'Shake', hint: 'Wiggle', apply: (d, id, t, c) => put(d, id, 'rotation', [[t, c.rotation, 'out'], [t + 0.08, c.rotation - 10, 'inOut'], [t + 0.2, c.rotation + 8, 'inOut'], [t + 0.32, c.rotation - 5, 'inOut'], [t + 0.44, c.rotation + 3, 'inOut'], [t + 0.55, c.rotation]]) },
  { id: 'drawOn', kind: 'in', name: 'Draw on', hint: 'The outline draws itself', when: (l, c) => l.kind !== 'text' && l.kind !== 'image' && c.strokeWidth > 0,
    apply: (d, id, t) => { put(d, id, 'trimStart', [[t, 0]]); put(d, id, 'trimEnd', [[t, 0, 'inOut'], [t + 0.9, 100]]); } },
  { id: 'lettersUp', kind: 'in', name: 'Letters rise', hint: 'Letter by letter', letters: 'slideUp', when: l => l.kind === 'text' || (l.kind === 'group' && !l.op), apply: () => {} },
  { id: 'lettersPop', kind: 'in', name: 'Letters pop', hint: 'Letter by letter', letters: 'pop', when: l => l.kind === 'text' || (l.kind === 'group' && !l.op), apply: () => {} },
  { id: 'lightSweep', kind: 'glass', name: 'Light sweep', hint: 'The rim light goes round', when: l => !!l.glass,
    apply: (d, id, t, c) => { put(d, id, 'glassAngle', [[t, c.glassAngle, 'inOut'], [t + 1.6, c.glassAngle + 360]]); put(d, id, 'glassLight', [[t, c.glassLight, 'inOut'], [t + 0.8, Math.min(100, c.glassLight + 30), 'inOut'], [t + 1.6, c.glassLight]]); } },
  { id: 'glassShine', kind: 'glass', name: 'Shine', hint: 'A quick flash on the rim', when: l => !!l.glass,
    apply: (d, id, t, c) => put(d, id, 'glassLight', [[t, c.glassLight, 'out'], [t + 0.25, 100, 'inOut'], [t + 0.7, c.glassLight]]) },
  { id: 'frostIn', kind: 'glass', name: 'Frost in', hint: 'Clear to frosted', when: l => !!l.glass,
    apply: (d, id, t, c) => { put(d, id, 'glassBlur', [[t, 0, 'out'], [t + 0.7, c.glassBlur || 20]]); put(d, id, 'glassRefract', [[t, 0, 'out'], [t + 0.7, c.glassRefract || 30]]); } },
];
