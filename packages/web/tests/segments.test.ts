import assert from 'node:assert/strict';
import test from 'node:test';
import { timelineEditsSchema } from '@mografy/core';
import type { TimelineEdits, TimelineLayer } from '@mografy/core';
import { childSegments, createSegment, createShotSegments, deleteSegment, dissolveSegment, moveSegment, nextSegmentName, renameSegment, scopeView, segmentColour, segmentPath, segmentsByShot, setShotEnd, setShy, shyOf, colourSegment, trimSegment } from '../src/segments.ts';
import { setLayer } from '../src/timeline-edit.ts';
import type { TimelineState } from '../src/timeline-edit.ts';

const layer = (id: string, start: number, end: number, extra: Partial<TimelineLayer> = {}): TimelineLayer => ({ id, base: id, name: id, in: start, out: end, enter: 'none', exit: 'none', hidden: false, locked: false, subtitles: [], edited: [], ...extra });
const EDITS: TimelineEdits = { layers: { title: { name: 'Headline' } }, order: ['logo', 'title', 'card', 'bg'], clips: [{ id: 'm', file: 'clips/m.mografy', start: 1, x: 0, y: 0, w: .5, h: .5 }] };
const state = (): TimelineState => ({ layers: [layer('logo', 4, 6), layer('title', 1, 3, { name: 'Headline' }), layer('card', 2, 5), layer('bg', 0, 6)], edits: structuredClone(EDITS) });
const file = (s: TimelineState) => JSON.stringify(s.edits);

test('create then dissolve leaves the timeline file exactly as it was', () => {
  const before = state();
  const made = createSegment(before, { layers: ['title', 'card'], segments: [] }, null, '分段 1');
  assert.equal(made.id, 'seg1');
  assert.deepEqual(made.state.edits.segments, [{ id: 'seg1', name: '分段 1', layers: ['title', 'card'], in: 1, out: 5 }]);
  assert.doesNotThrow(() => timelineEditsSchema.parse(made.state.edits));
  // Segments group for editing only: no layer changed.
  assert.deepEqual(made.state.layers, before.layers);
  assert.equal(file(dissolveSegment(made.state, made.id!)), file(before));

  // Nested: the inner one moves up a level when its parent dissolves, then the file is back as well.
  const inner = createSegment(made.state, { layers: ['logo'], segments: ['seg1'] }, null, '分段 2');
  assert.deepEqual(inner.state.edits.segments?.map(x => [x.id, x.parent, x.layers]), [['seg1', 'seg2', ['title', 'card']], ['seg2', undefined, ['title', 'card', 'logo']]]);
  assert.equal(file(dissolveSegment(dissolveSegment(inner.state, 'seg2'), 'seg1')), file(before));
});

test('the timeline shows a scope: its child segments and its loose layers', () => {
  const s = createSegment(state(), { layers: ['title', 'card'], segments: [] }, null, '分段 1').state;
  const top = scopeView(s, null);
  assert.deepEqual([top.segments.map(x => x.id), top.layers.map(l => l.id)], [['seg1'], ['logo', 'bg']]);
  const inside = scopeView(s, 'seg1');
  assert.deepEqual([inside.segments.length, inside.layers.map(l => l.id)], [0, ['title', 'card']]);
  assert.deepEqual(segmentPath(s, 'seg1').map(x => x.name), ['分段 1']);
  assert.equal(nextSegmentName(s, '分段'), '分段 2');
});

test('segments nest at most three deep', () => {
  let s = state();
  s = createSegment(s, { layers: ['title'], segments: [] }, null, 'a').state;                   // seg-1
  s = createSegment(s, { layers: [], segments: ['seg1'] }, null, 'b').state;                   // seg-2 > seg-1
  s = createSegment(s, { layers: [], segments: ['seg2'] }, null, 'c').state;                   // seg-3 > seg-2 > seg-1
  assert.deepEqual(segmentPath(s, 'seg1').map(x => x.name), ['c', 'b', 'a']);
  const tooDeep = createSegment(s, { layers: [], segments: ['seg3'] }, null, 'd');
  assert.equal(tooDeep.error, 'depth');
  assert.equal(tooDeep.state, s);
  assert.equal(createSegment(s, { layers: ['title'], segments: [] }, 'seg1', 'd').error, 'depth');
  assert.equal(createSegment(s, { layers: [], segments: [] }, null, 'e').error, 'empty');
});

test('moving a segment moves every layer in it; trimming clips the layers that cross the edge', () => {
  const s = createSegment(state(), { layers: ['title', 'card'], segments: [] }, null, '分段 1').state;
  const moved = moveSegment(s, 'seg1', 1.5, 6);
  assert.deepEqual(moved.layers.filter(l => l.id === 'title' || l.id === 'card').map(l => [l.in, l.out]), [[1.5, 3.5], [2.5, 5.5]]);
  assert.deepEqual(moved.edits.segments?.map(x => [x.in, x.out]), [[1.5, 5.5]]);
  // It stops at the film's end.
  assert.deepEqual(moveSegment(s, 'seg1', 4, 6).edits.segments?.map(x => [x.in, x.out]), [[2, 6]]);
  const trimmed = trimSegment(s, 'seg1', 'out', 4, 6);
  assert.deepEqual(trimmed.layers.find(l => l.id === 'card')!.out, 4);
  assert.deepEqual(trimmed.layers.find(l => l.id === 'title')!.out, 3);
  // The edge cannot cut a layer away.
  assert.equal(trimSegment(s, 'seg1', 'out', .5, 6).edits.segments![0]!.out, Math.ceil((2 + 1 / 30) * 1e4) / 1e4);
  const locked = setLayer(s, 'card', { locked: true });
  assert.equal(moveSegment(locked, 'seg1', 2, 6), locked);
});

test('rename, delete and the segment survives other layer edits', () => {
  let s = createSegment(state(), { layers: ['title', 'card'], segments: [] }, null, '分段 1').state;
  s = renameSegment(s, 'seg1', '  開場 ');
  assert.equal(s.edits.segments![0]!.name, '開場');
  const edited = setLayer(s, 'logo', { hidden: true });
  assert.deepEqual(edited.edits.segments, s.edits.segments);
  assert.deepEqual(edited.edits.clips, EDITS.clips);
  const gone = deleteSegment(s, 'seg1');
  assert.deepEqual(gone.layers.map(l => l.id), ['logo', 'bg']);
  assert.equal(gone.edits.segments, undefined);
  assert.deepEqual(gone.edits.removed, ['title', 'card']);
});

test('by shot: one segment per shot, one after another; a layer goes to the shot it starts in; the whole-film layer stays out', () => {
  const shots = [{ end: 2, title: 'S01 Open' }, { end: 4 }, { end: 6 }];
  const list = segmentsByShot(state().layers, shots, (i, title) => title ?? `S0${i + 1}`);
  assert.deepEqual(list.map(x => [x.name, x.layers]), [['S01 Open', ['title']], ['S02', ['card']], ['S03', ['logo']]]);
  const made = createShotSegments(state(), list, null);
  assert.deepEqual(childSegments(made.state, null).map(x => [x.name, x.in, x.out]), [['S01 Open', 0, 2], ['S02', 2, 4], ['S03', 4, 6]]);
  // Trimming a shot segment trims what lies inside it; a layer reaching past its edge keeps its time (card runs to 5).
  const s02 = childSegments(made.state, null).find(x => x.name === 'S02')!;
  const trimmed = trimSegment(made.state, s02.id, 'out', 3.5, 6);
  assert.equal(trimmed.layers.find(l => l.id === 'card')!.out, 5);
  assert.deepEqual([childSegments(trimmed, null).find(x => x.id === s02.id)!.out], [3.5]);
  // Layers under the main video stay out too.
  assert.deepEqual(segmentsByShot(state().layers, shots, (i, title) => title ?? `S0${i + 1}`, ['title']).map(x => x.layers), [[], ['card'], ['logo']]);
});

test('a component placed from the left rail is a part and a segment holding its layer, kept inside the film', async () => {
  const { withPart, PART_LENGTH } = await import('../src/parts.ts');
  const first = withPart(state(), 'like-burst', 'Like burst', 4, 6);
  assert.equal(first.id, 'like-burst-1');
  assert.deepEqual(first.state.edits.parts, [{ id: 'like-burst-1', component: 'like-burst', name: 'Like burst', in: 6 - PART_LENGTH, out: 6 }]);
  assert.deepEqual(first.state.edits.segments, [{ id: 'seg1', name: 'Like burst', layers: ['like-burst-1'], in: 2, out: 6 }]);
  assert.doesNotThrow(() => timelineEditsSchema.parse(first.state.edits));
  assert.deepEqual(first.state.edits.clips, EDITS.clips, 'other edits stay');
  const second = withPart(first.state, 'like-burst', 'Like burst', 0, 6);
  assert.deepEqual([second.id, second.state.edits.segments?.at(-1)?.id], ['like-burst-2', 'seg2']);
});

test('deleting a component\'s segment deletes the component in one step; its own segment cannot be dissolved', async () => {
  const { withPart, deletePart, partOfSegment } = await import('../src/parts.ts');
  const placed = withPart(state(), 'like-burst', 'Like burst', 1, 6);
  // The part's layer as the rebuilt scene lists it.
  const s: TimelineState = { ...placed.state, layers: [...placed.state.layers, layer(placed.id, 1, 5)] };
  assert.equal(partOfSegment(s, 'seg1')?.id, placed.id);
  assert.equal(dissolveSegment(s, 'seg1'), s, 'core refuses: the state is unchanged');
  const gone = deleteSegment(s, 'seg1');
  assert.equal(gone.edits.parts, undefined);
  assert.equal(gone.edits.segments, undefined);
  assert.equal(gone.edits.removed, undefined, 'a part is not a scene layer');
  assert.equal(gone.layers.some(l => l.id === placed.id), false);
  assert.deepEqual(gone.edits.clips, EDITS.clips);
  assert.deepEqual(deletePart(s, placed.id).edits, gone.edits);
  // Grouped with a scene layer: the outer segment may be dissolved; the part keeps its own.
  const outer = createSegment(s, { layers: ['title'], segments: ['seg1'] }, null, 'Mid');
  assert.equal(partOfSegment(outer.state, outer.id!), undefined);
  assert.deepEqual(dissolveSegment(outer.state, outer.id!).edits.segments?.map(x => x.id), ['seg1']);
  // Deleting the outer one takes the part and the scene layer.
  const both = deleteSegment(outer.state, outer.id!);
  assert.equal(both.edits.parts, undefined);
  assert.deepEqual(both.edits.removed, ['title']);
});

test('segments v2: precompose to a span, shot-coloured labels, shy rows and shot markers, all round-trip', () => {
  const before = state(), shots = [{ end: 2, title: 'S01' }, { end: 4, title: 'S02' }, { end: 6, title: 'S03' }];
  // Not fitted to its layers: the segment spans the whole film and keeps it.
  const made = createSegment(before, { layers: ['title', 'card'], segments: [] }, null, 'Mid', { in: 0, out: 6 });
  assert.deepEqual(made.state.edits.segments, [{ id: 'seg1', name: 'Mid', layers: ['title', 'card'], in: 0, out: 6, fixed: true }]);
  assert.deepEqual(scopeView(made.state, null).layers.map(l => l.id), ['logo', 'bg'], 'its layers leave the main list');
  assert.deepEqual(scopeView(made.state, 'seg1').layers.map(l => l.id), ['title', 'card'], 'and show in its tab');
  // The label colour defaults to the shot it starts in, and can be picked.
  const seg = made.state.edits.segments![0]!;
  assert.equal(segmentColour(seg, shots), '#5fa37a');
  assert.equal(segmentColour({ ...seg, in: 2.5 }, shots), '#c2668a');
  const coloured = colourSegment(made.state, 'seg1', '#d4a24c');
  assert.equal(segmentColour(coloured.edits.segments![0]!, shots), '#d4a24c');
  // Shy marks change no layer.
  const shy = setShy(coloured, ['bg', 'seg1'], true);
  assert.deepEqual([...shyOf(shy)], ['bg', 'seg1']);
  assert.deepEqual(shy.layers, before.layers);
  assert.doesNotThrow(() => timelineEditsSchema.parse(shy.edits));
  assert.equal(file(dissolveSegment(setShy(shy, ['bg'], false), 'seg1')), file(before), 'dissolving and unfolding gives back the file');
  // Shot markers: dragging a boundary writes every shot end; layers stay.
  const moved = setShotEnd(before, shots, 0, 2.5);
  assert.equal(moved.error, undefined);
  assert.deepEqual(moved.state.edits.shots, [2.5, 4, 6]);
  assert.deepEqual(moved.state.layers, before.layers);
  assert.match(setShotEnd(before, shots, 0, 5).error ?? '', /must end between/);
});

test('shot markers go through core shot_set: in a film without layers the two shot layers meet at the new end', () => {
  const seq: TimelineState = { layers: [layer('shot-1', 0, 2), layer('shot-2', 2, 5), layer('shot-3', 5, 6)], edits: {} };
  const shots = [{ end: 2, title: 'S01' }, { end: 5, title: 'S02' }, { end: 6, title: 'S03' }];
  const r = setShotEnd(seq, shots, 0, 2.5, true);
  assert.equal(r.error, undefined);
  assert.equal(r.state.edits.shots, undefined, 'such a film keeps no shots list');
  assert.deepEqual(r.state.edits.layers, { 'shot-1': { out: 2.5 }, 'shot-2': { in: 2.5 } });
  assert.deepEqual(r.state.layers.map(l => [l.id, l.in, l.out]), [['shot-1', 0, 2.5], ['shot-2', 2.5, 5], ['shot-3', 5, 6]], 'the timeline shows it at once');
  assert.match(setShotEnd(seq, shots, 1, 6, true).error ?? '', /must end between/);
});
