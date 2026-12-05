// Segments (分段): editing groups of layers, stored in the timeline file's `segments`. A thin layer over core's
// timeline ops (applyTimelineOps, shared with the MCP's timeline_edit): creating, renaming, dissolving and deleting
// are ops; moving and trimming change the layers inside, and the segment's in and out follow its layers. A segment
// never changes a frame. It lists every layer inside it, including those of the segments nested in it.
import { SEGMENT_MAX_DEPTH } from '@mografy/core/browser';
import type { Segment, TimelineLayer } from '@mografy/core';
import { layersByShot } from '@mografy/core/browser';
import { shotColour } from '@mografy/runtime';
import { clean, MIN_LENGTH, removeLayer, setLayer } from './timeline-edit.js';
import type { TimelineState } from './timeline-edit.js';
import { runOps } from './timeline-ops.js';
import { deletePart } from './parts.js';

type Declared = (l: TimelineLayer) => Partial<Pick<TimelineLayer, 'in' | 'out'>>;
export const segmentsOf = (s: TimelineState): Segment[] => s.edits.segments ?? [];
/** After layers changed: segments grow to cover their layers, and a segment left without layers goes. */
const follow = (s: TimelineState) => runOps(s, []).state;
const r4 = (v: number) => Math.round(v * 1e4) / 1e4;
/** Set segment spans directly (a move or a trim of the segment itself), before `follow`. */
const respan = (s: TimelineState, change: (x: Segment) => Segment) => ({ ...s, edits: clean({ ...s.edits, segments: segmentsOf(s).map(change) }) });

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

export type SegmentResult = { state: TimelineState; id?: string | undefined; error?: 'empty' | 'depth' | 'nest' | 'invalid' | undefined; message?: string | undefined };
const created = (before: TimelineState, after: TimelineState) => segmentsOf(after).filter(x => !segmentsOf(before).some(b => b.id === x.id));
/**
 * Group layers and segments of `scope` into a new segment inside it (op segment_create). Fails when nothing is
 * picked, or when a picked item is a segment or sits in one: segments hold layers only and are not merged again.
 */
export function createSegment(s: TimelineState, pick: { layers: string[]; segments: string[] }, scope: string | null, name: string, span?: { in: number; out: number }): SegmentResult {
  const kids = childSegments(s, scope).filter(x => pick.segments.includes(x.id)).map(x => x.id);
  const layers = pick.layers.filter(id => s.layers.some(l => l.id === id));
  if (!kids.length && !layers.length) return { state: s, error: 'empty' };
  // Without a span it fits its layers; with one (the whole film, or the segment it sits in) it keeps that span.
  const r = runOps(s, [{ op: 'segment_create', name, layers: [...kids, ...layers], ...(span ? { in: span.in, out: span.out, fixed: true } : {}) }]);
  if (r.error) return { state: s, error: /nest at most/.test(r.error) ? 'depth' : /cannot be merged/.test(r.error) ? 'nest' : 'invalid', message: r.error };
  return { state: r.state, id: created(s, r.state)[0]?.id };
}

/** Dissolve a segment: its entry goes, its layers stay as they are, and segments inside it move up one level. */
export const dissolveSegment = (s: TimelineState, id: string) => runOps(s, [{ op: 'segment_dissolve', id }]).state;

/** A segment's label colour in the editor (op segment_colour). */
export const colourSegment = (s: TimelineState, id: string, colour: string) => runOps(s, [{ op: 'segment_colour', id, colour }]).state;
/** Mark layers, segments or tracks shy, or not (op shy_set): the timeline can hide them; they still draw. */
export const setShy = (s: TimelineState, ids: string[], shy: boolean) => ids.length ? runOps(s, [{ op: 'shy_set', ids, shy }]).state : s;
export const shyOf = (s: TimelineState) => new Set(s.edits.shy ?? []);
/**
 * Move where shot `index` ends (and the next starts): core's shot_set, as the MCP does. In a film with its own layers it
 * writes every shot end to `shots` and no layer moves; in a film without (`sequence`: its layers are its shots) it
 * moves the boundary between the two shot layers, which the state shows at once.
 */
export function setShotEnd(s: TimelineState, shots: readonly { end: number; title?: string | undefined }[], index: number, end: number, sequence = false): { state: TimelineState; error?: string | undefined } {
  const r = runOps(s, [{ op: 'shot_set', index, end }], [], shots, sequence);
  if (r.error || !sequence) return { state: r.state, error: r.error };
  const edits = r.state.edits.layers ?? {};
  const layers = r.state.layers.map(l => {
    const e = edits[l.id], was = s.edits.layers?.[l.id];
    if (!e || (e.in === was?.in && e.out === was?.out)) return l;
    const edited = new Set(l.edited); if (e.in !== undefined) edited.add('in'); if (e.out !== undefined) edited.add('out');
    return { ...l, in: e.in ?? l.in, out: e.out ?? l.out, edited: [...edited] };
  });
  return { state: { ...r.state, layers } };
}
/** The shot a time falls in (0-based), or -1 past the last shot. */
export const shotIndexAt = (shots: readonly { end: number }[], t: number) => shots.findIndex(x => t < x.end - 1e-6);
/** A segment's colour when the scene has no shots and none was picked. */
export const SEGMENT_COLOUR = '#6b7fd7';
/** A segment's label colour: its own, else the colour of the shot it starts in. */
export const segmentColour = (x: Segment, shots: readonly { end: number }[]) => {
  if (x.colour) return x.colour;
  const i = shotIndexAt(shots, x.in + 1e-4);
  return shots.length ? shotColour((i < 0 ? shots.length - 1 : i) + 1) : SEGMENT_COLOUR;
};

export function renameSegment(s: TimelineState, id: string, name: string): TimelineState {
  const v = name.trim().slice(0, 120);
  return v ? runOps(s, [{ op: 'segment_rename', id, name: v }]).state : s;
}

/** Delete a segment and everything in it: its layers, and the segments nested in it. */
export function deleteSegment(s: TimelineState, id: string): TimelineState {
  const target = segmentsOf(s).find(x => x.id === id);
  if (!target) return s;
  // The layers go the editor's way (a copy leaves `added`, a declared layer joins `removed`); the segments with them.
  // A component part inside goes whole (core's part_delete: its entry and its own segment).
  const parts = new Set((s.edits.parts ?? []).map(p => p.id));
  let next = s;
  for (const l of target.layers) next = parts.has(l) ? deletePart(next, l) : removeLayer(next, l);
  return follow(next);
}

/** Locked layers in a segment: they stop it moving or trimming. */
export const lockedIn = (s: TimelineState, id: string) => {
  const ids = new Set(segmentsOf(s).find(x => x.id === id)?.layers ?? []);
  return s.layers.filter(l => ids.has(l.id) && l.locked);
};

/** Move a segment to start at `start`: every layer inside moves with it, within [0, duration]. */
export function moveSegment(s: TimelineState, id: string, start: number, duration: number, declared?: Declared): TimelineState {
  const target = segmentsOf(s).find(x => x.id === id);
  if (!target || lockedIn(s, id).length) return s;
  const ids = new Set(target.layers), members = s.layers.filter(l => ids.has(l.id));
  if (!members.length) return s;
  const lo = Math.min(target.in, ...members.map(l => l.in)), hi = Math.max(target.out, ...members.map(l => l.out));
  const dt = Math.min(Math.max(start - target.in, -lo), duration - hi);
  if (!dt) return s;
  let next = s;
  for (const l of members) next = setLayer(next, l.id, { in: l.in + dt, out: l.out + dt }, declared?.(l));
  const moved = new Set([id, ...descendants(s, id).map(x => x.id)]);
  return follow(respan(next, x => moved.has(x.id) ? { ...x, in: r4(x.in + dt), out: r4(x.out + dt) } : x));
}

/**
 * Trim one end of a segment: layers inside that cross the new edge are trimmed to it. The edge cannot pass the far
 * end of any layer inside (less one frame), so no layer is cut away; moving it outward widens the segment only.
 * Segments nested inside are clamped the same way.
 */
export function trimSegment(s: TimelineState, id: string, edge: 'in' | 'out', t: number, duration: number, declared?: Declared): TimelineState {
  const target = segmentsOf(s).find(x => x.id === id);
  if (!target || lockedIn(s, id).length) return s;
  const ids = new Set(target.layers), members = s.layers.filter(l => ids.has(l.id)), inner = new Set(descendants(s, id).map(x => x.id));
  let next = s;
  // A fixed segment (a shot) trims only what lies inside it: layers reaching past its old edge keep their times there.
  const inside = (l: TimelineLayer) => !target.fixed || (edge === 'in' ? l.in >= target.in - 1e-6 : l.out <= target.out + 1e-6);
  if (edge === 'in') {
    const at = Math.max(0, Math.floor(Math.min(t, target.out - MIN_LENGTH, ...members.map(l => l.out - MIN_LENGTH)) * 1e4) / 1e4);
    for (const l of members) if (l.in < at && inside(l)) next = setLayer(next, l.id, { in: at }, declared?.(l));
    return follow(respan(next, x => x.id === id ? { ...x, in: at } : inner.has(x.id) && x.in < at ? { ...x, in: at } : x));
  }
  const at = Math.min(duration, Math.ceil(Math.max(t, target.in + MIN_LENGTH, ...members.map(l => l.in + MIN_LENGTH)) * 1e4) / 1e4);
  for (const l of members) if (l.out > at && inside(l)) next = setLayer(next, l.id, { out: at }, declared?.(l));
  return follow(respan(next, x => x.id === id ? { ...x, out: at } : inner.has(x.id) && x.out > at ? { ...x, out: at } : x));
}

export interface ShotSegment { name: string; start: number; end: number; layers: string[] }
/**
 * One segment per shot of the beat table, for the "by shot" mode of the create dialog, one after another. A layer goes
 * to the shot its name names (`S03 …`), else to the shot it starts in (core's layersByShot); layers drawn the whole
 * film and those under the main video stay out. Shots without layers are listed too (with none).
 */
export function segmentsByShot(layers: readonly TimelineLayer[], shots: readonly { end: number; title?: string | undefined }[], name: (i: number, title?: string) => string, under: readonly string[] = []): ShotSegment[] {
  const byShot = layersByShot(layers, shots, under);
  return shots.map((shot, i) => ({ name: name(i, shot.title), start: i ? shots[i - 1]!.end : 0, end: shot.end, layers: byShot[i]! }));
}
/** Create the shot segments at the top level of `scope` in one go, each spanning exactly its shot (fixed), skipping shots without layers. */
export function createShotSegments(s: TimelineState, list: readonly ShotSegment[], scope: string | null): SegmentResult {
  const taken = new Set(scopeView(s, scope).segments.flatMap(x => x.layers));
  const ops = list.map(item => ({ item, layers: item.layers.filter(id => !taken.has(id)) })).filter(x => x.layers.length)
    .map(({ item, layers }) => ({ op: 'segment_create', name: item.name, layers, in: item.start, out: item.end, fixed: true }));
  if (!ops.length) return { state: s, error: 'empty' };
  const r = runOps(s, ops);
  if (r.error) return { state: s, error: /nest at most/.test(r.error) ? 'depth' : /cannot be merged/.test(r.error) ? 'nest' : 'invalid', message: r.error };
  return { state: r.state, id: created(s, r.state)[0]?.id };
}
