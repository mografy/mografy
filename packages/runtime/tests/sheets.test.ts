import assert from 'node:assert/strict';
import test from 'node:test';
import { allowed, fits, gaps, GROUND_CHANGES, SHEETS, sheetTable, SHOTS } from '../src/launch/index.js';
import type { Sheet } from '../src/launch/index.js';

const sheets = Object.values(SHEETS) as Sheet[];

test('every rhythm sheet is structure only, and its grounds agree with its joins', () => {
  assert.equal(sheets.length, 8);
  for (const s of sheets) {
    assert.match(s.name, /^(tool|app|statement|prompt)-[a-z]+-\d+$/, s.name);
    assert.ok(s.name.startsWith(s.type), s.name);
    const total = s.lines.reduce((a, l) => a + l.seconds, 0); assert.ok(Math.abs(Number(s.name.split('-').at(-1)) - total) <= 1, `${s.name} lasts ${total.toFixed(1)} s`);
    s.lines.forEach((l, i) => {
      const next = s.lines[i + 1]; if (!next) { assert.equal(l.join, undefined); return; }
      assert.equal(l.ground !== next.ground, l.join === 'flip' || l.join === 'cut', `${s.name} S${i + 1}: a ground change is a flip or a cut, and only that`);
    });
  }
});

test('every line has a component to stand for it, and the last one is the end', () => {
  for (const s of sheets) s.lines.forEach((_, i) => {
    const f = fits(s, i); assert.ok(f.length, `${s.name} S${i + 1} has no component at all`);
    if (i === s.lines.length - 1) assert.deepEqual(f.map(x => x.kind), ['end']);
    else assert.ok(!f.some(x => x.kind === 'end'));
  });
  assert.ok(gaps(SHEETS['tool-long-67']).some(g => g.includes('footage')), 'footage is still missing');
});

test('a table from a sheet keeps its lengths in range and every join allowed', () => {
  const t = sheetTable(SHEETS['prompt-photo-34'], ['say', 'say', 'name', 'type', 'backdrop', 'ask', 'press', 'say', 'backdrop', 'carousel', 'frame', 'say', 'backdrop', 'sort', 'say', 'end']);
  t.shots.forEach((r, i) => {
    const [a, b] = SHOTS[r.kind].seconds; assert.ok(r.seconds >= a && r.seconds <= b, `${r.id} ${r.seconds}`);
    const next = t.shots[i + 1]; if (!next) return;
    assert.ok(allowed(r.kind, next.kind, r.tone !== next.tone, true).includes(r.via!), `${r.id} ${r.kind} ${r.via} ${next.kind}`);
    assert.equal(r.tone !== next.tone, GROUND_CHANGES.includes(r.via!));
  });
  const vias = t.shots.flatMap(r => r.via ? [r.via] : []), most = Math.ceil(vias.length / 4);
  for (const v of new Set(vias)) assert.ok(vias.filter(x => x === v).length <= most, `${v} more than a quarter`);
});

test('a choice the line does not allow, or a join the pair does not allow, is refused with what would do', () => {
  assert.throws(() => sheetTable(SHEETS['prompt-photo-34'], ['press', 'say', 'name', 'type', 'backdrop', 'ask', 'press', 'say', 'backdrop', 'carousel', 'frame', 'say', 'backdrop', 'sort', 'say', 'end']), /S01: press does not fit this line .* Choose say/);
  assert.throws(() => sheetTable(SHEETS['prompt-photo-34'], ['say']), /has 16 lines; 1 choices/);
  assert.throws(() => sheetTable(SHEETS['tool-long-67'], ['frame', 'aside', 'swarm', 'say', 'name', 'fan', ['press', 'slide'], 'tilt', 'drop', 'count', 'stack', 'read', 'detail', 'frame', 'say', 'choose', 'say', 'say', 'frame', 'run', 'wall', 'name', 'aside', 'cta', 'end']), /S07: press does not fit|S07 press → tilt/);
});
