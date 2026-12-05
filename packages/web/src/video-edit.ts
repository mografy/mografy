// Video clips (片段) on the timeline's video track, as pure functions over the timeline state like timeline-edit.ts.
// They live in the timeline file's `video`; the player plays them under the film and exports draw them the same way.
import { clipLength, DEFAULT_VIDEO_TRACK } from '@mografy/core/browser';
import type { VideoClip } from '@mografy/core';
import { clean } from './timeline-edit.js';
import type { TimelineState } from './timeline-edit.js';

/** Shortest clip the editor makes, in seconds. */
export const MIN_CLIP = 0.1;
const r4 = (v: number) => Math.round(v * 1e4) / 1e4;
export const clipsOf = (s: TimelineState): VideoClip[] => s.edits.video ?? [];
const withClips = (s: TimelineState, video: VideoClip[]): TimelineState => ({ ...s, edits: clean({ ...s.edits, video }) });
const nextId = (s: TimelineState) => {
  const used = new Set(clipsOf(s).map(c => c.id));
  let n = 1; while (used.has(`clip-${n}`)) n++;
  return `clip-${n}`;
};
/** Clips on one track in time order. */
export const trackClips = (s: TimelineState, track = DEFAULT_VIDEO_TRACK) => clipsOf(s).filter(c => c.track === track).sort((a, b) => a.start - b.start);

/**
 * Place `file` (its first `length` seconds) at `start`; returns the new clip's id. One track holds one clip at a
 * time: dropped inside a clip, the new one goes right after it, and the clips after it move later to make room.
 */
export function addClip(s: TimelineState, file: string, start: number, length: number, track = DEFAULT_VIDEO_TRACK): { state: TimelineState; id: string } {
  const id = nextId(s), len = r4(Math.max(MIN_CLIP, length)), list = trackClips(s, track);
  let at = r4(Math.max(0, start));
  const inside = list.find(c => c.start < at - 1e-9 && at < c.start + clipLength(c) - 1e-9);
  if (inside) at = r4(inside.start + clipLength(inside));
  const next = list.find(c => c.start >= at - 1e-9), push = next ? Math.max(0, at + len - next.start) : 0;
  const moved = clipsOf(s).map(c => push && c.track === track && c.start >= at - 1e-9 ? { ...c, start: r4(c.start + push) } : c);
  return { id, state: withClips(s, [...moved, { id, file, from: 0, to: len, start: at, volume: 1, track }]) };
}

/**
 * Split a clip at film time `t` into two clips that play exactly what it played: the first keeps its id and ends at
 * `t`, the second starts there. Nothing happens when `t` is not inside the clip (or too close to an end).
 */
export function splitClip(s: TimelineState, id: string, t: number): { state: TimelineState; id?: string } {
  const clip = clipsOf(s).find(c => c.id === id);
  if (!clip) return { state: s };
  const at = t - clip.start;
  if (at < MIN_CLIP - 1e-9 || clipLength(clip) - at < MIN_CLIP - 1e-9) return { state: s };
  const cut = r4(clip.from + at), second: VideoClip = { ...clip, id: nextId(s), from: cut, start: r4(t) };
  const list = clipsOf(s).flatMap(c => c.id === id ? [{ ...c, to: cut }, second] : [c]);
  return { state: withClips(s, list), id: second.id };
}

/** Ripple delete: remove a clip, and every later clip on its track moves earlier by its length (the gap closes). */
export function rippleDelete(s: TimelineState, id: string): TimelineState {
  const clip = clipsOf(s).find(c => c.id === id);
  if (!clip) return s;
  const length = clipLength(clip);
  // A clip that started inside the deleted one moves only back to where the deleted one started.
  return withClips(s, clipsOf(s).filter(c => c.id !== id).map(c => c.track === clip.track && c.start >= clip.start - 1e-9 ? { ...c, start: r4(c.start - Math.min(length, c.start - clip.start)) } : c));
}

/** Move a clip to start at `start` (not before 0). */
export function moveClip(s: TimelineState, id: string, start: number): TimelineState {
  return withClips(s, clipsOf(s).map(c => c.id === id ? { ...c, start: r4(Math.max(0, start)) } : c));
}

/**
 * Trim one end of a clip to film time `t`. The left end moves the clip's start and its source `from` together, so
 * the picture stays where it was; the right end moves `to`. Neither passes the source's ends (0 and `sourceLength`)
 * or leaves less than MIN_CLIP.
 */
export function trimClip(s: TimelineState, id: string, edge: 'in' | 'out', t: number, sourceLength = Infinity): TimelineState {
  return withClips(s, clipsOf(s).map(c => {
    if (c.id !== id) return c;
    if (edge === 'out') return { ...c, to: r4(Math.min(sourceLength, Math.max(c.from + MIN_CLIP, c.from + (t - c.start)))) };
    const shift = Math.min(c.to - MIN_CLIP - c.from, Math.max(-c.from, -c.start, t - c.start));
    return { ...c, from: r4(c.from + shift), start: r4(c.start + shift) };
  }));
}

/** Volume 0–1. */
export function setClipVolume(s: TimelineState, id: string, volume: number): TimelineState {
  return withClips(s, clipsOf(s).map(c => c.id === id ? { ...c, volume: Math.round(Math.min(1, Math.max(0, volume)) * 100) / 100 } : c));
}
