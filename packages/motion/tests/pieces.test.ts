import assert from 'node:assert/strict';
import test from 'node:test';
import { writeOutPieces } from '../src/model/pieces.ts';
import { readMotion } from '../src/model/format.ts';
import { sampleTrack } from '../src/model/timeline.ts';

const file = (piece: object | undefined) => ({ version: 1, name: 'P', motion: { v: 4, width: 100, height: 100, background: '#fff', mode: 'keyframes',
  layers: [{ id: 'a', name: 'a', kind: 'rect', parent: 'g', base: { x: 0, y: 0, w: 10, h: 10 } }, { id: 'g', name: 'g', kind: 'group', base: { x: 0, y: 0, w: 100, h: 100 }, ...(piece ? { piece } : {}) }],
  timeline: { duration: 7, fps: 60, loop: 'loop', tracks: { a: { x: [{ t: 1, v: 0, ease: 'linear' }, { t: 2, v: 80, ease: 'linear' }, { t: 3, v: 0, ease: 'linear' }] } } } } });
const at = (f: ReturnType<typeof file>, t: number) => Number(sampleTrack(f.motion.timeline.tracks.a.x as never, t, 'x'));

test('a piece that loops goes round for the whole file', () => {
  const plain = file(undefined), out = writeOutPieces(file({ id: 'p', at: 1, len: 2, rest: 2, loop: true }));
  for (const t of [1.25, 1.9, 2.6]) for (const n of [0, 1, 2]) assert.ok(Math.abs(at(out, t + n * 2) - at(plain, t)) < 0.01, `${t} + ${n} rounds`);
  assert.equal(out.motion.layers.some(l => 'piece' in l), false);
  assert.ok(readMotion(file({ id: 'p', at: 1, len: 2, loop: true })).timeline.tracks.a!.x!.length > 3);
});
test('a piece that plays once stops at its finished look', () => {
  const out = writeOutPieces(file({ id: 'p', at: 1, len: 2, rest: 0.5, loop: false }));
  assert.equal(at(out, 1.25), 20); assert.equal(at(out, 1.5), 40); assert.equal(at(out, 6), 40);
});
test('a file without pieces is the same object', () => { const f = file(undefined); assert.equal(writeOutPieces(f), f); });
