import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseFilter, recolor } from '../src/safari.js';

test('CSS filters are read as Chrome reads them', () => {
  assert.deepEqual(parseFilter('none'), []);
  assert.deepEqual(parseFilter('blur(0px)'), []);
  assert.deepEqual(parseFilter('blur(7px) brightness(0.7) opacity(40%)'), [{ kind: 'blur', size: 7 }, { kind: 'dim', by: 1 - .7 }, { kind: 'fade', by: .4 }]);
  assert.deepEqual(parseFilter('drop-shadow(10px -12.5px 6px rgba(0, 0, 0, .7))'), [{ kind: 'shadow', x: 10, y: -12.5, size: 6, color: 'rgba(0, 0, 0, .7)' }]);
  assert.deepEqual(parseFilter('drop-shadow(#10203040 0 4px)'), [{ kind: 'shadow', x: 0, y: 4, size: 0, color: '#10203040' }]);
  assert.equal(parseFilter('url(#warp)'), undefined);
});
test('colour filters give the values of the CSS specification', () => {
  const after = (filter: string, ...rgb: number[]) => {
    const data = new Uint8ClampedArray([...rgb, 255]), step = parseFilter(filter)![0]!;
    assert.equal(step.kind, 'color'); recolor(data, (step as { matrix: number[] }).matrix); return [...data].slice(0, 3);
  };
  assert.deepEqual(after('invert(1)', 10, 200, 0), [245, 55, 255]);
  assert.deepEqual(after('contrast(2)', 128, 64, 200), [128, 0, 255]);
  assert.deepEqual(after('grayscale(100%)', 255, 0, 0), [54, 54, 54]);
  assert.deepEqual(after('sepia(1)', 100, 100, 100), [135, 120, 94]);
  assert.deepEqual(after('hue-rotate(360deg)', 12, 200, 99), [12, 200, 99]);
});
