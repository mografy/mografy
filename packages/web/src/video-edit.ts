// Video clips (片段) on the timeline's video track. A thin layer over core's timeline ops (applyTimelineOps, the
// same checked ops as the MCP's timeline_edit): it turns what the pointer and keys do into ops, clamping drags so
// they stay valid (clips on a track never overlap, and never pass the ends of their source).
import { clipEnd, DEFAULT_VIDEO_TRACK, MIN_CLIP } from '@mografy/core/browser';
import type { VideoClip } from '@mografy/core';
import { runOps } from './timeline-ops.js';
import type { TimelineState } from './timeline-edit.js';

export { MIN_CLIP };
const EPS = 1e-6;
export const clipsOf = (s: TimelineState): VideoClip[] => s.edits.video ?? [];
const trackOf = (c: VideoClip) => c.track || DEFAULT_VIDEO_TRACK;
/** Clips on one track in time order. */
export const trackClips = (s: TimelineState, track = DEFAULT_VIDEO_TRACK) => clipsOf(s).filter(c => trackOf(c) === track).sort((a, b) => a.start - b.start);
/** The other clips on a clip's track, before and after it. */
function around(s: TimelineState, c: VideoClip) {
  const others = trackClips(s, trackOf(c)).filter(x => x.id !== c.id);
  return { before: Math.max(0, ...others.filter(x => x.start < c.start).map(clipEnd)), after: Math.min(Infinity, ...others.filter(x => x.start > c.start).map(x => x.start)) };
}
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
type Result = { state: TimelineState; id?: string | undefined; error?: string | undefined };
const newId = (before: TimelineState, after: TimelineState) => clipsOf(after).find(c => !clipsOf(before).some(b => b.id === c.id))?.id;

/**
 * Place `file` (its first `length` seconds) at `start`. One track holds one clip at a time: dropped inside a clip,
 * the new one goes right after it, and the clips after it move later to make room.
 */
export function addClip(s: TimelineState, file: string, start: number, length: number, track = DEFAULT_VIDEO_TRACK): Result {
  const list = trackClips(s, track);
  let at = Math.max(0, start);
  const inside = list.find(c => c.start < at - EPS && at < clipEnd(c) - EPS);
  if (inside) at = clipEnd(inside);
  const later = list.filter(c => c.start >= at - EPS), push = later.length ? Math.max(0, at + length - later[0]!.start) : 0;
  const moves = push ? later.reverse().map(c => ({ op: 'video_move', id: c.id, start: c.start + push })) : [];
  // A file that lists no tracks keeps listing none for clips on v1 (the tracks are written when one changes).
  const add = track === DEFAULT_VIDEO_TRACK && !s.edits.tracks?.length ? {} : { track };
  const r = runOps(s, [...moves, { op: 'video_add', file, start: at, to: length, ...add }], [{ file, kind: 'video', duration: length }]);
  return { ...r, id: newId(s, r.state) };
}

/** Split a clip at film time `t` into two that play exactly what it played; returns the second's id. */
export function splitClip(s: TimelineState, id: string, t: number): Result {
  const r = runOps(s, [{ op: 'video_split', id, at: t }]);
  return { ...r, id: newId(s, r.state) };
}

/** Ripple delete: remove a clip; the later clips on its track move up to close the gap. */
export const rippleDelete = (s: TimelineState, id: string) => runOps(s, [{ op: 'video_delete', id, ripple: true }]).state;

/** Move a clip to start at `start`, kept between its neighbours. */
export function moveClip(s: TimelineState, id: string, start: number): TimelineState {
  const c = clipsOf(s).find(x => x.id === id);
  if (!c) return s;
  const { before, after } = around(s, c);
  return runOps(s, [{ op: 'video_move', id, start: clamp(start, before, Math.max(before, after - (clipEnd(c) - c.start))) }]).state;
}

/**
 * Trim one end of a clip to film time `t`. The left end moves the clip's start and its source `from` together, so
 * the picture stays where it was; the right end moves `to`. Neither passes the source's ends (0 and `sourceLength`),
 * a neighbouring clip, or leaves less than MIN_CLIP.
 */
export function trimClip(s: TimelineState, id: string, edge: 'in' | 'out', t: number, sourceLength = Infinity): TimelineState {
  const c = clipsOf(s).find(x => x.id === id);
  if (!c) return s;
  const { before, after } = around(s, c), end = clipEnd(c);
  // Files keep 4 decimals: round the shortest-clip limits inward so a rounded length is never under one frame.
  const up = (v: number) => Math.ceil(v * 1e4) / 1e4, down = (v: number) => Math.floor(v * 1e4) / 1e4;
  const to = edge === 'in' ? clamp(t, Math.max(before, c.start - c.from), down(end - MIN_CLIP)) : clamp(t, up(c.start + MIN_CLIP), Math.min(after, c.start + sourceLength - c.from));
  return runOps(s, [{ op: 'video_trim', id, edge, to }]).state;
}

/** Volume 0–1. */
export const setClipVolume = (s: TimelineState, id: string, volume: number) =>
  runOps(s, [{ op: 'video_volume', id, volume: Math.round(clamp(volume, 0, 1) * 100) / 100 }]).state;
