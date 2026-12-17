import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deadTime, crossings, frameDiffs, holdMotion, smoothness, smoothnessReport } from '../src/index.js';
import type { MotionFrames } from '../src/index.js';

const SIZE = 100, STEP = 1 / 30;
/** One frame per value: every pixel of frame i is grey value grey[i]; the change between frames is the difference. */
function film(grey: number[]): MotionFrames {
  const data = new Uint8Array(grey.length * SIZE);
  grey.forEach((g, i) => data.fill(Math.round(g), i * SIZE, (i + 1) * SIZE));
  return { step: STEP, size: SIZE, data };
}
/** Positions from frame-to-frame speeds, starting at 50. */
const from = (speeds: number[]) => speeds.reduce<number[]>((out, v) => [...out, out.at(-1)! + v], [50]);
const eased = (n: number, peak: number) => Array.from({ length: n }, (_, i) => peak * Math.sin(Math.PI * (i + .5) / n));
const still = (n: number) => Array<number>(n).fill(0);

test('frameDiffs is the mean change between neighbours', () => {
  assert.deepEqual(frameDiffs(film([10, 12, 12, 9])), [2, 0, 3]);
});

test('an eased move has no events', () => {
  const s = smoothness(film(from([...still(10), ...eased(30, 4), ...still(10)])));
  assert.deepEqual(s.events, []);
  assert.ok(s.max.diff > 3.5 && s.max.diff <= 4);
});

test('a one-frame pop inside a still is a jump', () => {
  const s = smoothness(film(from([...still(10), 6, ...still(10)])));
  assert.deepEqual(s.events.map(e => [e.kind, e.time]), [['jump', 0.367]]);
});

test('a jump inside a move is found against the move around it', () => {
  const speeds = [...still(5), ...Array<number>(20).fill(2), 12, ...Array<number>(20).fill(2), ...still(5)];
  assert.deepEqual(smoothness(film(from(speeds))).events.map(e => e.kind), ['start', 'jump', 'stop']);
});

test('full speed out of a still frame is a hard start, and into one a hard stop', () => {
  const s = smoothness(film(from([...still(8), ...Array<number>(12).fill(3), ...still(8)])));
  assert.deepEqual(s.events.map(e => e.kind), ['start', 'stop']);
  assert.match(smoothnessReport(s).warnings.join('\n'), /Hard starts.*\n.*Hard stops/);
});

test('a hard start is found over a ground that never quite stands still', () => {
  const data = film(from(still(40)));
  // half the picture wanders a little all the time; the other half leaves at full speed
  const speeds = [...still(12), ...Array<number>(12).fill(10), ...still(12)]; let b = 20;
  for (let f = 0; f <= 36; f++) { if (f) b += speeds[f - 1]!; for (let p = 0; p < SIZE; p++) data.data[f * SIZE + p] = p < 50 ? 100 + (f % 2) : b; }
  const s = smoothness({ ...data, data: data.data.slice(0, 37 * SIZE) });
  assert.deepEqual(s.events.map(e => e.kind), ['start', 'stop']);
});

test('a frame that hardly moves inside a move is a hitch', () => {
  const s = smoothness(film(from([...still(6), 1, 2, 4, 4, 4, 1, 4, 4, 4, 2, 1, ...still(6)])));
  assert.deepEqual(s.events.map(e => [e.kind, e.diff]), [['hitch', 1]]);
  assert.match(smoothnessReport(s).warnings.join(), /Hitches/);
});

test('grain-level change is ignored', () => {
  const grey = Array.from({ length: 60 }, (_, i) => 100 + (i % 2) * .4);
  const report = smoothnessReport(smoothness(film(grey)));
  assert.deepEqual(report.warnings, []);
  assert.match(report.summary, /no jumps, hard starts or hard stops/);
});

test('a loop whose last frame matches its first has a clean seam', () => {
  const s = smoothness(film(from([...still(5), ...eased(20, 3), ...eased(20, -3), ...still(5)])), undefined, { loop: true });
  assert.equal(s.seam, 0);
  assert.deepEqual(s.events, []);
  assert.match(smoothnessReport(s).summary, /loop seam clean/);
});

test('a loop that ends somewhere else reports a seam; without meta.loop it is not checked', () => {
  const grey = from([...still(5), ...eased(20, 3), ...still(5)]);
  const s = smoothness(film(grey), undefined, { loop: true });
  assert.deepEqual(s.events.map(e => e.kind), ['seam']);
  assert.match(smoothnessReport(s).warnings.join('\n'), /Loop seam/);
  assert.equal(smoothness(film(grey)).seam, undefined);
});

/** A 64 × 36 picture per frame: white, black words at x 20–40, y 16–20, and a dark 2 × 2 thing where `at` puts it. */
function picture(count: number, at: (f: number) => [number, number] | undefined, words: (f: number) => number = () => 1): MotionFrames {
  const W = 64, H = 36, data = new Uint8Array(W * H * count).fill(250);
  for (let f = 0; f < count; f++) {
    const put = (x: number, y: number, v: number) => { data[f * W * H + y * W + x] = v; };
    for (let y = 16; y < 20; y++) for (let x = 20; x < 40; x += 2) put(x, y, 250 - 200 * words(f));
    const p = at(f); if (p) for (const dx of [0, 1]) for (const dy of [0, 1]) put(Math.round(p[0]) + dx, p[1] + dy, 120);
  }
  return { step: STEP, size: W * H, width: W, data, texts: [{ text: 'Ready', x: 20 / W, y: 16 / H, w: 20 / W, h: 4 / H, from: 0, to: count - 1 }] };
}
const shot = [{ end: 3, title: 'S01', settle: 1 }];

test('a hold in which nothing moves, or only a caret fades, is still', () => {
  assert.deepEqual(holdMotion(picture(91, () => undefined), shot), []);
  assert.deepEqual(holdMotion(picture(91, f => f % 30 < 15 ? [50, 10] : undefined), shot), []);
});
test('something that arrives after settle, or drifts in the hold, is named with its time', () => {
  const late = holdMotion(picture(91, f => [5 + Math.min(f, 45), 4]), shot);
  assert.deepEqual(late.map(h => [h.from <= 1.1, h.to]), [[true, 1.5]]);
  const drift = holdMotion(picture(91, f => f < 60 ? [5, 30] : [5 + (f - 60) * .7, 30]), shot);
  assert.equal(drift.length, 1); assert.ok(drift[0]!.from >= 1.9);
  const said = (holds: typeof late) => smoothnessReport({ step: STEP, frames: 91, max: { time: 0, diff: 0 }, events: [], holds }).warnings.join();
  assert.match(said(late), /^not-settled: S01 .*Set settle to 1\.50s/);
  assert.match(said(drift), /^hold-moves: .*bottom left/);
});
test('a subtitle that comes or goes is no movement; elsewhere in those frames it still is', () => {
  const low = picture(91, f => f >= 50 && f < 59 ? [5 + f, 32] : undefined), high = picture(91, f => f >= 50 && f < 59 ? [5 + f, 4] : undefined);
  const subtitles = { captions: [{ in: 1.8, out: 2.9 }] };
  assert.deepEqual(holdMotion(low, shot, subtitles), []);
  assert.equal(holdMotion(high, shot, subtitles).length, 1);
});
test('something that runs over standing words is a crossing; past them, or words that fade, is not', () => {
  const over = crossings(picture(60, f => [f, 17]));
  assert.deepEqual(over.map(c => c.text), ['Ready']);
  assert.match(smoothnessReport({ step: STEP, frames: 60, max: { time: 0, diff: 0 }, events: [], crossings: over }).warnings[0]!, /^crosses-text: .*"Ready" at 0\.\d+s/);
  assert.deepEqual(crossings(picture(60, f => [f, 24])), []);
  assert.deepEqual(crossings(picture(60, () => undefined, f => f / 59)), []);
  assert.deepEqual(crossings(picture(60, f => [f, 17]), ['Ready when you are']), [], 'a subtitle stands over the film');
});

test('a launch film that stands still is told how much and where; the end card may rest', () => {
  const still = deadTime(picture(181, () => undefined, f => f < 90 ? 1 : f % 2), 6);
  assert.deepEqual(still.runs.map(r => [r.from, Math.round(r.to)]), [[0, 3]]); assert.ok(still.share > .4 && still.share < .6);
  const said = smoothnessReport({ step: STEP, frames: 181, max: { time: 0, diff: 0 }, events: [], dead: still }).warnings;
  assert.match(said[0]!, /^dead-time: .* % of the time/); assert.match(said[1]!, /^dead-stretch: nothing moves at 0\.00s/);
  assert.deepEqual(deadTime(picture(181, () => undefined, f => f < 90 ? f % 2 : 1), 3).runs, []);
});
