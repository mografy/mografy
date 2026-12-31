import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MOTION_MODELS } from '../../core/src/motion-layers.ts';

test('the 3D module has every model it is said to have, and reads no clock and no chance', () => {
  const code = readFileSync(new URL('../src/core/three.ts', import.meta.url), 'utf8');
  for (const name of ['Bouquet', 'Can', 'Bottle', 'Gift box', 'Phone', 'Star']) assert.ok(code.includes(`name:"${name}"`), name);
  const models = /\{bouquet:\{name:[\s\S]{0,4000}?star:\{name:/.exec(code)?.[0] ?? '';
  assert.deepEqual([...models.matchAll(/(\w+):\{name:"/g)].map(m => m[1]).concat('star').filter((m, i, a) => a.indexOf(m) === i), [...MOTION_MODELS]);
  assert.doesNotMatch(code, /Math\.random|Date\.now|performance\.now/);
});
