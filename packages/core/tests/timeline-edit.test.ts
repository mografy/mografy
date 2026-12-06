import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyTimelineOps, clipEnd, musicTrack, sceneMetaSchema, timelineRequestSchema, parseTimelineOp, soundingAudio, timelineEditsSchema, TimelineOpError } from '../src/index.js';
import type { TimelineContext, TimelineEdits } from '../src/index.js';
import { parseSceneMeta } from '../src/browser.js';

const context: TimelineContext = {
  layers: [
    { id: 'bg', in: 0, out: 10 }, { id: 'title', in: 0.5, out: 3 }, { id: 'card', in: 2, out: 6 },
    { id: 'logo', in: 6, out: 9.5 }, { id: 'cta', in: 7, out: 10 },
  ],
  media: [{ file: 'assets/talk.mp4', kind: 'video', duration: 20 }, { file: 'assets/broll.mp4', kind: 'video' }, { file: 'assets/song.mp3', kind: 'audio' }, { file: 'assets/hit.wav', kind: 'audio', duration: 3 }],
  shots: [{ end: 4, title: 'S01 Open' }, { end: 10, title: 'S02 Close' }],
};
const apply = (file: unknown, ...ops: unknown[]) => applyTimelineOps(file, ops, context);
const fails = (pattern: RegExp, file: unknown, ...ops: unknown[]) => assert.throws(() => apply(file, ...ops), (e: unknown) => e instanceof TimelineOpError && pattern.test(e.message));

test('segment create then dissolve returns the same file, layer edits untouched', () => {
  const file: TimelineEdits = { layers: { title: { in: 0.5 } }, order: ['title', 'bg'] };
  const made = apply(file, { op: 'segment_create', name: 'Open', layers: ['title', 'card'] });
  const seg = made.edits.segments![0]!;
  assert.deepEqual(seg, { id: 'seg1', name: 'Open', layers: ['title', 'card'], in: 0.5, out: 6 });
  const back = apply(made.edits, { op: 'segment_dissolve', id: 'seg1' });
  assert.deepEqual(back.edits, file);
  assert.equal(timelineEditsSchema.safeParse(made.edits).success, true);
});

test('segments v2: a precomp that keeps a span, label colour, shy ids and shot markers round-trip through the schema', () => {
  // Precompose with the length not fitted to its layers: the segment keeps the span it was given.
  const made = apply({}, { op: 'segment_create', name: 'Mid', layers: ['card', 'logo'], in: 0, out: 10, fixed: true }, { op: 'segment_colour', id: 'seg1', colour: '#C2668A' });
  assert.deepEqual(made.edits.segments, [{ id: 'seg1', name: 'Mid', layers: ['card', 'logo'], in: 0, out: 10, fixed: true, colour: '#c2668a' }]);
  // Shy marks layers, segments and tracks; a deleted layer or dissolved segment leaves the list.
  const shy = apply(made.edits, { op: 'shy_set', ids: ['bg', 'seg1'], shy: true });
  assert.deepEqual(shy.edits.shy, ['bg', 'seg1']);
  assert.match(shy.changes[0]!, /still draw/);
  assert.equal(timelineEditsSchema.safeParse(shy.edits).success, true);
  assert.deepEqual(apply(shy.edits, { op: 'shy_set', ids: ['bg'], shy: false }).edits.shy, ['seg1']);
  assert.equal(apply(shy.edits, { op: 'segment_dissolve', id: 'seg1' }).edits.shy?.includes('seg1'), false);
  fails(/no layer, segment or track nope/, {}, { op: 'shy_set', ids: ['nope'], shy: true });
  // Dissolving the coloured precomp gives back the file without it.
  assert.deepEqual(apply(made.edits, { op: 'segment_dissolve', id: 'seg1' }).edits, {});
  // Shot markers: shot_set writes every shot end; the last shot ends with the film.
  const moved = apply({}, { op: 'shot_set', index: 0, end: 5 });
  assert.deepEqual(moved.edits.shots, [5, 10]);
  assert.match(moved.changes[0]!, /S01 Open: ends 4s → 5s/);
  assert.equal(timelineEditsSchema.safeParse(moved.edits).success, true);
  fails(/must end between/, {}, { op: 'shot_set', index: 0, end: 10 });
  fails(/last shot ends with the film/, {}, { op: 'shot_set', index: 1, end: 9 });
  fails(/colour like/, made.edits, { op: 'segment_colour', id: 'seg1', colour: 'red' });
});

test('a segment holds layers only: it is not merged into another, and its layers are not grouped again', () => {
  const file = apply({}, { op: 'segment_create', layers: ['title', 'card', 'logo'] }).edits; // seg1
  fails(/seg1 is a segment: a segment cannot be merged/, file, { op: 'segment_create', layers: ['seg1', 'bg'] });
  fails(/title is already in segment seg1: a segment cannot be merged again/, file, { op: 'segment_create', layers: ['title', 'card'] });
  // Dissolved, its layers group again.
  const again = apply(apply(file, { op: 'segment_dissolve', id: 'seg1' }).edits, { op: 'segment_create', layers: ['title', 'card'] }).edits;
  assert.deepEqual(again.segments?.map(s => [s.layers, s.parent]), [[['title', 'card'], undefined]]);
  fails(/no layer or segment/, {}, { op: 'segment_create', layers: ['ghost'] });
});

test('segments by shot put a layer that spans shots in the shot it starts in; a whole-film layer stays out', () => {
  const { edits } = apply({}, { op: 'segment_create', by_shots: true });
  assert.deepEqual(edits.segments!.map(s => [s.name, s.layers]), [['S01 Open', ['title', 'card']], ['S02 Close', ['logo', 'cta']]]);
});

test('segments by shot follow the shot ID in a layer name or id, and leave the layers under v1 out', () => {
  const named: TimelineContext = { ...context, layers: [
    { id: 'fond', in: 0, out: 9 }, { id: 's02-flash', in: 3.9, out: 4.5 }, { id: 'tag', name: 'S02 Tag', in: 3.95, out: 6 }, { id: 'title', in: 0.5, out: 3 },
  ] };
  const file = applyTimelineOps({}, [{ op: 'track_add', kind: 'video' }, { op: 'track_set', id: 'v1', under: ['fond'] }], named).edits;
  const { edits } = applyTimelineOps(file, [{ op: 'segment_create', by_shots: true }], named);
  assert.deepEqual(edits.segments!.map(s => [s.name, s.layers, s.in, s.out]), [['S01 Open', ['title'], 0, 4], ['S02 Close', ['s02-flash', 'tag'], 4, 10]]);
});

test('segment_delete needs confirm and removes its layers', () => {
  const file = apply({}, { op: 'segment_create', layers: ['logo', 'cta'] }).edits;
  fails(/confirm: true/, file, { op: 'segment_delete', id: 'seg1' });
  const { edits } = apply(file, { op: 'segment_delete', id: 'seg1', confirm: true });
  assert.deepEqual(edits.removed, ['logo', 'cta']);
  assert.equal(edits.segments, undefined);
});

test('segment_delete drops editor copies from added and lists only scene layers in removed', () => {
  const withCopy: TimelineContext = { ...context, layers: [...context.layers, { id: 'cta-copy', in: 7, out: 10 }] };
  const file = { added: [{ id: 'cta-copy', base: 'cta' }], layers: { 'cta-copy': { name: 'CTA 2' } }, order: ['cta-copy', 'cta'] };
  const made = applyTimelineOps(file, [{ op: 'segment_create', layers: ['logo', 'cta-copy'] }], withCopy).edits;
  const { edits } = applyTimelineOps(made, [{ op: 'segment_delete', id: 'seg1', confirm: true }], withCopy);
  assert.deepEqual(edits.removed, ['logo']);
  assert.equal(edits.added, undefined);
  assert.equal(edits.layers, undefined);
  assert.deepEqual(edits.order, ['cta']);
  assert.equal(edits.segments, undefined);
});

test('split then delete with ripple closes the gap', () => {
  let file = apply({}, { op: 'video_add', file: 'talk.mp4', start: 0, from: 2, to: 12 }, { op: 'video_add', file: 'assets/broll.mp4', start: 10, to: 3 }).edits;
  assert.deepEqual(file.video!.map(c => [c.id, c.start, clipEnd(c)]), [['c1', 0, 10], ['c2', 10, 13]]);
  file = apply(file, { op: 'video_split', id: 'c1', at: 4 }).edits;
  assert.deepEqual(file.video!.map(c => [c.id, c.from, c.to, c.start]), [['c1', 2, 6, 0], ['c3', 6, 12, 4], ['c2', 0, 3, 10]]);
  const { edits, changes } = apply(file, { op: 'video_delete', id: 'c3' });
  assert.deepEqual(edits.video!.map(c => [c.id, c.start]), [['c1', 0], ['c2', 4]]);
  assert.match(changes[0]!, /c2 moved 6s earlier/);
  assert.deepEqual(apply(file, { op: 'video_delete', id: 'c3', ripple: false }).edits.video!.map(c => c.start), [0, 10]);
});

test('trims stay inside the source and never invert a clip', () => {
  const file = apply({}, { op: 'video_add', file: 'talk.mp4', start: 5, from: 1, to: 4 }).edits;
  fails(/start of assets\/talk.mp4/, file, { op: 'video_trim', id: 'c1', edge: 'in', to: 3 });
  assert.deepEqual(apply(file, { op: 'video_trim', id: 'c1', edge: 'in', to: 4.5 }).edits.video![0], { id: 'c1', file: 'assets/talk.mp4', from: 0.5, to: 4, start: 4.5, volume: 1, track: 'v1' });
  fails(/20s long/, file, { op: 'video_trim', id: 'c1', edge: 'out', to: 30 });
  fails(/shorter than one frame/, file, { op: 'video_trim', id: 'c1', edge: 'out', to: 5 });
  fails(/after from/, {}, { op: 'video_add', file: 'talk.mp4', start: 0, from: 4, to: 4 });
  fails(/length of assets\/broll.mp4 is unknown/, {}, { op: 'video_add', file: 'broll.mp4', start: 0 });
  fails(/not in assets/, {}, { op: 'video_add', file: 'nope.mp4', start: 0, to: 1 });
  fails(/not a video file/, {}, { op: 'video_add', file: 'song.mp3', start: 0, to: 1 });
});

test('clips on one track cannot overlap', () => {
  const file = apply({}, { op: 'video_add', file: 'talk.mp4', start: 0, to: 5 }).edits;
  fails(/overlap c1/, file, { op: 'video_add', file: 'talk.mp4', start: 4, to: 2 });
  assert.equal(apply(file, { op: 'video_add', file: 'talk.mp4', start: 5, to: 2 }).edits.video!.length, 2);
  // On another video track they may.
  assert.equal(apply(file, { op: 'track_add', kind: 'video' }, { op: 'video_add', file: 'talk.mp4', start: 1, to: 2, track: 'v2' }).edits.video!.length, 2);
});

test('a locked track rejects edits until it is unlocked; a failed batch changes nothing', () => {
  let file = apply({}, { op: 'video_add', file: 'talk.mp4', start: 0, to: 5, track: 'v1' }).edits;
  file = apply(file, { op: 'track_set', id: 'v1', locked: true }).edits;
  fails(/locked/, file, { op: 'video_split', id: 'c1', at: 2 });
  fails(/locked/, file, { op: 'video_volume', id: 'c1', volume: 0.5 });
  fails(/locked/, file, { op: 'track_delete', id: 'v1', confirm: true });
  const before = structuredClone(file);
  fails(/^Op 2: .*locked/, file, { op: 'segment_create', layers: ['bg'] }, { op: 'video_delete', id: 'c1' });
  assert.deepEqual(file, before);
  const unlocked = apply(file, { op: 'track_set', id: 'v1', locked: false }, { op: 'video_volume', id: 'c1', volume: 0.5 }).edits;
  assert.equal(unlocked.video![0]!.volume, 0.5);
});

test('tracks: audio stays at the bottom, v1 is the base under every overlay video track, deleting a full track needs confirm', () => {
  let file = apply({}, { op: 'track_add', kind: 'video' }, { op: 'track_add', kind: 'audio' }, { op: 'track_add', kind: 'video' }, { op: 'track_add', kind: 'anim' }).edits;
  // v2 goes directly above v1; the animation track below the other non-audio tracks; audio at the bottom.
  assert.deepEqual(file.tracks!.map(t => [t.id, t.order]), [['v2', 0], ['v1', 1], ['m1', 2], ['a1', 3]]);
  file = apply(file, { op: 'track_reorder', id: 'a1', index: 0 }, { op: 'track_reorder', id: 'm1', index: 0 }).edits;
  assert.deepEqual(file.tracks!.map(t => t.id), ['m1', 'v2', 'v1', 'a1']);
  // v1 cannot rise above an overlay; a new overlay goes directly above v1.
  assert.deepEqual(apply(file, { op: 'track_reorder', id: 'v1', index: 0 }).edits.tracks!.map(t => t.id), ['m1', 'v2', 'v1', 'a1']);
  assert.deepEqual(apply(file, { op: 'track_add', kind: 'video' }).edits.tracks!.map(t => t.id), ['m1', 'v2', 'v3', 'v1', 'a1']);
  // Layouts belong to overlay video tracks only.
  fails(/overlay video tracks.*v1 is the base/, file, { op: 'track_set', id: 'v1', layout: 'tr' });
  fails(/an anim track/, file, { op: 'track_set', id: 'm1', layout: 'tr' });
  const pip = apply(file, { op: 'track_add', kind: 'video' }, { op: 'track_set', id: 'v2', layout: 'tr' }, { op: 'track_set', id: 'v3', layout: 'full' }).edits;
  assert.deepEqual(pip.tracks!.filter(t => t.layout).map(t => [t.id, t.layout]), [['v2', 'tr'], ['v3', 'full']]);
  file = apply(file, { op: 'video_add', file: 'talk.mp4', start: 0, to: 2, track: 'v2' }).edits;
  fails(/confirm: true/, file, { op: 'track_delete', id: 'v2' });
  const { edits } = apply(file, { op: 'track_delete', id: 'v2', confirm: true });
  assert.equal(edits.video, undefined);
  fails(/video clips go on video tracks/, file, { op: 'video_add', file: 'talk.mp4', start: 5, to: 1, track: 'm1' });
});

test('op shapes are checked before anything runs', () => {
  assert.match(parseTimelineOp({ op: 'video_cut' }) as string, /op must be one of/);
  assert.match(parseTimelineOp({ op: 'video_split', id: 'c1' }) as string, /needs at/);
  assert.match(parseTimelineOp({ op: 'video_split', id: 'c1', at: -1 }) as string, /seconds/);
  assert.match(parseTimelineOp({ op: 'video_split', id: 'c1', at: 1, extra: 1 }) as string, /no field extra/);
  assert.deepEqual(parseTimelineOp({ op: 'segment_rename', id: 'seg1', name: ' Intro ' }), { op: 'segment_rename', id: 'seg1', name: 'Intro' });
});

test('ops change only the keys they touch: clips, shots, layer edits and unknown fields stay as they were', () => {
  const file = {
    layers: { title: { in: 1, name: 'Hello' } }, added: [{ id: 'title-copy', base: 'title' }], removed: ['old'], order: ['title', 'bg'],
    shots: [4, 10], clips: [{ id: 'k1', file: 'clips/a.mografy', start: 0, x: 0, y: 0, w: 1, h: 1 }], future: { keep: true },
  };
  const before = structuredClone(file);
  const { edits } = apply(file, { op: 'video_add', file: 'talk.mp4', start: 0, to: 2 }, { op: 'segment_create', layers: ['bg', 'cta'] }, { op: 'segment_dissolve', id: 'seg1' });
  const { video, ...rest } = edits as typeof edits & { future?: unknown };
  assert.deepEqual(rest, before);
  assert.equal(video!.length, 1);
  assert.deepEqual(file, before, 'the input is not mutated');
});

test('video_move moves a clip in time, but not onto another clip on its track', () => {
  const file = apply({}, { op: 'video_add', file: 'talk.mp4', start: 0, to: 5 }, { op: 'video_add', file: 'talk.mp4', start: 8, from: 5, to: 7 }).edits;
  const moved = apply(file, { op: 'video_move', id: 'c2', start: 6 });
  assert.deepEqual(moved.edits.video!.map(c => [c.id, c.start, c.from, c.to]), [['c1', 0, 0, 5], ['c2', 6, 5, 7]]);
  fails(/overlap c1/, file, { op: 'video_move', id: 'c2', start: 4 });
  fails(/no video clip/, file, { op: 'video_move', id: 'c9', start: 4 });
});

test('segments by shot come one after another: each spans exactly its shot and stays so; a segment keeps a span wider than its layers', () => {
  const { edits } = apply({}, { op: 'segment_create', by_shots: true, fill: true });
  assert.deepEqual(edits.segments!.map(s => [s.name, s.in, s.out, s.fixed]), [['S01 Open', 0, 4, true], ['S02 Close', 4, 10, true]]);
  const plain = apply({}, { op: 'segment_create', by_shots: true }).edits;
  assert.deepEqual(plain.segments!.map(s => [s.in, s.out]), [[0, 4], [4, 10]], 'card runs to 6, S01 still ends at 4');
  // Later ops do not stretch a fixed segment to its layers.
  assert.deepEqual(apply(plain, { op: 'segment_rename', id: 'seg1', name: 'Open' }).edits.segments!.map(s => [s.in, s.out]), [[0, 4], [4, 10]]);
  const exact = apply({}, { op: 'segment_create', layers: ['card'], in: 2, out: 4, fixed: true }).edits.segments![0]!;
  assert.deepEqual([exact.in, exact.out, exact.fixed], [2, 4, true]);
  fails(/fixed needs in and out/, {}, { op: 'segment_create', layers: ['card'], in: 2, fixed: true });
  const wide = apply({}, { op: 'segment_create', layers: ['title'], in: 0, out: 5 }).edits;
  assert.deepEqual([wide.segments![0]!.in, wide.segments![0]!.out], [0, 5]);
  fails(/fill goes with by_shots/, {}, { op: 'segment_create', layers: ['title'], fill: true });
});

test('track_set under: v1 lists the layers drawn under the video', () => {
  const file = apply({}, { op: 'track_add', kind: 'video' }, { op: 'track_add', kind: 'video' }).edits;
  assert.deepEqual(apply(file, { op: 'track_set', id: 'v1', under: ['bg'] }).edits.tracks!.find(t => t.id === 'v1')!.under, ['bg']);
  assert.deepEqual(apply(file, { op: 'track_set', id: 'v1', under: [] }).edits.tracks!.find(t => t.id === 'v1')!.under, []);
  fails(/under is for v1/, file, { op: 'track_set', id: 'v2', under: ['bg'] });
  fails(/no layer nope/, file, { op: 'track_set', id: 'v1', under: ['nope'] });
});

test('parts pass through untouched; their segments can be renamed but not dissolved or deleted', () => {
  const withPart: TimelineContext = { ...context, layers: [...context.layers, { id: 'like-burst-1', in: 2, out: 4 }] };
  const part = { id: 'like-burst-1', component: 'like-burst', name: 'Like burst', in: 2, out: 4 };
  const file = { parts: [part], segments: [{ id: 'seg1', name: 'Like burst', layers: ['like-burst-1'], in: 2, out: 4 }] };
  const run = (...ops: unknown[]) => applyTimelineOps(file, ops, withPart);
  const fail = (pattern: RegExp, ...ops: unknown[]) => assert.throws(() => run(...ops), (e: unknown) => e instanceof TimelineOpError && pattern.test(e.message));
  // Unrelated ops keep parts exactly as they were.
  const moved = run({ op: 'video_add', file: 'talk.mp4', start: 0, to: 2 }, { op: 'segment_create', layers: ['logo', 'cta'] }, { op: 'track_add', kind: 'anim' }).edits;
  assert.deepEqual(moved.parts, [part]);
  assert.deepEqual(run({ op: 'segment_rename', id: 'seg1', name: 'Hearts' }).edits.parts, [part]);
  fail(/component part like-burst-1's own segment.*part_delete/, { op: 'segment_dissolve', id: 'seg1' });
  fail(/component part like-burst-1.*part_delete/, { op: 'segment_delete', id: 'seg1', confirm: true });
  // New segments are not nested, so a part's segment is not merged into another.
  fail(/seg1 is a segment: a segment cannot be merged/, { op: 'segment_create', name: 'Mid', layers: ['seg1', 'card'] });
  // An older file may still hold a segment around the part's: it may be dissolved (the part keeps its own), but not deleted.
  const outer = { ...file, segments: [{ ...file.segments[0]!, parent: 'seg2' }, { id: 'seg2', name: 'Mid', layers: ['like-burst-1', 'card'], in: 0, out: 10 }] };
  assert.equal(applyTimelineOps(outer, [{ op: 'segment_dissolve', id: 'seg2' }], withPart).edits.segments!.length, 1);
  assert.throws(() => applyTimelineOps(outer, [{ op: 'segment_delete', id: 'seg2', confirm: true }], withPart), /component part/);
});

test('part_delete removes a component: its entry, its own segment and its edits, after a confirmation', () => {
  const withPart: TimelineContext = { ...context, layers: [...context.layers, { id: 'like-burst-1', in: 2, out: 4 }] };
  const part = { id: 'like-burst-1', component: 'like-burst', name: 'Like burst', in: 2, out: 4 };
  const other = { ...part, id: 'like-burst-2', in: 0, out: 1 };
  const file = { parts: [part, other], layers: { 'like-burst-1': { in: 2.5 } }, order: ['like-burst-1', 'logo'], segments: [{ id: 'seg1', name: 'Like burst', layers: ['like-burst-1'], in: 2, out: 4 }] };
  assert.throws(() => applyTimelineOps(file, [{ op: 'part_delete', id: 'like-burst-1' }], withPart), /ask the person.*confirm: true/);
  assert.throws(() => applyTimelineOps(file, [{ op: 'part_delete', id: 'nope', confirm: true }], withPart), /no part nope/);
  const { edits, changes } = applyTimelineOps(file, [{ op: 'part_delete', id: 'like-burst-1', confirm: true }], withPart);
  assert.deepEqual(edits.parts, [other]);
  assert.equal(edits.segments, undefined, 'its own segment goes');
  assert.equal(edits.layers, undefined);
  assert.deepEqual(edits.order, ['logo']);
  assert.equal(edits.removed, undefined, 'a part is not a scene layer: nothing joins removed');
  assert.match(changes.join(), /part like-burst-1/);
  // Inside an outer segment: the outer one keeps its other layers; the last part leaves no `parts` key.
  const outer = { parts: [part], segments: [{ ...file.segments[0]!, parent: 'seg2' }, { id: 'seg2', name: 'Mid', layers: ['like-burst-1', 'card'], in: 0, out: 10 }] };
  const after = applyTimelineOps(outer, [{ op: 'part_delete', id: 'like-burst-1', confirm: true }], withPart).edits;
  assert.equal(after.parts, undefined);
  assert.deepEqual(after.segments?.map(x => [x.name, x.layers, x.parent]), [['Mid', ['card'], undefined]]);
  // A locked part, or a locked animation track, stops it.
  assert.throws(() => applyTimelineOps({ ...file, layers: { 'like-burst-1': { locked: true } } }, [{ op: 'part_delete', id: 'like-burst-1', confirm: true }], withPart), /locked/);
});

test('shot_set, shy_set and segment_colour explain what is wrong', () => {
  fails(/shot_set.end must be seconds/, {}, { op: 'shot_set', index: 0, end: -1 });
  fails(/shot_set.index must be a shot index/, {}, { op: 'shot_set', index: -1, end: 2 });
  fails(/2 shots \(index 0–1\)/, {}, { op: 'shot_set', index: 5, end: 2 });
  fails(/must end between 0s and 10s/, {}, { op: 'shot_set', index: 0, end: 0 });
  fails(/no segment seg9/, {}, { op: 'segment_colour', id: 'seg9', colour: '#112233' });
  fails(/segment_colour.colour must be a colour like/, {}, { op: 'segment_colour', id: 'seg1', colour: '#12345' });
  fails(/shy_set needs shy/, {}, { op: 'shy_set', ids: ['bg'] });
  fails(/shy_set.ids must be a non-empty list/, {}, { op: 'shy_set', ids: [], shy: true });
  assert.throws(() => applyTimelineOps({}, [{ op: 'shot_set', index: 0, end: 2 }], { ...context, shots: undefined }), /no shots/);
});

test('shot_set in a film without its own layers moves the boundary between its two shot layers', () => {
  const seq: TimelineContext = { ...context, sequence: true, layers: [{ id: 'shot-1', in: 0, out: 4 }, { id: 'shot-2', in: 4, out: 10 }] };
  const { edits, changes } = applyTimelineOps({ layers: { 'shot-2': { enter: 'fade' } } }, [{ op: 'shot_set', index: 0, end: 3 }], seq);
  assert.deepEqual(edits.layers, { 'shot-1': { out: 3 }, 'shot-2': { enter: 'fade', in: 3 } });
  assert.equal(edits.shots, undefined);
  assert.match(changes[0]!, /shot-1 and shot-2 meet there/);
});

test('audio clips: add on a new track above the music, split, trim, move between audio tracks, delete with ripple, volume', () => {
  let file = apply({}, { op: 'track_add', kind: 'audio' }, { op: 'track_add', kind: 'audio' }).edits;
  // A new audio track goes above the bottom one, which keeps the music.
  assert.deepEqual(file.tracks!.map(t => t.id), ['a2', 'a1']);
  assert.equal(musicTrack(file.tracks)!.id, 'a1');
  file = apply(file, { op: 'audio_add', file: 'hit.wav', start: 1, track: 'a2' }, { op: 'audio_add', file: 'song.mp3', start: 4, to: 2, track: 'a2', volume: .5 }).edits;
  assert.deepEqual(file.audio!.map(c => [c.id, c.file, c.from, c.to, c.start, c.volume, c.track]), [['au1', 'assets/hit.wav', 0, 3, 1, 1, 'a2'], ['au2', 'assets/song.mp3', 0, 2, 4, .5, 'a2']]);
  fails(/overlap au1/, file, { op: 'audio_add', file: 'hit.wav', start: 2, to: 1, track: 'a2' });
  fails(/not a sound file.*video_add/, file, { op: 'audio_add', file: 'talk.mp4', start: 0, to: 1 });
  fails(/not a video file/, file, { op: 'video_add', file: 'hit.wav', start: 0, to: 1 });
  fails(/is a video track; audio clips go on audio tracks/, apply(file, { op: 'track_add', kind: 'video' }).edits, { op: 'audio_add', file: 'hit.wav', start: 0, track: 'v1' });
  file = apply(file, { op: 'audio_split', id: 'au1', at: 2 }).edits;
  assert.deepEqual(file.audio!.map(c => [c.id, c.from, c.to, c.start]), [['au1', 0, 1, 1], ['au3', 1, 3, 2], ['au2', 0, 2, 4]]);
  file = apply(file, { op: 'audio_trim', id: 'au3', edge: 'out', to: 3.5 }, { op: 'audio_volume', id: 'au2', volume: .25 }).edits;
  assert.deepEqual(file.audio!.find(c => c.id === 'au3'), { id: 'au3', file: 'assets/hit.wav', from: 1, to: 2.5, start: 2, volume: 1, track: 'a2' });
  // Delete the middle clip: the later one on the track moves up by its length.
  file = apply(file, { op: 'audio_delete', id: 'au3' }).edits;
  assert.deepEqual(file.audio!.map(c => [c.id, c.start]), [['au1', 1], ['au2', 2.5]]);
  file = apply(file, { op: 'audio_move', id: 'au2', start: 0, track: 'a1' }).edits;
  assert.deepEqual(file.audio!.map(c => [c.id, c.track, c.start]), [['au1', 'a2', 1], ['au2', 'a1', 0]]);
  // A muted track silences its clips; the schema keeps them.
  const muted = apply(file, { op: 'track_set', id: 'a2', muted: true }).edits;
  assert.deepEqual(soundingAudio(muted.audio, muted.tracks).map(c => c.id), ['au2']);
  assert.ok(timelineEditsSchema.safeParse(muted).success);
  fails(/confirm: true/, file, { op: 'track_delete', id: 'a2' });
  assert.equal(apply(file, { op: 'track_delete', id: 'a2', confirm: true }).edits.audio!.length, 1);
});

test('every timeline write path accepts the newest fields: shy, shots, segment colours, audio clips, tracks, subtitles', () => {
  // What the editor sends (PUT /timeline: { edits }), what the server checks before writing, and what the scene's
  // meta.layers.edits carries back to the browser must all accept the same file.
  const edits: TimelineEdits = {
    shots: [2, 6], shy: ['seg1', 'title'], parts: [{ id: 'dot-1', component: 'dot', name: 'Dot', in: 0, out: 1 }],
    segments: [{ id: 'seg1', name: 'S01', layers: ['title'], in: 0, out: 4, fixed: true, colour: '#c2668a' }],
    video: [{ id: 'c1', file: 'assets/talk.mp4', from: 0, to: 2, start: 0, volume: 1, track: 'v1' }],
    audio: [{ id: 'au1', file: 'assets/hit.wav', from: 0, to: 1, start: 1, volume: 0.5, track: 'a2' }],
    tracks: [{ id: 'm1', kind: 'anim', name: 'Animation', order: 0 }, { id: 'v1', kind: 'video', name: 'Video 1', order: 1 }, { id: 'a2', kind: 'audio', name: 'Audio 2', order: 2 }, { id: 'a1', kind: 'audio', name: 'Audio 1', order: 3 }],
    captions: [{ id: 't1', text: '你好', in: 1, out: 2 }], captionStyle: { position: 'bottom', size: 'l', background: false, lines: 2 },
  };
  assert.deepEqual(timelineEditsSchema.parse(edits), edits);
  assert.deepEqual(timelineRequestSchema.parse({ edits, clientId: 'abc' }).edits, edits);
  // Ops on such a file keep every field they do not touch.
  const { edits: after } = apply(edits, { op: 'shy_set', ids: ['seg1'], shy: false });
  assert.deepEqual({ ...after, shy: undefined }, { ...edits, shy: undefined });
  assert.deepEqual(after.shy, ['title']);
  const layer = { id: 'title', base: 'title', name: 'Title', in: 0, out: 4, enter: 'fade', exit: 'fade', hidden: false, locked: false, subtitles: [], edited: [] };
  const meta = { width: 64, height: 64, duration: 6, fps: 30, background: '#000000', layers: { file: 'scenes/timeline.json', layers: [layer], edits } };
  assert.deepEqual(sceneMetaSchema.parse(meta).layers!.edits, edits);
  assert.deepEqual(parseSceneMeta(meta).layers!.edits, edits);
});

test('subtitle ops add, split, retime, style and delete subtitles on the subtitle row', () => {
  let file: unknown = apply({}, { op: 'caption_add', text: '  第二則 ', in: 4, out: 6 }, { op: 'caption_add', text: '第一則', in: 1, out: 3 }).edits;
  let edits = file as TimelineEdits;
  assert.deepEqual(edits.captions, [{ id: 't2', text: '第一則', in: 1, out: 3 }, { id: 't1', text: '第二則', in: 4, out: 6 }]);
  file = apply(file, { op: 'caption_split', id: 't1', at: 5, text: '後半' }, { op: 'caption_set', id: 't2', out: 2.5 }).edits;
  edits = file as TimelineEdits;
  assert.deepEqual(edits.captions?.map(c => [c.id, c.text, c.in, c.out]), [['t2', '第一則', 1, 2.5], ['t1', '第二則', 4, 5], ['t3', '後半', 5, 6]]);
  file = apply(file, { op: 'caption_style', position: 'top', lines: 1 }).edits;
  assert.deepEqual((file as TimelineEdits).captionStyle, { position: 'top', size: 'm', background: true, lines: 1 });
  assert.doesNotThrow(() => timelineEditsSchema.parse(file));
  file = apply(file, { op: 'caption_delete', id: 't2' }, { op: 'caption_delete', id: 't1' }, { op: 'caption_delete', id: 't3' }).edits;
  assert.equal((file as TimelineEdits).captions, undefined);
  assert.throws(() => apply({}, { op: 'caption_add', text: '  ', in: 0, out: 1 }), TimelineOpError);
  assert.throws(() => apply({}, { op: 'caption_split', id: 'nope', at: 1 }), TimelineOpError);
  assert.throws(() => apply({}, { op: 'caption_style', size: 'xl' }), TimelineOpError);
});
