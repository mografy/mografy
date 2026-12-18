// The ready-made shots of the launch extra promise that any two that `allowed` lets stand side by side join as one movement.
// This builds films that are nothing but such pairs, every shot as short as it may be (the hardest case), and looks at the
// frames the way `mografy check --motion` does. A normal run takes every kind in and out by every way it can; LAUNCH_PAIRS=all
// takes every pair by every way (over 1,500 cuts: half an hour), LAUNCH_PAIRS=say,fan only the pairs with these kinds.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { BLUEPRINTS, EXTRAS, blinks, blinkNames, contrastProblems, joins, pointerProblems, smoothness, straightCuts, validateSceneProject } from '@mografy/core';
import type { PointerFault } from '@mografy/core';
import { buildScene, SceneHost } from '../src/index.js';

const root = resolve(fileURLToPath(import.meta.url), '../../../..'), which = process.env.LAUNCH_PAIRS ?? '', PER = 60;
let base: string, host: SceneHost;
before(async () => {
  base = await mkdtemp(join(tmpdir(), 'mografy-shots-')); await cp(join(root, 'packages/server/template'), base, { recursive: true });
  for (const [from, to] of EXTRAS.launch!.files) { await mkdir(dirname(join(base, to)), { recursive: true }); await cp(join(root, 'extras', from), join(base, to)); }
  await cp(join(root, 'packages/render/tests/launch-pairs.ts'), join(base, 'scenes/pairs.ts')); await mkdir(join(base, 'assets'), { recursive: true });
  for (const f of ['dusk.jpg', 'day.jpg']) await cp(join(root, 'packages/render/tests/fixtures/photos', f), join(base, 'assets', f)); host = await SceneHost.start(base);
});
after(async () => { await host?.close(); await rm(base, { recursive: true, force: true }); });

async function film(part: number) {
  const file = join(base, 'mografy.json'), json = JSON.parse(await readFile(file, 'utf8')); json.scene = `scenes/part${part}.ts`; await writeFile(file, JSON.stringify(json));
  await writeFile(join(base, json.scene), `import { pairs } from './pairs.js';\nexport const { meta, params, setup, renderFrame } = pairs(${part}, ${PER}, ${JSON.stringify(which)});\n`);
  const project = validateSceneProject(json), build = await buildScene(base, project), { meta } = await host.inspect(build, project), frames = await host.motionFrames(build, project, { seen: true }); return { meta, frames };
}

test('every pair of ready-made launch shots joins as one movement', { timeout: 7_200_000 }, async t => {
  const wrong: string[] = []; let cuts = 0;
  for (let part = 0, more = true; more; part++) {
    const { meta, frames } = await film(part), shots = meta.shots!, name = (i: number) => `${shots[i]!.title!.split(' ')[1]} –${shots[i]!.via}→ ${shots[i + 1]?.title!.split(' ')[1]}`; more = shots.length === PER;
    for (const c of contrastProblems(frames.traces!, frames.step)) { const i = Math.max(0, shots.findIndex(s => c.time < s.end)); wrong.push(`${name(i)}: low-contrast at ${c.time} s of film ${part}: "${c.text}" ${c.ratio}:1`); }
    for (const j of straightCuts(joins(frames, shots), frames, shots)) { if (shots[j.shot]!.title!.endsWith(' end')) continue; cuts++; if (j.faults.length) wrong.push(`${name(j.shot)}: ${j.faults.join(', ')} (film ${part}, ${j.at} s, ${j.left} left, ${j.carried} carried, light ${j.light})`); }
    for (const b of blinks(frames.seen!, frames.step)) { const i = shots.findIndex(s => b.time < s.end + .6); if (i < 0 || shots[i]!.title!.endsWith(' end') && Math.abs(b.time - shots[i]!.end) < .6) continue; wrong.push(`${name(i)}: ${blinkNames(b)} gone for ${b.frames} frames at ${b.time} s of film ${part}, ${(b.time - shots[i]!.end).toFixed(2)} s from the cut`); }
    for (const p of pointerProblems(frames.traces!, frames.step)) { const i = Math.max(0, shots.findIndex(s => p.time < s.end)); wrong.push(`${name(i)}: ${p.fault} at ${p.time} s of film ${part}: ${p.value}, ${(p.time - shots[i]!.end).toFixed(2)} s from the cut`); }
    for (const e of smoothness(frames).events) { const i = shots.findIndex(s => e.time < s.end + .6); if (i < 0 || shots[i]!.title!.endsWith(' end') && Math.abs(e.time - shots[i]!.end) < .6 || shots.some(s => s.via === 'cut' && Math.abs(e.time - s.end) < .06)) continue; wrong.push(`${name(i)}: ${e.kind} at ${e.time} s of film ${part} (${e.diff}), ${(e.time - shots[i]!.end).toFixed(2)} s from the cut`); }
  }
  t.diagnostic(`${cuts} cuts`); assert.deepEqual(wrong, []);
});

test('the gates hold a film to the same tables as the extra', async () => {
  const tables = await import(pathToFileURL(join(root, 'extras/launch/blueprints.ts')).href) as Record<string, { name: string; shots: readonly { kind: string; seconds: number; via?: string }[] }>;
  const now = Object.fromEntries(Object.values(tables).map(b => [b.name, b.shots.map(s => `${s.kind} ${s.seconds}${s.via ? ` ${s.via}` : ''}`).join(' | ')]));
  assert.deepEqual(now, BLUEPRINTS);
});

// The fault that got past every check in a finished film: a row leaves its screen a few frames before the one lifted out of it is there.
test('a row that is gone between its screen and the one lifted out of it is found, through slabs, layers and kept textures', { timeout: 120_000 }, async () => {
  const scene = (late: number) => `import { at } from '@mografy/runtime';
import { layer } from '@mografy/runtime';
import { prepareLaunch, slab } from './launch.js';
import type { Launch } from './launch.js';
import type { FrameContext, SetupContext } from '@mografy/runtime';
export const meta = { width: 1920, height: 1080, duration: 2, fps: 30, background: '#101010' }; export const params = {};
export const setup = (ctx: SetupContext) => { ctx.assets.launch = prepareLaunch(ctx); };
const pose = { x: 960, y: 540, scale: 1 };
export function renderFrame(ctx: FrameContext, t: number) { const g = ctx.assets.launch as Launch; ctx.withCanvas(c => { layer(c, 'all', 1, b => {
  const up = t > 1;
  slab(b, g, { size: [1200, 600], pose, key: 'screen' + up }, p => { p.fillStyle = '#fff'; p.fillRect(0, 0, 1200, 600); p.fillStyle = '#111'; p.font = '40px sans-serif'; ['Sourdough loaf', 'Butter croissant', 'Seeded rye'].forEach((s, i) => { if (!(up && i === 1)) p.fillText(s, 80, 140 + i * 140); }); });
  slab(b, g, { size: [1200, 120], pose, alpha: at(t, .8 + ${late}, .95 + ${late}) }, p => { p.fillStyle = '#fff'; p.fillRect(0, 0, 1200, 120); p.fillStyle = '#111'; p.font = '40px sans-serif'; p.fillText('Butter croissant', 80, 76); });
}); }); }
`;
  for (const [late, expected] of [[0, []], [.25, ['Butter croissant']]] as const) {
    const file = join(base, 'mografy.json'), json = JSON.parse(await readFile(file, 'utf8')); json.scene = `scenes/row${late * 100}.ts`; await writeFile(join(base, json.scene), scene(late));
    const project = validateSceneProject(json), build = await buildScene(base, project), frames = await host.motionFrames(build, project, { seen: true });
    assert.ok(frames.seen!.some(s => s.what === 'Seeded rye' && /^9+$/.test(s.levels)), 'what stands there is seen on every frame'); assert.deepEqual(blinks(frames.seen!, frames.step).flatMap(b => b.what), expected);
  }
});

// What a real product brought: a dark, full-size window whose controls are small and sit in its corners, and a part as tall as it is wide.
test('a large dark screen with small controls in its corners joins as well as a drawn one', { timeout: 240_000 }, async () => {
  const scene = `import { launchFilm } from './shots.js';
import type { Screen } from './screens.js';
const look = { night: '#080b0b', day: '#f7faf9', snow: '#f1fbf9', ink: '#12211f', accent: '#12a394', tint: '#93e6da', warm: '#a78bfa', paper: '#ffffff', text: '#12211f', soft: '#6c7d7a', line: '#e2eae8', fill: '#eef4f2', head: 'sans-serif', body: 'sans-serif', weight: 600, radius: 20 };
const W = 2880, H = 1800, spots = { first: [218, 8, 92, 80], last: [2560, 1690, 268, 86], canvas: [1088, 236, 624, 1348], panel: [962, 826, 502, 572], tap: [986, 1220, 142, 152], a: [1200, 500, 200, 62], b: [1200, 700, 200, 62] } as const;
const screen: Screen = { size: [W, H], spots, sharp: 2, dark: () => true, draw(c) { c.fillStyle = '#0c0d0f'; c.fillRect(0, 0, W, H); c.fillStyle = '#17181b'; c.fillRect(0, 0, W, 94); c.fillRect(0, 94, 494, H); c.fillStyle = '#e8ecec'; c.font = '32px sans-serif'; for (let i = 0; i < 14; i++) { c.fillText('Layer number ' + i, 110, 220 + i * 76); c.fillText('Tool', 130 + i * 90, 60); } for (const [n, r] of Object.entries(spots)) { c.fillStyle = n === 'canvas' ? '#f4f4f4' : '#2a2c31'; c.fillRect(...(r as [number, number, number, number])); c.fillStyle = '#8ee'; c.fillText(n, r[0] + 10, r[1] + 44); } } };
const note: Screen = { size: [560, 300], spots: {}, draw(c) { c.fillStyle = '#fff'; c.fillRect(0, 0, 560, 300); c.fillStyle = '#111'; c.font = '34px sans-serif'; c.fillText('A short request', 40, 120); } };
const row = (id: string, kind: string, seconds: number, tone: string, via?: string) => ({ id, kind, seconds, tone, via, job: 'demo', see: kind });
const table = { name: 'corners', shots: [row('S01', 'run', 2, 'night', 'rise'), row('S02', 'press', 1.9, 'night', 'stay'), row('S03', 'drop', 3, 'night', 'zoom'), row('S04', 'say', 1.4, 'night', 'sink'), row('S05', 'tilt', 2.6, 'night', 'stay'), row('S06', 'press', 1.8, 'night', 'iris'), row('S07', 'type', 2.2, 'day', 'rise'), row('S08', 'tilt', 2.4, 'day', 'lift'), row('S09', 'detail', 2.2, 'day', 'flood'), row('S10', 'choose', 3.6, 'night', 'zoom'), row('S11', 'done', 2.4, 'night')] };
const content = { brand: { name: 'Corner', url: 'corner.example' }, look, shots: { S01: { line: 'Tell it what you have in mind' }, S02: { screen, spot: 'first' }, S03: { screen, spot: 'canvas', item: note, line: 'One sentence is enough' }, S04: { line: 'Nothing is locked' }, S05: { screen, focus: 'last' }, S06: { screen, spot: 'last' }, S07: { line: 'It moves. You tune it.' }, S08: { screen, focus: 'panel' }, S09: { screen, spot: 'panel', tap: 'tap', line: 'Give it a spring' }, S10: { screen, spots: ['a', 'b'], button: 'last' }, S11: { line: 'Ready' } } };
export const { meta, params, setup, renderFrame } = launchFilm(table as never, content as never, { free: true });
`;
  const file = join(base, 'mografy.json'), json = JSON.parse(await readFile(file, 'utf8')); json.scene = 'scenes/corners.ts'; await writeFile(join(base, json.scene), scene);
  const project = validateSceneProject(json), build = await buildScene(base, project), { meta } = await host.inspect(build, project), frames = await host.motionFrames(build, project, { seen: true }), shots = meta.shots!, end = shots.at(-1)!.end;
  assert.deepEqual(joins(frames, shots).filter(j => j.faults.length).map(j => `${shots[j.shot]!.title}: ${j.faults.join()}`), []);
  assert.deepEqual(smoothness(frames).events.filter(e => e.time < end - .6).map(e => `${e.kind} ${e.time}`), []); assert.deepEqual(blinks(frames.seen!, frames.step), []);
});

// The pointer and what it causes: the kit as it is has no fault, and each way of breaking it is found under its own name.
test('one pointer moves, rests, presses a control, and only then something changes; every broken version is found', { timeout: 600_000 }, async () => {
  const kit = await readFile(join(root, 'extras/launch/shots.ts'), 'utf8'), screens = await readFile(join(root, 'extras/launch/screens.ts'), 'utf8');
  const broken: [PointerFault | 'none', [string, string][], [string, string][]?][] = [
    ['none', []],
    ['cursor-jumps', [["const TRAVEL = .8,", 'const TRAVEL = .06,']]],
    ['cursor-appears', [["{ x: near.x + 440, y: 1260 }", '{ x: near.x + 440, y: 900 }']]],
    ['cursor-size', [['size: p.size, alpha:', 'size: t < 3 ? p.size : p.size * 1.5, alpha:']]],
    ['cursor-small', [['export const POINTER_SIZE = { arrow: 34, touch: 60 }', 'export const POINTER_SIZE = { arrow: 12, touch: 20 }']]],
    ['two-cursors', [["const p = pointer(t); if (p) {", "const p = pointer(t); if (p) hand(c, p.x + 300, p.y, { size: 34, shape: 'arrow' }); if (p) {"]]],
    ['cursor-misses', [["tip: [.66, .62], screen", 'tip: [1.3, 1.5], screen']]],
    ['cursor-rushed', [["REST = .34", 'REST = -.2']]],
    ['no-cause', [['at(t, e.T + late, e.T + late + ON, arrive)', 'at(t, e.T - .5, e.T - .5 + ON, arrive)']]],
    ['cursor-covers', [['s.line(c, slot.line, 960, 800, n', 's.line(c, slot.line, 960, 470, n']]],
  ];
  const row = (id: string, kind: string, seconds: number, via?: string) => ({ id, kind, seconds, tone: 'night', via, job: 'demo', see: kind });
  const table = { name: 'acts', shots: [row('S01', 'press', 1.9, 'stay'), row('S02', 'drop', 3, 'zoom'), row('S03', 'choose', 3.6, 'zoom'), row('S04', 'done', 2, 'rise'), row('S05', 'tilt', 2.4, 'lift'), row('S06', 'detail', 2.4, 'slide'), row('S07', 'end', 3.6)] };
  for (const [fault, shots, more] of broken) {
    const dir = `acts-${fault}`; await mkdir(join(base, 'scenes', dir), { recursive: true }); let text = kit; for (const [a, b] of shots) { assert.equal(text.split(a).length, 2, `${fault}: ${a}`); text = text.replace(a, b); }
    let other = screens; for (const [a, b] of more ?? []) other = other.replace(a, b);
    await writeFile(join(base, 'scenes', dir, 'shots.ts'), text); await writeFile(join(base, 'scenes', dir, 'screens.ts'), other); await cp(join(root, 'extras/launch/launch.ts'), join(base, 'scenes', dir, 'launch.ts'));
    const file = join(base, 'mografy.json'), json = JSON.parse(await readFile(file, 'utf8')); json.scene = `scenes/${dir}/main.ts`;
    await writeFile(join(base, json.scene), `import { launchFilm } from './shots.js'; import { formScreen, noteScreen, windowScreen } from './screens.js';
const look = { night: '#05070f', day: '#f6f9f7', snow: '#f4f7ff', ink: '#10131c', accent: '#2f6bff', tint: '#b8cbff', warm: '#ff9a6b', paper: '#ffffff', text: '#141824', soft: '#6d7486', line: '#e6e9f1', fill: '#f2f4f9', head: 'sans-serif', body: 'sans-serif', weight: 650, radius: 26 };
const win = windowScreen({ app: 'Rotamo', nav: ['Today', 'Rota', 'People'], open: 1, title: 'Week 24', button: 'New week', columns: ['Person', 'Place', 'Starts', 'State'], rows: [['Mira Castell', 'Harbour Street', '10 June', 'Open'], ['Joel Abara', 'Old Mill', '3 June', 'Set'], ['Petra Lind', 'Station', '3 June', 'Set']] });
const form = formScreen({ title: 'Cover for Mira', a: ['Who takes it?', ['Petra Lind', 'Joel Abara']], b: ['Tell them', ['Right now', 'Tonight']], button: 'Ask Petra' });
export const { meta, params, setup, renderFrame } = launchFilm(${JSON.stringify(table)} as never, { brand: { name: 'Rotamo', url: 'rotamo.example' }, look, shots: { S01: { screen: win, spot: 'button' }, S02: { screen: win, spot: 'drop', item: noteScreen({ name: 'Mira', lines: ['Three days off'] }), line: 'A note will do', lights: 'row0' }, S03: { screen: form, spots: ['a0', 'b0'], button: 'button' }, S04: { line: 'Covered' }, S05: { screen: win, focus: 'row1' }, S06: { screen: win, spot: 'row1', line: 'Joel has the morning shift' }, S07: {} } } as never, { free: true });
`);
    const project = validateSceneProject(json), build = await buildScene(base, project), frames = await host.motionFrames(build, project, { seen: true }), found = pointerProblems(frames.traces!, frames.step);
    assert.ok(frames.traces!.some(f => f.pointers.length) && frames.traces!.some(f => f.spots.length), 'the kit tells what it draws');
    if (fault === 'none') assert.deepEqual(found, []); else assert.ok(found.some(p => p.fault === fault), `${fault}: found ${found.map(p => `${p.fault} ${p.time}`).join(', ') || 'nothing'}`);
  }
});

test('numbers that do not add up, and one thing said two ways, stop a film before it is drawn', { timeout: 120_000 }, async () => {
  const scene = (state: string, second: string) => `import { launchFilm } from './shots.js'; import { windowScreen } from './screens.js';
const look = { night: '#05070f', day: '#f6f9f7', snow: '#f4f7ff', ink: '#10131c', accent: '#2f6bff', tint: '#b8cbff', warm: '#ff9a6b', paper: '#ffffff', text: '#141824', soft: '#6d7486', line: '#e6e9f1', fill: '#f2f4f9', head: 'sans-serif', body: 'sans-serif', weight: 650, radius: 26 };
const win = (v: string) => windowScreen({ app: 'A', nav: ['One'], title: 'T', button: 'Go', columns: ['Café', 'Bake', 'At', 'State'], rows: [['Linden', v, 'Six', 'New']] });
const r = (id: string, kind: string, via?: string) => ({ id, kind, seconds: kind === 'end' ? 3.6 : 2.4, tone: 'night', via, job: 'demo', see: kind });
export const { meta, params, setup, renderFrame } = launchFilm({ name: 'x', shots: [r('S01', 'tilt', 'rise'), r('S02', 'tilt', 'slide'), r('S03', 'end')] } as never, { brand: { name: 'A', url: 'a.example' }, look, state: ${state}, shots: { S01: { screen: win('{sum} loaves') }, S02: { screen: win('${second}') }, S03: {} } } as never, { free: true });`;
  const run = async (n: number, state: string, second = '{sum} loaves') => { const file = join(base, 'mografy.json'), json = JSON.parse(await readFile(file, 'utf8')); json.scene = `scenes/sum${n}.ts`; await writeFile(join(base, json.scene), scene(state, second)); const project = validateSceneProject(json), build = await buildScene(base, project); await host.inspect(build, project); await host.motionFrames(build, project, { step: .5 }); };
  const totals = "totals: { sum: ['a', 'b'] }";
  await run(1, `{ fields: { a: 80, b: 40, sum: 120 }, ${totals} }`);
  await assert.rejects(run(2, `{ fields: { a: 80, b: 40, sum: 130 }, ${totals} }`), /sum is 130, but a \+ b is 80 \+ 40 = 120/);
  await assert.rejects(run(3, `{ fields: { a: 80, b: 40, sum: 120 }, ${totals}, then: { S02: { a: 90 } } }`), /After S02: sum is 120/);
  await assert.rejects(run(4, `{ fields: { sum: 120 } }`, '{some} loaves'), /\{some\}/);
  await assert.rejects(run(5, `{ fields: { sum: 120 } }`, '80 loaves'), /S02: "Linden", Bake reads "80 loaves"/);
});

// A straight cut is allowed only where the line carries it: the ground flips and the line stays at its place and size.
test('a straight cut passes with the line held, and fails when the line moves or the ground stays', { timeout: 300_000 }, async () => {
  const kit = await readFile(join(root, 'extras/launch/shots.ts'), 'utf8');
  const cases: [string, [string, string][], string, boolean][] = [
    ['held', [], 'day', true],
    ['moved', [["s.line(c, slot.line, 960, 540, size, held ? -2 : .02", "s.line(c, slot.line, 960, held ? 700 : 540, size, held ? -2 : .02"]], 'day', false],
    ['smaller', [["const size = o.cut ?? SHOTS.say.size(slot, o.big)", "const size = (o.cut ?? SHOTS.say.size(slot, o.big)) * (o.into === 'cut' ? .8 : 1)"]], 'day', false],
  ];
  for (const [name, edits, tone, ok] of cases) {
    const dir = `cut-${name}`; await mkdir(join(base, 'scenes', dir), { recursive: true }); let text = kit; for (const [a, b] of edits) { assert.equal(text.split(a).length, 2, `${name}: ${a}`); text = text.replace(a, b); }
    await writeFile(join(base, 'scenes', dir, 'shots.ts'), text); for (const f of ['screens.ts', 'launch.ts']) await cp(join(root, 'extras/launch', f), join(base, 'scenes', dir, f));
    const file = join(base, 'mografy.json'), json = JSON.parse(await readFile(file, 'utf8')); json.scene = `scenes/${dir}/main.ts`;
    await writeFile(join(base, json.scene), `import { launchFilm } from './shots.js';
const look = { night: '#05070f', day: '#f6f9f7', snow: '#f4f7ff', ink: '#10131c', accent: '#2f6bff', tint: '#b8cbff', warm: '#ff9a6b', paper: '#ffffff', text: '#141824', soft: '#6d7486', line: '#e6e9f1', fill: '#f2f4f9', head: 'sans-serif', body: 'sans-serif', weight: 650, radius: 26 };
const row = (id: string, kind: string, seconds: number, tone: string, via?: string) => ({ id, kind, seconds, tone, via, job: 'demo', see: kind });
export const { meta, params, setup, renderFrame } = launchFilm({ name: 'cut', shots: [row('S01', 'say', 1.8, 'night', 'cut'), row('S02', 'say', 1.8, '${tone}', 'slide'), row('S03', 'end', 3.6, '${tone}')] } as never, { brand: { name: 'Cut', url: 'cut.example' }, look, shots: { S01: { line: 'Fast' }, S02: { line: 'Faster' }, S03: {} } } as never, { free: true });
`);
    const project = validateSceneProject(json), build = await buildScene(base, project), { meta } = await host.inspect(build, project), frames = await host.motionFrames(build, project, { seen: true }), j = straightCuts(joins(frames, meta.shots!), frames, meta.shots!)[0]!;
    assert.equal(j.faults.length === 0, ok, `${name}: ${j.faults.join(', ') || 'passed'}`);
  }
});
