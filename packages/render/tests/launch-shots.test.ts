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
import { BLUEPRINTS, EXTRAS, blinks, blinkNames, joins, smoothness, validateSceneProject } from '@mografy/core';
import { buildScene, SceneHost } from '../src/index.js';

const root = resolve(fileURLToPath(import.meta.url), '../../../..'), which = process.env.LAUNCH_PAIRS ?? '', PER = 60;
let base: string, host: SceneHost;
before(async () => {
  base = await mkdtemp(join(tmpdir(), 'mografy-shots-')); await cp(join(root, 'packages/server/template'), base, { recursive: true });
  for (const [from, to] of EXTRAS.launch!.files) { await mkdir(dirname(join(base, to)), { recursive: true }); await cp(join(root, 'extras', from), join(base, to)); }
  await cp(join(root, 'packages/render/tests/launch-pairs.ts'), join(base, 'scenes/pairs.ts')); host = await SceneHost.start(base);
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
    for (const j of joins(frames, shots)) { if (shots[j.shot]!.title!.endsWith(' end')) continue; cuts++; if (j.faults.length) wrong.push(`${name(j.shot)}: ${j.faults.join(', ')} (film ${part}, ${j.at} s, ${j.left} left, ${j.carried} carried, light ${j.light})`); }
    for (const b of blinks(frames.seen!, frames.step)) { const i = shots.findIndex(s => b.time < s.end + .6); if (i < 0 || shots[i]!.title!.endsWith(' end') && Math.abs(b.time - shots[i]!.end) < .6) continue; wrong.push(`${name(i)}: ${blinkNames(b)} gone for ${b.frames} frames at ${b.time} s of film ${part}, ${(b.time - shots[i]!.end).toFixed(2)} s from the cut`); }
    for (const e of smoothness(frames).events) { const i = shots.findIndex(s => e.time < s.end + .6); if (i < 0 || shots[i]!.title!.endsWith(' end') && Math.abs(e.time - shots[i]!.end) < .6) continue; wrong.push(`${name(i)}: ${e.kind} at ${e.time} s of film ${part} (${e.diff}), ${(e.time - shots[i]!.end).toFixed(2)} s from the cut`); }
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
