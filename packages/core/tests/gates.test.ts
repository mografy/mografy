// The gates before an export: a clean launch film passes, and each broken variant of it is refused for the one thing that is wrong.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GATES, gateRefusal, launchGates, weightGate } from '../src/index.js';
import type { GateName, SceneMeta, Smoothness } from '../src/index.js';

type Shots = NonNullable<SceneMeta['shots']>;
/** Three clean films' tables (shot kind, seconds, handoff), as the worked examples of the first three blueprints have them. */
const TABLES: Record<string, string> = {
  tool: 'say 1.4 rise | swarm 3 sink | name 2.2 slide | run 2 rise | press 1.9 stay | drop 3 zoom | read 4.2 rise | say 1.4 sink | tilt 2.6 stay | press 1.8 iris | type 2.2 rise | tilt 2.4 lift | detail 2.2 flood | choose 3.6 zoom | stack 3.2 zoom | done 2.4 fold | say 1.8 slide | end 3.6',
  app: 'say 1.3 rise | type 2 slide | drop 2.8 zoom | phones 3.4 sink | count 2.4 rise | done 2 zoom | tilt 2.4 lift | detail 2.2 slide | fan 2.8 rise | press 1.9 iris | say 2 slide | cta 2.2 flood | end 3.6',
  statement: 'say 1.5 slide | type 2.2 rise | wall 3.2 sink | say 1.3 slide | run 2.2 rise | name 2.3 sink | tilt 2.6 lift | detail 2.2 zoom | count 2.2 sink | fan 3 slide | type 2.2 rise | press 1.9 iris | say 1.6 fold | cta 2.2 zoom | end 3.6',
};
/** A film as launchFilm builds it from a blueprint's table. */
function film(name: string): { meta: SceneMeta; shots: Shots } {
  let t = 0; const rows = TABLES[name]!.split(' | ').map(r => r.split(' '));
  const shots = rows.map(([kind, seconds, via], i) => ({ title: `S${String(i + 1).padStart(2, '0')} ${kind}`, end: t = Math.round((t + Number(seconds)) * 1000) / 1000, type: 100, job: kind === 'count' || kind === 'read' ? 'moment' as const : 'demo' as const, ...(via ? { via } : {}) })) as Shots;
  return { shots, meta: { width: 1920, height: 1080, duration: t, fps: 30, background: '#000', pace: 'launch', blueprint: name, shots } as unknown as SceneMeta };
}
const clean: Smoothness = { step: 1 / 30, frames: 1000, max: { time: 1, diff: 9 }, events: [], joins: [{ shot: 0, time: 1.4, at: 1.4, left: .9, solid: 1, carried: .5, light: 2, faults: [] }], dead: { share: .1, runs: [] } };
const gates = (meta: SceneMeta, motion = clean, fps = 30) => { const r = launchGates(meta, motion, { fps }); return [...r.failures, ...(r.advice ?? [])]; };
const stops = (meta: SceneMeta, motion = clean) => launchGates(meta, motion, { fps: 30 }).failures;

for (const name of Object.keys(TABLES)) test(`a clean '${name}' film passes every gate`, () => assert.deepEqual(gates(film(name).meta), []));

const join = (o: object) => ({ ...clean, joins: [{ ...clean.joins![0]!, ...o }] }) as Smoothness, event = (kind: string) => ({ ...clean, events: [{ kind, time: 12.3, diff: 9 }] }) as Smoothness;
const free = (change: (s: Shots) => void) => { const { meta, shots } = film('tool'); change(shots); meta.duration = shots.at(-1)!.end; return meta; };
const later = (shots: Shots, i: number, by: number) => shots.forEach((s, n) => { if (n >= i) s.end += by; });
const BROKEN: [GateName, string, () => ReturnType<typeof gates>][] = [
  ['jump', 'a thing that pops in', () => gates(film('tool').meta, event('jump'))],
  ['hard-start', 'a move at full speed from its first frame', () => gates(film('tool').meta, event('start'))],
  ['hard-stop', 'a move that ends at full speed', () => gates(film('tool').meta, event('stop'))],
  ['skipped-frame', 'the same frame twice in a move', () => gates(film('tool').meta, event('hitch'))],
  ['blink', 'a row that is gone for four frames', () => gates(film('tool').meta, { ...clean, blinks: [{ time: 27.8, frames: 4, what: ['Butter croissant'] }] })],
  ['not-joined', 'a fade to an empty frame', () => gates(film('tool').meta, join({ left: .02, solid: .1, faults: ['empty'] }))],
  ['not-joined', 'a newcomer nothing leads to', () => gates(film('tool').meta, join({ carried: .02, faults: ['unrelated'] }))],
  ['not-joined', 'a flash', () => gates(film('tool').meta, join({ light: 80, faults: ['flash'] }))],
  ['heavy', '60 frames a second', () => gates(film('tool').meta, clean, 60)],
  ['shot-too-long', 'a shot of 6 s', () => gates(free(s => later(s, 3, 4)))],
  ['slow-cutting', 'half of the shots longer than 2.6 s', () => gates(free(s => { let t = 0; s.forEach(x => { x.end = t += 2.8; }); }))],
  ['still-too-long', 'a third of the film stands still', () => gates(film('tool').meta, { ...clean, dead: { share: .34, runs: [] } })],
  ['still-too-long', 'nothing moves for 2 s', () => gates(film('tool').meta, { ...clean, dead: { share: .1, runs: [{ from: 8, to: 10 }] } })],
  ['repeated-handoff', 'nine cuts of one kind', () => gates(free(s => s.slice(0, 9).forEach(x => { x.via = 'rise'; })))],
  ['type-too-small', 'a line of 40 px', () => gates(free(s => { s[4]!.type = 40; }))],
  ['moment-too-short', 'a moment of a second', () => gates(free(s => { later(s, 6, -3.2); }))],
  ['shot-too-long', 'a long take of 7.5 s', () => gates(free(s => { s[3]!.long = true; later(s, 3, 5.5); }))],
  ['shot-too-long', 'a second long take of 6 s', () => gates(free(s => { s[1]!.long = true; s[3]!.long = true; later(s, 3, 4); }))],
];
test('one long take of 6.5 s that keeps moving passes', () => assert.deepEqual(gates(free(s => { s[3]!.long = true; later(s, 3, 4.5); })), []));

test('pace and variety only advise: a slow, repetitive film with a short moment can still be exported', () => {
  const { meta, shots } = film('tool'); let t = 0; shots.forEach(x => { x.end = t += 2.8; x.via = 'rise'; }); meta.duration = t;
  assert.deepEqual(stops(meta, { ...clean, dead: { share: .34, runs: [] } }), []);
  assert.deepEqual(stops(film('tool').meta, { ...clean, dead: { share: .1, runs: [{ from: 8, to: 10 }] } }).map(f => f.gate), ['still-too-long']);
});

for (const [gate, what, run] of BROKEN) test(`${what} is refused: ${gate}`, () => {
  const found = run(); assert.deepEqual([...new Set(found.map(f => f.gate))], [gate]); for (const f of found) assert.ok(f.value && f.limit && f.fix.length > 20);
  const said = gateRefusal(found); assert.match(said, /^No file was made/); assert.ok(said.includes(gate) && said.includes('limit') && said.includes('Fix:'));
});

test('a refusal says when and in which shot; type is measured against the height of the frame', () => {
  const [f] = gates(film('tool').meta, event('jump')); assert.equal(f!.time, 12.3); assert.equal(f!.shot, 'S06');
  const { meta, shots } = film('tool'); meta.height = 2160; shots[0]!.type = 100; assert.equal(gates(meta)[0]!.gate, 'type-too-small');
});
test('a film of another pace is asked nothing', () => { const { meta } = film('tool'); delete meta.pace; assert.deepEqual(launchGates(meta, event('jump')), { applies: false, failures: [] }); });
test('a file too heavy for a browser', () => { assert.equal(weightGate(60e6, 45), undefined); assert.equal(weightGate(300e6, 45)!.gate, 'heavy'); assert.ok(GATES.mbits > 14); });
