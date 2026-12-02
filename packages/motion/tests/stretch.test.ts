import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blankDoc, fitGroup, writeLayerProp } from '../src/model/doc.ts';
import { contoursBounds } from '../src/model/geom.ts';
import { buildScene, flattenFrame, groupWorld, itemBounds, itemMatrix } from '../src/model/scene.ts';
import { applyM } from '../src/model/geom.ts';
import { DEFAULT_PROPS, type Layer, type Props } from '../src/model/types.ts';

const layer = (id: string, kind: Layer['kind'], p: Partial<Props>, extra: Partial<Layer> = {}): Layer =>
  ({ id, name: id, kind, base: { ...DEFAULT_PROPS, ...p }, ...extra } as Layer);
const near = (a: number, b: number, what: string) => assert.ok(Math.abs(a - b) < 1e-6, `${what}: ${a} vs ${b}`);
const boxOf = (b: { x: number; y: number; w: number; h: number }) => [b.x, b.y, b.w, b.h].map(v => Math.round(v * 1000) / 1000);

function scene(stretch: boolean, groupNow: Partial<Props>) {
  const d = blankDoc('S', 400, 400);
  const g = layer('g', 'group', { x: 0, y: 0, w: 400, h: 400, fill: 'transparent' }, stretch ? { stretch: true } : {});
  d.layers.push(
    layer('mask', 'rect', { x: 100, y: 100, w: 200, h: 100 }, { parent: 'g', mask: true }),
    layer('box', 'rect', { x: 100, y: 100, w: 200, h: 200, fill: '#ff0000' }, { parent: 'g' }),
    g,
  );
  const frame = Object.fromEntries(d.layers.map(l => [l.id, l.id === 'g' ? { ...l.base, ...groupNow } : l.base]));
  return { d, frame, items: buildScene(d, frame) };
}

test('a stretching group squashes its layers: wider and shorter about the group box', () => {
  // The group goes from 400×400 to 800×200; its pivot (the middle, 200, 200) stays where it is.
  const { items } = scene(true, { w: 800, h: 200 });
  const box = items.find(i => i.layer.id === 'box')!;
  assert.ok(box.pre, 'the item carries the stretch');
  // The square 100..300 becomes 0..400 wide and 150..250 tall.
  assert.deepEqual(boxOf(itemBounds(box)), [0, 150, 400, 100]);
  const m = itemMatrix(box);
  near(m[0], 2, 'x scale'); near(m[3], 0.5, 'y scale'); near(m[1], 0, 'no turn'); near(m[2], 0, 'no skew');
  // The mask in the same group is squashed with it: 100..300 × 100..200 → 0..400 × 150..200.
  assert.deepEqual(boxOf(contoursBounds(box.clips[0]!)!), [0, 150, 400, 50]);
});

test('a stretching group that also turns keeps the squash along its own axes', () => {
  const { items } = scene(true, { w: 800, h: 200, rotation: 90 });
  // Wide and flat, then a quarter turn: 100 wide, 400 tall, still centred on (200, 200).
  assert.deepEqual(boxOf(itemBounds(items.find(i => i.layer.id === 'box')!)), [150, 0, 100, 400]);
});

test('a group without `stretch` behaves as before: its x and y move the layers, its size changes nothing', () => {
  const { items, d, frame } = scene(false, { x: -200, y: 100, w: 800, h: 200 });
  const box = items.find(i => i.layer.id === 'box')!;
  assert.equal(box.pre, undefined);
  assert.deepEqual(boxOf(itemBounds(box)), [-100, 200, 200, 200]);
  assert.equal(flattenFrame(d, frame).box!.scale, 1);
});

test('an even change of a stretching group is plain scale, with nothing extra on the item', () => {
  const { items } = scene(true, { w: 800, h: 800 });
  const box = items.find(i => i.layer.id === 'box')!;
  assert.equal(box.pre, undefined);
  near(box.p.scale, 2, 'scale');
  assert.deepEqual(boxOf(itemBounds(box)), [0, 0, 400, 400]);
});

test('a stretching group stretches about its own pivot, and x / y move that pivot', () => {
  // Pivot at the bottom middle (200, 400): squashing to half height keeps the feet on the ground.
  const d = blankDoc('S', 400, 400);
  d.layers.push(layer('box', 'rect', { x: 100, y: 200, w: 200, h: 200, fill: '#ff0000' }, { parent: 'g' }), layer('g', 'group', { x: 0, y: 0, w: 400, h: 400, pivotX: 0.5, pivotY: 1, fill: 'transparent' }, { stretch: true }));
  const at = (now: Partial<Props>) => { const frame = Object.fromEntries(d.layers.map(l => [l.id, l.id === 'g' ? { ...l.base, ...now } : l.base])); return boxOf(itemBounds(buildScene(d, frame).find(i => i.layer.id === 'box')!)); };
  assert.deepEqual(at({ h: 200 }), [100, 300, 200, 100]);
  assert.deepEqual(at({ h: 200, w: 800 }), [0, 300, 400, 100]);
  assert.deepEqual(at({ h: 200, x: 30, y: -50 }), [130, 250, 200, 100]);
});

test('the editor can ask where a group has taken its layers: the same matrix the scene uses', () => {
  const { d, frame, items } = scene(true, { x: 30, w: 800, h: 200, rotation: 20 });
  const m = groupWorld(d, frame)('g').m!, box = items.find(i => i.layer.id === 'box')!, placed = itemMatrix(box);
  // The box layer rests at 100,100 (200 × 200): its corners go through the group matrix.
  for (const [x, y] of [[0, 0], [200, 0], [200, 200]] as const) {
    const a = applyM(m, 100 + x, 100 + y), b = applyM(placed, x, y);
    near(a[0], b[0], 'x'); near(a[1], b[1], 'y');
  }
  assert.equal(groupWorld(d, frame)(undefined).m, null);
});

test('a stretching group takes keyframes on its width: the layers inside keep their own size', () => {
  const { d } = scene(true, {});
  d.mode = 'keyframes';
  d.timeline.tracks.g = { w: [{ t: 0, v: 400, ease: 'linear' }] };
  writeLayerProp(d, { stateId: '', time: 1, autoKey: false }, 'g', 'w', 800);
  assert.deepEqual(d.timeline.tracks.g!.w!.map(k => [k.t, k.v]), [[0, 400], [1, 800]]);
  assert.equal(d.layers.find(l => l.id === 'box')!.base.w, 200);
  assert.equal(d.layers.find(l => l.id === 'g')!.base.w, 400);
});

test('a group that does not stretch still takes a width change as a design change', () => {
  const { d } = scene(false, {});
  d.mode = 'keyframes';
  writeLayerProp(d, { stateId: '', time: 1, autoKey: false }, 'g', 'w', 800);
  assert.equal(d.timeline.tracks.g?.w, undefined);
  assert.equal(d.layers.find(l => l.id === 'box')!.base.w, 400);
});

test('a stretching group whose size animates keeps its box when the layers inside change', () => {
  const { d } = scene(true, {});
  d.timeline.tracks.g = { h: [{ t: 0, v: 400, ease: 'linear' }, { t: 1, v: 200, ease: 'linear' }] };
  d.layers.find(l => l.id === 'box')!.base.w = 50;
  fitGroup(d, 'g');
  assert.deepEqual(boxOf(d.layers.find(l => l.id === 'g')!.base), [0, 0, 400, 400]);
  delete d.timeline.tracks.g;
  fitGroup(d, 'g');
  assert.notDeepEqual(boxOf(d.layers.find(l => l.id === 'g')!.base), [0, 0, 400, 400]);
});
