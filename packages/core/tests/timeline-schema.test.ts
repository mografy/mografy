import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeTimeline, SEGMENT_MAX_DEPTH, sortTracks, timelineEditsSchema, timelineIssues } from '../src/index.js';
import { parseSceneMeta } from '../src/browser.js';

const OLD = { layers: { title: { in: 1 } }, added: [{ id: 'title-2', base: 'title' }], order: ['title'] };

test('a timeline file without segments, video or tracks loads unchanged', () => {
  assert.deepEqual(normalizeTimeline(OLD), {});
  assert.deepEqual(normalizeTimeline(undefined), {});
  assert.deepEqual(timelineEditsSchema.parse(OLD), OLD);
});

test('normalizeTimeline fills defaults and repairs what it can', () => {
  const media = normalizeTimeline({
    segments: [
      { id: 'a', name: '  分段 1 ', layers: ['title', 'title', 'bad id!'], in: 0, out: 3 },
      { id: 'b', layers: ['logo'], in: 1, out: 2, parent: 'missing' },
      { id: 'c', in: 2, out: 1, layers: [] },
      { id: 'a', in: 0, out: 1, layers: [] },
    ],
    video: [
      { id: 'clip', file: 'assets/talk.mp4', from: 2, to: 8, start: 1 },
      { id: 'escape', file: '../talk.mp4', from: 0, to: 1, start: 0 },
      { id: 'loud', file: 'assets/b.mp4', to: 4, volume: 3, track: 'pip' },
    ],
    tracks: [
      { id: 'music', kind: 'audio', order: 0 },
      { id: 'v1', kind: 'video', name: 'Main', order: 1, layout: 'tl' },
      { id: 'pip', kind: 'video', order: 2, layout: 'br' },
      { id: 'odd', kind: 'subtitle', order: 3 },
    ],
  });
  assert.deepEqual(media.segments, [
    { id: 'a', name: '分段 1', layers: ['title'], in: 0, out: 3 },
    { id: 'b', name: 'b', layers: ['logo'], in: 1, out: 2 },
  ]);
  assert.deepEqual(media.video, [
    { id: 'clip', file: 'assets/talk.mp4', from: 2, to: 8, start: 1, volume: 1, track: 'v1' },
    { id: 'loud', file: 'assets/b.mp4', from: 0, to: 4, start: 0, volume: 1, track: 'pip' },
  ]);
  // A layout stays only on an overlay video track (not v1); the music track sorts to the bottom whatever its order.
  assert.deepEqual(media.tracks?.map(t => [t.id, t.layout]), [['music', undefined], ['v1', undefined], ['pip', 'br']]);
  assert.deepEqual(sortTracks(media.tracks!).map(t => t.id), ['v1', 'pip', 'music']);
  assert.deepEqual(timelineIssues(media), []);
  assert.doesNotThrow(() => timelineEditsSchema.parse(media));
});

const nested = (depth: number) => Array.from({ length: depth }, (_, i) => ({ id: `s${i + 1}`, name: `分段 ${i + 1}`, layers: [], in: 0, out: 5, ...(i ? { parent: `s${i}` } : {}) }));

test(`segments nest at most ${SEGMENT_MAX_DEPTH} deep: deeper ones are rejected by both validators`, () => {
  assert.equal(SEGMENT_MAX_DEPTH, 3);
  const ok = { segments: nested(3) }, deep = { segments: nested(4) };
  assert.deepEqual(timelineIssues(ok), []);
  assert.doesNotThrow(() => timelineEditsSchema.parse(ok));
  assert.match(timelineIssues(deep).join(), /nested 4 deep/);
  assert.throws(() => timelineEditsSchema.parse(deep), /nested 4 deep/);
  const meta = { width: 100, height: 100, duration: 5, fps: 30, background: '#000000', layers: { file: 'scenes/timeline.json', layers: [], edits: ok } };
  assert.doesNotThrow(() => parseSceneMeta(meta));
  assert.throws(() => parseSceneMeta({ ...meta, layers: { ...meta.layers, edits: deep } }), /segments/);
  // Loading is lenient: the too-deep segment is dropped and the others kept.
  assert.deepEqual(normalizeTimeline(deep).segments?.map(s => s.id), ['s1', 's2', 's3']);
});

test('parent loops, repeated ids, bad clips and stray layouts are reported', () => {
  const loop = [{ id: 'x', name: 'x', layers: [], in: 0, out: 1, parent: 'y' }, { id: 'y', name: 'y', layers: [], in: 0, out: 1, parent: 'x' }];
  assert.match(timelineIssues({ segments: loop }).join(), /inside itself/);
  assert.equal(normalizeTimeline({ segments: loop }).segments?.filter(s => s.parent).length, 1);
  assert.match(timelineIssues({ video: [{ id: 'v', file: 'assets/a.mp4', from: 3, to: 2, start: 0, volume: 1, track: 'v1' }] }).join(), /before it starts/);
  assert.match(timelineIssues({ tracks: [{ id: 'v1', kind: 'video', name: 'V1', order: 0, layout: 'tl' }] }).join(), /only a video track other than v1/);
  assert.match(timelineIssues({ tracks: [{ id: 'm1', kind: 'anim', name: 'M1', order: 0, layout: 'tl' }] }).join(), /only a video track other than v1/);
  // Every overlay video track may have a layout, not only the second one.
  assert.deepEqual(timelineIssues({ tracks: [{ id: 'v3', kind: 'video', name: 'V3', order: 0, layout: 'tl' }, { id: 'v2', kind: 'video', name: 'V2', order: 1, layout: 'full' }, { id: 'v1', kind: 'video', name: 'V1', order: 2 }] }), []);
  assert.throws(() => timelineEditsSchema.parse({ video: [{ id: 'v', file: 'clips/a.mp4', from: 0, to: 2, start: 0, volume: 1, track: 'v1' }] }), /assets/);
});

test('parts: a built-in component on the film keeps its window; bad ones are refused by both validators', () => {
  const part = { id: 'like-burst-1', component: 'like-burst', name: 'Like burst', in: 1, out: 5 };
  assert.deepEqual(normalizeTimeline({ parts: [part] }).parts, [part]);
  assert.deepEqual(timelineEditsSchema.parse({ parts: [part] }).parts, [part]);
  assert.deepEqual(parseSceneMeta({ width: 10, height: 10, duration: 6, fps: 30, background: '#000000', layers: { file: 'scenes/timeline.json', layers: [], edits: { parts: [part] } } }).layers?.edits?.parts, [part]);
  for (const bad of [{ ...part, component: '../x' }, { ...part, out: 1 }]) {
    assert.ok(timelineIssues({ parts: [bad] }).length, JSON.stringify(bad));
    assert.throws(() => timelineEditsSchema.parse({ parts: [bad] }));
  }
  assert.ok(timelineIssues({ parts: [part, part] }).length, 'ids are unique');
});
