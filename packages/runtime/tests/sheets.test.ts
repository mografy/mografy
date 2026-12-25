import assert from 'node:assert/strict';
import test from 'node:test';
import { allowed, fits, gaps, GROUND_CHANGES, mixSheets, sections, SHEETS, sheetTable, SHOTS } from '../src/launch/index.js';
import type { Sheet } from '../src/launch/index.js';

const sheets = Object.values(SHEETS) as Sheet[];

test('every rhythm sheet is structure only, and its grounds agree with its joins', () => {
  assert.equal(sheets.length, 12);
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

test('a choice outside the suggestions needs its why; a join the pair does not allow is refused with what would do', () => {
  const picks = ['press', 'say', 'name', 'type', 'backdrop', 'ask', 'press', 'say', 'backdrop', 'carousel', 'frame', 'say', 'backdrop', 'sort', 'say', 'end'] as const;
  assert.throws(() => sheetTable(SHEETS['prompt-photo-34'], picks), /S01: press is not among this line's suggestions \(say, type\)/);
  const t = sheetTable(SHEETS['prompt-photo-34'], [{ kind: 'count', why: 'the opening is a number people know' }, ...picks.slice(1)]);
  assert.equal(t.choices[0]!.chose, 'count'); assert.ok(!t.choices[0]!.options.includes('count'));
  assert.throws(() => sheetTable(SHEETS['prompt-photo-34'], [...picks.slice(0, 15), { kind: 'say', why: 'x' }].map((p, i) => i ? p : 'say')), /the last shot is end/);
  assert.throws(() => sheetTable(SHEETS['prompt-photo-34'], ['say']), /has 16 lines; 1 choices/);
  assert.throws(() => sheetTable(SHEETS['tool-long-67'], ['frame', 'aside', 'swarm', 'say', 'name', 'fan', ['press', 'slide'], 'tilt', 'drop', 'count', 'stack', 'read', 'detail', 'frame', 'say', 'choose', 'say', 'say', 'frame', 'run', 'wall', 'name', 'aside', 'cta', 'end']), /S07: press does not fit|S07 press → tilt/);
});

test('every sheet is runs of sections in the order of the arc, and sections from two blueprints make one checked sheet', () => {
  for (const s of sheets) { const r = sections(s); assert.ok(['opening', 'problem'].includes(r[0]!.section), s.name); assert.equal(r.at(-1)!.section, 'ending', s.name); assert.equal(r.reduce((a, x) => a + x.lines, 0), s.lines.length); }
  const m = mixSheets('mix', [{ from: 'tool-carrier-37', section: 'opening' }, { from: 'tool-carrier-37', section: 'problem' }, { from: 'prompt-photo-34', section: 'reveal' }, { from: 'prompt-photo-34', section: 'demo' }, { from: 'app-light-33', section: 'ending' }]);
  assert.equal(m.lines.at(-1)!.join, undefined); assert.ok(m.lines.some(l => l.from === 'tool-carrier-37') && m.lines.some(l => l.from === 'app-light-33'));
  m.lines.forEach((l, i) => { const n = m.lines[i + 1]; if (n) assert.equal(l.ground !== n.ground, l.join === 'flip' || l.join === 'cut', `seam at ${i}`); });
  for (let i = 0; i < m.lines.length - 1; i++) assert.ok(fits(m, i).length, `mixed line ${i + 1} has a component`);
  assert.throws(() => mixSheets('bad', [{ from: 'tool-carrier-37', section: 'demo' }, { from: 'tool-carrier-37', section: 'opening' }, { from: 'app-light-33', section: 'ending' }]), /comes after a later part of the arc/);
  assert.throws(() => mixSheets('bad', [{ from: 'tool-carrier-37', section: 'opening' }, { from: 'app-light-33', section: 'ending' }]), /no reveal/);
  assert.throws(() => sheetTable(m, m.lines.map(() => 'say'), { studied: [], sold: 'x', to: 'y', moment: 'z' }), /names no blueprint/);
});
