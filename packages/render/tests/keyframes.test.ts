// The keyframe version of a shot looks like the shot. Each film here holds something that once came out wrong.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateSceneProject } from '@mografy/core';
import { buildScene, ffmpegPath, modelFilm, SceneHost, shotKeyframes } from '../src/index.js';

const project = validateSceneProject({ version: 1, name: 'Keys', scene: 'scenes/main.ts' });
/** S01: a ring goes from one card to the next (two rings for a moment, one line of code), under an oval glow and a fading glow. S02: 3D-like pixels between drawings. */
const SCENE = `
export const meta = { width: 480, height: 270, duration: 3, fps: 30, background: '#101418', shots: [{ end: 2, title: 'Cards' }, { end: 3, title: 'Pixels' }] };
export const params = {};
let picture;
export function setup() { picture = new OffscreenCanvas(40, 40); const p = picture.getContext('2d'); p.fillStyle = '#ff5533'; p.fillRect(0, 0, 40, 40); p.fillStyle = '#ffffff'; p.fillRect(10, 10, 10, 10); }
export function renderFrame(ctx, time) {
  const c = ctx.canvas; c.fillStyle = '#101418'; c.fillRect(0, 0, 480, 270);
  if (time < 2) {
    c.save(); c.translate(240 + time * 20, 250); c.scale(200, 70);
    const g = c.createRadialGradient(0, 0, 0, 0, 0, 1); g.addColorStop(0, 'rgba(80,120,255,.8)'); g.addColorStop(1, 'rgba(80,120,255,0)');
    c.fillStyle = g; c.fillRect(-1, -1, 2, 2); c.restore();
    for (let i = 0; i < 3; i++) {
      const x = 40 + i * 140, on = Math.max(0, Math.min(1, time * 3 - i * 2)) * Math.max(0, Math.min(1, 1 - (time * 3 - i * 2 - 2)));
      c.fillStyle = '#28303a'; c.fillRect(x, 80, 100, 60);
      if (on > .01) { c.strokeStyle = 'rgba(255,255,255,' + on + ')'; c.lineWidth = 4; c.strokeRect(x - 4, 76, 108, 68); }
    }
    c.save(); c.shadowColor = '#33ff88'; c.shadowBlur = 20; c.fillStyle = 'rgba(255,255,255,' + (.1 + time * .1) + ')'; c.fillRect(200, 20, 80, 30); c.restore();
  } else {
    const t = time - 2; c.fillStyle = '#3355aa'; c.fillRect(20 + t * 60, 40, 120, 160);
    c.drawImage(picture, 100 + t * 100, 100, 80, 80); c.fillStyle = '#ffee88'; c.fillRect(160, 120 + t * 30, 120, 20);
  }
}`;

let dir: string, host: SceneHost;
before(async () => { dir = await mkdtemp(join(tmpdir(), 'mografy-keys-')); await mkdir(join(dir, 'scenes')); await writeFile(join(dir, 'scenes/main.ts'), SCENE); await writeFile(join(dir, 'mografy.json'), JSON.stringify(project)); host = await SceneHost.start(dir); });
after(async () => { await host.close(); await rm(dir, { recursive: true, force: true }); });

/** The share of pixels that clearly differ between two builds at `times`. */
async function apart(a: Awaited<ReturnType<typeof buildScene>>, b: typeof a, times: number[]) {
  const rgb = (png: Uint8Array) => spawnSync(ffmpegPath(), ['-v', 'error', '-i', 'pipe:0', '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1'], { input: png, maxBuffer: 1 << 26 }).stdout;
  const stills = (scene: typeof a) => host.withPage(scene, project, { params: project.params }, async page => { const out: Buffer[] = []; for (const t of times) out.push(rgb(await page.png({ kind: 'raw', t, label: '' }, project.render))); return out; });
  const first = await stills(a), second = await stills(b);
  return first.map((p, k) => { const q = second[k]!; assert.ok(p.length > 0 && p.length === q.length); let n = 0; for (let i = 0; i < p.length; i += 3) if (Math.max(Math.abs(p[i]! - q[i]!), Math.abs(p[i + 1]! - q[i + 1]!), Math.abs(p[i + 2]! - q[i + 2]!)) > 40) n++; return n / (p.length / 3); });
}

test('every shot looks the same as layers and keyframes, and turning them off gives the film back', { timeout: 120_000 }, async () => {
  const plain = await buildScene(dir, project), docs: Record<string, string> = {};
  const cards = await shotKeyframes(host, project, 'shot-1', 'Cards'), pixels = await shotKeyframes(host, project, 'shot-2', 'Pixels');
  docs['scenes/keyframes/shot-1.mografy'] = cards.text; docs['scenes/keyframes/shot-2.mografy'] = pixels.text;
  assert.deepEqual(cards.kept, [], 'everything in the first shot can be followed');
  assert.equal(pixels.kept.length, 1, 'the picture stays with the code, the drawings around it do not');
  const rings = JSON.parse(cards.text).motion.layers.filter((l: { base: { strokeWidth?: number; stroke?: string } }) => l.base.stroke !== 'transparent' && (l.base.strokeWidth ?? 0) > 0);
  assert.equal(rings.length, 3, 'each card keeps a ring of its own');
  const list = (on: boolean) => ({ ...docs, 'scenes/keyframes.json': JSON.stringify({ on, shots: ['shot-1', 'shot-2'] }) });
  const keyed = await buildScene(dir, project, list(true)), off = await buildScene(dir, project, list(false)), times = [0.2, 0.7, 0.8, 1, 1.4, 1.9, 2.2, 2.8];
  assert.deepEqual(keyed.keyframes, { on: true, shots: ['shot-1', 'shot-2'] }); assert.equal(keyed.look, off.look);
  (await apart(plain, keyed, times)).forEach((share, i) => assert.ok(share < 0.004, `${times[i]} s: ${(share * 100).toFixed(2)} % of the picture differs`));
  assert.deepEqual(await apart(plain, off, times), times.map(() => 0), 'off: the film, pixel for pixel');
});

test('the code in every shot\'s file is the same after its first line, so a player loads it once', async () => {
  const codes = await Promise.all(['shot-1', 'shot-2'].map(async id => (await buildScene(dir, project, {}, { shot: id })).code.replace(/\n\/\/# sourceMappingURL=.*/s, '')));
  assert.match(codes[0]!, /^const MOGRAFY_SHOT = 0;\n/); assert.match(codes[1]!, /^const MOGRAFY_SHOT = 1;\n/);
  assert.equal(codes[0]!.slice(codes[0]!.indexOf('\n')), codes[1]!.slice(codes[1]!.indexOf('\n')));
});

test('a missing or broken keyframe file is named', async () => {
  const on = JSON.stringify({ on: true, shots: ['shot-1'] });
  await assert.rejects(buildScene(dir, project, { 'scenes/keyframes.json': on }), /Missing keyframes: scenes\/keyframes\/shot-1\.mografy/);
  await assert.rejects(buildScene(dir, project, { 'scenes/keyframes.json': on, 'scenes/keyframes/shot-1.mografy': '{' }), /not valid JSON/);
  await assert.rejects(buildScene(dir, project, { 'scenes/keyframes.json': on, 'scenes/keyframes/shot-1.mografy': '{}' }), /holds no layers/);
});

test('a Three.js model is a film that draws in step with its turn, on a clear canvas', async () => {
  const film = await modelFilm(fileURLToPath(new URL('../../../extras/three/models', import.meta.url)), 'can', 'Can');
  assert.deepEqual([film.width, film.height, film.duration], [960, 1200, 120]);
  assert.doesNotMatch(film.code, /^import /m); assert.match(film.code, /export\s*\{[^}]*createSceneRuntime/);
});
