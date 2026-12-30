// `mografy deliver`: the files it writes, and the film on real pages opened from disk.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { copyFile, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import type { Browser } from 'playwright';
import type { DeliveryResult } from '@mografy/core';
import { deliveryName, filmCharacters, unicodeRange } from '@mografy/render';
import { createProject, Project } from '@mografy/server';

const cjk = resolve(fileURLToPath(import.meta.url), '../../../../extras/cjk/fonts/NotoSansCJKtc-Medium-subset.otf');
const scene = (color: string) => `import type { FrameContext } from '@mografy/runtime';
export const meta = { width: 640, height: 360, duration: 2, fps: 30, background: '${color}' };
export const params = {};
export async function setup(ctx: any) { ctx.assets.dot = await ctx.loadImage('assets/dot.svg.png'); }
export function renderFrame(ctx: FrameContext, time: number) {
  const c = ctx.canvas;
  c.fillStyle = '#ffffff'; c.fillRect(time * 200, 40, 80, 80);
  c.font = '500 90px "Noto Sans CJK TC"'; c.fillText('今天買一送一', 40, 260);
  c.drawImage(ctx.assets.dot as ImageBitmap, 560, 20, 40, 40);
}
`;
/** A 1 × 1 red PNG. */
const DOT = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==', 'base64');

let home: string, browser: Browser;
const made: Record<string, DeliveryResult> = {};
async function film(name: string, color: string, patch: Record<string, unknown> = {}) {
  const dir = join(home, name);
  await createProject(dir, `Film ${name}`);
  await writeFile(join(dir, 'assets/dot.svg.png'), DOT); await writeFile(join(dir, 'assets/unused.png'), DOT);
  await copyFile(cjk, join(dir, 'assets/cjk.otf'));
  await writeFile(join(dir, 'scenes/main.ts'), scene(color));
  const file = join(dir, 'mografy.json'), manifest = JSON.parse(await readFile(file, 'utf8')) as Record<string, unknown>;
  await writeFile(file, JSON.stringify({ ...manifest, fonts: [{ family: 'Noto Sans CJK TC', path: 'assets/cjk.otf', weight: 500 }], ...patch }));
  return dir;
}
before(async () => {
  home = await realpath(await mkdtemp(join(tmpdir(), 'mografy-deliver-')));
  browser = await chromium.launch();
  for (const [name, color] of [['Blue Film', '#1030a0'], ['green', '#107040']] as const) {
    const project = await Project.open(await film(name, color, name === 'green' ? { render: { grain: .01 } } : {}));
    try { made[name] = await project.deliver(); } finally { await project.close(); }
  }
});
after(async () => { await browser?.close(); await rm(home, { recursive: true, force: true }); });

test('the letters a film needs, from its code and data', () => {
  const letters = filmCharacters(['var a = "\\u4ECA\\u5929 \\u{1F9CB} \\uD83D\\uDE00é \\xF1 o\\u0308"']);
  for (const ch of ['今', '天', '🧋', '😀', 'é', 'É', 'ñ', 'ö', '7', '，']) assert.ok(letters.includes(ch), ch);
  assert.ok(!letters.includes('買'));
  assert.equal(unicodeRange('abcz今'), 'U+61-63,U+7a,U+4eca');
  assert.equal(deliveryName('/w/My Film 2'), 'my-film-2'); assert.equal(deliveryName('/w/Café'), 'cafe');
  assert.match(deliveryName('/w/珍珠奶茶'), /^animation-[0-9a-f]{4}$/); assert.notEqual(deliveryName('/w/珍珠奶茶'), deliveryName('/w/夏日特賣')); assert.match(deliveryName('/w/夏日 sale'), /^sale-[0-9a-f]{4}$/);
});

test('one small script and a page, with only what the film loads', async () => {
  const blue = made['Blue Film']!;
  assert.equal(blue.name, 'blue-film'); assert.equal(blue.path, 'renders/blue-film-web');
  assert.equal(blue.code, '<script src="blue-film.js" defer></script>\n<mografy-film name="blue-film"></mografy-film>');
  assert.ok(blue.size < 300 * 1024, `the 4 MB font is cut to its letters: ${blue.size}`);
  assert.deepEqual(blue.notes, []); assert.deepEqual(made.green!.notes, ['effects']);
  const script = await readFile(join(blue.folder, blue.files.script), 'utf8');
  assert.ok(script.includes('assets/dot.svg.png')); assert.ok(!script.includes('assets/unused.png')); assert.ok(!script.includes('sourceMappingURL'));
  assert.ok(/^[\x00-\x7f]*$/.test(script), 'a page without a charset still reads it');
});

test('opened from disk, the page plays the film with its own letters and pictures', async () => {
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } }), errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message)); page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(pathToFileURL(join(made['Blue Film']!.folder, 'index.html')).href);
  await page.waitForFunction(() => (document.querySelector('mografy-film') as unknown as { currentTime: number }).currentTime > .3);
  const seen = await page.evaluate(() => {
    const el = document.querySelector('mografy-film') as HTMLElement & { currentTime: number; pause(): void };
    el.pause(); el.currentTime = 1;
    const canvas = el.shadowRoot!.querySelector('canvas')!, c = canvas.getContext('2d')!, k = canvas.width / 640;
    const [box, ground, dot] = [[240, 80], [20, 340], [580, 40]].map(([x, y]) => [...c.getImageData(x! * k, y! * k, 1, 1).data.slice(0, 3)]);
    c.font = '500 90px "Noto Sans CJK TC", monospace';
    return { box, ground, dot, cut: document.fonts.check('500 90px "Noto Sans CJK TC"', '今天買一送一'), width: c.measureText('今天').width, label: el.getAttribute('aria-label') };
  });
  assert.deepEqual(seen.box, [255, 255, 255]); assert.deepEqual(seen.ground, [16, 48, 160]);
  assert.ok(seen.dot![0]! > 200 && seen.dot![2]! < 60, `the picture: ${seen.dot}`);
  assert.ok(seen.cut); assert.equal(Math.round(seen.width), 180); assert.equal(seen.label, 'Film Blue Film');
  assert.deepEqual(errors, []);
  await page.close();
});

test('several films on one page; loop="false" ends; off screen waits; less motion shows a still', async () => {
  const file = join(home, 'both.html');
  const src = (name: string) => pathToFileURL(join(made[name]!.folder, made[name]!.files.script)).href;
  await writeFile(file, `<!doctype html><script src="${src('Blue Film')}" defer></script><script src="${src('green')}" defer></script>
<mografy-film id="a" name="blue-film" loop="false" style="width:320px"></mografy-film><mografy-film id="b" name="green" style="width:320px"></mografy-film>
<div style="height:4000px"></div><mografy-film id="c" name="green"></mografy-film>`);
  type Film = HTMLElement & { currentTime: number; paused: boolean; play(): void };
  const page = await browser.newPage();
  await page.goto(pathToFileURL(file).href);
  await page.evaluate(() => new Promise(done => document.querySelector('#a')!.addEventListener('ended', done)));
  const state = await page.evaluate(() => ['a', 'b', 'c'].map(id => { const e = document.querySelector<Film>(`#${id}`)!, c = e.shadowRoot!.querySelector('canvas'); return { t: e.currentTime, paused: e.paused, ground: c && [...c.getContext('2d')!.getImageData(2, c.height - 2, 1, 1).data.slice(0, 3)] }; }));
  assert.equal(state[0]!.t, 2); assert.equal(state[0]!.paused, true); assert.deepEqual(state[0]!.ground, [16, 48, 160]);
  assert.equal(state[1]!.paused, false); assert.deepEqual(state[1]!.ground, [16, 112, 64]);
  assert.equal(state[2]!.t, 0); assert.equal(state[2]!.ground, null);
  // Taken off the page and put back, it sets itself up again.
  assert.ok(await page.evaluate(() => { const b = document.querySelector('#b')!; b.remove(); document.body.prepend(b); return new Promise(done => b.addEventListener('ready', () => done(true))); }));
  await page.close();

  const calm = await browser.newPage({ reducedMotion: 'reduce' });
  await calm.goto(pathToFileURL(file).href);
  await calm.waitForFunction(() => document.querySelector('#b')!.shadowRoot!.querySelector('canvas'));
  await calm.waitForTimeout(400);
  assert.deepEqual(await calm.evaluate(() => { const b = document.querySelector<Film>('#b')!; return [b.currentTime, b.paused]; }), [.9, true]);
  await calm.close();
});

test('a film with video clips on its timeline is refused with the way out', async () => {
  const dir = await film('clips', '#000000');
  const project = await Project.open(dir);
  try {
    await writeFile(join(dir, 'scenes/timeline.json'), JSON.stringify({ video: [{ id: 'v', file: 'assets/a.mp4', start: 0, from: 0, to: 1 }] }));
    await assert.rejects(project.deliver(), /video clips[\s\S]*--preset share/);
  } finally { await project.close(); }
});

test('while the scene has an error, the last working version is made and the person is told', async () => {
  const dir = await film('mended', '#204060');
  const project = await Project.open(dir); project.watch();
  try {
    assert.ok(!(await project.deliver()).notes.includes('older'));
    await writeFile(join(dir, 'scenes/main.ts'), 'export const meta = ;');
    for (let i = 0; i < 100 && !project.snapshot().error; i++) await new Promise(done => setTimeout(done, 100));
    assert.equal((await project.deliver()).notes[0], 'older');
  } finally { await project.close(); }
});

test('without ctx.filter, as in Safari, a glow looks the same', async () => {
  const dir = await film('glow', '#101820');
  await writeFile(join(dir, 'scenes/main.ts'), `import { bloom, blurLayer } from '@mografy/runtime';
export const meta = { width: 640, height: 360, duration: 2, fps: 30, background: '#101820' };
export const params = {};
export function renderFrame(ctx: any) {
  bloom(ctx, c => { c.fillStyle = '#30c0ff'; c.fillRect(120, 80, 90, 90); }, { radius: 14 });
  blurLayer(ctx, 'soft', 9, c => { c.fillStyle = '#ff7040'; c.fillRect(400, 120, 120, 120); });
}`);
  const project = await Project.open(dir);
  let page: string; try { const d = await project.deliver(); page = pathToFileURL(join(d.folder, d.files.page)).href; } finally { await project.close(); }
  const pixels = async (safari: boolean) => {
    const tab = await browser.newPage({ viewport: { width: 640, height: 360 } });
    if (safari) await tab.addInitScript('delete CanvasRenderingContext2D.prototype.filter; delete OffscreenCanvasRenderingContext2D.prototype.filter;');
    await tab.goto(page);
    await tab.waitForFunction(() => document.querySelector('mografy-film')!.shadowRoot?.querySelector('canvas'));
    const data = await tab.evaluate(() => { const c = document.querySelector('mografy-film')!.shadowRoot!.querySelector('canvas')!; return [...c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data]; });
    await tab.close(); return data;
  };
  const [filter, copies] = await Promise.all([pixels(false), pixels(true)]);
  assert.ok(new Set(filter).size > 60, 'the glow is there');
  assert.ok(filter.every((v, i) => Math.abs(v - copies[i]!) <= 16), 'no pixel is far off');
});
