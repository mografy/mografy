import assert from 'node:assert/strict';
import test from 'node:test';
import { PlaySize } from '../src/play-size.ts';

/** Plays `frames` frames that cost what `cost` says at a size. Returns the size after each. */
function run(cost: (size: number, frame: number) => number, frames: number): number[] {
  const p = new PlaySize(), out: number[] = []; let n = 0;
  p.begin(s => cost(s, n++));
  for (let i = 0; i < frames; i++) { p.took(cost(p.size, n++)); out.push(p.size); }
  return out;
}
const changes = (sizes: number[]) => sizes.filter((s, i) => i && s !== sizes[i - 1]).length;

test('a clip whose time hardly depends on its size plays at full size within a second and a half', () => {
  // A 3D layer on an M5: 3.9 ms at a quarter, 6.2 ms in full; six of them: 9.5 and 14.2. The first frame is slow.
  for (const [small, full] of [[3.9, 6.2], [9.5, 14.2]]) {
    const sizes = run((s, i) => (i ? small! + (full! - small!) * (s * s - .0625) / .9375 : 350), 600);
    assert.equal(sizes[90], 1); assert.equal(sizes.at(-1), 1);
    assert.ok(sizes.slice(90).every(s => s === 1));
  }
});
test('a clip that is quick anyway starts at full size', () => assert.ok(run(s => 8 * s * s, 60).every(s => s === 1)));
test('a clip whose time goes by its area settles, and hardly ever tries a larger size', () => {
  const sizes = run(s => 60 * s * s, 3600);
  assert.equal(sizes[1000], .5);
  assert.ok(changes(sizes) <= 10, `${changes(sizes)} changes in a minute`);
});
test('one stuck frame does not leave a clip small', () => {
  const sizes = run((s, i) => (i === 200 ? 200 : 5 + 3 * s), 400);
  assert.ok(sizes.includes(.25) || sizes.some(s => s < 1)); assert.equal(sizes[300], 1);
});
test('a clip too slow at every size stays at the smallest', () => assert.ok(run(() => 80, 200).every(s => s === .25)));
