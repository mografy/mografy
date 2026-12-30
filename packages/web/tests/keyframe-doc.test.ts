import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_PROPS } from '@mografy/motion/model/types.ts';
import type { Layer, MotionDoc, Props } from '@mografy/motion/model/types.ts';
import { blankDoc } from '@mografy/motion/model/doc.ts';
import { animatedRows, cloneDoc, deleteKeys, inBox, keyState, layerBox, layerLabel, layerRows, moments, moveLayer, setEase, setValue, toggleKey } from '../src/keyframe-doc.js';

const layer = (id: string, kind: Layer['kind'], p: Partial<Props>, extra: Partial<Layer> = {}) => ({ id, name: id, kind, base: { ...DEFAULT_PROPS, ...p }, ...extra }) as Layer;
/** A group turned a quarter and twice as big, with a box in it that moves from 100 to 300 in a second. */
function doc(): MotionDoc {
  const d = blankDoc('S', 800, 600); d.timeline.duration = 2; d.timeline.fps = 30; d.mode = 'keyframes';
  d.layers.push(layer('back', 'rect', { x: 0, y: 0, w: 800, h: 600 }), layer('box', 'rect', { x: 100, y: 100, w: 100, h: 50 }, { parent: 'g' }), layer('g', 'group', { x: 0, y: 0, w: 800, h: 600 }));
  d.timeline.tracks = { box: { x: [{ t: 0, v: 100, ease: 'linear' }, { t: 1, v: 300, ease: 'linear' }] } };
  return d;
}

test('layers list the front one first, with the layers of open groups under their group', () => {
  assert.deepEqual(layerRows(doc(), new Set()).map(r => [r.layer.id, r.depth]), [['g', 0], ['back', 0]]);
  assert.deepEqual(layerRows(doc(), new Set(['g'])).map(r => [r.layer.id, r.depth]), [['g', 0], ['box', 1], ['back', 0]]);
});

test('a value that moves gets a keyframe at the playhead; any other simply changes', () => {
  const before = doc(), d = cloneDoc(before);
  setValue(d, 'box', 'x', 500, 0.5); setValue(d, 'box', 'opacity', 0.4, 0.5);
  assert.deepEqual(d.timeline.tracks.box!.x!.map(k => [k.t, k.v]), [[0, 100], [0.5, 500], [1, 300]]);
  assert.equal(d.layers[1]!.base.opacity, 0.4); assert.equal(d.timeline.tracks.box!.opacity, undefined);
  assert.equal(before.timeline.tracks.box!.x!.length, 2, 'the document before stays as it was, for undo');
  assert.equal(before.layers[1]!.base.opacity, 1);
});

test('dragging on the picture moves a layer by film pixels inside a turned, scaled group', () => {
  const d = doc(); d.timeline.tracks.g = { rotation: [{ t: 0, v: 90, ease: 'linear' }], scale: [{ t: 0, v: 2, ease: 'linear' }] };
  const from = layerBox(d, 'box', 0)!; moveLayer(d, 'box', 40, -20, 0);
  const to = layerBox(d, 'box', 0)!;
  to.forEach((p, i) => { assert.ok(Math.abs(p[0] - from[i]![0] - 40) < 0.1); assert.ok(Math.abs(p[1] - from[i]![1] + 20) < 0.1); });
  assert.ok(inBox(to, (to[0]![0] + to[2]![0]) / 2, (to[0]![1] + to[2]![1]) / 2)); assert.ok(!inBox(to, -500, -500));
});

test('the diamond adds and takes away a keyframe; picked keyframes change their speed or go', () => {
  const d = doc();
  assert.equal(keyState(d, 'box', ['x'], 0.5), 'animated'); assert.equal(keyState(d, 'box', ['y'], 0.5), 'none');
  toggleKey(d, 'box', ['x', 'y'], 0.5);
  assert.equal(keyState(d, 'box', ['x'], 0.5), 'key'); assert.equal(d.timeline.tracks.box!.x![1]!.v, 200, 'the value it has there');
  assert.deepEqual(animatedRows(d, 'box').map(r => r.keys), [['x', 'y']], 'x and y are one row');
  const at = moments(d, 'box'); assert.deepEqual(at.map(m => m.t), [0, 0.5, 1]);
  setEase(d, at[0]!.refs, 'hold'); assert.equal(d.timeline.tracks.box!.x![0]!.ease, 'hold');
  toggleKey(d, 'box', ['x', 'y'], 0.5); assert.deepEqual(moments(d, 'box').map(m => m.t), [0, 1]);
  deleteKeys(d, moments(d, 'box').flatMap(m => m.refs)); assert.deepEqual(animatedRows(d, 'box'), []);
});

test('names from the conversion follow the language; names people wrote stay', () => {
  assert.equal(layerLabel('Shape 3', true), '形狀 3'); assert.equal(layerLabel('Upload (code)', true), 'Upload（程式）');
  assert.equal(layerLabel('Shape 3', false), 'Shape 3'); assert.equal(layerLabel('Shapes of water', true), 'Shapes of water');
});
