// A thing that goes for a few frames and comes back is found; things that arrive, leave, pass, dim or cross-fade are not.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blinks, blinkWarnings } from '../src/index.js';

/** The rows, beside four others that stand all the time. */
const STEP = 1 / 30, rows = (levels: string[]) => levels.map((l, i) => ({ what: `row ${i + 1}`, levels: l }));
const of = (...levels: string[]) => blinks([...rows(levels), ...['a', 'b', 'c', 'd'].map(what => ({ what, levels: '9'.repeat(levels[0]!.length) }))], STEP);
test('a row that is gone for four frames is found, with its time and length', () => assert.deepEqual(of('99999999990000999999'), [{ time: .33, frames: 4, what: ['row 1'] }]));
test('one frame is enough, and so is a short dip through a fade', () => { assert.equal(of('99999909999')[0]!.frames, 1); assert.equal(of('9999973025799999').length, 1); });
test('what goes together is told once', () => {
  const [b, ...more] = of('999999000099999', '999999900009999', '999999000999999'); assert.equal(more.length, 0); assert.equal(b!.what.length, 3);
  assert.match(blinkWarnings([b!])[0]!, /^blink: “row 1”, “row 2” and 1 more gone for 4 frames at 0\.20s, then back\./); assert.deepEqual(blinkWarnings([]), []);
});
test('two at different times are two', () => assert.equal(of('9999990099999999999999', '9999999999999990099999').length, 2));
const FINE: [string, string][] = [
  ['it arrives', '00002479999999'], ['it leaves', '99999997420000'], ['it is dimmed, never gone', '9999955455999999'], ['it goes, and comes again much later', '999999000000000000009999999'],
  ['it only passed before', '00099000999999'], ['it only flashes up again', '9999999000099000000'], ['it stands', '9999999999999'],
];
for (const [what, levels] of FINE) test(`nothing is wrong when ${what}`, () => assert.deepEqual(of(levels), []));
test('a shot that leaves takes its words along: the same name in the next shot is another thing', () => {
  assert.deepEqual(blinks(rows(['99999900000000', '99999900000000', '99999900099999']), STEP), []);
  assert.deepEqual(blinks(rows(['99999900099999', '99999900099999', '99999900099999']), STEP), [], 'and so is a whole screen that comes again');
});
