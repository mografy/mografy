import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hasThreeLayer, MOTION_MODELS, newerLayers, newerNotes } from '../src/motion-layers.js';

const three = (name: string, more: object = {}) => ({ name, kind: '3d', three: { v: 1, model: 'can', mv: 1, look: { kind: 'riso' }, ...more } });
const file = (...layers: object[]) => ({ version: 1, name: 'A', motion: { v: 4, layers } });

test('layers this version draws are not mentioned', () => {
  assert.deepEqual(newerNotes(file(...MOTION_MODELS.map(model => three(model, { model })), { name: 'Box', kind: 'rect' }, { name: 'Clip', kind: 'film' })), []);
  for (const odd of [null, 5, {}, { motion: {} }, { motion: { layers: 'x' } }, file(null as never)]) assert.deepEqual(newerLayers(odd), []);
});

test('a model, a format or a kind of layer of a newer Motion is named', () => {
  assert.deepEqual(newerLayers(file(three('Pot', { model: 'teapot' }), three('Empty', { model: undefined }), three('Can 2', { mv: 2 }), three('Glassy', { look: { kind: 'glass' } }), { name: 'New', kind: 'hologram' })), [
    { name: 'Pot', shown: false }, { name: 'Empty', shown: false }, { name: 'Can 2', shown: true }, { name: 'Glassy', shown: true }, { name: 'New', shown: true },
  ]);
  const notes = newerNotes(file(three('Pot', { model: 'teapot' }), three('Can 2', { mv: 2 })));
  assert.equal(notes.length, 2); assert.match(notes[0]!, /^Not shown: "Pot"/); assert.match(notes[1]!, /"Can 2"/);
});

test('layers of every Frame count', () => {
  const frames = { motion: { layers: [], frames: [{ id: 'a' }, { id: 'b', layers: [three('Pot', { model: 'teapot' })] }] } };
  assert.deepEqual(newerLayers(frames), [{ name: 'Pot', shown: false }]);
  assert.equal(hasThreeLayer(JSON.stringify(frames)), true);
  assert.equal(hasThreeLayer(JSON.stringify(file({ name: '3d', kind: 'text' }))), false);
  assert.equal(hasThreeLayer('"3d" not json'), false);
});
