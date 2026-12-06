import assert from 'node:assert/strict';
import test from 'node:test';
import { timelineEditsSchema } from '@mografy/core';
import type { TimelineEdits, TimelineLayer } from '@mografy/core';
import { setShotEnd, setShy, shyOf } from '../src/shots.ts';
import { setLayer } from '../src/timeline-edit.ts';
import type { TimelineState } from '../src/timeline-edit.ts';

const layer = (id: string, start: number, end: number, extra: Partial<TimelineLayer> = {}): TimelineLayer => ({ id, base: id, name: id, in: start, out: end, enter: 'none', exit: 'none', hidden: false, locked: false, subtitles: [], edited: [], ...extra });
const EDITS: TimelineEdits = { layers: { title: { name: 'Headline' } }, order: ['logo', 'title', 'card', 'bg'], clips: [{ id: 'm', file: 'clips/m.mografy', start: 1, x: 0, y: 0, w: .5, h: .5 }] };
const state = (): TimelineState => ({ layers: [layer('logo', 4, 6), layer('title', 1, 3, { name: 'Headline' }), layer('card', 2, 5), layer('bg', 0, 6)], edits: structuredClone(EDITS) });
const file = (s: TimelineState) => JSON.stringify(s.edits);

test('a component placed from the left rail is a part drawn as one layer, kept inside the film', async () => {
  const { withPart, PART_LENGTH } = await import('../src/parts.ts');
  const first = withPart(state(), 'like-burst', 'Like burst', 4, 6);
  assert.equal(first.id, 'like-burst-1');
  assert.deepEqual(first.state.edits.parts, [{ id: 'like-burst-1', component: 'like-burst', name: 'Like burst', in: 6 - PART_LENGTH, out: 6 }]);
  assert.equal(first.state.edits.segments, undefined, 'no segment is made for it');
  assert.doesNotThrow(() => timelineEditsSchema.parse(first.state.edits));
  assert.deepEqual(first.state.edits.clips, EDITS.clips, 'other edits stay');
  const second = withPart(first.state, 'like-burst', 'Like burst', 0, 6);
  assert.equal(second.id, 'like-burst-2');
});

test('deleting a component removes its part and its layer in one step', async () => {
  const { withPart, deletePart } = await import('../src/parts.ts');
  const placed = withPart(state(), 'like-burst', 'Like burst', 1, 6);
  // The part's layer as the rebuilt scene lists it.
  const s: TimelineState = { ...placed.state, layers: [...placed.state.layers, layer(placed.id, 1, 5)] };
  const gone = deletePart(s, placed.id);
  assert.equal(gone.edits.parts, undefined);
  assert.equal(gone.edits.removed, undefined, 'a part is not a scene layer');
  assert.equal(gone.layers.some(l => l.id === placed.id), false);
  assert.deepEqual(gone.edits.clips, EDITS.clips);
  assert.equal(file({ ...gone, layers: [] }), file({ ...state(), layers: [] }), 'the file is as before');
});

test('an older file with segments keeps them untouched through layer edits and part deletes', async () => {
  const { deletePart } = await import('../src/parts.ts');
  const old: TimelineState = { ...state(), edits: { ...structuredClone(EDITS), segments: [{ id: 'seg1', name: 'Mid', layers: ['title', 'card'], in: 1, out: 5 }], parts: [{ id: 'like-burst-1', component: 'like-burst', name: 'Like burst', in: 1, out: 5 }] } };
  const edited = setLayer(old, 'logo', { hidden: true });
  assert.deepEqual(edited.edits.segments, old.edits.segments);
  assert.doesNotThrow(() => timelineEditsSchema.parse(edited.edits));
  const gone = deletePart({ ...old, layers: [...old.layers, layer('like-burst-1', 1, 5)] }, 'like-burst-1');
  assert.equal(gone.edits.parts, undefined);
  assert.deepEqual(gone.edits.segments, old.edits.segments);
});

test('shy rows and shot markers round-trip', () => {
  const before = state(), shots = [{ end: 2, title: 'S01' }, { end: 4, title: 'S02' }, { end: 6, title: 'S03' }];
  // Shy marks change no layer.
  const shy = setShy(before, ['bg'], true);
  assert.deepEqual([...shyOf(shy)], ['bg']);
  assert.deepEqual(shy.layers, before.layers);
  assert.doesNotThrow(() => timelineEditsSchema.parse(shy.edits));
  assert.equal(file(setShy(shy, ['bg'], false)), file(before), 'unfolding gives back the file');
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
