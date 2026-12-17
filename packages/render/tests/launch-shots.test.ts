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
import { BLUEPRINTS, EXTRAS, joins, smoothness, validateSceneProject } from '@mografy/core';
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
  const project = validateSceneProject(json), build = await buildScene(base, project), { meta } = await host.inspect(build, project), frames = await host.motionFrames(build, project); return { meta, frames };
}

test('every pair of ready-made launch shots joins as one movement', { timeout: 7_200_000 }, async t => {
  const wrong: string[] = []; let cuts = 0;
  for (let part = 0, more = true; more; part++) {
    const { meta, frames } = await film(part), shots = meta.shots!, name = (i: number) => `${shots[i]!.title!.split(' ')[1]} –${shots[i]!.via}→ ${shots[i + 1]?.title!.split(' ')[1]}`; more = shots.length === PER;
    for (const j of joins(frames, shots)) { if (shots[j.shot]!.title!.endsWith(' end')) continue; cuts++; if (j.faults.length) wrong.push(`${name(j.shot)}: ${j.faults.join(', ')} (film ${part}, ${j.at} s, ${j.left} left, ${j.carried} carried, light ${j.light})`); }
    for (const e of smoothness(frames).events) { const i = shots.findIndex(s => e.time < s.end + .6); if (i < 0 || shots[i]!.title!.endsWith(' end') && Math.abs(e.time - shots[i]!.end) < .6) continue; wrong.push(`${name(i)}: ${e.kind} at ${e.time} s of film ${part} (${e.diff}), ${(e.time - shots[i]!.end).toFixed(2)} s from the cut`); }
  }
  t.diagnostic(`${cuts} cuts`); assert.deepEqual(wrong, []);
});

test('the gates hold a film to the same tables as the extra', async () => {
  const tables = await import(pathToFileURL(join(root, 'extras/launch/blueprints.ts')).href) as Record<string, { name: string; shots: readonly { kind: string; seconds: number; via?: string }[] }>;
  const now = Object.fromEntries(Object.values(tables).map(b => [b.name, b.shots.map(s => `${s.kind} ${s.seconds}${s.via ? ` ${s.via}` : ''}`).join(' | ')]));
  assert.deepEqual(now, BLUEPRINTS);
});
