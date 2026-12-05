// Segments (分段): editing groups of layers, stored in the timeline file's `segments`. Pure functions over the
// timeline state, like timeline-edit.ts. A segment never changes a frame; it lets the editor select, move, trim and
// enter several layers as one. A segment lists every layer inside it, including those of the segments nested in it.
import { SEGMENT_MAX_DEPTH, segmentDepths } from '@mografy/core/browser';
import type { Segment, TimelineLayer } from '@mografy/core';
import { clean, MIN_LENGTH, removeLayer, setLayer } from './timeline-edit.js';
import type { TimelineState } from './timeline-edit.js';

type Declared = (l: TimelineLayer) => Partial<Pick<TimelineLayer, 'in' | 'out'>>;
const r4 = (v: number) => Math.round(v * 1e4) / 1e4;
export const segmentsOf = (s: TimelineState): Segment[] => s.edits.segments ?? [];
const withSegments = (s: TimelineState, segments: Segment[]): TimelineState => ({ ...s, edits: clean({ ...s.edits, segments }) });

/** The segments directly inside `scope` (null: the top level). */
export const childSegments = (s: TimelineState, scope: string | null) => segmentsOf(s).filter(x => (x.parent ?? null) === scope);
/** The path from the top level down to `id`. */
export function segmentPath(s: TimelineState, id: string | null): Segment[] {
  const byId = new Map(segmentsOf(s).map(x => [x.id, x])), out: Segment[] = [];
  for (let at = id ? byId.get(id) : undefined; at && out.length <= SEGMENT_MAX_DEPTH; at = at.parent ? byId.get(at.parent) : undefined) out.unshift(at);
  return out;
}
/** Every segment inside `id`, at any depth. */
export function descendants(s: TimelineState, id: string): Segment[] {
  const out: Segment[] = [], list = segmentsOf(s);
  const walk = (parent: string) => { for (const x of list) if (x.parent === parent && !out.includes(x)) { out.push(x); walk(x.id); } };
  walk(id);
  return out;
}
/** What the timeline shows inside `scope`: its child segments, and its layers that are in none of them. */
export function scopeView(s: TimelineState, scope: string | null) {
  const inside = scope === null ? null : new Set(segmentsOf(s).find(x => x.id === scope)?.layers ?? []);
  const segments = childSegments(s, scope), grouped = new Set(segments.flatMap(x => x.layers));
  const layers = s.layers.filter(l => (!inside || inside.has(l.id)) && !grouped.has(l.id));
  return { segments, layers };
}

/** "分段 1", "分段 2", …: the first number no segment uses. */
export function nextSegmentName(s: TimelineState, prefix: string) {
  const used = new Set(segmentsOf(s).map(x => x.name));
  let n = 1; while (used.has(`${prefix} ${n}`)) n++;
  return `${prefix} ${n}`;
}
const nextId = (s: TimelineState) => {
  const used = new Set([...segmentsOf(s).map(x => x.id), ...s.layers.map(l => l.id)]);
  let n = 1; while (used.has(`seg-${n}`)) n++;
  return `seg-${n}`;
};
/** How deep a segment's subtree reaches below it (0 when it has no children). */
const below = (s: TimelineState, id: string): number => Math.max(0, ...childSegments(s, id).map(x => 1 + below(s, x.id)));

export type SegmentResult = { state: TimelineState; id?: string; error?: 'empty' | 'depth' };
/**
 * Group layers and segments of `scope` into a new segment inside it. Its in and out cover what it groups. Fails
 * when nothing is picked, or when the new level would nest a segment deeper than SEGMENT_MAX_DEPTH.
 */
export function createSegment(s: TimelineState, pick: { layers: string[]; segments: string[] }, scope: string | null, name: string): SegmentResult {
  const all = segmentsOf(s), kids = all.filter(x => pick.segments.includes(x.id) && (x.parent ?? null) === scope);
  const layers = new Set([...pick.layers.filter(id => s.layers.some(l => l.id === id)), ...kids.flatMap(x => x.layers)]);
  if (!layers.size && !kids.length) return { state: s, error: 'empty' };
  const depth = (scope ? segmentDepths(all).get(scope) ?? 0 : 0) + 1;
  if (depth + Math.max(0, ...kids.map(k => 1 + below(s, k.id))) > SEGMENT_MAX_DEPTH) return { state: s, error: 'depth' };
  const covered = s.layers.filter(l => layers.has(l.id));
  const lo = Math.min(...covered.map(l => l.in), ...kids.map(k => k.in)), hi = Math.max(...covered.map(l => l.out), ...kids.map(k => k.out));
  const id = nextId(s), kidIds = new Set(kids.map(k => k.id));
  // List the layers in stack order, so a segment reads top to bottom like the timeline.
  const segment: Segment = { id, name, layers: s.layers.filter(l => layers.has(l.id)).map(l => l.id), in: r4(lo), out: r4(hi), ...(scope ? { parent: scope } : {}) };
  const next = all.map(x => kidIds.has(x.id) ? { ...x, parent: id } : x);
  // A new segment goes where the first segment it groups was, or at the end.
  const at = next.findIndex(x => kidIds.has(x.id));
  next.splice(at < 0 ? next.length : at, 0, segment);
  return { state: withSegments(s, next), id };
}

/** Dissolve a segment: its entry goes, its layers stay as they are, and segments inside it move up one level. */
export function dissolveSegment(s: TimelineState, id: string): TimelineState {
  const target = segmentsOf(s).find(x => x.id === id);
  if (!target) return s;
  const next = segmentsOf(s).filter(x => x.id !== id).map(x => {
    if (x.parent !== id) return x;
    const { parent: _, ...rest } = x;
    return target.parent ? { ...rest, parent: target.parent } : rest;
  });
  return withSegments(s, next);
}

export function renameSegment(s: TimelineState, id: string, name: string): TimelineState {
  const v = name.trim().slice(0, 120);
  if (!v) return s;
  return withSegments(s, segmentsOf(s).map(x => x.id === id ? { ...x, name: v } : x));
}

/** Delete a segment and everything in it: its layers, and the segments nested in it. */
export function deleteSegment(s: TimelineState, id: string): TimelineState {
  const target = segmentsOf(s).find(x => x.id === id);
  if (!target) return s;
  const gone = new Set([id, ...descendants(s, id).map(x => x.id)]), layers = new Set(target.layers);
  let next = s;
  for (const l of target.layers) next = removeLayer(next, l);
  return withSegments(next, segmentsOf(s).filter(x => !gone.has(x.id)).map(x => ({ ...x, layers: x.layers.filter(l => !layers.has(l)) })));
}

/** Locked layers in a segment: they stop it moving or trimming. */
export const lockedIn = (s: TimelineState, id: string) => {
  const ids = new Set(segmentsOf(s).find(x => x.id === id)?.layers ?? []);
  return s.layers.filter(l => ids.has(l.id) && l.locked);
};

/** Move a segment to start at `start`: every layer and segment inside moves with it, within [0, duration]. */
export function moveSegment(s: TimelineState, id: string, start: number, duration: number, declared?: Declared): TimelineState {
  const target = segmentsOf(s).find(x => x.id === id);
  if (!target || lockedIn(s, id).length) return s;
  const ids = new Set(target.layers), members = s.layers.filter(l => ids.has(l.id));
  const lo = Math.min(target.in, ...members.map(l => l.in)), hi = Math.max(target.out, ...members.map(l => l.out));
  const dt = Math.min(Math.max(start - target.in, -lo), duration - hi);
  if (!dt) return s;
  let next = s;
  for (const l of members) next = setLayer(next, l.id, { in: l.in + dt, out: l.out + dt }, declared?.(l));
  const moved = new Set([id, ...descendants(s, id).map(x => x.id)]);
  return withSegments(next, segmentsOf(s).map(x => moved.has(x.id) ? { ...x, in: r4(x.in + dt), out: r4(x.out + dt) } : x));
}

/**
 * Trim one end of a segment. Layers inside that cross the new edge are trimmed to it; the edge cannot pass the
 * far end of any layer inside (less one frame), so no layer is cut away. Moving the edge outward only widens the
 * segment. Segments nested inside are clamped the same way.
 */
export function trimSegment(s: TimelineState, id: string, edge: 'in' | 'out', t: number, duration: number, declared?: Declared): TimelineState {
  const target = segmentsOf(s).find(x => x.id === id);
  if (!target || lockedIn(s, id).length) return s;
  const ids = new Set(target.layers), members = s.layers.filter(l => ids.has(l.id)), nested = descendants(s, id);
  let next = s;
  if (edge === 'in') {
    const at = r4(Math.max(0, Math.min(t, target.out - MIN_LENGTH, ...members.map(l => l.out - MIN_LENGTH), ...nested.map(x => x.out - MIN_LENGTH))));
    for (const l of members) if (l.in < at) next = setLayer(next, l.id, { in: at }, declared?.(l));
    const inner = new Set(nested.map(x => x.id));
    return withSegments(next, segmentsOf(s).map(x => x.id === id ? { ...x, in: at } : inner.has(x.id) && x.in < at ? { ...x, in: at } : x));
  }
  const at = r4(Math.min(duration, Math.max(t, target.in + MIN_LENGTH, ...members.map(l => l.in + MIN_LENGTH), ...nested.map(x => x.in + MIN_LENGTH))));
  for (const l of members) if (l.out > at) next = setLayer(next, l.id, { out: at }, declared?.(l));
  const inner = new Set(nested.map(x => x.id));
  return withSegments(next, segmentsOf(s).map(x => x.id === id ? { ...x, out: at } : inner.has(x.id) && x.out > at ? { ...x, out: at } : x));
}

export interface ShotSegment { name: string; start: number; end: number; layers: string[] }
/**
 * One segment per shot of the beat table, for the "by shot" mode of the create dialog. A layer goes to the shot it
 * starts in, even when it runs into the next. Shots without layers are listed too (with none).
 */
export function segmentsByShot(layers: readonly TimelineLayer[], shots: readonly { end: number; title?: string | undefined }[], name: (i: number, title?: string) => string): ShotSegment[] {
  return shots.map((shot, i) => {
    const start = i ? shots[i - 1]!.end : 0, last = i === shots.length - 1;
    return { name: name(i, shot.title), start, end: shot.end, layers: layers.filter(l => l.in >= start - 1e-6 && (l.in < shot.end - 1e-6 || last)).map(l => l.id) };
  });
}
/** Create the shot segments at the top level of `scope`, skipping shots without layers. */
export function createShotSegments(s: TimelineState, list: readonly ShotSegment[], scope: string | null): SegmentResult {
  let next = s, first: string | undefined;
  const taken = new Set(scopeView(s, scope).segments.flatMap(x => x.layers));
  for (const item of list) {
    const layers = item.layers.filter(id => !taken.has(id));
    if (!layers.length) continue;
    const result = createSegment(next, { layers, segments: [] }, scope, item.name);
    if (result.error) return { state: s, error: result.error };
    next = result.state; first ??= result.id;
    // A shot segment spans its shot, even where its layers end earlier.
    const created = segmentsOf(next).find(x => x.id === result.id)!;
    next = withSegments(next, segmentsOf(next).map(x => x.id === created.id ? { ...x, in: r4(Math.min(x.in, item.start)), out: r4(Math.max(x.out, item.end)) } : x));
  }
  return first ? { state: next, id: first } : { state: s, error: 'empty' };
}
