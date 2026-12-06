// Key player flows in a real Chromium: open a project from the sidebar, read its shots and layers in the timeline,
// open the export dialog and change the format. Run with `pnpm test:browser` (each case owns its server and browser).
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createProject } from '@mografy/server';
import { ffmpegOutput } from '@mografy/render';
import { browserFixture } from '../helpers/browser-fixture.js';
import type { BrowserFixture } from '../helpers/browser-fixture.js';

// Three shots and two declared layers: the timeline shows the layers, the shots mark the ruler.
const SCENE = `import { timeline } from '@mografy/runtime';
import type { FrameContext } from '@mografy/runtime';
const tl = timeline([
  { id: 'S01-title', name: 'S01 Title', in: 0, out: 2, enter: 'fade', colour: '#e5484d' },
  { id: 'S02-card', name: 'S02 Card', in: 2, out: 4.5, enter: 'pop', colour: '#3e9b4f' },
]);
export const meta = {
  width: 640, height: 360, duration: 6, fps: 30, background: '#14161a',
  shots: [{ end: 2, title: 'S01 Open' }, { end: 4.5, title: 'S02 Card' }, { end: 6, title: 'S03 End' }],
  layers: tl.meta,
};
export const params = {};
export function renderFrame(ctx: FrameContext, time: number) {
  const c = ctx.canvas;
  c.fillStyle = '#14161a'; c.fillRect(0, 0, ctx.width, ctx.height);
  for (const { layer, look } of tl.visible(time)) {
    c.globalAlpha = look.opacity; c.fillStyle = layer.colour ?? '#ffffff';
    c.fillRect(layer.base === 'S01-title' ? 80 : 360, 120 + look.y, 200, 120);
  }
  c.globalAlpha = 1;
}
`;

let fixture: BrowserFixture | undefined;
beforeEach(async () => { fixture = undefined; fixture = await browserFixture(); });
afterEach(async () => { await fixture?.close(); });

/** Change the player's saved settings; they apply at the next reload. */
async function setting(page: BrowserFixture['page'], patch: Record<string, unknown>) {
  await page.evaluate(p => { const s = JSON.parse(localStorage.getItem('mografy.settings') ?? '{}'); localStorage.setItem('mografy.settings', JSON.stringify({ ...s, ...p })); }, patch);
}

/** Poll until `ok` holds, or fail with `what`. */
async function waitFor(ok: () => Promise<boolean>, what: string, ms = 15_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await ok()) return; await new Promise(r => setTimeout(r, 150)); }
  assert.fail(`timed out: ${what}`);
}

async function openLayered(f: BrowserFixture) {
  const dir = join(process.env.MOGRAFY_HOME!, 'layered');
  await createProject(dir, 'Layered film', SCENE);
  const { page } = f;
  const before = (await f.stage()).version;
  // The sidebar lists library projects; clicking one switches the player to it.
  await page.reload();
  await page.getByRole('button', { name: /Layered film/ }).first().click();
  await page.waitForFunction(v => { const s = document.querySelector<HTMLElement>('[data-testid=stage]'); return s?.dataset.version && s.dataset.version !== v; }, before, { timeout: 30_000 });
  await page.frameLocator('iframe.stage-frame:visible >> nth=-1').locator('canvas.stage-canvas').waitFor();
  return dir;
}

test('open a project from the sidebar: the player switches to it', { timeout: 90_000 }, async () => {
  const f = fixture!;
  const dir = await openLayered(f);
  assert.equal((await f.api('snapshot')).data.projectDir, dir, 'the server opened the clicked project');
  await f.page.locator('.project', { hasText: 'Layered film' }).first().waitFor();
  assert.equal(await f.banner(), 0, 'no error banner');
  assert.equal((await f.stage()).t, 0, 'a project opens at 0 s');
});

test('timeline shows the scene\'s shots and declared layers', { timeout: 90_000 }, async () => {
  const f = fixture!, { page } = f;
  await openLayered(f);
  const names = page.locator('.tl-names li.layer');
  await names.first().waitFor();
  assert.deepEqual((await names.allInnerTexts()).map(s => s.trim().split('\n')[0]), ['S01 Title', 'S02 Card']);
  // Each layer has one bar on its track, placed by its in and out times.
  const bars = page.locator('.tl-row.layer .solid');
  assert.equal(await bars.count(), 2);
  const [a, b] = [await bars.nth(0).boundingBox(), await bars.nth(1).boundingBox()];
  assert.ok(a && b && a.x < b.x, 'S01 starts before S02');
  assert.ok(Math.abs((b!.width / a!.width) - 2.5 / 2) < 0.1, `bar widths follow durations (${a!.width} : ${b!.width})`);
  // The shots reach the player too: the snapshot carries all three, and the review sheet would show their stop frames.
  const meta = (await f.api('snapshot')).data.scene.meta;
  assert.deepEqual(meta.shots.map((s: { title: string }) => s.title), ['S01 Open', 'S02 Card', 'S03 End']);
  // The header counts the layers, as in v0.1.5, beside the zoom slider; no row folds open.
  assert.equal(await page.locator('.tl-tools .tl-count').innerText(), '2 layers');
  await page.locator('.tl-tools .tl-zoom input[type=range]').waitFor();
  assert.equal(await page.locator('.tl-names .tl-caret, .tl-names .tl-shy, li.prop').count(), 0, 'no 展開屬性 and no 從清單收起');
});

test('shot markers move shot times; an older file\'s segments and shy marks are ignored and kept', { timeout: 150_000 }, async () => {
  const f = fixture!, { page } = f;
  const dir = join(process.env.MOGRAFY_HOME!, 'precomp');
  await createProject(dir, 'Precomp film', SCENE.replace("import type { FrameContext } from '@mografy/runtime';", "import type { FrameContext } from '@mografy/runtime';\nimport edits from './timeline.json';").replace(/\]\);\nexport const meta/, '], edits);\nexport const meta'));
  // A file from an earlier version holds a segment: it still opens, and the editor shows plain layer rows.
  const old = { id: 'seg1', name: 'Segment 1', layers: ['S01-title', 'S02-card'], in: 0, out: 4.5 };
  await writeFile(join(dir, 'scenes/timeline.json'), `${JSON.stringify({ segments: [old] })}\n`);
  let before = (await f.stage()).version;
  await page.reload();
  await page.getByRole('button', { name: /Precomp film/ }).first().click();
  await page.waitForFunction(v => { const s = document.querySelector<HTMLElement>('[data-testid=stage]'); return s?.dataset.version && s.dataset.version !== v; }, before, { timeout: 30_000 });
  const names = page.locator('.tl-names li.layer .tl-name');
  await names.first().waitFor();
  assert.equal(await names.count(), 2, 'one row per layer');
  assert.equal(await page.locator('.tl-names li.segment, .solid.segment-clip, .shot-seg, .tl-crumbs').count(), 0, 'no segment UI');
  const snap = async () => (await f.api('snapshot')).data.scene.meta;
  const newVersion = async (v: string) => page.waitForFunction(x => document.querySelector<HTMLElement>('[data-testid=stage]')?.dataset.version !== x, v, { timeout: 30_000 });
  // The frame the player shows at 1 s, as pixels.
  const frame = async () => {
    await page.evaluate(() => (document.querySelector('.track-area') as HTMLElement | null)?.focus());
    const area = await page.locator('.track-area').boundingBox();
    await page.mouse.click(area!.x + area!.width * (1 / 6), area!.y + area!.height - 4);
    await page.waitForTimeout(400);
    return page.frameLocator('iframe.stage-frame:visible >> nth=-1').locator('canvas.stage-canvas').evaluate((c: HTMLCanvasElement) => c.toDataURL());
  };
  // Shots are markers above the ruler, not rows.
  const markers = page.locator('.shot-marker');
  assert.deepEqual(await markers.allInnerTexts(), ['S01 Open', 'S02 Card', 'S03 End']);
  assert.equal(await page.locator('.tl-names li.shot').count(), 0, 'no row per shot');
  // Dragging the edge between S01 and S02 moves the shot time; no layer moves.
  const edge = (await markers.nth(0).locator('.shot-edge').boundingBox())!, perSecond = (await page.locator('.track-area').boundingBox())!.width / 6;
  before = (await f.stage()).version;
  await page.mouse.move(edge.x + 3, edge.y + 5); await page.mouse.down();
  await page.mouse.move(edge.x + 3 + perSecond * .25, edge.y + 5, { steps: 4 }); await page.mouse.move(edge.x + 3 + perSecond * .5, edge.y + 5, { steps: 4 }); await page.mouse.up();
  await newVersion(before);
  const shots = (await snap()).shots as { end: number; title: string }[];
  assert.ok(Math.abs(shots[0]!.end - 2.5) < .1, `S01 now ends near 2.5 s (${shots[0]!.end})`);
  assert.deepEqual(shots.map(x => x.title), ['S01 Open', 'S02 Card', 'S03 End']);
  assert.deepEqual((await snap()).layers.layers.map((l: { in: number }) => l.in), [0, 2], 'layers stay where they were');
  // An older file's shy marks hide nothing: every layer keeps its row.
  const kept = JSON.parse(await readFile(join(dir, 'scenes/timeline.json'), 'utf8'));
  before = (await f.stage()).version;
  await writeFile(join(dir, 'scenes/timeline.json'), `${JSON.stringify({ ...kept, shy: ['S02-card'] })}\n`);
  await newVersion(before);
  assert.deepEqual((await snap()).layers.edits.shy, ['S02-card']);
  assert.equal(await page.locator('.tl-names li.layer').count(), 2);
  await page.locator('.tl-ruler-gap').click({ button: 'right' });
  assert.equal(await page.getByRole('menuitemcheckbox').count(), 0, 'no fold switch in the menu');
  await page.keyboard.press('Escape');
  await frame();
  // The timeline file keeps the old segment as it was, with the shy mark and the shot ends; the scene code is untouched.
  const file = JSON.parse(await readFile(join(dir, 'scenes/timeline.json'), 'utf8'));
  assert.deepEqual(file.segments, [old]);
  assert.deepEqual(file.shy, ['S02-card']);
});

test('AI-placed clips: a video and a sound clip in the timeline file are rows like layers; pick one, Delete removes it, ⌘Z brings it back; the player plays the video', { timeout: 150_000 }, async () => {
  const f = fixture!, { page } = f;
  const dir = join(process.env.MOGRAFY_HOME!, 'with-media');
  await createProject(dir, 'Media film', SCENE.replace("import type { FrameContext } from '@mografy/runtime';", "import type { FrameContext } from '@mografy/runtime';\nimport edits from './timeline.json';").replace(/\]\);\nexport const meta/, '], edits);\nexport const meta'));
  await ffmpegOutput(['-f', 'lavfi', '-i', 'testsrc2=s=320x180:r=30:d=2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-f', 'mp4', '-y', join(dir, 'assets/clip.mp4')]);
  await ffmpegOutput(['-f', 'lavfi', '-i', 'sine=frequency=440:duration=1.5', '-y', join(dir, 'assets/tone.wav')]);
  // As timeline_edit writes them: one video clip in S02, one sound clip in S01.
  await writeFile(join(dir, 'scenes/timeline.json'), `${JSON.stringify({
    video: [{ id: 'v-clip', file: 'assets/clip.mp4', from: 0, to: 2, start: 2.5, volume: 1, track: 'v1' }],
    audio: [{ id: 'a-tone', file: 'assets/tone.wav', from: 0, to: 1.5, start: .5, volume: .8, track: 'a1' }],
  })}\n`);
  const before = (await f.stage()).version;
  await page.reload();
  await page.getByRole('button', { name: /Media film/ }).first().click();
  await page.waitForFunction(v => { const s = document.querySelector<HTMLElement>('[data-testid=stage]'); return s?.dataset.version && s.dataset.version !== v; }, before, { timeout: 30_000 });
  const rows = page.locator('.tl-names li.media-row');
  await rows.first().waitFor();
  assert.deepEqual((await rows.allInnerTexts()).map(x => x.trim()), ['clip.mp4', 'tone.wav']);
  assert.deepEqual(await rows.evaluateAll(els => els.map(e => e.classList.contains('video') ? 'video' : 'audio')), ['video', 'audio']);
  // They come after the layers, and nothing of the old tracks shows: no headers, no switches, no handles.
  const order = await page.locator('.tl-names > li').evaluateAll(els => els.map(e => e.classList.contains('media-row') ? 'm' : e.classList.contains('layer') ? 'l' : '').filter(Boolean).join(''));
  assert.equal(order, 'llmm');
  assert.equal(await page.locator('.tl-names li.track-head, .solid.media-clip .handle, .tl-shy, .tl-mute').count(), 0);
  // The video plays in the preview, as in the export.
  const ruler = (await page.locator('.ruler').boundingBox())!;
  await page.mouse.click(ruler.x + ruler.width * (3 / 6), ruler.y + 5);
  await page.locator('video.stage-video').first().waitFor({ state: 'attached', timeout: 20_000 });
  const file = async () => JSON.parse(await readFile(join(dir, 'scenes/timeline.json'), 'utf8')) as { video?: { id: string }[]; audio?: { id: string }[] };
  const until = async (check: (x: Awaited<ReturnType<typeof file>>) => boolean, what: string) => { for (let i = 0; i < 80; i++) { if (check(await file())) return; await new Promise(r => setTimeout(r, 150)); } assert.fail(`${what}: ${JSON.stringify(await file())}`); };
  // Picking the video clip shows its name, time and volume on the right.
  await page.locator('.solid.media-clip[data-video-clip="v-clip"]').click();
  assert.equal(await page.locator('.inspector .insp-title').innerText(), 'clip.mp4');
  assert.match(await page.locator('.inspector .x-volume output').innerText(), /100%/);
  await page.keyboard.press('Delete');
  await until(x => !x.video?.length, 'Delete removes the video clip');
  assert.equal(await rows.count(), 1);
  await page.keyboard.press('ControlOrMeta+z');
  await until(x => x.video?.length === 1, 'undo brings it back');
  await page.locator('.tl-names li.media-row.video').waitFor();
  // The sound clip too, picked from its name.
  await page.locator('.tl-names li.media-row.audio .tl-name').click();
  assert.match(await page.locator('.inspector .x-volume output').innerText(), /80%/);
  await page.keyboard.press('Delete');
  await until(x => !x.audio?.length && x.video?.length === 1, 'Delete removes the sound clip only');
  await page.keyboard.press('ControlOrMeta+z');
  await until(x => x.audio?.length === 1, 'undo brings the sound back');
});

test('left rail: ⌘B and the icons open and close the panel, media is listed to look at only, a component becomes a layer', { timeout: 180_000 }, async () => {
  const f = fixture!, { page } = f;
  const dir = join(process.env.MOGRAFY_HOME!, 'with-rail');
  // The scene imports its timeline file, as a real film does, so the editor reads parts back after a reload.
  await createProject(dir, 'Rail film', SCENE.replace("import type { FrameContext } from '@mografy/runtime';", "import type { FrameContext } from '@mografy/runtime';\nimport edits from './timeline.json';").replace(/\]\);\nexport const meta/, '], edits);\nexport const meta'));
  await writeFile(join(dir, 'scenes/timeline.json'), '{}\n');
  await ffmpegOutput(['-f', 'lavfi', '-i', 'testsrc2=s=320x180:r=30:d=2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-f', 'mp4', '-y', join(dir, 'assets/clip.mp4')]);
  const before = (await f.stage()).version;
  await page.reload();
  // The rail opens on 專案 by default, with the original project list inside it.
  assert.equal(await page.locator('.left-rail [data-rail="projects"]').getAttribute('aria-pressed'), 'true');
  await page.locator('.rail-panel').getByRole('button', { name: /Rail film/ }).first().click();
  await page.waitForFunction(v => { const s = document.querySelector<HTMLElement>('[data-testid=stage]'); return s?.dataset.version && s.dataset.version !== v; }, before, { timeout: 30_000 });
  await page.locator('.track-area').waitFor();
  type File = { video?: { file: string; track: string }[]; parts?: { id: string; component: string }[]; segments?: { layers: string[] }[] };
  const file = async (d = dir) => JSON.parse(await readFile(join(d, 'scenes/timeline.json'), 'utf8')) as File;
  const until = async (ok: (t: File) => boolean, d = dir) => { for (let i = 0; i < 100 && !ok(await file(d)); i++) await page.waitForTimeout(100); return file(d); };
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('mografy.settings') ?? '{}') as { railOpen?: boolean; railTab?: string });
  // ⌘B closes and reopens on the same tab; the same icon twice closes; another icon switches.
  await page.locator('.tl-ruler, .ruler').first().click();
  await page.keyboard.press('ControlOrMeta+b');
  await page.locator('.rail-panel').waitFor({ state: 'detached' });
  assert.equal((await saved()).railOpen, false);
  await page.keyboard.press('ControlOrMeta+b');
  assert.equal(await page.locator('.rail-panel').getAttribute('data-tab'), 'projects');
  await page.locator('[data-rail="music"]').click();
  assert.equal(await page.locator('.rail-panel').getAttribute('data-tab'), 'music');
  await page.locator('[data-rail="music"]').click();
  await page.locator('.rail-panel').waitFor({ state: 'detached' });
  // 素材: the project's media, to look at and listen to; no import, no dragging, no placing.
  await page.locator('[data-rail="media"]').click();
  assert.deepEqual(await saved().then(s => [s.railTab, s.railOpen]), ['media', true]);
  const item = page.locator('.rail-asset.video', { hasText: 'clip.mp4' });
  await item.waitFor();
  assert.equal(await item.getAttribute('draggable'), null, 'not draggable');
  assert.equal(await page.locator('.rail-panel input[type=file], .rail-panel .rail-primary').count(), 0, 'no import');
  await item.locator('.rail-play').click();
  await item.locator('video.rail-video').waitFor();
  await item.dblclick();
  await page.waitForTimeout(500);
  assert.equal((await file()).video, undefined, 'a double-click places nothing');
  // 元件: Add places a part, drawn as one layer; the component's module is copied into the project.
  await page.locator('[data-rail="components"]').click();
  await page.locator('.rail-components li[data-component="like-burst"]').getByRole('button', { name: 'Add' }).click();
  const placed = await until(t => !!t.parts?.length);
  assert.deepEqual(placed.parts?.map(p => p.component), ['like-burst']);
  assert.equal(placed.segments, undefined, 'no segment is made for it');
  await readFile(join(dir, 'scenes/parts/like-burst.ts'), 'utf8');
  for (let i = 0; i < 100 && !(await f.api('snapshot')).data.scene?.meta.layers?.layers?.some((l: { id: string }) => l.id === placed.parts![0]!.id); i++) await page.waitForTimeout(100);
  assert.ok((await f.api('snapshot')).data.scene.meta.layers.layers.some((l: { id: string }) => l.id === placed.parts![0]!.id), 'the component is a layer of the film');
  // A plain layer row, deleted from its menu; one ⌘Z brings it back.
  const partRow = page.locator('.tl-names li.layer', { hasText: /like/i }).first();
  await partRow.waitFor();
  assert.equal(await page.locator('.tl-names li.segment, .solid.segment-clip').count(), 0);
  await partRow.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Delete component' }).click();
  assert.equal((await until(t => !t.parts?.length)).parts, undefined, 'deleted from the layer menu');
  await page.locator('.tl-ruler, .ruler').first().click();
  await page.keyboard.press('ControlOrMeta+z');
  assert.equal((await until(t => !!t.parts?.length)).parts?.length, 1, 'undo brings the component back');
  // 專案: the project list and 新專案; no 從影片開始.
  assert.equal(await page.locator('[data-rail="segments"]').count(), 0, 'no 分段 tab in the rail');
  await page.locator('[data-rail="projects"]').click();
  assert.equal(await page.locator('[data-rail="projects"]').getAttribute('aria-pressed'), 'true');
  assert.equal(await page.locator('.rail-projects input[type=file]').count(), 0);
  // The rail is always there: an old saved setting that turned it off is ignored.
  await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('mografy.settings') ?? '{}'); localStorage.setItem('mografy.settings', JSON.stringify({ ...s, rail: false, video: false })); });
  await page.reload();
  await page.locator('.left-rail').waitFor();
  assert.equal(await page.locator('.workspace > .projects').count(), 0);
});

test('transitions: the panel jumps there and plays, a length change undoes and redoes', { timeout: 150_000 }, async () => {
  const f = fixture!, { page } = f;
  const dir = join(process.env.MOGRAFY_HOME!, 'transitions');
  await createProject(dir, 'Transition film', SCENE);
  const projectFile = join(dir, 'mografy.json');
  const project = JSON.parse(await readFile(projectFile, 'utf8'));
  project.review = { ...project.review, transitions: [{ name: 'fade', start: 1.8, end: 2.2 }] };
  await writeFile(projectFile, JSON.stringify(project, null, 2) + '\n');
  await page.reload();
  await page.getByRole('button', { name: /Transition film/ }).first().click();
  const tr = page.locator('.shot-tr').first();
  await tr.waitFor({ timeout: 30_000 });
  const ends = async () => (JSON.parse(await readFile(projectFile, 'utf8')).review.transitions as { end: number }[]).map(x => x.end);
  const until = async (check: (x: number[]) => boolean, what: string) => { for (let i = 0; i < 80; i++) { if (check(await ends())) return; await new Promise(r => setTimeout(r, 250)); } assert.fail(`${what}: ${await ends()}`); };
  // Stretch its end, then ⌘Z and ⇧⌘Z.
  const box = (await tr.locator('.handle.out').boundingBox())!, perSecond = (await page.locator('.track-area').boundingBox())!.width / 6;
  await page.mouse.move(box.x + 2, box.y + 4); await page.mouse.down();
  await page.mouse.move(box.x + 2 + perSecond * .3, box.y + 4, { steps: 4 }); await page.mouse.move(box.x + 2 + perSecond * .6, box.y + 4, { steps: 4 }); await page.mouse.up();
  await until(x => x[0]! > 2.5, 'the end moves');
  const stretched = (await ends())[0]!;
  await page.keyboard.press('ControlOrMeta+z');
  await until(x => Math.abs(x[0]! - 2.2) < 1e-6, 'undo restores the length');
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await until(x => Math.abs(x[0]! - stretched) < 1e-6, 'redo stretches it again');
  // The timeline's zoom slider is always in its header.
  await page.locator('.tl-tools .tl-zoom').getByRole('button', { name: 'Zoom the timeline in' }).click();
  await page.waitForFunction(() => parseFloat((document.querySelector('.track-area') as HTMLElement).style.width) > 100);
  await page.locator('.tl-tools .tl-zoom').getByRole('button', { name: 'Zoom the timeline out' }).click();
  await page.waitForFunction(() => (document.querySelector('.track-area') as HTMLElement).style.width === '100%');
  // No menu on a transition.
  await page.locator('.shot-tr').first().click({ button: 'right' });
  assert.equal(await page.locator('.layer-menu').count(), 0);
  // The panel's button jumps to the transition and plays from there.
  await page.locator('.shot-tr').first().click();
  await page.getByRole('button', { name: 'Play from here' }).click();
  const head = page.locator('.playhead b');
  const t0 = Number(await head.innerText());
  assert.ok(t0 >= 1.7 && t0 < 2.6, `jumped to the transition (${t0})`);
  await page.waitForFunction(x => Number(document.querySelector('.playhead b')?.textContent) > x + .3, t0, { timeout: 10_000 });
});

test('shot row: a click picks one shot, nothing else; an older file\'s merged shots draw as plain shots', { timeout: 150_000 }, async () => {
  const f = fixture!, { page } = f;
  const dir = join(process.env.MOGRAFY_HOME!, 'shots-merge');
  // A film without its own layers: each shot is a shot layer.
  await createProject(dir, 'Shots film', SCENE.replace(/const tl = timeline\(\[[\s\S]*?\]\);\n/, '').replace('  layers: tl.meta,\n', '').replace(/  for \(const \{ layer, look \}[\s\S]*?\n  \}\n/, ''));
  // An earlier version merged two shots into a segment: the shot row ignores it.
  await writeFile(join(dir, 'scenes/timeline.json'), `${JSON.stringify({ segments: [{ id: 'seg1', name: 'Segment 1', layers: ['shot-1', 'shot-2'], in: 0, out: 4.5 }] })}\n`);
  await page.reload();
  await page.getByRole('button', { name: /Shots film/ }).first().click();
  const markers = page.locator('.shot-marker');
  await page.waitForFunction(() => document.querySelectorAll('.shot-marker').length === 3, null, { timeout: 30_000 });
  assert.equal(await page.locator('.tl-names li.layer').count(), 0, 'shot layers have no rows of their own');
  assert.equal(await page.locator('.shot-seg, .shot-seg-line, .shot-marker.in-block, .tl-names li.segment').count(), 0, 'no merged block');
  assert.deepEqual(await markers.allInnerTexts(), ['S01 Open', 'S02 Card', 'S03 End']);
  const fileOf = async () => JSON.parse(await readFile(join(dir, 'scenes/timeline.json'), 'utf8'));
  const until = async (check: (x: any) => boolean, what: string) => { for (let i = 0; i < 80; i++) { if (check(await fileOf())) return; await new Promise(r => setTimeout(r, 250)); } assert.fail(`${what}: ${JSON.stringify(await fileOf())}`); };
  // No rename on double-click, no menu on right-click, no rows to fold open.
  await markers.nth(0).dblclick();
  assert.equal(await page.locator('input.shot-rename').count(), 0);
  await markers.nth(1).click({ button: 'right' });
  assert.equal(await page.locator('.layer-menu').count(), 0);
  assert.equal(await page.locator('.tl-marker-gap .tl-caret, .shot-rows').count(), 0);
  assert.equal(await page.locator('.shot-marker.on').count(), 1, 'one shot stays picked');
  // ⌘K finds the names column's commands.
  await page.keyboard.press('ControlOrMeta+k');
  await page.locator('.spot-input input').fill('shortcuts');
  await page.keyboard.press('Enter');
  await page.locator('.keys-dialog').first().waitFor();
  await page.keyboard.press('Escape');
  // One shot is picked at a time: ⇧ and ⌘ pick no range, and ⌘G merges nothing.
  await markers.nth(0).click(); await markers.nth(1).click({ modifiers: ['Shift'] });
  assert.equal(await page.locator('.shot-marker.on').count(), 1);
  await markers.nth(2).click({ modifiers: ['ControlOrMeta'] });
  assert.equal(await page.locator('.shot-marker.on').count(), 1);
  await page.keyboard.press('ControlOrMeta+g');
  await page.waitForTimeout(500);
  assert.equal(await page.locator('.shot-seg').count(), 0);
  assert.deepEqual((await fileOf()).segments.map((x: { layers: string[] }) => x.layers), [['shot-1', 'shot-2']], 'the old segment is kept as it was');
});

test('subtitle row: T adds at the playhead, Enter splits, the panel edits the film-wide style, Delete removes', { timeout: 150_000 }, async () => {
  const f = fixture!, { page } = f;
  const dir = join(process.env.MOGRAFY_HOME!, 'subtitled');
  await createProject(dir, 'Subtitled film', SCENE.replace("import type { FrameContext } from '@mografy/runtime';", "import type { FrameContext } from '@mografy/runtime';\nimport edits from './timeline.json';").replace(/\]\);\nexport const meta/, '], edits);\nexport const meta'));
  await writeFile(join(dir, 'scenes/timeline.json'), '{}\n');
  const before = (await f.stage()).version;
  await page.reload();
  await page.getByRole('button', { name: /Subtitled film/ }).first().click();
  await page.waitForFunction(v => { const s = document.querySelector<HTMLElement>('[data-testid=stage]'); return s?.dataset.version && s.dataset.version !== v; }, before, { timeout: 30_000 });
  const lane = page.locator('.caption-lane');
  await lane.waitFor();
  // An empty subtitle row says how subtitles get there.
  assert.equal(await page.locator('.caption-lane .cap-empty').innerText(), 'Ask Claude to add subtitles, or press T to type one');
  const edits = async () => (await f.api('snapshot')).data.scene.meta.layers.edits;
  await f.api('seek', 'POST', { t: 1 });
  await page.waitForFunction(() => Number(document.querySelector<HTMLElement>('[data-testid=stage]')!.dataset.time) === 1);
  await page.locator('.track-area').focus();
  await page.keyboard.press('t');
  await page.locator('.cap-input').waitFor();
  await page.keyboard.type('Hello world');
  for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.querySelectorAll('.caption-lane .solid.cap').length === 2);
  await waitFor(async () => (await edits()).captions?.length === 2, 'the two subtitles are saved');
  const saved = (await edits()).captions;
  assert.deepEqual(saved.map((c: { text: string }) => c.text), ['Hello', 'world']);
  assert.equal(saved[0].in, 1); assert.equal(saved[1].out, 3); assert.equal(saved[0].out, saved[1].in);
  // Picking one shows it in the right panel; the film's panel holds the one style for all of them.
  await lane.locator('.solid.cap').first().click();
  assert.match(await page.locator('.inspector .insp-kind').innerText().then(x => x.split('\n')[0]), /^Subtitle · S01 Open/);
  assert.equal(await page.locator('.inspector .insp-title').innerText(), 'Hello');
  await page.keyboard.press('Delete');
  await waitFor(async () => (await edits()).captions?.length === 1, 'Delete removes the picked subtitle');
  // A shot picked on the band shows its times, its transitions and its subtitles, with a way to add one at its start.
  await page.locator('.shot-marker').nth(1).click();
  assert.equal((await page.locator('.inspector .insp-kind').innerText()).split('\n')[0], 'Shot · no. 2');
  assert.match(await page.locator('.inspector .insp-title').innerText(), /^S02\b/);
  assert.deepEqual(await page.locator('.inspector .x-caps input').evaluateAll(els => els.map(e => (e as HTMLInputElement).value)), ['world']);
  await page.locator('.inspector').getByRole('button', { name: '＋ Add subtitle' }).click();
  await page.locator('.cap-input').waitFor();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.getByRole('radio', { name: 'Subtitles at the top' }).click();
  await waitFor(async () => (await edits()).captionStyle?.position === 'top', 'the style is saved');
  assert.equal(await f.banner(), 0);
  // Subtitles written from outside (as the MCP does) show at once.
  await new Promise(r => setTimeout(r, 1500));
  const current = JSON.parse(await readFile(join(dir, 'scenes/timeline.json'), 'utf8'));
  await writeFile(join(dir, 'scenes/timeline.json'), JSON.stringify({ ...current, captions: [...current.captions, { id: 'c9', text: 'From Claude', in: 4.6, out: 5.5 }] }, null, 2) + '\n');
  await page.locator('.caption-lane .solid.cap', { hasText: 'From Claude' }).waitFor({ timeout: 20_000 });
});

test('right panel: the small screen sets the subtitle position, the length stepper moves the shot\'s cut, the panel folds and stays folded', { timeout: 150_000 }, async () => {
  const f = fixture!, { page } = f;
  const dir = join(process.env.MOGRAFY_HOME!, 'panel');
  await createProject(dir, 'Panel film', SCENE.replace("import type { FrameContext } from '@mografy/runtime';", "import type { FrameContext } from '@mografy/runtime';\nimport edits from './timeline.json';").replace(/\]\);\nexport const meta/, '], edits);\nexport const meta'));
  await writeFile(join(dir, 'scenes/timeline.json'), '{}\n');
  const before = (await f.stage()).version;
  await page.reload();
  await page.getByRole('button', { name: /Panel film/ }).first().click();
  await page.waitForFunction(v => { const s = document.querySelector<HTMLElement>('[data-testid=stage]'); return s?.dataset.version && s.dataset.version !== v; }, before, { timeout: 30_000 });
  await page.locator('.caption-lane').waitFor();
  const file = async () => JSON.parse(await readFile(join(dir, 'scenes/timeline.json'), 'utf8'));
  const until = async (check: (x: any) => boolean, what: string) => { for (let i = 0; i < 80; i++) { if (check(await file())) return; await new Promise(r => setTimeout(r, 250)); } assert.fail(`${what}: ${JSON.stringify(await file())}`); };
  // Nothing picked: the film's panel. Its small screen's top and bottom set the film-wide subtitle position.
  // As in the design: the size, length and frame rate small above, 整部影片 as the title.
  await page.locator('.inspector .insp-title').filter({ hasText: 'Whole film' }).waitFor();
  assert.equal((await page.locator('.inspector .insp-kind').innerText()).split('\n')[0], '640 × 360 · 0:06 · 30 fps');
  await page.getByRole('radio', { name: 'Subtitles at the top' }).click();
  await until(x => x.captionStyle?.position === 'top', 'the top of the small screen puts the subtitles at the top');
  assert.equal(await page.getByRole('radio', { name: 'Subtitles at the top' }).getAttribute('aria-checked'), 'true');
  await page.getByRole('radio', { name: 'Subtitles at the bottom' }).click();
  await until(x => (x.captionStyle?.position ?? 'bottom') === 'bottom', 'the bottom puts them back');
  // A shot: ＋ lengthens it by 0.1 s by moving its end (the next shot starts there), a typed length does the same.
  await page.locator('.shot-marker').nth(1).click();
  await page.locator('.inspector .insp-title').filter({ hasText: /^S02/ }).waitFor();
  await page.getByRole('button', { name: 'Length ＋0.1' }).click();
  await until(x => JSON.stringify(x.shots) === JSON.stringify([2, 4.6, 6]), 'the stepper moves the shot\'s end');
  await page.getByRole('textbox', { name: 'Length', exact: true }).fill('2');
  await page.keyboard.press('Enter');
  await until(x => JSON.stringify(x.shots) === JSON.stringify([2, 4, 6]), 'a typed length moves the end');
  // The last shot ends with the film: its length moves its start, and the film keeps its length.
  await page.locator('.shot-marker').nth(2).click();
  await page.getByRole('button', { name: 'Length −0.1' }).click();
  await until(x => JSON.stringify(x.shots) === JSON.stringify([2, 4.1, 6]), 'the last shot shortens from its start');
  // ⌘Z takes it back, like any timeline edit.
  await page.locator('.track-area').focus();
  await page.keyboard.press('ControlOrMeta+z');
  await until(x => JSON.stringify(x.shots) === JSON.stringify([2, 4, 6]), 'undo');
  // A layer: its time, its entrance and exit as choices, no colour swatches; a choice saves and ⌘Z takes it back.
  await page.locator('.tl-row.layer .solid[data-layer="S01-title"]').click();
  await page.locator('.inspector .insp-title').filter({ hasText: 'S01 Title' }).waitFor();
  assert.equal(await page.locator('.inspector .x-swatch, .inspector input[type=color]').count(), 0, 'no recolouring');
  await page.getByRole('radiogroup', { name: 'Enter' }).getByRole('radio', { name: 'Pop' }).click();
  await until(x => x.layers?.['S01-title']?.enter === 'pop', 'the entrance is saved');
  await page.locator('.track-area').focus();
  await page.keyboard.press('ControlOrMeta+z');
  await until(x => !x.layers?.['S01-title']?.enter, 'undo');
  await page.locator('.shot-marker').nth(2).click();
  // Fold the panel: a strip names the selection; it stays folded after a reload; one click opens it; ⌘⌥B folds it.
  const workspace = page.locator('main.workspace');
  const wide = (await page.locator('[data-testid=stage]').boundingBox())!.width;
  await page.getByRole('button', { name: 'Collapse panel' }).click();
  await page.locator('.inspector.collapsed').waitFor();
  assert.match(await page.locator('.x-strip').innerText(), /S03/);
  await waitFor(async () => (await page.locator('[data-testid=stage]').boundingBox())!.width > wide, 'the preview widens');
  assert.equal(await workspace.evaluate(el => getComputedStyle(el).getPropertyValue('--right-w').trim()), '44px');
  await page.reload();
  await page.locator('.inspector.collapsed').waitFor({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Open panel' }).click();
  await page.locator('.inspector:not(.collapsed) .insp-head').waitFor();
  await page.reload();
  await page.locator('.inspector .insp-head').waitFor({ timeout: 30_000 });
  assert.equal(await page.locator('.inspector.collapsed').count(), 0, 'it stays open after a reload');
  await page.locator('.track-area').focus();
  await page.keyboard.press('ControlOrMeta+Alt+KeyB');
  await page.locator('.inspector.collapsed').waitFor();
  await page.keyboard.press('ControlOrMeta+Alt+KeyB');
  await page.locator('.inspector:not(.collapsed) .insp-head').waitFor();
  assert.equal(await f.banner(), 0);
});

test('export dialog opens and changes format', { timeout: 90_000 }, async () => {
  const f = fixture!, { page } = f;
  await openLayered(f);
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const modal = page.getByRole('dialog', { name: 'Export animation' });
  await modal.waitFor();
  const selected = () => modal.locator('.export-formats button.selected').innerText();
  assert.match(await selected(), /^MP4/, 'MP4 is the default format');
  for (const format of ['WebM', 'Lottie', 'SVGA', 'MP4']) {
    await modal.getByRole('button', { name: new RegExp('^' + format) }).click();
    assert.match(await selected(), new RegExp('^' + format));
  }
  await modal.getByRole('button', { name: /^Lottie/ }).click();
  const resolution = modal.getByRole('combobox', { name: 'Resolution', exact: true });
  assert.match(await resolution.innerText(), /× /, 'a Lottie size is offered');
  await page.keyboard.press('Escape');
  await modal.waitFor({ state: 'hidden' });
  assert.equal(await f.banner(), 0);
});
