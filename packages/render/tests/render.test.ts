import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { copyFile, cp, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { crossings, holdMotion, normalizeTimeline, smoothness, validateSceneProject } from '@mografy/core';
import { buildScene, gpuCanvasAvailable, missingExtraHint, SceneHost, hostTimeouts, renderVideo, renderReview, ffmpegOutput, ffmpegPath, runFfmpeg, trackFramesAt } from '../src/index.js';
import { videoRect } from '@mografy/core';

const template = resolve(fileURLToPath(import.meta.url), '../../../server/template');
let dir: string, host: SceneHost;
const project = async () => validateSceneProject(JSON.parse(await readFile(join(dir, 'mografy.json'), 'utf8')));

before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'mografy-render-'));
  await cp(template, dir, { recursive: true });
  await copyFile(join(template, 'scenes/lower-third.ts'), join(dir, 'scenes/main.ts'));
  host = await SceneHost.start(dir);
});
after(async () => { await host.close(); await rm(dir, { recursive: true, force: true }); });

test('build: imports limited to the project and @mografy/runtime', async () => {
  const p = await project();
  const ok = await buildScene(dir, p);
  assert.match(ok.version, /^[\da-f]{16}$/); assert.ok(ok.sources.includes('scenes/main.ts')); assert.ok(ok.sources.includes('scenes/social-components.ts'));
  await assert.rejects(buildScene(dir, p, { 'scenes/main.ts': "import fs from 'node:fs'; export const meta = fs;" }), /can only import/);
  // The runtime reads the timeline schema from @mografy/core/timeline; a scene itself still cannot import core.
  await assert.rejects(buildScene(dir, p, { 'scenes/main.ts': "import { normalizeTimeline } from '@mografy/core/timeline'; export const meta = normalizeTimeline;" }), /can only import/);
  // The launch shots are the one other entry a scene may import, and only it: not a file of the runtime beside it.
  assert.ok((await buildScene(dir, p, { 'scenes/main.ts': "import { launchFilm } from '@mografy/runtime/launch'; export const meta = launchFilm;" })).sources.includes('scenes/main.ts'));
  await assert.rejects(buildScene(dir, p, { 'scenes/main.ts': "import { post } from '@mografy/runtime/post'; export const meta = post;" }), /can only import/);
  await assert.rejects(buildScene(dir, p, { 'scenes/main.ts': "import x from '../../secret.ts'; export const meta = x;" }), /inside the project folder/);
  await assert.rejects(buildScene(dir, p, { 'scenes/main.ts': 'export function renderFrame() { return Math.random(); }' }), /scenes\/main.ts:1 Math.random/);
  await assert.rejects(buildScene(dir, p, { 'scenes/main.ts': 'export const = ;' }), /did not compile[\s\S]*main.ts:1/);
});

test('build: importing an extra the project lacks names the command that adds it', async () => {
  const p = await project();
  await assert.rejects(buildScene(dir, p, { 'scenes/main.ts': "import { plate } from './cinema.js'; export const meta = plate;" }),
    /Could not resolve "\.\/cinema\.js"\n"\.\/cinema\.js" is the Mografy extra cinema, which isn't in this project yet\. Add it with: npx mografy add cinema/);
  assert.equal(missingExtraHint('Could not resolve "./three"', '/w/projects/film', '/w'),
    '"./three" is the Mografy extra three, which isn\'t in this project yet. Add it with: npx mografy add three projects/film');
  assert.match(missingExtraHint('Could not resolve "../scenes/stage.ts"', '/w/projects/film', '/w/projects/film')!, /add stage$/);
  assert.match(missingExtraHint('Could not resolve "./cjk.js"', '/elsewhere/film', '/w')!, /add cjk "\/elsewhere\/film"$/);
  // Not an extra, a bare package, music (no scene module), or another error: no hint.
  for (const text of ['Could not resolve "./missing.js"', 'Could not resolve "cinema"', 'Could not resolve "./music.js"', 'Expected ";"'])
    assert.equal(missingExtraHint(text, '/w/projects/film', '/w'), undefined, text);
});

test('build: version follows code and assets, overrides never touch disk', async () => {
  const p = await project();
  const a = await buildScene(dir, p);
  const source = await readFile(join(dir, 'scenes/main.ts'), 'utf8');
  const b = await buildScene(dir, p, { 'scenes/main.ts': source.replace('"Mografy"', '"Hello"') });
  assert.notEqual(a.version, b.version);
  assert.equal(await readFile(join(dir, 'scenes/main.ts'), 'utf8'), source);
  await writeFile(join(dir, 'assets/extra.txt'), 'x');
  assert.notEqual((await buildScene(dir, p)).version, a.version);
  await rm(join(dir, 'assets/extra.txt'));
  assert.equal((await buildScene(dir, p)).version, a.version);
});

test('host: inspect validates in Chromium and rejects state carried between frames', async () => {
  const p = await project();
  const scene = await host.inspect(await buildScene(dir, p), p);
  assert.equal(scene.meta.duration, 8); assert.equal(scene.params.subtitle?.role, 'subtitle');
  const leaky = `export const meta = { width: 64, height: 64, duration: 2, fps: 30, background: '#000000' };
export const params = {}; export function setup() {}
let n = 0; export function renderFrame(ctx) { n += 10; ctx.canvas.fillStyle = 'rgb(' + (n % 255) + ',0,0)'; ctx.canvas.fillRect(0, 0, 64, 64); }`;
  await assert.rejects(async () => host.inspect(await buildScene(dir, p, { 'scenes/main.ts': leaky }), p), /depends on earlier calls/);
  const throws = `export const meta = { width: 64, height: 64, duration: 2, fps: 30, background: '#000000' };
export const params = {}; export function setup() {} export function renderFrame() { throw new Error('boom at frame'); }`;
  await assert.rejects(async () => host.inspect(await buildScene(dir, p, { 'scenes/main.ts': throws }), p), /boom at frame/);
});

test('host: scenes use the runtime motion, layer and gradient helpers, and ctx.beat follows meta.tempo', async () => {
  const p = await project();
  const helpers = `import { at, win, spring, springs, settle, pulse, tempoGrid, roundRect, surface, text, measure, riseWords, blurWords, ease } from '@mografy/runtime';
const tempo = { bpm: 120 }, grid = tempoGrid(tempo);
export const meta = { width: 320, height: 180, duration: 4, fps: 30, background: '#f4f4f0', tempo };
export const params = {}; export function setup() {}
export function renderFrame(ctx, time) {
  const beat = ctx.beat(grid.onBar(1, 1) + .25);
  if (!beat || beat.bar !== 1 || beat.beatInBar !== 1 || Math.abs(beat.phase - .5) > 1e-9) throw new Error('beat grid ' + JSON.stringify(beat));
  const k = spring(time, grid.onBeat(1)) * win(time, 0, .5, 3, 3.5, ease.outQuart) + settle(time, 1, .5, .1) + pulse(time, 2) * 0;
  ctx.draw.fill(ctx.draw.linearGradient(0, 0, 320, 0, ['#12b5a5', '#1f2023']));
  ctx.draw.rect(0, 0, 320, 20);
  ctx.draw.fill(ctx.draw.radialGradient(160, 90, 60, [[0, '#ffffff'], [1, '#12b5a5']]));
  ctx.draw.circle(160, 90, 30);
  surface(ctx, roundRect(40, 40, 120 * springs.pop(at(time, 0, 1)), 60, 14), '#ffffff', { elevation: k });
  const style = { size: 24, color: '#151515', align: 'center' };
  riseWords(ctx, 'Hello Mografy', 160, 120, style, time, .2);
  blurWords(ctx, '你好', 160, 160, { ...style, size: 18 }, time, .4, { separator: '' });
  text(ctx, String(measure(ctx, 'x', style) > 0), 10, 170, { size: 10, color: '#000000' });
}`;
  const scene = await host.inspect(await buildScene(dir, p, { 'scenes/main.ts': helpers }), p);
  assert.deepEqual(scene.meta.tempo, { bpm: 120, beatsPerBar: 4, offset: 0 });
});

test('check --motion: a dot that runs over words and through a hold is found, and a subtitle neither pops nor counts', async () => {
  const p = await project();
  const film = (dot: boolean) => `export const meta = { width: 640, height: 360, duration: 4, fps: 30, background: '#ffffff', shots: [{ end: 4, title: 'S01', settle: .5, job: 'demo' }] };
export const params = {}; export function setup() {}
export function renderFrame(ctx, time) {
  const c = ctx.canvas; c.fillStyle = '#ffffff'; c.fillRect(0, 0, 640, 360);
  c.fillStyle = '#111111'; c.font = '700 60px sans-serif'; c.textBaseline = 'middle'; c.fillText('Ready', 200, 150);
  if (${dot} && time > 1 && time < 2) { c.beginPath(); c.arc(60 + (time - 1) * 500, 150, 10, 0, 7); c.fill(); }
}`;
  const captions = JSON.stringify({ captions: [{ id: 't1', text: 'A subtitle', in: 1.5, out: 3 }] });
  const look = async (dot: boolean) => {
    const build = await buildScene(dir, p, { 'scenes/main.ts': film(dot), 'scenes/timeline.json': captions });
    const scene = await host.inspect(build, p), frames = await host.motionFrames(build, p);
    assert.equal(scene.meta.shots?.[0]?.settle, .5, 'settle reaches the checks of a scene without layers');
    return { events: smoothness(frames).events, holds: holdMotion(frames, scene.meta.shots, normalizeTimeline(build.subtitles)), over: crossings(frames, ['A subtitle']) };
  };
  const still = await look(false), moved = await look(true);
  assert.deepEqual(still, { events: [], holds: [], over: [] });
  assert.equal(moved.holds.length, 1); assert.deepEqual(moved.over.map(c => c.text), ['Ready']);
});

test('host: recovers when Chromium crashes or is closed', async () => {
  const p = await project(), build = await buildScene(dir, p);
  await host.inspect(build, p);
  // Simulate a crash: close the shared browser behind the host's back.
  const browser = await (host as unknown as { browsers: { cpu: Promise<import('playwright').Browser> } }).browsers.cpu;
  await browser.close();
  const scene = await host.inspect(build, p);
  assert.equal(scene.meta.duration, 8);
});

test('host: a setup that never settles or a renderFrame that never returns times out, then the host keeps working', { timeout: 60_000 }, async () => {
  const p = await project(), saved = { ...hostTimeouts };
  Object.assign(hostTimeouts, { load: 1500, trial: 1500 });
  try {
    const head = "export const meta = { width: 64, height: 64, duration: 1, fps: 30, background: '#000000' }; export const params = {};";
    const stuckSetup = `${head} export function setup() { return new Promise(() => {}); } export function renderFrame() {}`;
    const endless = `${head} export function setup() {} export function renderFrame(ctx, t) { let x = 0; while (x >= 0) x = (x + 1) % 1000; }`;
    for (const [source, pattern] of [[stuckSetup, /setup did not finish within 1\.5s/], [endless, /Trial render did not finish within 1\.5s/]] as const) {
      const started = Date.now();
      await assert.rejects(host.inspect(await buildScene(dir, p, { 'scenes/main.ts': source }), p), pattern);
      assert.ok(Date.now() - started < 10_000, 'the timeout releases the caller promptly');
    }
  } finally { Object.assign(hostTimeouts, saved); }
  const scene = await host.inspect(await buildScene(dir, p), p);
  assert.equal(scene.meta.duration, 8);
});

test('build: replacing an asset with same-size content changes the version', async () => {
  const p = await project();
  await writeFile(join(dir, 'assets/same-size.bin'), 'aaaa');
  const a = await buildScene(dir, p);
  assert.equal((await buildScene(dir, p)).version, a.version, 'cached digests keep the version stable');
  await writeFile(join(dir, 'assets/same-size.bin'), 'bbbb');
  assert.notEqual((await buildScene(dir, p)).version, a.version);
  await rm(join(dir, 'assets/same-size.bin'));
});

test('host: output frames are identical across separate browser contexts', async () => {
  const p = await project(), build = await buildScene(dir, p);
  const settings = { ...p.render, glow: 0.2, grain: 0.01 };
  const hashes = [];
  for (let i = 0; i < 2; i++) {
    const page = await host.open(build, p, { renderScale: 0.25 });
    hashes.push(createHash('sha256').update(await page.output(45, settings)).digest('hex'));
    await page.close();
  }
  assert.equal(hashes[0], hashes[1]);
});

test('host: segments group layers for editing only; a frame with them is byte for byte the frame without', async () => {
  const p = await project();
  const scene = `import { timeline } from '@mografy/runtime';
import edits from './timeline.json';
const TL = timeline([
  { id: 'title', name: 'Title', in: 0, out: 2, enter: 'fade' },
  { id: 'card', name: 'Card', in: .5, out: 2, enter: 'pop' },
  { id: 'bg', name: 'Background', in: 0, out: 2 },
], edits, { size: [96, 64] });
export const meta = { width: 96, height: 64, duration: 2, fps: 30, background: '#101418', layers: TL.meta };
export const params = {}; export function setup() {}
export function renderFrame(ctx, t) {
  TL.draw(ctx.canvas, t, {
    bg: c => { c.fillStyle = '#20303a'; c.fillRect(0, 0, 96, 64); },
    card: (c, own) => { c.fillStyle = '#e8823a'; c.fillRect(20 + own * 10, 20, 40, 24); },
    title: c => { c.fillStyle = '#ffffff'; c.fillRect(8, 6, 60, 8); },
  });
}`;
  const plain = { layers: { card: { in: .4 } }, order: ['card', 'title', 'bg'] };
  const grouped = { ...plain, segments: [{ id: 'seg-1', name: '分段 1', layers: ['card', 'title'], in: 0, out: 2 }, { id: 'seg-2', name: '分段 2', layers: ['card'], in: .4, out: 2, parent: 'seg-1' }] };
  const frames = async (edits: object) => {
    const build = await buildScene(dir, p, { 'scenes/main.ts': scene, 'scenes/timeline.json': JSON.stringify(edits) });
    const page = await host.open(build, p, { renderScale: 1 });
    try { return { meta: page.scene.meta, out: await Promise.all([0, 12, 27, 45].map(async f => createHash('sha256').update(await page.output(f, p.render)).digest('hex'))) }; }
    finally { await page.close(); }
  };
  const a = await frames(plain), b = await frames(grouped);
  assert.deepEqual(b.out, a.out);
  // The runtime keeps the segments for the editor.
  assert.deepEqual(b.meta.layers?.edits.segments, grouped.segments);
  assert.equal(a.meta.layers?.edits.segments, undefined);
});

test('host: pipelined export frames match the single-frame output path byte for byte', async () => {
  const p = await project(), build = await buildScene(dir, p);
  const page = await host.open(build, p, { renderScale: 0.25 });
  try {
    for (const settings of [{ ...p.render, samples: 3, mixing: 'linear' as const, glow: 0.3, grain: 0.03 }, { ...p.render, samples: 1, mixing: 'srgb' as const, glow: 0, grain: 0 }]) {
      const frames = [10, 11, 12, 30];
      for (const [i, k] of frames.entries()) {
        // Workers mix frame k while the page already draws the next one.
        const piped = await page.output(k, settings, frames[i + 1]);
        const png = join(dir, `.reference-${k}.png`);
        await writeFile(png, await page.png({ kind: 'output', k, label: '' }, settings));
        const reference = await ffmpegOutput(['-v', 'error', '-i', png, '-f', 'rawvideo', '-pix_fmt', 'rgba', 'pipe:1']);
        await rm(png);
        assert.ok(piped.equals(reference), `frame ${k}, ${settings.mixing} × ${settings.samples}`);
      }
    }
  } finally { await page.close(); }
});

test('host: on a GPU canvas, samples mixed on the graphics card match mixing them in memory within one level', { skip: !gpuCanvasAvailable() && 'no GPU canvas here' }, async () => {
  const p = await project();
  // A fast wide move, a small slow one (adaptive), and a picture that stands still from 2 s.
  const source = `export const meta = { width: 640, height: 360, duration: 3, fps: 30, background: '#204060' }; export const params = {}; export function setup() {}
export function renderFrame(ctx, t) { const c = ctx.canvas, u = Math.min(t, 2); const g = c.createLinearGradient(0, 0, 640, 0); g.addColorStop(0, '#ff8030'); g.addColorStop(1, '#102080');
  c.fillStyle = g; c.fillRect(0, 0, 640, 300); if (t < 1) { c.fillStyle = '#e8f0ff'; c.fillRect(u * 600, 40, 90, 120); } c.fillStyle = '#ffffff'; c.beginPath(); c.arc(300 + u * 4, 200, 1, 0, 7); c.fill(); }`;
  const build = await buildScene(dir, p, { 'scenes/main.ts': source });
  const base = { ...p.render, glow: 0, grain: 0, dither: false, adaptiveSamples: false, samples: 8, mixing: 'srgb' as const };
  for (const settings of [base, { ...base, samples: 16, adaptiveSamples: true }, { ...base, mixing: 'linear' as const, samples: 9 }, { ...base, samples: 13, glow: .2, grain: .02, dither: true }]) {
    const page = await host.open(build, p, { renderScale: 1, canvas: 'gpu' });
    try {
      await page.warm();
      const frames = [5, 20, 45, 80], mixed: Buffer[] = [];
      for (const k of frames) mixed.push(Buffer.from(await page.output(k, settings)));
      for (const [i, k] of frames.entries()) {
        const png = join(dir, `.mixed-${k}.png`);
        await writeFile(png, await page.png({ kind: 'output', k, label: '' }, settings));
        const reference = await ffmpegOutput(['-v', 'error', '-i', png, '-f', 'rawvideo', '-pix_fmt', 'rgba', 'pipe:1']);
        await rm(png);
        let worst = 0; for (let at = 0; at < reference.length; at++) worst = Math.max(worst, Math.abs(reference[at]! - mixed[i]![at]!));
        assert.equal(reference.length, mixed[i]!.length); assert.ok(worst <= 1, `frame ${k}, ${settings.mixing} × ${settings.samples}: off by ${worst}`);
      }
    } finally { await page.close(); }
  }
});

test('thumbnail capture matches downsized raw artwork and remains stable after random seeks', async () => {
  const p = await project(), page = await host.open(await buildScene(dir, p), p);
  try {
    const first = await page.thumb(1.5);
    const raw = await page.png({ kind: 'raw', t: 1.5, label: '' }, p.render);
    const comparison = await page.page.evaluate(async ({ thumbnail, raw }) => {
      const images: HTMLImageElement[] = [];
      for (const base64 of [thumbnail, raw]) {
        const image = new Image(); image.src = `data:image/png;base64,${base64}`; await image.decode();
        images.push(image);
      }
      const pixels = images.map(image => {
        const canvas = document.createElement('canvas'); canvas.width = 480; canvas.height = 270;
        const ctx = canvas.getContext('2d')!; ctx.imageSmoothingQuality = 'high'; ctx.drawImage(image, 0, 0, 480, 270);
        return ctx.getImageData(0, 0, 480, 270).data;
      });
      const actual = pixels[0]!, expected = pixels[1]!;
      return { width: images[0]!.width, height: images[0]!.height, matches: actual.every((value, i) => value === expected[i]) };
    }, { thumbnail: first.toString('base64'), raw: raw.toString('base64') });
    assert.deepEqual(comparison, { width: 480, height: 270, matches: true });
    await page.thumb(0); await page.thumb(4);
    assert.deepEqual(await page.thumb(1.5), first);
  } finally { await page.close(); }
});

test('ffmpeg: abort stops an active encoder', async () => {
  const controller = new AbortController(), started = Date.now();
  const running = runFfmpeg(['-re', '-f', 'lavfi', '-i', 'testsrc=size=64x64:rate=30', '-t', '30', '-f', 'null', '-'], controller.signal);
  setTimeout(() => controller.abort(), 100);
  await assert.rejects(running, /FFmpeg failed/);
  assert.ok(Date.now() - started < 5_000, 'abort kills FFmpeg instead of waiting for the encode');
});

test('video + review: frame count, duration, audio, PSNR', { timeout: 300_000 }, async () => {
  const p = await project();
  // Small and fast: 480×270, 10 fps × 4 samples, 3 segments, with a generated beep track.
  p.render = { ...p.render, scale: 0.25, fps: 10, workers: 3 };
  await ffmpegOutput(['-f', 'lavfi', '-i', 'sine=frequency=440:duration=5', '-c:a', 'pcm_s16le', '-f', 'wav', '-y', join(dir, 'assets/beep.wav')]);
  p.audio = { path: 'assets/beep.wav', bpm: 120, offset: 0, beatsPerBar: 4, gain: 0.5 };
  const build = await buildScene(dir, p);
  const output = join(dir, 'renders/test.mp4');
  const progress: number[] = [];
  const result = await renderVideo({ projectDir: dir, project: p, build, output, host, onProgress: d => progress.push(d) });
  assert.equal(result.frames, 80); assert.equal(result.width, 480); assert.equal(result.height, 270); assert.equal(result.segments, 3);
  assert.ok((await stat(output)).size > 10_000);
  assert.equal(progress.at(-1), 80);
  const decoded = await ffmpegOutput(['-i', output, '-f', 'rawvideo', '-pix_fmt', 'gray', 'pipe:1']);
  assert.equal(decoded.length, 80 * 480 * 270, 'exactly 80 video frames');
  const pcm = await ffmpegOutput(['-i', output, '-vn', '-f', 's16le', '-ac', '1', '-ar', '8000', 'pipe:1']);
  assert.ok(Math.abs(pcm.length / 2 / 8000 - 8) < 0.1, `audio padded to 8s, got ${pcm.length / 16000}s`);

  const review = await renderReview({ projectDir: dir, project: p, build, host, video: output });
  // Stills and final frames, plus one strip per review transition; the shots sheet only for a scene that marks shots.
  assert.equal(review.files.length, 2 + p.review.transitions.length);
  assert.ok(!review.files.some(f => f.endsWith('-shots.png')), 'no shots sheet without meta.shots');
  assert.equal(review.comparisons.length, 4);
  for (const c of review.comparisons) assert.ok(c.psnr > 30, `frame ${c.frame} PSNR ${c.psnr}`);
  console.log('PSNR', review.comparisons.map(c => `#${c.frame}:${c.psnr}`).join(' '));
});

test('video track: an exported MP4 shows each clip under the scene at its time, and plays its sound at its volume', { timeout: 300_000 }, async () => {
  const p = await project();
  p.render = { ...p.render, scale: 1, fps: 10, workers: 1 };
  delete (p as { audio?: unknown }).audio;
  // Red with a 440 Hz tone, and blue without sound.
  await ffmpegOutput(['-f', 'lavfi', '-i', 'color=c=red:s=160x90:r=30:d=3', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=3,volume=6', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', '-f', 'mp4', '-y', join(dir, 'assets/red.mp4')]);
  await ffmpegOutput(['-f', 'lavfi', '-i', 'color=c=blue:s=160x90:r=30:d=3', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-f', 'mp4', '-y', join(dir, 'assets/blue.mp4')]);
  const scene = `import { timeline } from '@mografy/runtime';
import edits from './timeline.json';
const TL = timeline([{ id: 'mark', name: 'Mark', in: 0, out: 2 }], edits, { size: [160, 90] });
export const meta = { width: 160, height: 90, duration: 2, fps: 30, background: '#00ff00', layers: TL.meta };
export const params = {}; export function setup() {}
export function renderFrame(ctx, t) { TL.draw(ctx.canvas, t, { mark: c => { c.fillStyle = '#ffffff'; c.fillRect(0, 0, 16, 16); } }); }`;
  const edits = { video: [
    { id: 'c1', file: 'assets/red.mp4', from: 0.5, to: 1.5, start: 0, volume: 0.5, track: 'v1' },
    { id: 'c2', file: 'assets/blue.mp4', from: 0, to: 0.5, start: 1.5, volume: 1, track: 'v1' },
  ] };
  const build = await buildScene(dir, p, { 'scenes/main.ts': scene, 'scenes/timeline.json': JSON.stringify(edits) });
  const output = join(dir, 'renders/video-track.mp4');
  const result = await renderVideo({ format: 'mp4', projectDir: dir, project: p, build, output, host, overwrite: true });
  assert.equal(result.frames, 20);
  assert.ok(result.audio, 'the clip sound makes an audio track');
  const rgb = await ffmpegOutput(['-i', output, '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1']);
  const frame = 160 * 90 * 3, px = (k: number, x: number, y: number) => [...rgb.subarray(k * frame + (y * 160 + x) * 3, k * frame + (y * 160 + x) * 3 + 3)];
  const near = (a: number[], b: number[]) => a.every((v, i) => Math.abs(v - b[i]!) < 40);
  assert.equal(rgb.length, 20 * frame);
  for (const [k, colour] of [[2, [255, 0, 0]], [9, [255, 0, 0]], [12, [0, 255, 0]], [17, [0, 0, 255]]] as const) {
    assert.ok(near(px(k, 100, 60), [...colour]), `frame ${k}: ${px(k, 100, 60)} should be ${colour}`);
    // The scene draws over the clip.
    assert.ok(near(px(k, 6, 6), [255, 255, 255]), `frame ${k}: the scene's mark stays on top`);
  }
  // Sound: the tone at half volume while the red clip plays, silence after it.
  const pcm = await ffmpegOutput(['-i', output, '-vn', '-f', 's16le', '-ac', '1', '-ar', '8000', 'pipe:1']);
  const samples = new Int16Array(pcm.buffer, pcm.byteOffset, pcm.length >> 1);
  const peak = (a: number, b: number) => Math.max(...samples.subarray(Math.round(a * 8000), Math.round(b * 8000)).map(Math.abs)) / 32768;
  assert.ok(Math.abs(samples.length / 8000 - 2) < 0.1, `audio is 2 s, got ${samples.length / 8000}`);
  assert.ok(peak(0.2, 0.8) > 0.25 && peak(0.2, 0.8) < 0.5, `tone at half volume, peak ${peak(0.2, 0.8)}`);
  assert.ok(peak(1.2, 1.9) < 0.01, `silent after the clip, peak ${peak(1.2, 1.9)}`);
});

test('video tracks: background under v1, order against the animation, picture-in-picture corners, hidden and muted tracks, review stills', { timeout: 300_000 }, async () => {
  const p = await project();
  p.render = { ...p.render, scale: 1, fps: 10, workers: 1 };
  delete (p as { audio?: unknown }).audio;
  for (const [name, colour, tone] of [['red', 'red', 440], ['blue', 'blue', 660]] as const)
    await ffmpegOutput(['-f', 'lavfi', '-i', `color=c=${colour}:s=160x90:r=30:d=2`, '-f', 'lavfi', '-i', `sine=frequency=${tone}:duration=2,volume=6`, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', '-f', 'mp4', '-y', join(dir, `assets/${name}.mp4`)]);
  // A green background for the whole film, and a white mark in the bottom-right corner.
  const scene = `import { timeline } from '@mografy/runtime';
import edits from './timeline.json';
const TL = timeline([{ id: 'mark', name: 'Mark', in: 0, out: 1 }, { id: 'bg', name: 'Background', in: 0, out: 1 }], edits, { size: [160, 90] });
export const meta = { width: 160, height: 90, duration: 1, fps: 30, background: '#000000', layers: TL.meta };
export const params = {}; export function setup() {}
export function renderFrame(ctx, t) { TL.draw(ctx.canvas, t, { bg: c => { c.fillStyle = '#00ff00'; c.fillRect(0, 0, 160, 90); }, mark: c => { c.fillStyle = '#ffffff'; c.fillRect(140, 74, 12, 10); } }); }`;
  const red = { id: 'c1', file: 'assets/red.mp4', from: 0, to: 1, start: 0, volume: 1, track: 'v1' };
  const blue = { id: 'c2', file: 'assets/blue.mp4', from: 0, to: 1, start: 0, volume: 1, track: 'v2' };
  const tracks = (v2: object, extra: object[] = []) => [{ id: 'v2', kind: 'video', name: 'V2', order: 0, layout: 'br', ...v2 }, { id: 'm1', kind: 'anim', name: 'Animation', order: 1 }, { id: 'v1', kind: 'video', name: 'V1', order: 2 }, ...extra];
  const near = (a: number[], b: readonly number[]) => a.every((v, i) => Math.abs(v - b[i]!) < 40);
  let n = 0;
  const film = async (edits: object) => {
    const build = await buildScene(dir, p, { 'scenes/main.ts': scene, 'scenes/timeline.json': JSON.stringify(edits) });
    const output = join(dir, `renders/tracks-${n++}.mp4`);
    await renderVideo({ format: 'mp4', projectDir: dir, project: p, build, output, host, overwrite: true });
    const rgb = await ffmpegOutput(['-i', output, '-vf', 'select=eq(n\\,5)', '-vsync', '0', '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1']);
    const pcm = await ffmpegOutput(['-i', output, '-vn', '-f', 's16le', '-ac', '1', '-ar', '8000', 'pipe:1']).catch(() => Buffer.alloc(0));
    const samples = new Int16Array(pcm.buffer, pcm.byteOffset, pcm.length >> 1);
    return { px: (x: number, y: number) => [...rgb.subarray((y * 160 + x) * 3, (y * 160 + x) * 3 + 3)], peak: samples.length ? Math.max(...samples.subarray(800, 7200).map(Math.abs)) / 32768 : 0, build };
  };
  const pip = videoRect('br', 160, 90);
  const inPip = [pip.x + 4, pip.y + 4] as const;
  // v1 alone: the full-length bottom layer is the background, under the video; the mark stays on top.
  const a = await film({ video: [red] });
  assert.ok(near(a.px(40, 30), [255, 0, 0]), `v1 over the background: ${a.px(40, 30)}`);
  assert.ok(near(a.px(145, 78), [255, 255, 255]), 'the mark over v1');
  // An explicit empty list puts the background over the video again.
  const b = await film({ video: [red], tracks: [{ id: 'v1', kind: 'video', name: 'V1', order: 2, under: [] }] });
  assert.ok(near(b.px(40, 30), [0, 255, 0]), `background over v1: ${b.px(40, 30)}`);
  // v2 above the animation, in the bottom-right corner: over the mark; outside its corner, v1 shows.
  const c = await film({ video: [red, blue], tracks: tracks({}) });
  assert.ok(near(c.px(...inPip), [0, 0, 255]) && near(c.px(145, 78), [0, 0, 255]), `v2 in its corner over the mark: ${c.px(145, 78)}`);
  assert.ok(near(c.px(pip.x - 4, pip.y + 4), [255, 0, 0]) && near(c.px(20, 20), [255, 0, 0]), 'v1 elsewhere');
  // Under the animation, the mark is drawn over v2; top-left corner goes there.
  const d = await film({ video: [red, { ...blue }], tracks: [{ id: 'm1', kind: 'anim', name: 'Animation', order: 0 }, { id: 'v2', kind: 'video', name: 'V2', order: 1, layout: 'tl' }, { id: 'v1', kind: 'video', name: 'V1', order: 2 }] });
  const tl = videoRect('tl', 160, 90);
  assert.ok(near(d.px(tl.x + 4, tl.y + 4), [0, 0, 255]) && near(d.px(145, 78), [255, 255, 255]) && near(d.px(pip.x + 4, pip.y + 4), [255, 0, 0]), 'v2 in the top-left corner, under the mark');
  // Hidden: no picture and no sound; muted: the picture, no sound.
  const e = await film({ video: [red, blue], tracks: tracks({ hidden: true }) });
  assert.ok(near(e.px(...inPip), [255, 0, 0]), 'a hidden track draws nothing');
  const f = await film({ video: [red, blue], tracks: tracks({ muted: true }, []).map(t => t.id === 'v1' ? { ...t, muted: true } : t) });
  assert.ok(near(f.px(...inPip), [0, 0, 255]), 'a muted track still draws');
  assert.ok(c.peak > 0.3 && f.peak < 0.01, `sound from both tracks (${c.peak}); none when both are muted (${f.peak})`);
  // A hidden animation track hides every layer: only the video.
  const g = await film({ video: [red], tracks: [{ id: 'm1', kind: 'anim', name: 'Animation', order: 0, hidden: true }] });
  assert.ok(near(g.px(145, 78), [255, 0, 0]), 'no mark when the animation track is hidden');
  // Review stills: the same frames as the export.
  const page = await host.open(c.build, p, { renderScale: 1 });
  try {
    await page.stillVideo({ t: 0.5 }, await trackFramesAt(dir, [red, blue] as never, tracks({}) as never, 0.5, 160, 90));
    const raw = await page.raw(0.5), at = (x: number, y: number) => [...raw.subarray((y * 160 + x) * 4, (y * 160 + x) * 4 + 3)];
    assert.ok(near(at(20, 20), [255, 0, 0]) && near(at(...inPip), [0, 0, 255]), `review still shows both tracks: ${at(20, 20)} ${at(...inPip)}`);
  } finally { await page.close(); }
});

test('host: dirty-rectangle frames patch to exactly the full output frames', async () => {
  const p = await project(), build = await buildScene(dir, p);
  const settings = { ...p.render, samples: 2, glow: 0.1, grain: 0 };
  const delta = await host.open(build, p, { renderScale: 0.25 }), full = await host.open(build, p, { renderScale: 0.25 });
  try {
    for (const k of [0, 1, 2, 40, 41, 239]) assert.ok((await delta.outputFrame(k, settings, k + 1 < 240 ? k + 1 : undefined)).equals(await full.output(k, settings)), `frame ${k}`);
  } finally { await delta.close(); await full.close(); }
});

/** The stream line FFmpeg prints for a file's video and audio, e.g. `hevc (Main 10) (hvc1 …), yuv420p10le(tv, bt709…)`. */
async function streams(file: string) {
  const { spawn } = await import('node:child_process');
  const text = await new Promise<string>(done => {
    const child = spawn(ffmpegPath(), ['-hide_banner', '-i', file], { stdio: ['ignore', 'ignore', 'pipe'] });
    let out = ''; child.stderr.on('data', (c: Buffer) => { out += c; }); child.once('close', () => done(out));
  });
  return { video: /Video: (.*)/.exec(text)?.[1] ?? '', audio: /Audio: (.*)/.exec(text)?.[1] ?? '' };
}
const psnr = (a: Buffer, b: Buffer) => { let e = 0; for (let i = 0; i < a.length; i++) e += (a[i]! - b[i]!) ** 2; return 10 * Math.log10(255 ** 2 / Math.max(1e-9, e / a.length)); };

test('video codecs: tagged H.265 10-bit, H.264, two-pass, hardware and ProRes; segments join without a seam', { timeout: 600_000 }, async () => {
  const p = await project();
  p.render = { ...p.render, scale: 0.25, fps: 10, samples: 1, workers: 3, glow: 0, grain: 0 };
  p.audio = { path: 'assets/beep.wav', bpm: 120, offset: 0, beatsPerBar: 4, gain: 0.5 };
  await ffmpegOutput(['-f', 'lavfi', '-i', 'sine=frequency=440:duration=5', '-c:a', 'pcm_s16le', '-ar', '44100', '-f', 'wav', '-y', join(dir, 'assets/beep.wav')]);
  const build = await buildScene(dir, p), frames = 80, size = 480 * 270;
  const decode = (file: string) => ffmpegOutput(['-i', file, '-f', 'rawvideo', '-pix_fmt', 'gray', 'pipe:1']);
  const cases = [
    { name: 'h265', format: 'mp4', render: { encoding: 'crf' }, encoder: /^libx265$/, video: /hevc \(Main 10\) \(hvc1.*yuv420p10le\(tv, bt709/ },
    { name: 'h264', format: 'mp4', render: { codec: 'h264' }, encoder: /^libx264$/, video: /h264 \(High\) \(avc1.*yuv420p\(tv, bt709/ },
    { name: 'two-pass', format: 'mp4', render: { encoding: 'two-pass', bitrate: '2M' }, encoder: /^libx265$/, video: /hevc \(Main 10\) \(hvc1/ },
    { name: 'hardware', format: 'mp4', render: { encoding: 'hardware', canvas: 'gpu' }, encoder: /videotoolbox|nvenc|qsv|amf|vaapi|libx265/, video: /hevc \(Main 10\) \(hvc1.*bt709/ },
    { name: 'prores', format: 'mov', render: {}, encoder: /^prores/, video: /prores \(HQ\).*yuv422p10le\((tv, )?bt709/ },
  ] as const;
  for (const c of cases) {
    const output = join(dir, `renders/${c.name}.${c.format}`);
    const result = await renderVideo({ format: c.format, projectDir: dir, project: { ...p, render: { ...p.render, ...c.render } }, build, output, host, overwrite: true });
    assert.match(result.encoder, c.encoder, c.name);
    assert.equal(result.segments, 3);
    const info = await streams(output);
    assert.match(info.video, c.video, `${c.name}: ${info.video}`);
    assert.match(info.audio, c.format === 'mov' ? /pcm_s16le.*48000 Hz/ : /aac.*48000 Hz/, `${c.name}: ${info.audio}`);
    const decoded = await decode(output);
    assert.equal(decoded.length, frames * size, `${c.name}: exactly ${frames} frames`);
    const pcm = await ffmpegOutput(['-i', output, '-vn', '-f', 's16le', '-ac', '1', '-ar', '8000', 'pipe:1']);
    assert.ok(Math.abs(pcm.length / 2 / 8000 - 8) < 0.05, `${c.name}: audio as long as the video, got ${pcm.length / 16000}s`);
    if (c.name !== 'h265') continue;
    // Seams: at each segment boundary the decoded frame is the right one (closest to its own reference frame, not a
    // neighbour's) and as clean as the frames around it.
    const page = await host.open(build, p, { renderScale: 0.25 });
    try {
      for (const k of [25, 26, 27, 52, 53, 54]) {
        const gray = async (n: number) => decode(await (async () => {
          const png = join(dir, `.seam-${n}.png`); await writeFile(png, await page.png({ kind: 'output', k: n, label: '' }, p.render)); return png;
        })());
        const own = await gray(k), got = decoded.subarray(k * size, (k + 1) * size);
        assert.ok(psnr(got, own) > 35, `frame ${k}: ${psnr(got, own).toFixed(1)} dB`);
        for (const n of [k - 1, k + 1]) { const other = await gray(n); if (!other.equals(own)) assert.ok(psnr(got, own) >= psnr(got, other), `frame ${k} is not frame ${n}`); }
      }
    } finally { await page.close(); }
  }
});
