import assert from 'node:assert/strict';
import test from 'node:test';
import { clipsFor, newClip } from '../src/motion-clips.js';

const film = { width: 1920, height: 1080, duration: 10, fps: 60 };
test('a new Motion clip keeps its shape, sits in the middle and gets an id of its own', () => {
  const first = newClip([], 'clips/a.mografy', { name: 'Logo', width: 1080, height: 1080 }, film, 2);
  assert.deepEqual(first, { id: 'motion', name: 'Logo', file: 'clips/a.mografy', start: 2, x: 0.2188, y: 0, w: 0.5625, h: 1 });
  const second = newClip([first], 'clips/片頭.mografy', { width: 1920, height: 1080 }, film, 99);
  assert.equal(second.id, 'motion-2'); assert.equal(second.name, '片頭'); assert.ok(second.start < film.duration);
});

test('each Frame of a file becomes a clip after the one before; what starts after the film is named', () => {
  const frame = (name: string, seconds: number) => ({ path: `clips/${name}.mografy`, name, width: 1920, height: 1080, seconds });
  const { clips, late } = clipsFor([], [frame('A', 4), frame('B', 5), frame('C', 1)], 'Shop', film, 2);
  assert.deepEqual(clips.map(c => [c.id, c.name, c.start]), [['motion', 'A', 2], ['motion-2', 'B', 6]]);
  assert.deepEqual(late, ['C']);
  assert.equal(clipsFor([], [frame('', 4)], 'Shop', film, 0).clips[0]!.name, 'Shop');
});

test('the sound of a Frame is placed with its clip', () => {
  const frame = { path: 'clips/a.mografy', name: 'A', width: 1920, height: 1080, seconds: 3, sound: { file: 'assets/tone.wav', start: .5, volume: .8 } };
  assert.deepEqual(clipsFor([], [frame], 'A', film, 2, [{ id: 'au1', file: 'assets/x.wav', from: 0, to: 1, start: 0, volume: 1, track: 'a1' }]).audio, [{ id: 'au2', file: 'assets/tone.wav', from: 0, to: 2.5, start: 2.5, volume: .8, track: 'a1' }]);
});
