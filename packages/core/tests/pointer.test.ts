// A pointer that behaves is left alone; each way of misbehaving is told once, under its own name.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { launchGates, pointerProblems, POINTER_FIX, POINTER_LIMIT, within } from '../src/index.js';
import type { FrameTrace, TracedPointer } from '../src/index.js';

const STEP = 1 / 30, BOX = [900, 500, 1100, 500, 1100, 580, 900, 580];
/** Comes from under the frame in 12 frames, rests 8, presses 4, leaves in 12; the control changes at `on`. */
function good(change: (p: TracedPointer, i: number) => TracedPointer | undefined = p => p, on = 24): FrameTrace[] {
  return Array.from({ length: 40 }, (_, i) => { const k = i < 12 ? (12 - i) / 12 : i < 24 ? 0 : (i - 24) / 12, p = i <= 37 ? change({ x: 1000 + 300 * k * k, y: 540 + 700 * k * k, size: 112, alpha: 1, press: i >= 20 && i < 24 ? 1 : 0 }, i) : undefined; return { pointers: p ? [p] : [], spots: [{ name: '1 button', box: BOX, click: true, on: i >= on ? 1 : 0 }], lines: [] }; });
}
const faults = (f: FrameTrace[]) => pointerProblems(f, STEP).map(p => p.fault);
test('in, at rest, pressed, changed, out: nothing to say', () => assert.deepEqual(faults(good()), []));
test('it jumps', () => assert.ok(faults(good((p, i) => i === 8 ? { ...p, x: p.x - 500 } : p)).includes('cursor-jumps')));
test('it is suddenly there, gone or fading', () => { assert.ok(faults(good((p, i) => i < 10 ? undefined : p)).includes('cursor-appears')); assert.ok(faults(good((p, i) => i > 25 ? undefined : p)).includes('cursor-appears')); assert.ok(faults(good((p, i) => i > 25 ? { ...p, alpha: .5 } : p)).includes('cursor-appears')); });
test('it changes size', () => assert.deepEqual(faults(good((p, i) => i > 15 ? { ...p, size: 150 } : p)), ['cursor-size']));
test('it presses beside the control, and what changes then has no cause', () => assert.deepEqual(faults(good(p => ({ ...p, x: p.x + 200 }))).sort(), ['cursor-misses', 'no-cause']));
test('it presses a place nobody can press', () => assert.ok(faults(good().map(f => ({ ...f, spots: f.spots.map(s => ({ ...s, click: false })) }))).includes('cursor-misses')));
test('it presses on the way', () => assert.ok(faults(good((p, i) => ({ ...p, press: i >= 10 && i < 14 ? 1 : 0 }), 14)).includes('cursor-rushed')));
test('the same screen twice in the frame, as at a cut, is no rush', () => assert.deepEqual(faults(good().map((f, i) => i < 19 ? { ...f, spots: [{ ...f.spots[0]!, box: BOX.map((v, n) => n % 2 ? v : v - 3000 - 100 * i) }, ...f.spots] } : f)), []));
test('something changes first', () => assert.deepEqual(faults(good(p => p, 15)), ['no-cause']));
test('two at once, and one over a headline', () => {
  assert.ok(faults(good().map(f => ({ ...f, pointers: f.pointers.flatMap(p => [p, p]) }))).includes('two-cursors'));
  assert.deepEqual(faults(good().map(f => ({ ...f, lines: [{ text: 'Read me', box: [700, 520, 700, 90] as const }] }))), ['cursor-covers']);
});
test('carried and let go: where something takes it, or nowhere', () => {
  const carry = (x: number) => good((p, i) => ({ ...p, x: p.x + x, press: i < 22 ? 1 : 0, ...(i < 22 ? { held: true } : {}) })).map(f => ({ ...f, spots: f.spots.map(s => ({ ...s, click: false })) }));
  assert.deepEqual(faults(carry(0)), []); assert.deepEqual(faults(carry(300)), ['cursor-misses']);
});
test('a film without controls is only asked how its pointer moves', () => assert.deepEqual(faults(good().map(f => ({ ...f, spots: [] }))), []));
test('inside a turned box, and just beside it', () => { const turned = [0, 50, 50, 0, 100, 50, 50, 100]; assert.ok(within(turned, 50, 50)); assert.ok(!within(turned, 10, 10)); assert.ok(within(turned, 22, 22, 6)); assert.ok(!within(turned, 15, 15, 6)); });
test('each is a gate with a limit and a fix', () => {
  const shots = [{ title: 'S01 press', end: 2, job: 'demo' as const }, { title: 'S02 end', end: 4, job: 'end' as const }];
  for (const fault of Object.keys(POINTER_FIX) as (keyof typeof POINTER_FIX)[]) { const { failures } = launchGates({ shots, pace: 'launch', duration: 4, height: 1080 }, { events: [], pointer: [{ fault, time: 1, value: 'x' }] } as never); assert.deepEqual(failures.filter(f => f.gate === fault), [{ gate: fault, time: 1, shot: 'S01', value: 'x', limit: POINTER_LIMIT[fault], fix: POINTER_FIX[fault] }]); }
});
