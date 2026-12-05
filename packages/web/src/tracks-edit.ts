// Tracks (軌道) in the timeline: video, audio and animation tracks, their order, visibility, sound and lock, and the
// layers v1 draws over (the film's background). A thin layer over core's track ops (applyTimelineOps). A file that
// lists no tracks gets the default three the first time a track changes: animation, v1, audio.
import { DEFAULT_VIDEO_TRACK, sortTracks, videoUnder } from '@mografy/core/browser';
import type { Track, TrackKind, TrackLayout } from '@mografy/core';
import { clean, reorderLayer } from './timeline-edit.js';
import type { TimelineState } from './timeline-edit.js';
import { runOps } from './timeline-ops.js';

export interface TrackNames { anim: string; video: (n: number) => string; audio: (n: number) => string }
/** The tracks when the file lists none: the animation on top, the base video under it, the music at the bottom. */
export const defaultTracks = (names: TrackNames): Track[] => [
  { id: 'm1', kind: 'anim', name: names.anim, order: 0 },
  { id: DEFAULT_VIDEO_TRACK, kind: 'video', name: names.video(1), order: 1 },
  { id: 'a1', kind: 'audio', name: names.audio(1), order: 2 },
];
/** The tracks top to bottom, the defaults when the file lists none (v1 and an animation track are always there). */
export function tracksOf(s: TimelineState, names: TrackNames): Track[] {
  const list = s.edits.tracks?.length ? [...s.edits.tracks] : defaultTracks(names);
  if (!list.some(t => t.kind === 'anim')) list.unshift({ ...defaultTracks(names)[0]!, order: -1 });
  if (!list.some(t => t.id === DEFAULT_VIDEO_TRACK)) list.push({ ...defaultTracks(names)[1]!, order: Math.max(...list.filter(t => t.kind !== 'audio').map(t => t.order)) + 0.5 });
  if (!list.some(t => t.kind === 'audio')) list.push({ ...defaultTracks(names)[2]!, id: list.some(t => t.id === 'a1') ? 'a0' : 'a1', order: Math.max(...list.map(t => t.order)) + 1 });
  return sortTracks(list);
}
/** A track's name to show: core's own names ("Video 2", from the MCP or a first clip) in the editor's language. */
export function trackLabel(track: Track, names: TrackNames) {
  const m = /^(Video|Audio|Animation) (\d+)$/.exec(track.name);
  if (!m) return track.name;
  const n = Number(m[2]);
  return m[1] === 'Video' ? names.video(n) : m[1] === 'Audio' ? names.audio(n) : n === 1 ? names.anim : `${names.anim} ${n}`;
}
/** v1 (the base video), the first animation track (the scene's layers) and the last audio track stay. */
export function canDeleteTrack(list: readonly Track[], id: string) {
  const track = list.find(t => t.id === id);
  if (!track || track.id === DEFAULT_VIDEO_TRACK) return false;
  if (track.kind === 'anim') return list.find(t => t.kind === 'anim') !== track;
  return track.kind !== 'audio' || list.filter(t => t.kind === 'audio').length > 1;
}
/** Write the tracks out (with the defaults) so ops can act on them. */
const listed = (s: TimelineState, names: TrackNames): TimelineState =>
  s.edits.tracks?.length && s.edits.tracks.some(t => t.kind === 'anim') && s.edits.tracks.some(t => t.id === DEFAULT_VIDEO_TRACK) && s.edits.tracks.some(t => t.kind === 'audio') ? s
    : { ...s, edits: clean({ ...s.edits, tracks: tracksOf(s, names).map((t, i) => ({ ...t, order: i })) }) };
type Result = { state: TimelineState; error?: string | undefined };
const run = (s: TimelineState, names: TrackNames, ops: object[]): Result => runOps(listed(s, names), ops);

export const addTrack = (s: TimelineState, names: TrackNames, kind: TrackKind): Result & { id?: string | undefined } => {
  const base = listed(s, names), n = base.edits.tracks!.filter(t => t.kind === kind).length + 1;
  const r = runOps(base, [{ op: 'track_add', kind, name: kind === 'video' ? names.video(n) : kind === 'audio' ? names.audio(n) : `${names.anim} ${n}` }]);
  return { ...r, id: r.state.edits.tracks?.find(t => !base.edits.tracks!.some(b => b.id === t.id))?.id };
};
/** Delete a track and its clips (the editor asks first when there are clips). */
export const deleteTrack = (s: TimelineState, names: TrackNames, id: string): Result =>
  canDeleteTrack(tracksOf(s, names), id) ? run(s, names, [{ op: 'track_delete', id, confirm: true }]) : { state: s, error: 'keep' };
/** Move a track to `index` (0 = top); core keeps audio at the bottom and v1 under the other video tracks. */
export const reorderTrack = (s: TimelineState, names: TrackNames, id: string, index: number) => run(s, names, [{ op: 'track_reorder', id, index }]);
export const setTrack = (s: TimelineState, names: TrackNames, id: string, change: { hidden?: boolean; muted?: boolean; locked?: boolean; layout?: TrackLayout }) =>
  run(s, names, [{ op: 'track_set', id, ...change }]);
/** Clips on a track. */
export const clipsOnTrack = (s: TimelineState, id: string) => (s.edits.video ?? []).filter(c => c.track === id);

/** The layers v1 draws over (its own list, or the full-length bottom layer). */
export const underOf = (s: TimelineState, duration: number) => new Set(videoUnder(s.edits.tracks, s.layers, duration));
/**
 * Put a layer under the video (the film's background) or back over it. Layers under the video go to the bottom of
 * the stack, so what the timeline shows is the order they draw in.
 */
export function setUnder(s: TimelineState, names: TrackNames, id: string, below: boolean, duration: number): Result {
  const now = underOf(s, duration);
  if (below === now.has(id)) return { state: s };
  const next = below ? [...now, id] : [...now].filter(x => x !== id);
  let moved = s;
  if (below) moved = reorderLayer(moved, id, moved.layers.length - 1);
  else { const firstUnder = moved.layers.findIndex(l => now.has(l.id) && l.id !== id); if (firstUnder >= 0) moved = reorderLayer(moved, id, Math.max(0, firstUnder)); }
  // List the ids in stack order, top first.
  const order = moved.layers.map(l => l.id).filter(x => next.includes(x));
  return run(moved, names, [{ op: 'track_set', id: DEFAULT_VIDEO_TRACK, under: order }]);
}
