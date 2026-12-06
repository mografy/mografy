import assert from 'node:assert/strict';
import test from 'node:test';
import type { TimelineLayer } from '@mografy/core';
import { clipsOf, deleteClip, setClipVolume } from '../src/video-edit.ts';
import { audioOf, removeSound, setSoundVolume } from '../src/audio-edit.ts';
import type { TimelineState } from '../src/timeline-edit.ts';

const layer = (id: string, start: number, end: number): TimelineLayer => ({ id, base: id, name: id, in: start, out: end, enter: 'none', exit: 'none', hidden: false, locked: false, subtitles: [], edited: [] });
/** As timeline_edit leaves a file: two video clips back to back on v1, and two sound clips on a1. */
const placed = (): TimelineState => ({ layers: [layer('bg', 0, 20)], edits: {
  video: [{ id: 'a', file: 'assets/a.mp4', from: 0, to: 4, start: 0, volume: 1, track: 'v1' }, { id: 'b', file: 'assets/b.mp4', from: 0, to: 3, start: 4, volume: 1, track: 'v1' }],
  audio: [{ id: 's', file: 'assets/s.wav', from: 0, to: 2, start: 1, volume: 1, track: 'a1' }, { id: 't', file: 'assets/t.wav', from: 0, to: 2, start: 3, volume: 1, track: 'a1' }],
} });

test('deleting a clip the AI placed leaves the others where they were', () => {
  const v = deleteClip(placed(), 'a');
  assert.deepEqual(clipsOf(v).map(c => [c.id, c.start]), [['b', 4]]);
  const a = removeSound(placed(), 's');
  assert.deepEqual(audioOf(a).map(c => [c.id, c.start]), [['t', 3]]);
});

test('volume is kept between 0 and 1, in hundredths', () => {
  assert.equal(clipsOf(setClipVolume(placed(), 'b', 0.456)).find(c => c.id === 'b')!.volume, 0.46);
  assert.equal(clipsOf(setClipVolume(placed(), 'b', 3)).find(c => c.id === 'b')!.volume, 1);
  assert.equal(audioOf(setSoundVolume(placed(), 't', -1)).find(c => c.id === 't')!.volume, 0);
});
