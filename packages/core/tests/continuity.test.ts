import { test } from 'node:test';
import assert from 'node:assert/strict';
import { joins, joinWarnings } from '../src/index.js';

const W = 128, H = 72, N = 61, CUT = 30;
/** Two textured things; `pose` says where each stands and how much of it shows. */
function film(pose: (f: number) => { x: number; y: number; on: number; kind: number }[], ground: (f: number) => number = () => 20) {
  const data = new Uint8Array(N * W * H);
  for (let f = 0; f < N; f++) {
    data.fill(ground(f), f * W * H, (f + 1) * W * H);
    for (const t of pose(f)) for (let j = 0; j < 20; j++) for (let i = 0; i < 44; i++) {
      const x = Math.round(t.x) + i, y = Math.round(t.y) + j; if (x < 0 || y < 0 || x >= W || y >= H) continue;
      const lit = ((i >> 1) * 73 + (j >> 1) * 151 + (i >> 1) * (j >> 1) * 37 + t.kind * 59) % 101 < 45, v = f * W * H + y * W + x;
      data[v] = data[v]! + (lit ? 200 : 0) * t.on;
    }
  }
  return joins({ step: 1 / 30, size: W * H, width: W, data }, [{ end: CUT / 30 }, { end: 2 }])[0]!;
}
const ramp = (f: number, a: number, b: number) => Math.min(1, Math.max(0, (f - a) / (b - a)));
const slide = (f: number) => { const u = ramp(f, 18, 42); return u * u * (3 - 2 * u); };

test('a fade to an empty frame before the next thing is not joined', () => {
  const j = film(f => [{ x: 42, y: 26, on: 1 - ramp(f, 22, 28), kind: 0 }, { x: 42, y: 26, on: ramp(f, 31, 37), kind: 1 }]);
  assert.deepEqual(j.faults, ['empty']);
  assert.match(joinWarnings([j])[0]!, /not-joined: 1 of 1 .*S01→S02 1s, the frame is nearly empty/);
});

test('two shots on one strip are joined', () => {
  const j = film(f => [{ x: 42 - slide(f) * 100, y: 26, on: 1, kind: 0 }, { x: 142 - slide(f) * 100, y: 26, on: 1, kind: 1 }]);
  assert.deepEqual(j.faults, []);
  assert.deepEqual(joinWarnings([j]), []);
});

test('one thing that stays through the cut joins it', () => {
  assert.deepEqual(film(f => [{ x: 30 + f * .4, y: 26, on: 1, kind: 0 }]).faults, []);
});

test('a movement that turns back at the cut is found', () => {
  const j = film(f => [{ x: 40 + (f < CUT ? f - CUT : CUT - f) * 2.4 + 30, y: 26, on: 1, kind: 0 }]);
  assert.deepEqual(j.faults, ['reverses']);
});

test('a flash is found, and frames without a width are left alone', () => {
  assert.ok(film(() => [{ x: 42, y: 26, on: .2, kind: 0 }], f => f < CUT ? 20 : 120).faults.includes('flash'));
  assert.deepEqual(joins({ step: 1 / 30, size: 100, data: new Uint8Array(6000) }, [{ end: 1 }, { end: 2 }]), []);
});
