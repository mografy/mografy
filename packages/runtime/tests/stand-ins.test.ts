import { test } from 'node:test';
import assert from 'node:assert/strict';
import { familiesOf, fontKind, withStandIns } from '../src/stand-ins.js';

const names = { own: ['noto sans cjk tc'], sans: 'Mografy sans', serif: 'Mografy serif' };
test('a font list keeps the film\'s own fonts and names a free one for the rest', () => {
  assert.equal(withStandIns('700 40px "Noto Sans CJK TC", "PingFang TC", sans-serif', names), '700 40px "Noto Sans CJK TC", "Mografy sans", sans-serif');
  assert.equal(withStandIns('italic 700 12.5px Georgia, serif', names), 'italic 700 12.5px "Mografy serif", sans-serif');
  // No free font came for this kind: left as it is.
  assert.equal(withStandIns('20px Menlo, monospace', names), '20px Menlo, monospace');
  const once = withStandIns('20px Arial', names); assert.equal(withStandIns(once, names), once);
});
test('families and kinds of fonts are read from CSS', () => {
  assert.deepEqual(familiesOf('500 90px/1.2 "A, B", C D, serif'), ['"A, B"', 'C D', 'serif']);
  assert.deepEqual(['"Noto Serif TC"', 'Noto Sans Mono', 'sans-serif', 'PMingLiU', 'Arial'].map(fontKind), ['serif', 'mono', 'sans', 'serif', 'sans']);
});
