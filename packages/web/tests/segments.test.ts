import assert from 'node:assert/strict';
import test from 'node:test';
import { timelineEditsSchema } from '@mografy/core';
import type { TimelineEdits, TimelineLayer } from '@mografy/core';
import { childSegments, createSegment, createShotSegments, deleteSegment, dissolveSegment, moveSegment, nextSegmentName, renameSegment, scopeView, segmentPath, segmentsByShot, trimSegment } from '../src/segments.ts';
import { setLayer } from '../src/timeline-edit.ts';
import type { TimelineState } from '../src/timeline-edit.ts';

const layer = (id: string, start: number, end: number, extra: Partial<TimelineLayer> = {}): TimelineLayer => ({ id, base: id, name: id, in: start, out: end, enter: 'none', exit: 'none', hidden: false, locked: false, subtitles: [], edited: [], ...extra });
const EDITS: TimelineEdits = { layers: { title: { name: 'Headline' } }, order: ['logo', 'title', 'card', 'bg'], clips: [{ id: 'm', file: 'clips/m.mografy', start: 1, x: 0, y: 0, w: .5, h: .5 }] };
const state = (): TimelineState => ({ layers: [layer('logo', 4, 6), layer('title', 1, 3, { name: 'Headline' }), layer('card', 2, 5), layer('bg', 0, 6)], edits: structuredClone(EDITS) });
const file = (s: TimelineState) => JSON.stringify(s.edits);

test('create then dissolve leaves the timeline file exactly as it was', () => {
  const before = state();
  const made = createSegment(before, { layers: ['title', 'card'], segments: [] }, null, '分段 1');
  assert.equal(made.id, 'seg-1');
  assert.deepEqual(made.state.edits.segments, [{ id: 'seg-1', name: '分段 1', layers: ['title', 'card'], in: 1, out: 5 }]);
  assert.doesNotThrow(() => timelineEditsSchema.parse(made.state.edits));
  // Segments group for editing only: no layer changed.
  assert.deepEqual(made.state.layers, before.layers);
  assert.equal(file(dissolveSegment(made.state, made.id!)), file(before));

  // Nested: the inner one moves up a level when its parent dissolves, then the file is back as well.
  const inner = createSegment(made.state, { layers: ['logo'], segments: ['seg-1'] }, null, '分段 2');
  assert.deepEqual(inner.state.edits.segments?.map(x => [x.id, x.parent, x.layers]), [['seg-2', undefined, ['logo', 'title', 'card']], ['seg-1', 'seg-2', ['title', 'card']]]);
  assert.equal(file(dissolveSegment(dissolveSegment(inner.state, 'seg-2'), 'seg-1')), file(before));
});

test('the timeline shows a scope: its child segments and its loose layers', () => {
  const s = createSegment(state(), { layers: ['title', 'card'], segments: [] }, null, '分段 1').state;
  const top = scopeView(s, null);
  assert.deepEqual([top.segments.map(x => x.id), top.layers.map(l => l.id)], [['seg-1'], ['logo', 'bg']]);
  const inside = scopeView(s, 'seg-1');
  assert.deepEqual([inside.segments.length, inside.layers.map(l => l.id)], [0, ['title', 'card']]);
  assert.deepEqual(segmentPath(s, 'seg-1').map(x => x.name), ['分段 1']);
  assert.equal(nextSegmentName(s, '分段'), '分段 2');
});

test('segments nest at most three deep', () => {
  let s = state();
  s = createSegment(s, { layers: ['title'], segments: [] }, null, 'a').state;                   // seg-1
  s = createSegment(s, { layers: [], segments: ['seg-1'] }, null, 'b').state;                   // seg-2 > seg-1
  s = createSegment(s, { layers: [], segments: ['seg-2'] }, null, 'c').state;                   // seg-3 > seg-2 > seg-1
  assert.deepEqual(segmentPath(s, 'seg-1').map(x => x.name), ['c', 'b', 'a']);
  const tooDeep = createSegment(s, { layers: [], segments: ['seg-3'] }, null, 'd');
  assert.equal(tooDeep.error, 'depth');
  assert.equal(tooDeep.state, s);
  assert.equal(createSegment(s, { layers: ['title'], segments: [] }, 'seg-1', 'd').error, 'depth');
  assert.equal(createSegment(s, { layers: [], segments: [] }, null, 'e').error, 'empty');
});

test('moving a segment moves every layer in it; trimming clips the layers that cross the edge', () => {
  const s = createSegment(state(), { layers: ['title', 'card'], segments: [] }, null, '分段 1').state;
  const moved = moveSegment(s, 'seg-1', 1.5, 6);
  assert.deepEqual(moved.layers.filter(l => l.id === 'title' || l.id === 'card').map(l => [l.in, l.out]), [[1.5, 3.5], [2.5, 5.5]]);
  assert.deepEqual(moved.edits.segments?.map(x => [x.in, x.out]), [[1.5, 5.5]]);
  // It stops at the film's end.
  assert.deepEqual(moveSegment(s, 'seg-1', 4, 6).edits.segments?.map(x => [x.in, x.out]), [[2, 6]]);
  const trimmed = trimSegment(s, 'seg-1', 'out', 4, 6);
  assert.deepEqual(trimmed.layers.find(l => l.id === 'card')!.out, 4);
  assert.deepEqual(trimmed.layers.find(l => l.id === 'title')!.out, 3);
  // The edge cannot cut a layer away.
  assert.equal(trimSegment(s, 'seg-1', 'out', .5, 6).edits.segments![0]!.out, Math.round((2 + 1 / 30) * 1e4) / 1e4);
  const locked = setLayer(s, 'card', { locked: true });
  assert.equal(moveSegment(locked, 'seg-1', 2, 6), locked);
});

test('rename, delete and the segment survives other layer edits', () => {
  let s = createSegment(state(), { layers: ['title', 'card'], segments: [] }, null, '分段 1').state;
  s = renameSegment(s, 'seg-1', '  開場 ');
  assert.equal(s.edits.segments![0]!.name, '開場');
  const edited = setLayer(s, 'logo', { hidden: true });
  assert.deepEqual(edited.edits.segments, s.edits.segments);
  assert.deepEqual(edited.edits.clips, EDITS.clips);
  const gone = deleteSegment(s, 'seg-1');
  assert.deepEqual(gone.layers.map(l => l.id), ['logo', 'bg']);
  assert.equal(gone.edits.segments, undefined);
  assert.deepEqual(gone.edits.removed, ['title', 'card']);
});

test('by shot: one segment per shot, a layer goes to the shot it starts in', () => {
  const shots = [{ end: 2, title: 'S01 Open' }, { end: 4 }, { end: 6 }];
  const list = segmentsByShot(state().layers, shots, (i, title) => title ?? `S0${i + 1}`);
  assert.deepEqual(list.map(x => [x.name, x.layers]), [['S01 Open', ['title', 'bg']], ['S02', ['card']], ['S03', ['logo']]]);
  const made = createShotSegments(state(), list, null);
  assert.deepEqual(childSegments(made.state, null).map(x => [x.name, x.in, x.out]), [['S01 Open', 0, 6], ['S02', 2, 5], ['S03', 4, 6]]);
});
