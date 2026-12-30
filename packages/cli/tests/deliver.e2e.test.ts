// `mografy deliver`: the files it writes, and the film on real pages opened from disk.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { copyFile, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import type { Browser, Page } from 'playwright';
import type { DeliveryResult } from '@mografy/core';
import { buildScene, deliveryName, filmCharacters, freeFont, runFfmpeg, SceneHost, unicodeRange } from '@mografy/render';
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
  assert.deepEqual(blue.notes, []); assert.deepEqual(made.green!.notes, []);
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

/** What a page shows at a time, as RGBA of `width` × `height`. */
const shownAt = (page: Page, t: number, width: number, height: number) => page.evaluate(async ([t, width, height]) => {
  const e = document.querySelector('mografy-film') as HTMLElement & { currentTime: number };
  e.currentTime = t!; await new Promise(done => setTimeout(done, 500));
  const from = [...e.shadowRoot!.querySelectorAll('canvas')].find(c => !c.hidden)!, to = document.createElement('canvas');
  to.width = width!; to.height = height!; const x = to.getContext('2d')!; x.drawImage(from, 0, 0, width!, height!);
  return [...x.getImageData(0, 0, width!, height!).data];
}, [t, width, height]);
const stillPage = async (d: DeliveryResult, attributes = '') => {
  const file = join(d.folder, 'still.html');
  await writeFile(file, `<body style="margin:0"><script src="${d.files.script}" defer></script><mografy-film paused ${attributes} style="width:${d.width}px"></mografy-film>`);
  const page = await browser.newPage({ viewport: { width: d.width, height: d.height } });
  await page.goto(pathToFileURL(file).href);
  await page.waitForFunction(() => document.querySelector('mografy-film')!.shadowRoot?.querySelector('canvas'));
  return page;
};

test('motion blur, glow and grain: a still of the page is the frame of the video', async () => {
  const dir = await film('look', '#101820', { render: { glow: .4, grain: .04, samples: 8, shutter: 180 } });
  const project = await Project.open(dir);
  try {
    const d = await project.deliver(), page = await stillPage(d), scene = project.snapshot().project;
    const host = await SceneHost.start(dir), open = await host.open(await buildScene(dir, scene), scene);
    try {
      for (const k of [0, 31]) {
        const video = await open.outputFrame(k, scene.render), still = await shownAt(page, k / scene.render.fps + 1e-4, d.width, d.height);
        const far = still.reduce((most, v, i) => i % 4 === 3 ? most : Math.max(most, Math.abs(v - video[i]!)), 0);
        assert.ok(far <= 2, `frame ${k}: ${far}`);
      }
    } finally { await open.close(); await host.close(); await page.close(); }
  } finally { await project.close(); }
});

test('timeline video clips and sound: pictures at their time, silent until the speaker is pressed, in step after', async () => {
  const dir = await film('clips', '#000000');
  await writeFile(join(dir, 'scenes/main.ts'), scene('#000000').replace("fps: 30,", "fps: 30, shots: [{ name: 'One', start: 0, end: 2 }],"));
  await runFfmpeg(['-f', 'lavfi', '-i', 'color=red:s=320x180:r=30:d=1', '-f', 'lavfi', '-i', 'sine=440:d=1', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-y', join(dir, 'assets/a.mp4')]);
  await writeFile(join(dir, 'scenes/timeline.json'), JSON.stringify({ video: [{ id: 'v', file: 'assets/a.mp4', start: .5, from: 0, to: 1 }] }));
  const project = await Project.open(dir);
  let d: DeliveryResult; try { d = await project.deliver(); } finally { await project.close(); }
  assert.deepEqual(d.notes, ['music']);
  const still = await stillPage(d), corner = async (t: number) => (await shownAt(still, t, d.width, d.height)).slice(0, 3);
  assert.deepEqual(await corner(.3), [0, 0, 0]);
  const [r, g, b] = await corner(1); assert.ok(r! > 235 && g! < 20 && b! < 20, `the clip: ${[r, g, b]}`);
  assert.deepEqual(await corner(1.7), [0, 0, 0]);
  await still.close();

  const page = await browser.newPage({ viewport: { width: 640, height: 400 } });
  await page.goto(pathToFileURL(join(d.folder, d.files.page)).href);
  type Film = HTMLElement & { currentTime: number; muted: boolean };
  await page.waitForFunction(() => (document.querySelector('mografy-film') as Film).currentTime > .2);
  const button = page.locator('mografy-film button');
  assert.equal(await page.evaluate(() => (document.querySelector('mografy-film') as Film).muted), true);
  assert.equal(await button.getAttribute('aria-pressed'), 'false');
  await button.click(); await page.waitForTimeout(700);
  // Past the end of the film: the sound starts over with the picture.
  for (const wait of [0, 2300]) {
    await page.waitForTimeout(wait);
    const [t, heard] = await page.evaluate(() => { const e = document.querySelector('mografy-film') as Film & { sound: { time: number | undefined } }; return [e.currentTime, e.sound.time]; });
    assert.ok(heard !== undefined, 'it sounds'); assert.ok(Math.abs(t! - heard) < .15, `${t} and ${heard}`);
  }
  await button.click();
  assert.equal(await page.evaluate(() => (document.querySelector('mografy-film') as unknown as { sound: { time?: number } }).sound.time), undefined);
  await page.close();
  const off = await stillPage(d, 'sound="off"');
  assert.equal(await off.locator('mografy-film button').count(), 0); await off.close();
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

test('where canvas has no filter and centres text lower, as in Safari, a film looks the same', async () => {
  const dir = await film('safari', '#101820');
  await writeFile(join(dir, 'scenes/main.ts'), `import { bloom, blurLayer, blurText } from '@mografy/runtime';
export const meta = { width: 640, height: 360, duration: 2, fps: 30, background: '#101820' };
export const params = {};
export function renderFrame(ctx: any) {
  const c = ctx.canvas;
  bloom(ctx, (b: any) => { b.fillStyle = '#30c0ff'; b.fillRect(60, 40, 90, 90); }, { radius: 14 });
  blurLayer(ctx, 'soft', 9, (b: any) => { b.fillStyle = '#ff7040'; b.fillRect(220, 40, 90, 90); });
  c.save(); c.translate(380, 40); c.filter = 'blur(6px) saturate(40%)'; c.fillStyle = '#ffd040'; c.beginPath(); c.arc(45, 45, 40, 0, 7); c.fill(); c.restore();
  c.save(); c.filter = 'drop-shadow(8px 8px 4px rgba(255,0,0,.8)) brightness(.7)'; c.fillStyle = '#ffffff'; c.fillRect(520, 40, 70, 70); c.restore();
  const own = new OffscreenCanvas(100, 100), x = own.getContext('2d')!; x.filter = 'invert(1) blur(4px)'; x.fillStyle = '#206020'; x.fillRect(20, 20, 60, 60); c.drawImage(own, 40, 180);
  const fade = c.createLinearGradient(180, 0, 420, 0); fade.addColorStop(0, '#ff40a0'); fade.addColorStop(1, '#40ffa0');
  blurText(ctx, '今天', 180, 270, { size: 90, family: 'Noto Sans CJK TC', weight: 500, color: fade }, 8);
  blurText(ctx, '送', 520, 180, { size: 60, family: 'Noto Sans CJK TC', weight: 500, color: '#ffffff', alpha: .4 }, 4);
  c.save(); c.globalAlpha = .3; c.shadowColor = '#ff0000'; c.shadowBlur = 12; c.font = '500 60px "Noto Sans CJK TC"'; c.fillText('天', 420, 180); c.restore();
  // A mark set in the middle of its own ink.
  c.font = '500 160px "Noto Sans CJK TC"'; c.textBaseline = 'alphabetic'; const ink = c.measureText('。'); c.fillText('。', 560 + (ink.actualBoundingBoxLeft - ink.actualBoundingBoxRight) / 2, 60 + (ink.actualBoundingBoxAscent - ink.actualBoundingBoxDescent) / 2);
  c.font = '500 90px "Noto Sans CJK TC"'; c.textBaseline = 'middle'; c.filter = 'blur(5px)'; c.fillStyle = '#ffffff'; c.fillText('買一', 420, 250);
}`);
  const project = await Project.open(dir);
  let page: string; try { const d = await project.deliver(); page = pathToFileURL(join(d.folder, d.files.page)).href; } finally { await project.close(); }
  const asSafari = () => {
    for (const { prototype } of [CanvasRenderingContext2D, OffscreenCanvasRenderingContext2D] as unknown as { prototype: CanvasRenderingContext2D }[]) {
      delete (prototype as { filter?: string }).filter;
      const { fillText, measureText } = prototype;
      // 'middle' is halfway between the top and the bottom of the line, and the hanging line is the top.
      prototype.measureText = function (text) {
        const line = this.textBaseline; this.textBaseline = 'alphabetic'; const m = measureText.call(this, text); this.textBaseline = line;
        const up = m.fontBoundingBoxAscent, down = m.fontBoundingBoxDescent, off = line === 'middle' ? (up - down) / 2 : 0;
        return { width: m.width, fontBoundingBoxAscent: up - off, fontBoundingBoxDescent: down + off, hangingBaseline: up - off, actualBoundingBoxAscent: m.actualBoundingBoxAscent - off, actualBoundingBoxDescent: m.actualBoundingBoxDescent + off, actualBoundingBoxLeft: Math.max(0, m.actualBoundingBoxLeft), actualBoundingBoxRight: Math.max(m.width, m.actualBoundingBoxRight) } as TextMetrics;
      };
      // Text with a shadow does not fade.
      prototype.fillText = function (text, x, y, ...rest) {
        const line = this.textBaseline, alpha = this.globalAlpha; this.textBaseline = 'alphabetic'; if (this.shadowBlur) this.globalAlpha = 1;
        const m = measureText.call(this, text);
        fillText.call(this, text, x, line === 'middle' ? y + (m.fontBoundingBoxAscent - m.fontBoundingBoxDescent) / 2 : y, ...rest); this.textBaseline = line; this.globalAlpha = alpha;
      };
    }
  };
  const pixels = async (safari: boolean) => {
    const tab = await browser.newPage({ viewport: { width: 640, height: 360 } });
    if (safari) await tab.addInitScript(asSafari);
    await tab.goto(page);
    await tab.waitForFunction(() => document.querySelector('mografy-film')!.shadowRoot?.querySelector('canvas'));
    const data = await tab.evaluate(() => { const c = [...document.querySelector('mografy-film')!.shadowRoot!.querySelectorAll('canvas')].find(c => !c.hidden)!; return [...c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data]; });
    await tab.close(); return data;
  };
  const [chrome, safari] = await Promise.all([pixels(false), pixels(true)]);
  assert.ok(new Set(chrome).size > 60, 'the glow is there');
  const far = chrome.map((v, i) => Math.abs(v - safari[i]!)).reduce((most, d) => Math.max(most, d), 0);
  const where = chrome.findIndex((v, i) => Math.abs(v - safari[i]!) === far) >> 2;
  assert.ok(far <= 24, `no pixel is far off: ${far} at ${where % 640}, ${Math.floor(where / 640)} ${chrome.slice(where * 4, where * 4 + 3)} ${safari.slice(where * 4, where * 4 + 3)}`);
});

test('it plays where the page is strict, narrow or written wrong', async () => {
  const blue = made['Blue Film']!, script = await readFile(join(blue.folder, blue.files.script));
  const server = createServer((request, response) => {
    if (request.url === '/blue-film.js') { response.setHeader('content-type', 'text/javascript'); response.end(script); return; }
    response.setHeader('content-type', 'text/html'); response.setHeader('content-security-policy', "default-src 'none'; script-src 'self'");
    response.end('<script src="blue-film.js" defer></script><div style="display:inline-block"><mografy-film id="a"></mografy-film></div><div><mografy-film id="b" /><h2>After</h2></div>');
  });
  await new Promise<void>(done => { server.listen(0, '127.0.0.1', done); });
  const page = await browser.newPage(), errors: string[] = [];
  // The test page's own style attribute is refused too; that is not the film's.
  page.on('console', m => { if (m.type() === 'error' && !/inline style|favicon/.test(m.text())) errors.push(m.text()); }); page.on('pageerror', e => errors.push(e.message));
  try {
    await page.goto(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`);
    await page.evaluate(() => { const box = document.querySelector<HTMLElement>('#a')!.parentElement!; box.style.display = 'inline-block'; });
    await page.waitForFunction(() => [...document.querySelectorAll('mografy-film')].every(e => (e as unknown as { currentTime: number }).currentTime > .1));
    const state = await page.evaluate(() => ({ wide: document.querySelector('#a')!.clientWidth, after: document.querySelector('h2')!.offsetHeight, inside: document.querySelector('#b')!.children.length }));
    assert.equal(state.wide, 640); assert.ok(state.after > 0, 'the page after `/>` shows'); assert.equal(state.inside, 0);
    assert.deepEqual(errors, []);
  } finally { await page.close(); server.close(); }
});

test('letters that no font of the project has come in a free one; without a connection they are pointed out', async t => {
  const dir = await film('borrowed', '#000000');
  await writeFile(join(dir, 'scenes/main.ts'), scene('#000000').replace("c.fillText('今天買一送一', 40, 260);", "c.fillText('今天買一送一', 40, 260); c.font = '40px sans-serif'; c.fillText('Shop', 40, 330);"));
  const project = await Project.open(dir), tools = process.env.MOGRAFY_TOOLS, { fetch } = globalThis;
  try {
    process.env.MOGRAFY_TOOLS = join(home, 'empty'); globalThis.fetch = () => Promise.reject(new Error('offline'));
    assert.deepEqual((await project.deliver()).notes, ['fonts']);
    globalThis.fetch = fetch;
    if (tools === undefined) delete process.env.MOGRAFY_TOOLS; else process.env.MOGRAFY_TOOLS = tools;
    if (!await freeFont('NotoSans').catch(() => undefined)) { t.diagnostic('no connection: the free font itself is not tested'); return; }
    const d = await project.deliver(); assert.deepEqual(d.notes, ['standIns']);
    const page = await stillPage(d);
    assert.ok(await page.evaluate(() => document.fonts.check('40px "Mografy sans"', 'Shop'))); await page.close();
  } finally { globalThis.fetch = fetch; if (tools === undefined) delete process.env.MOGRAFY_TOOLS; else process.env.MOGRAFY_TOOLS = tools; await project.close(); }
});
