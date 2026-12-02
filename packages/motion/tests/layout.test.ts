import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blankDoc, makeButton, reflowCanvas, setTextMeasure, settle, unmakeButton } from '../src/model/doc.ts';
import { DEFAULT_PROPS, type Layer } from '../src/model/types.ts';

const layer = (id: string, kind: Layer['kind'], p: Partial<typeof DEFAULT_PROPS>, extra: Partial<Layer> = {}): Layer =>
  ({ id, name: id, kind, base: { ...DEFAULT_PROPS, ...p }, ...extra } as Layer);

test('resizing the canvas keeps a centred layout centred and inside, and stretches the background', () => {
  const d = blankDoc('Card', 1920, 1080);
  d.layers.push(layer('bg', 'rect', { x: 960, y: 540, w: 1920, h: 1080 }), layer('card', 'rect', { x: 960, y: 540, w: 800, h: 400, radius: 24 }));
  reflowCanvas(d, 1080, 1920);
  const bg = d.layers.find(l => l.id === 'bg')!.base, card = d.layers.find(l => l.id === 'card')!.base;
  assert.deepEqual([d.width, d.height], [1080, 1920]);
  assert.deepEqual([bg.w, bg.h, bg.x, bg.y], [1080, 1920, 540, 960]);
  assert.equal(card.x, 540); assert.equal(card.y, 960);
  assert.ok(card.w <= 1080 && card.w / card.h > 1.99 && card.w / card.h < 2.01, `card ${card.w}×${card.h}`);
});

test('text becomes a button that follows the words', () => {
  setTextMeasure(t => ({ w: t.content.length * t.size * 0.5, h: t.size * 1.2 }));
  const d = blankDoc('B', 800, 600);
  d.layers.push(layer('t', 'text', { x: 400, y: 300, w: 200, h: 40, fill: '#ffffff' }, { text: { content: 'Start', size: 20, font: 'Inter', weight: 600, align: 'center' } as Layer['text'] }));
  const gid = makeButton(d, 't');
  assert.ok(gid);
  const bg = d.layers.find(l => l.hug)!;
  assert.equal(bg.parent, gid);
  const w0 = bg.base.w;
  assert.equal(w0, 50 + bg.hug!.pad![1] + bg.hug!.pad![3]);
  d.layers.find(l => l.id === 't')!.text!.content = 'Start now';
  settle(d);
  assert.equal(bg.base.w, 90 + bg.hug!.pad![1] + bg.hug!.pad![3]);
  bg.hug!.pad = [4, 30, 10, 6];
  settle(d);
  const t = d.layers.find(l => l.id === 't')!.base;
  assert.deepEqual([t.x - bg.base.x, bg.base.x + bg.base.w - t.x - t.w, t.y - bg.base.y, bg.base.y + bg.base.h - t.y - t.h].map(Math.round), [6, 30, 4, 10]);
  assert.equal(bg.base.radius, bg.base.h / 2);
});

test('a button turns back into the text it was made from', () => {
  setTextMeasure(t => ({ w: t.content.length * t.size * 0.5, h: t.size * 1.2 }));
  const d = blankDoc('B', 800, 600);
  d.layers.push(layer('t', 'text', { x: 400, y: 300, w: 50, h: 24, fill: '#eeeeee' }, { text: { content: 'Start', size: 20, font: 'Inter', weight: 600, align: 'center' } as Layer['text'] }));
  d.timeline.tracks.t = { opacity: [{ t: 0, v: 0 }, { t: 1, v: 1 }] as never };
  const gid = makeButton(d, 't')!;
  assert.ok(d.timeline.tracks[gid]?.opacity);
  assert.equal(unmakeButton(d, gid), 't');
  assert.deepEqual(d.layers.map(l => l.id), ['t']);
  const t = d.layers[0]!;
  assert.equal(t.parent, undefined);
  assert.equal(t.base.fill, '#eeeeee');
  assert.equal(d.timeline.tracks.t?.opacity?.length, 2);
});
