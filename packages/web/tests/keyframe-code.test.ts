import assert from 'node:assert/strict';
import test from 'node:test';
import { blankDoc, layer } from '@mografy/motion/model/doc.ts';
import { applyCode, codeAt, CodeError, codeNames, readCode, textChange, writeCode } from '../src/keyframe-code.ts';

const make = () => {
  const d = blankDoc('T', 1920, 1080); d.timeline.duration = 4;
  d.layers = [
    layer('rect', 'Card', { x: 10.12345, y: 20, w: 300, h: 200, fill: '#112233' }, { id: 'a', parent: 'g', elevation: 2 }),
    layer('text', "It's", { x: 5, y: 6, w: 100, h: 40, fill: '#ffffff' }, { id: 'b', parent: 'g', text: { content: "It's\nhere", size: 40, weight: 600, align: 'left', font: 'Inter' } }),
    layer('group', 'Both', { x: 5, y: 6, w: 305, h: 214 }, { id: 'g' }),
    layer('star', 'Card', { x: 0, y: 0 }, { id: 's' }),
  ];
  d.timeline.tracks = { a: { x: [{ t: 0, v: 10.12345, ease: 'springOut' }, { t: 1.23456, v: 99, ease: [0.1, 0.2, 0.3, 1.4] }, { t: 2, v: 5, ease: { spring: { bounce: 0.2 } } }] } };
  return d;
};
test('a document written as code says the same when read back', () => {
  const d = make(), code = writeCode(d), film = readCode(code);
  assert.deepEqual(film.layers.map(l => [l.label, l.kids.length]), [['Both', 2], ['Card (2)', 0]]);
  assert.equal(film.all.get("It's")!.content, "It's\nhere");
  assert.equal(applyCode(d, film), null);
});
test('a changed value changes only itself, and leaves the document as it was', () => {
  const d = make(), before = JSON.stringify(d), next = applyCode(d, readCode(writeCode(d).replace('[1.235, 99,', '[1.235, 120,').replace("'#112233'", "'#ff0000'")))!;
  assert.equal(JSON.stringify(d), before);
  const a = next.layers.find(l => l.id === 'a')!;
  assert.equal(a.base.fill, '#ff0000'); assert.equal(a.elevation, 2);
  assert.deepEqual(next.timeline.tracks.a!.x, [d.timeline.tracks.a!.x![0], { ...d.timeline.tracks.a!.x![1], v: 120 }, d.timeline.tracks.a!.x![2]]);
});
test('layers are added, renamed and removed in the code', () => {
  const d = make(), code = writeCode(d);
  const renamed = applyCode(d, readCode(code.replace("star('Card (2)'", "star('Badge'")))!;
  assert.equal(renamed.layers.find(l => l.id === 's')!.name, 'Badge');
  const added = applyCode(d, readCode(code.replace('  ],\n});', "    ellipse('Sun', { x: 1, y: 2, w: 3, h: 4, fill: '#ffcc00', opacity: keys([0, 0], [1, 1]) }),\n  ],\n});")))!;
  const sun = added.layers.at(-1)!; assert.equal(sun.name, 'Sun'); assert.equal(added.timeline.tracks[sun.id]!.opacity!.length, 2);
  const film = readCode(code), star = film.all.get('Card (2)')!, less = applyCode(d, readCode(code.slice(0, star.from) + code.slice(star.to + 1)))!;
  assert.deepEqual(less.layers.map(l => l.id), ['a', 'b', 'g']);
});
test('a mistake says what and where', () => {
  const code = writeCode(make()), problem = (from: string, to: string) => { try { readCode(code.replace(from, to)); } catch (e) { return e instanceof CodeError ? [e.problem, code.replace(from, to).slice(e.from, e.to)] : e; } return null; };
  assert.deepEqual(problem("star('Card (2)'", "stra('Card (2)'"), ['word', 'stra']);
  assert.deepEqual(problem("'Card (2)'", "'Card'"), ['twice', "'Card'"]);
  assert.equal((problem('w: 300', 'w: wide') as string[])[0], 'value');
  assert.equal((problem('w: 300', 'widht: 300') as string[])[0], 'prop');
  assert.equal((problem('[1.235, 99,', '[3, 99,') as string[])[0], 'time');
  assert.equal((problem("fill: '#112233'", "fill: '#112233") as string[])[0], 'syntax');
});
test('a place in the code is a layer, a property or a keyframe', () => {
  const d = make(), code = writeCode(d), film = readCode(code);
  assert.deepEqual(codeAt(film, code.indexOf('1.235')), { label: 'Card', prop: 'x', key: 1 });
  assert.equal(codeAt(film, code.indexOf("star(") + 2)!.label, codeNames(d).get('s'));
  assert.deepEqual(textChange('abcXdef', 'abcYYdef'), { from: 3, to: 4, insert: 'YY' });
});
