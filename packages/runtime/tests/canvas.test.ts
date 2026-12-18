import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scaleFilter } from '../src/canvas.js';

test('filter lengths scale, and a kept answer is never given for another filter or scale', () => {
  for (let i = 0; i < 2; i++) {
    assert.equal(scaleFilter('blur(4px) brightness(1.2)', 2), 'blur(8px) brightness(1.2)');
    assert.equal(scaleFilter('blur(4px) brightness(1.2)', .5), 'blur(2px) brightness(1.2)');
    assert.equal(scaleFilter('drop-shadow(1px -2px 3.5px red)', 2), 'drop-shadow(2px -4px 7px red)');
    assert.equal(scaleFilter('none', 2), 'none');
  }
});
