import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sampleTimes } from '@mografy/core';
import { lookSteps, lookTimes } from '../src/film-look.js';
import { soundMix } from '../src/timeline-video.js';

const look = { fps: 30, samples: 8, mixing: 'linear', shutter: 180, centred: true, glow: 0, grain: 0, dither: false, seed: 1 } as const;
test('a still mixes the same moments as the frame of the video', () => {
  const near = (a: number[], b: number[]) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]!) < 1e-9));
  for (const k of [1, 20]) for (const centred of [true, false]) near(lookTimes(k / 30, { ...look, centred }, 8, 2), sampleTimes(k, 30, 8, 180, centred ? 'centred' : 'after'));
  assert.ok(lookTimes(2, look, 8, 2).every(t => t <= 2));
});
test('a slow device gets fewer samples, but never the few that show as copies', () => {
  assert.deepEqual(lookSteps(16), [16, 8, 4, 1]); assert.deepEqual(lookSteps(6), [6, 1]); assert.deepEqual(lookSteps(2), [2, 1]); assert.deepEqual(lookSteps(1), [1]);
  assert.equal(lookTimes(1, look, 4, 2).length, 4);
});
test('sound is mixed without changing its loudness', async () => {
  assert.equal(await soundMix(undefined, undefined, 2), undefined);
  assert.deepEqual(await soundMix(undefined, { path: 'm.mp3', gain: .5 }, 2, 1), { inputs: ['-i', 'm.mp3'], map: ['-map', '1:a:0', '-af', 'volume=0.5,apad,atrim=0:2'] });
  const both = (await soundMix('c.wav', { path: 'm.mp3', gain: 1 }, 2))!; assert.deepEqual(both.inputs, ['-i', 'c.wav', '-i', 'm.mp3']); assert.match(both.map[1]!, /amix=inputs=2:duration=first:normalize=0/);
});
