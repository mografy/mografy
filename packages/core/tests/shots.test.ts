import { test } from 'node:test';
import assert from 'node:assert/strict';
import { launchIssues, playbackIssues, rhythmIssues, sceneMetaSchema, shotIssues, shotLabelIssues, shotStops, storyIssues, validateSceneProject } from '../src/index.js';

const project = { version: 1, name: 'Film', scene: 'scenes/main.ts' };
const meta = { width: 1920, height: 1080, duration: 10, fps: 10, background: '#000000' };

test('settings of the former Present mode are kept when present and never read', () => {
  assert.equal(validateSceneProject(project).slides, undefined);
  const old = { hold: 'freeze', music: 'duck', pages: [{ title: 'Two' }] };
  assert.deepEqual(validateSceneProject({ ...project, slides: old }).slides, old);
});

test('shots are optional scene metadata and run forward in time', () => {
  assert.equal(sceneMetaSchema.parse(meta).shots, undefined);
  assert.equal(sceneMetaSchema.parse({ ...meta, shots: [{ end: 4, title: 'One' }, { end: 10 }] }).shots!.length, 2);
  assert.throws(() => sceneMetaSchema.parse({ ...meta, shots: [{ end: 4 }, { end: 4 }] }), /increasing time order/);
  assert.throws(() => sceneMetaSchema.parse({ ...meta, shots: [] }));
});

test('a scene without shots has no stops', () => {
  assert.deepEqual(shotStops(meta), []);
});

test('each shot stops at its own stop, else one frame before it ends; the last reachable shot stops at the end', () => {
  const shots = { ...meta, shots: [{ end: 2, title: 'Open' }, { end: 2.05 }, { end: 6, stop: 5.5 }, { end: 9 }, { end: 10 }, { end: 99 }] };
  const r = (t: number) => Number(t.toFixed(2));
  assert.deepEqual(shotStops(shots).map(s => [s.shot, r(s.start), r(s.at), s.title]),
    [[0, 0, 1.9, 'Open'], [1, 1.9, 1.95, 'Shot 2'], [2, 1.95, 5.5, 'Shot 3'], [3, 5.5, 8.9, 'Shot 4'], [4, 8.9, 10, 'Shot 5']]);
  assert.deepEqual(shotIssues(shots), ['Shot 6 ends at 99s, after the scene ends (10s).']);
  assert.deepEqual(shotIssues({ duration: 10, shots: [{ end: 4 }, { end: 8, stop: 3 }] }), ['Shot 2 stops at 3s, outside the shot.']);
  assert.deepEqual(shotIssues(meta), []);
});

test('check warns when shots lose their storyboard IDs or layers their tag colour', () => {
  const layer = (id: string, colour?: string) => ({ id, base: id, name: id, in: 0, out: 1, enter: 'none' as const, exit: 'none' as const, hidden: false, locked: false, subtitles: [], edited: [], ...(colour ? { colour } : {}) });
  const layers = (...list: ReturnType<typeof layer>[]) => ({ file: 'scenes/timeline.json', layers: list, edits: {} });
  assert.deepEqual(shotLabelIssues({ shots: [{ end: 2, title: 'S01 Open' }, { end: 4, title: 'S02 Screen' }], layers: layers(layer('s01-title', '#5fa37a'), layer('film-bg', '#8a8f98')) }), []);
  assert.match(shotLabelIssues({})[0]!, /No meta\.shots/);
  assert.match(shotLabelIssues({ shots: [{ end: 2, title: 'Open' }, { end: 4, title: 'S02' }, { end: 6 }] })[0]!, /^Shots 1, 3 have no storyboard ID/);
  assert.match(shotLabelIssues({ shots: [{ end: 2, title: 'S01 A' }, { end: 4, title: 'S01 B' }] })[0]!, /^Shot IDs run S01, S01/);
  assert.match(shotLabelIssues({ shots: [{ end: 2, title: 'S01' }], layers: layers(layer('s01-title'), layer('film-bg')) })[0]!, /^2 layers without a tag colour \(s01-title, film-bg\)/);
  assert.match(shotLabelIssues({ shots: [{ end: 2, title: 'S1 Open' }] })[0]!, /no storyboard ID/);
});

test('check warns when four or more shots all last about as long', () => {
  const shots = (...lengths: number[]) => { let end = 0; return { shots: lengths.map(length => ({ end: end += length })) }; };
  assert.match(rhythmIssues(shots(3, 3.2, 2.9, 3))[0]!, /^flat-rhythm: all 4 shots last about 3\.02s/);
  assert.deepEqual(rhythmIssues(shots(3, 3, 3)), [], 'three shots are too few to tell');
  assert.deepEqual(rhythmIssues(shots(2, 4, 3, 3)), []);
  assert.deepEqual(rhythmIssues(shots(3, 3, 3, 3, 0.5)), [], 'a pause breaks it');
  assert.deepEqual(rhythmIssues({}), []);
});

test('check warns when a shot moves on before its last part was read', () => {
  const one = (shot: object, next = true) => storyIssues({ shots: [{ end: 4, title: 'S01 Form', ...shot }, ...(next ? [{ end: 9, title: 'S02 Next' }] : [])] });
  assert.match(one({ settle: 3.4 })[0]!, /^short-hold: S01 is all in at 3\.4s and moves on 0\.6s later; it takes 1s to read/);
  assert.deepEqual(one({ settle: 3 }), []);
  assert.match(one({ settle: 2.5, items: 8 })[0]!, /8 items take 2s/); assert.deepEqual(one({ settle: 2, items: 8 }), []); assert.deepEqual(one({ settle: 3, items: 3 }), []);
  assert.match(one({ settle: 3, handoff: 0.8 })[0]!, /moves on 0\.6s later/, 'the handoff ends the hold');
  assert.deepEqual(one({ settle: 3, handoff: 0.8 }, false), [], 'nothing follows the last shot');
  assert.deepEqual(one({}), [], 'no settle, nothing to measure'); assert.match(one({ settle: 6 })[0]!, /^S01 settles at 6s, outside the shot \(0–4s\)/);
});

test('check warns when the moment is not the longest shot; shots without jobs are left alone', () => {
  const shots = (...list: [number, string?][]) => { let end = 0; return { shots: list.map(([length, job], i) => ({ end: end += length, title: `S0${i + 1}`, ...(job ? { job: job as 'demo' } : {}) })) }; };
  assert.match(storyIssues(shots([2, 'hook'], [6, 'demo'], [4.5, 'moment'], [3, 'end']))[0]!, /^moment-not-longest: the moment \(S03, 4\.5s\) must be the longest shot, but S02 lasts 6s\. Shorten what is shown there/);
  assert.equal(storyIssues(shots([4, 'demo'], [4, 'moment'])).length, 1, 'a tie is not the longest');
  assert.deepEqual(storyIssues(shots([4, 'demo'], [5, 'moment'])), []);
  assert.deepEqual(storyIssues(shots([3, 'moment'], [4, 'demo'], [5, 'moment'])), [], 'the longest of two moments counts');
  assert.deepEqual(storyIssues(shots([4], [3], [5])), []); assert.deepEqual(storyIssues(shots([4, 'demo'], [3, 'end'])), []); assert.deepEqual(storyIssues({}), []);
});

test('a launch film is asked for short shots and different handoffs; other films are not', () => {
  const film = (lengths: number[], via: (string | undefined)[], launch = true) => {
    let end = 0; const shots = lengths.map((l, i) => ({ end: end += l, title: `S0${i + 1} X`, ...(via[i] ? { via: via[i] } : {}) }));
    return { duration: end, shots, ...(launch ? { pace: 'launch' as const } : {}) };
  };
  const good = film([2, 2.5, 1.25, 1.5, 2, 3, 3], ['rise', 'lift', 'flood', 'rise', 'turn', 'tuck']);
  assert.deepEqual(launchIssues(good), []);
  assert.deepEqual(launchIssues(film([4, 4, 4], [], false)), []);
  assert.match(launchIssues(film([4, 4, 4], ['rise', 'lift']))[0]!, /^slow-cutting: half of the 3 shots last 4s or more/);
  assert.match(launchIssues(film([2, 2, 2], ['rise']))[0]!, /^no-handoff: S02 does not say/);
  const same = launchIssues(film([2, 2, 2, 2, 2, 2], Array(5).fill('lift')));
  assert.match(same[0]!, /^repeated-handoff: 'lift' 5 times/); assert.match(same[1]!, /^few-handoffs: one kind of handoff in 6 shots/);
});
test('a long launch film may use one handoff for a quarter of its shots', () => {
  const film = (via: string[]) => ({ duration: via.length * 2 + 2, pace: 'launch' as const, shots: [...via, ''].map((v, i) => ({ end: (i + 1) * 2, title: `S${String(i + 1).padStart(2, '0')} X`, ...(v ? { via: v } : {}) })) });
  const rest = ['rise', 'lift', 'flood', 'turn', 'tuck', 'close', 'push', 'rise', 'lift', 'flood', 'turn', 'tuck'];
  assert.deepEqual(launchIssues(film([...rest, ...Array(4).fill('swap')])), []);
  assert.match(launchIssues(film([...rest, ...Array(6).fill('swap')]))[0]!, /^repeated-handoff: 'swap' 6 times/);
});
test('only a launch film over 30 fps is told that browsers drop its frames', () => {
  assert.match(playbackIssues({ pace: 'launch' }, { fps: 60 })[0]!, /^heavy-playback: render.fps is 60/);
  assert.deepEqual([playbackIssues({ pace: 'launch' }, { fps: 30 }), playbackIssues({ pace: 'launch' }), playbackIssues({}, { fps: 60 })], [[], [], []]);
});
test('the moment of a launch film may be short, not shorter than the shots round it', () => {
  const film = (moment: number) => { let end = 0; return { pace: 'launch' as const, shots: [2, 2, moment, 3].map((l, i) => ({ end: end += l, title: `S0${i + 1} X`, ...(i === 2 ? { job: 'moment' as const } : {}) })) }; };
  assert.deepEqual(storyIssues(film(1.6)), []); assert.match(storyIssues(film(1))[0]!, /^moment-rushed: the moment \(S03\) lasts 1s/);
});
test('a launch film holds half a second, and its end card may outlast the moment', () => {
  const shots = [{ end: 2, title: 'S01 A', settle: 1.4 }, { end: 5, title: 'S02 B', job: 'moment' as const }, { end: 8.2, title: 'S03 C', job: 'end' as const }];
  assert.deepEqual(storyIssues({ shots, pace: 'launch' }), []);
  assert.equal(storyIssues({ shots }).length, 2);
});
