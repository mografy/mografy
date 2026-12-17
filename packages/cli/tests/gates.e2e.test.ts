// `mografy export` makes no file of a launch film that does not pass its gates, says what is wrong, and does as it is told by --despite-gates.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { access, cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TEMPLATE_DIR } from '@mografy/server';

const BIN = resolve(fileURLToPath(import.meta.url), '../../bin/mografy.js');
/** Two shots on one strip; `jump` drops the strip and cuts hard. */
const scene = (jump: boolean) => `import { at, ease } from '@mografy/runtime';
import type { FrameContext } from '@mografy/runtime';
export const meta = { width: 640, height: 360, duration: 4, fps: 30, background: '#101010', pace: 'launch', shots: [{ title: 'S01 one', end: 2, via: 'rise', type: 60 }, { title: 'S02 two', end: 4, type: 60 }] };
export const params = {};
export function renderFrame(ctx: FrameContext, t: number) {
  const k = ${jump ? 't < 2 ? 0 : 1' : 'at(t, 1.4, 2.6, ease.inOutSine)'}, s = Math.sin(t * 3) * 14;
  ctx.withCanvas(c => { c.fillStyle = '#fff'; for (let i = 0; i < 6; i++) { c.fillRect(60 + i * 90 + s, 120 - 360 * k, 50, 120 + s); c.fillRect(60 + i * 90 - s, 480 - 360 * k, 60, 60 + i * 12 + s); } });
}
`;
test('a launch film that jumps is not exported until it is fixed or the person says so', { timeout: 240_000 }, async () => {
  const base = await mkdtemp(join(tmpdir(), 'mografy-gates-')), dir = join(base, 'film'), file = join(dir, 'renders/film.mp4');
  const run = (...args: string[]) => new Promise<{ code: number; out: string }>(done => execFile(process.execPath, [BIN, ...args], { env: { ...process.env, MOGRAFY_STATE: join(base, 'state') } }, (error, stdout, stderr) => done({ code: error ? Number(error.code) : 0, out: stdout + stderr })));
  const there = () => access(file).then(() => true, () => false);
  try {
    await cp(TEMPLATE_DIR, dir, { recursive: true }); const at = join(dir, 'mografy.json'), json = JSON.parse(await readFile(at, 'utf8'));
    await writeFile(at, JSON.stringify({ ...json, scene: 'scenes/main.ts', audio: undefined, render: { ...json.render, fps: 30, samples: 1, scale: .5 } })); await writeFile(join(dir, 'scenes/main.ts'), scene(true));
    const refused = await run('export', dir, '-o', 'film.mp4');
    assert.equal(refused.code, 1, refused.out); assert.match(refused.out, /No file was made/); assert.match(refused.out, /jump at 2\.\d+s \(S0[12]\): .*limit .*\n\s+Fix: /); assert.equal(await there(), false);
    const checked = await run('check', dir, '--motion'); assert.match(checked.out, /Cannot be exported yet/);
    const forced = await run('export', dir, '-o', 'film.mp4', '--despite-gates'); assert.equal(forced.code, 0, forced.out); assert.match(forced.out, /Exported despite \d+ failed check/); assert.equal(await there(), true);
    await rm(file); await writeFile(join(dir, 'scenes/main.ts'), scene(false));
    const passed = await run('export', dir, '-o', 'film.mp4'); assert.equal(passed.code, 0, passed.out); assert.match(passed.out, /Passes every check/); assert.equal(await there(), true);
  } finally { await rm(base, { recursive: true, force: true }); }
});
