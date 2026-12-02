import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blankDoc } from '../src/model/doc.ts';
import { buildScene, flattenFrame } from '../src/model/scene.ts';
import { sampleTimeline } from '../src/model/timeline.ts';
import { DEFAULT_PROPS, type Layer, type Props } from '../src/model/types.ts';

const layer = (id: string, kind: Layer['kind'], p: Partial<Props>, extra: Partial<Layer> = {}): Layer =>
  ({ id, name: id, kind, base: { ...DEFAULT_PROPS, ...p }, ...extra } as Layer);

function film() {
  const d = blankDoc('S', 400, 400);
  d.timeline.duration = 4;
  d.layers.push(
    layer('late', 'rect', { x: 0, y: 0, w: 50, h: 50, opacity: 0.8 }, { in: 1, out: 2 }),
    layer('kid', 'rect', { x: 100, y: 100, w: 50, h: 50 }, { parent: 'g' }),
    layer('g', 'group', { x: 100, y: 100, w: 50, h: 50, fill: 'transparent' }, { in: 3 }),
    layer('always', 'rect', { x: 200, y: 0, w: 50, h: 50 }),
  );
  return d;
}
const shown = (d: ReturnType<typeof film>, t: number) => { const f = flattenFrame(d, sampleTimeline(d, t)); return Object.fromEntries(Object.keys(f).map(id => [id, f[id]!.opacity])); };

test('a layer is on stage from its in time up to its out time', () => {
  const d = film();
  assert.equal(shown(d, 0.5).late, 0);
  assert.equal(shown(d, 1).late, 0.8);
  assert.equal(shown(d, 1.99).late, 0.8);
  assert.equal(shown(d, 2).late, 0);
  assert.equal(shown(d, 0.5).always, 1);
});

test('the sampled frame keeps the layer\'s own opacity: being off stage is not a property change', () => {
  const d = film();
  assert.equal(sampleTimeline(d, 0)['late']!.opacity, 0.8);
});

test('a group that is off stage takes its layers with it', () => {
  const d = film();
  assert.equal(shown(d, 2.5).kid, 0);
  assert.equal(shown(d, 3).kid, 1);
});

test('nothing is drawn for a layer that is off stage', () => {
  const d = film();
  const drawn = (t: number) => buildScene(d, sampleTimeline(d, t)).filter(i => i.p.opacity > 0.001).map(i => i.layer.id).sort();
  assert.deepEqual(drawn(0), ['always']);
  assert.deepEqual(drawn(1.5), ['always', 'late']);
  assert.deepEqual(drawn(3.5), ['always', 'kid']);
});

test('a frame put together by hand has no clock: every layer shows', () => {
  const d = film();
  const frame = Object.fromEntries(d.layers.map(l => [l.id, l.base]));
  assert.equal(flattenFrame(d, frame)['late']!.opacity, 0.8);
});

test('a wiggle shakes a layer about where its keyframes put it, as strong as its wiggle property says', () => {
  const d = film();
  const l = d.layers.find(x => x.id === 'always')!;
  l.wiggle = [{ prop: 'x', amp: 10, freq: 2 }, { prop: 'rotation', amp: 5, freq: 1, phase: 0.25, from: 1, to: 2 }];
  d.timeline.tracks.always = { wiggle: [{ t: 0, v: 100, ease: 'linear' }, { t: 2, v: 0, ease: 'linear' }] };
  const at = (t: number) => flattenFrame(d, sampleTimeline(d, t))['always']!;
  assert.ok(Math.abs(at(0.125).x - (200 + 10 * 0.9375)) < 1e-6, 'a quarter of a turn in, at 93.75% strength');
  assert.equal(at(0.5).rotation, 0, 'the rotation wave has not started');
  assert.ok(Math.abs(at(1).rotation - 5 * 0.5) < 1e-6, 'it starts at its crest, at half strength');
  assert.equal(at(2).x, 200, 'no strength, no shake');
  assert.equal(sampleTimeline(d, 0.125)['always']!.x, 200, 'the sampled frame keeps the layer where its keyframes put it');
});

test('a group that wiggles takes its layers along', () => {
  const d = film();
  const g = d.layers.find(x => x.id === 'g')!;
  delete g.in;
  g.wiggle = [{ prop: 'y', amp: 8, freq: 1, phase: 0.25 }];
  const kid = flattenFrame(d, sampleTimeline(d, 0))['kid']!;
  assert.ok(Math.abs(kid.y - 108) < 1e-6);
});
