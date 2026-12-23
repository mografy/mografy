import test from 'node:test';
import assert from 'node:assert/strict';
import { FrameAccumulator, finishFrame } from '../src/post.js';
import type { MixingSpace, PostSettings } from '../src/post.js';

/** Pictures with flat areas, ramps, highlights and noise, so ties, both ends of the range and glow all occur. */
function picture(w: number, h: number, n: number) {
  const out = new Uint8ClampedArray(w * h * 4);
  let s = (n + 1) * 2654435761 >>> 0;
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 4) {
    s = Math.imul(s ^ s >>> 15, 2246822519) + 374761393 >>> 0;
    const kind = (x * 4 / w | 0) + (y * 2 / h | 0);
    for (let c = 0; c < 3; c++) out[i + c] = kind === 0 ? 77 + n : kind === 1 ? x * 3 + y + c * 40 + n * 5 : kind === 2 ? (n & 1 ? 255 : 0) : kind === 3 ? 250 + c : s >>> c * 8;
    out[i + 3] = 255;
  }
  return out;
}
const both = (w: number, h: number, space: MixingSpace, feed: (acc: FrameAccumulator) => void) => {
  const rust = new FrameAccumulator(w, h, space), js = new FrameAccumulator(w, h, space, 'js');
  assert.ok(rust.core, 'the compiled mixer runs here'); assert.equal(js.core, undefined);
  feed(rust); feed(js);
  return (settings: Partial<PostSettings>, label: string) => {
    const s = { glow: 0, grain: 0, seed: 4000000000, frame: 7, ...settings };
    const a = finishFrame(rust, s), b = finishFrame(js, s);
    assert.equal(a.length, b.length);
    assert.equal(a.findIndex((v, i) => v !== b[i]), -1, `${label} ${space} ${w}x${h} ${JSON.stringify(settings)}`);
  };
};
const LOOKS: Partial<PostSettings>[] = [{}, { dither: true }, { grain: .03 }, { grain: 1, dither: true }, { glow: .3 }, { glow: 1, grain: .02, dither: true }];

test('the compiled mixer gives the same bytes as the JavaScript one', () => {
  for (const space of ['srgb', 'linear'] as const) for (const [w, h] of [[1, 1], [3, 2], [67, 41], [320, 181]] as const) for (const samples of [1, 2, 3, 4, 8, 16]) {
    const same = both(w, h, space, acc => { for (let n = 0; n < samples; n++) acc.add(picture(w, h, n)); });
    for (const look of LOOKS) same(look, `${samples} samples`);
  }
});

test('samples summed on the graphics card finish the same in both', () => {
  const w = 67, h = 41;
  for (const space of ['srgb', 'linear'] as const) for (const count of [2, 8, 16]) {
    const data = new Uint8Array(w * h * 8), low = picture(w, h, 3), high = picture(w, h, 4), top = space === 'linear' ? 255 : count - 1;
    data.set(low); data.set(high.map(v => v * top / 255), low.length);
    const same = both(w, h, space, acc => acc.addMixed(data.buffer, count));
    for (const look of LOOKS) same(look, `mixed ${count}`);
  }
});

test('a reset accumulator starts again, and finished frames are their own copies', () => {
  const w = 32, h = 16, acc = new FrameAccumulator(w, h), none = { glow: 0, grain: 0, seed: 1, frame: 0 };
  acc.add(picture(w, h, 5)); const first = finishFrame(acc, none), kept = first.slice();
  acc.reset(); acc.add(picture(w, h, 6)); const second = finishFrame(acc, none);
  assert.deepEqual(first, kept); assert.notDeepEqual(second, first);
  assert.equal(second.buffer.byteLength, w * h * 4);
});
