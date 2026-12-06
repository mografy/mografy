// The timeline's edit state as pure functions over (layers, edits). The player shows a change at once; the server then
// compiles the same edits into the scene. The editor lists no animation layers; it edits shots, subtitles and the
// AI's clips, and keeps every layer edit the AI made.
import type { LayersMeta, TimelineEdits, TimelineLayer } from '@mografy/core';

export interface TimelineState { layers: TimelineLayer[]; edits: TimelineEdits }
export const stateOf = (meta: LayersMeta): TimelineState => ({ layers: structuredClone(meta.layers), edits: structuredClone(meta.edits) });

/** Drop empty fields; everything a layer edit does not touch (shots, clips, segments, video, audio, tracks) is kept. */
export function clean(edits: TimelineEdits): TimelineEdits {
  const out: TimelineEdits = {};
  if (edits.layers && Object.keys(edits.layers).length) out.layers = edits.layers;
  if (edits.added?.length) out.added = edits.added;
  if (edits.removed?.length) out.removed = edits.removed;
  if (edits.order?.length) out.order = edits.order;
  if (edits.shots?.length) out.shots = edits.shots;
  if (edits.shy?.length) out.shy = edits.shy;
  if (edits.clips?.length) out.clips = edits.clips;
  if (edits.segments?.length) out.segments = edits.segments;
  if (edits.video?.length) out.video = edits.video;
  if (edits.audio?.length) out.audio = edits.audio;
  if (edits.tracks?.length) out.tracks = edits.tracks;
  if (edits.parts?.length) out.parts = edits.parts;
  if (edits.captions?.length) out.captions = edits.captions;
  if (edits.captionStyle) out.captionStyle = edits.captionStyle;
  return out;
}

/** Snap targets in seconds: bars and beats, the playhead, the start and the end. */
export interface SnapTarget { t: number; kind: 'bar' | 'beat' | 'playhead' | 'edge' | 'start' | 'end' }
export function snapTargets(duration: number, playhead: number, beats: { t: number; bar: boolean }[]): SnapTarget[] {
  const out: SnapTarget[] = [{ t: 0, kind: 'start' }, { t: duration, kind: 'end' }, { t: playhead, kind: 'playhead' }];
  for (const b of beats) out.push({ t: b.t, kind: b.bar ? 'bar' : 'beat' });
  return out;
}
/** The nearest target within `tolerance` seconds of any of `times` (for a move, both ends), and the shift to it. */
export function snap(times: number[], targets: SnapTarget[], tolerance: number): { shift: number; target: SnapTarget } | null {
  let best: { shift: number; target: SnapTarget } | null = null;
  const priority = { playhead: 0, edge: 1, start: 1, end: 1, bar: 2, beat: 3 } as const;
  for (const t of times) for (const target of targets) {
    const shift = target.t - t;
    if (Math.abs(shift) > tolerance) continue;
    if (!best || Math.abs(shift) < Math.abs(best.shift) - 1e-6 || (Math.abs(Math.abs(shift) - Math.abs(best.shift)) < 1e-6 && priority[target.kind] < priority[best.target.kind])) best = { shift, target };
  }
  return best;
}

/** Undo history of edit states, capped. */
/** A change kept outside timeline.json (transitions live in mografy.json): undone and redone by its own two calls. */
export interface HistoryAction { undo(): void; redo(): void }
const isAction = (x: TimelineState | HistoryAction): x is HistoryAction => typeof (x as HistoryAction).undo === 'function';
/** Undo and redo: timeline states, with the odd change made elsewhere in between, in the order they happened. */
export class History {
  private past: (TimelineState | HistoryAction)[] = []; private future: (TimelineState | HistoryAction)[] = [];
  push(before: TimelineState | HistoryAction) { this.past.push(before); if (this.past.length > 200) this.past.shift(); this.future = []; }
  undo(current: TimelineState): TimelineState | HistoryAction | undefined {
    const s = this.past.pop(); if (!s) return undefined;
    if (isAction(s)) { s.undo(); this.future.push(s); return s; }
    this.future.push(current); return s;
  }
  redo(current: TimelineState): TimelineState | HistoryAction | undefined {
    const s = this.future.pop(); if (!s) return undefined;
    if (isAction(s)) { s.redo(); this.past.push(s); return s; }
    this.past.push(current); return s;
  }
  clear() { this.past = []; this.future = []; }
  get canUndo() { return this.past.length > 0; }
  get canRedo() { return this.future.length > 0; }
}
