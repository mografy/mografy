// The compiled search (join-core, Rust) must give exactly the numbers of the TypeScript in continuity.ts.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { joinCore } from '../src/join-core.js';
import { joins } from '../src/continuity.js';

/** Blocks and noise that move, cut and fade, `width` × `height`. */
function film(width: number, height: number, count: number) {
  const size = width * height, data = new Uint8Array(size * count); let seed = 7;
  const random = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  for (let f = 0; f < count; f++) {
    const cut = f >= count / 2, at = f * size;
    for (let i = 0; i < size; i++) data[at + i] = (cut ? 190 : 20) + random() * 12;
    for (let n = 0; n < 9; n++) {
      const x0 = Math.round(n * 17 + f * (n % 3 - 1) * 1.7), y0 = (n * 23 + (cut ? 9 : 0)) % height, v = n * 28;
      for (let y = y0; y < Math.min(height, y0 + 11); y++) for (let x = Math.max(0, x0); x < Math.min(width, x0 + 14); x++) data[at + y * width + x] = (x + y) % 5 ? v : 255 - v;
    }
  }
  return { step: 1 / 60, size, width, data };
}

test('the compiled search runs here', () => assert.ok(joinCore(160, 90)));
for (const [w, h] of [[160, 90], [90, 160], [97, 61], [8, 8], [5, 4]] as const) test(`joins are the same compiled and in TypeScript, ${w}×${h}`, () => {
  const frames = film(w, h, 120), shots = [{ end: .3 }, { end: 1 }, { end: 1.6 }, { end: 2 }];
  assert.deepEqual(joins(frames, shots), joins(frames, shots, 'js'));
});
test('one search is the same to the last bit whatever the picture', () => {
  const W = 160, H = 90, { data, size } = film(W, H, 60), search = joinCore(W, H)!;
  const still = search(data.subarray(0, size), data.subarray(0, size), new Float32Array(size).fill(5));
  assert.deepEqual(still, { share: 1, x: 0, y: 0 });
  assert.deepEqual(search(data.subarray(0, size), data.subarray(size, size * 2), new Float32Array(size)), { share: 1, x: 0, y: 0 });
});
