import assert from 'node:assert/strict';
import test from 'node:test';
import { timelineEditsSchema, videoTracks } from '@mografy/core';
import type { TimelineLayer } from '@mografy/core';
import { addTrack, canDeleteTrack, clipsOnTrack, deleteTrack, reorderTrack, setTrack, setUnder, trackLabel, tracksOf, underOf } from '../src/tracks-edit.ts';
import { addClip, moveClip } from '../src/video-edit.ts';
import type { TimelineState } from '../src/timeline-edit.ts';

const NAMES = { anim: '動畫', video: (n: number) => `影片 ${n}`, audio: (n: number) => `音訊 ${n}` };
const layer = (id: string, start: number, end: number): TimelineLayer => ({ id, base: id, name: id, in: start, out: end, enter: 'none', exit: 'none', hidden: false, locked: false, subtitles: [], edited: [] });
const state = (): TimelineState => ({ layers: [layer('title', 1, 3), layer('card', 2, 5), layer('bg', 0, 6)], edits: {} });
const ids = (s: TimelineState) => tracksOf(s, NAMES).map(t => t.id);

test('a file without tracks shows the defaults, and the first change writes them out', () => {
  const s = state();
  assert.deepEqual(ids(s), ['m1', 'v1', 'a1']);
  const added = addTrack(s, NAMES, 'video');
  assert.equal(added.id, 'v2');
  // A new video track sits above v1 (an overlay), v1 stays the lowest video track, audio stays at the bottom.
  assert.deepEqual(ids(added.state), ['m1', 'v2', 'v1', 'a1']);
  assert.equal(added.state.edits.tracks!.find(t => t.id === 'v2')!.name, '影片 2');
  assert.doesNotThrow(() => timelineEditsSchema.parse(added.state.edits));
  // A first clip on v1 does not write tracks out.
  assert.equal(addClip(s, 'assets/a.mp4', 0, 2).state.edits.tracks, undefined);
});

test('reordering: upper tracks draw on top, v1 stays the lowest video track, audio stays at the bottom', () => {
  let s = addTrack(state(), NAMES, 'video').state;
  s = reorderTrack(s, NAMES, 'v2', 0).state;
  assert.deepEqual(ids(s), ['v2', 'm1', 'v1', 'a1']);
  // v2 now draws over the animation; v1 under it.
  assert.deepEqual(videoTracks(s.edits.tracks).map(t => [t.id, t.above]), [['v1', false], ['v2', true]]);
  // v1 asked to go to the top still lands below v2.
  const up = ids(reorderTrack(s, NAMES, 'v1', 0).state);
  assert.ok(up.indexOf('v1') > up.indexOf('v2'));
  assert.deepEqual(ids(reorderTrack(s, NAMES, 'a1', 0).state).at(-1), 'a1');
});

test('hide, mute and lock are stored on the track; a locked track takes no clip edits', () => {
  let s = addTrack(state(), NAMES, 'video').state;
  s = addClip(s, 'assets/a.mp4', 1, 2, 'v2').state;
  const clip = clipsOnTrack(s, 'v2')[0]!;
  s = setTrack(s, NAMES, 'v2', { hidden: true, muted: true, locked: true }).state;
  assert.deepEqual(s.edits.tracks!.find(t => t.id === 'v2'), { id: 'v2', kind: 'video', name: '影片 2', order: 1, hidden: true, muted: true, locked: true });
  assert.deepEqual(videoTracks(s.edits.tracks).map(t => t.id), ['v1']);
  assert.equal(moveClip(s, clip.id, 3), s);
  assert.equal(addClip(s, 'assets/a.mp4', 4, 1, 'v2').error?.includes('locked'), true);
  assert.equal(deleteTrack(s, NAMES, 'v2').error?.includes('locked'), true);
});

test('deleting: v1, the first animation track and the last audio track stay; a track goes with its clips', () => {
  let s = addTrack(state(), NAMES, 'video').state;
  s = addClip(s, 'assets/a.mp4', 1, 2, 'v2').state;
  const list = tracksOf(s, NAMES);
  assert.deepEqual(['v1', 'm1', 'a1', 'v2'].map(id => canDeleteTrack(list, id)), [false, false, false, true]);
  assert.equal(deleteTrack(s, NAMES, 'v1').error, 'keep');
  const gone = deleteTrack(s, NAMES, 'v2').state;
  assert.deepEqual(ids(gone), ['m1', 'v1', 'a1']);
  assert.deepEqual(clipsOnTrack(gone, 'v2'), []);
  const two = addTrack(s, NAMES, 'audio').state;
  assert.equal(canDeleteTrack(tracksOf(two, NAMES), 'a2'), true);
  assert.equal(canDeleteTrack(tracksOf(two, NAMES), 'a1'), true);
});

test('the background: the full-length bottom layer is under v1 until the person moves layers', () => {
  const s = state();
  assert.deepEqual([...underOf(s, 6)], ['bg']);
  const card = setUnder(s, NAMES, 'card', true, 6).state;
  // Moved under, the layer goes to the bottom of the stack: the timeline shows the order it draws in.
  assert.deepEqual(card.layers.map(l => l.id), ['title', 'bg', 'card']);
  assert.deepEqual(new Set(card.edits.tracks!.find(t => t.id === 'v1')!.under), new Set(['bg', 'card']));
  const none = setUnder(setUnder(card, NAMES, 'card', false, 6).state, NAMES, 'bg', false, 6).state;
  assert.deepEqual(none.edits.tracks!.find(t => t.id === 'v1')!.under, []);
  assert.deepEqual([...underOf(none, 6)], []);
});

test('core names show in the editor language', () => {
  assert.equal(trackLabel({ id: 'v3', kind: 'video', name: 'Video 3', order: 0 }, NAMES), '影片 3');
  assert.equal(trackLabel({ id: 'm1', kind: 'anim', name: 'Animation 1', order: 0 }, NAMES), '動畫');
  assert.equal(trackLabel({ id: 'v3', kind: 'video', name: '我的畫中畫', order: 0 }, NAMES), '我的畫中畫');
});
