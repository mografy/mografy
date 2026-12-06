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

/** Drag a video from the left rail's media list: the empty video row shows only while media is over the timeline. */
async function dragMedia(page: BrowserFixture['page'], name: string, lane: string, at = { x: 12, y: 10 }) {
  const src = (await page.locator('.rail-asset.video', { hasText: name }).boundingBox())!;
  await page.mouse.move(src.x + src.width / 2, src.y + src.height / 2); await page.mouse.down();
  const area = (await page.locator('.track-area').boundingBox())!;
  await page.mouse.move(area.x + area.width / 2, area.y + area.height / 2, { steps: 6 });
  const target = page.locator(lane).first(); await target.waitFor();
  const box = (await target.boundingBox())!;
  await page.mouse.move(box.x + at.x, box.y + at.y, { steps: 6 }); await page.mouse.up();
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
  assert.doesNotMatch(await page.locator('.timeline').innerText(), /2 layers/, 'no count labels');
});

test('segments: ⌘G groups picked layers, double-click opens in place, ⇧⌘G dissolves; off, the timeline is as before', { timeout: 120_000 }, async () => {
  const f = fixture!, { page } = f;
  const dir = join(process.env.MOGRAFY_HOME!, 'segmented');
  // The same film, importing the editor's timeline file so edits can be saved.
  await createProject(dir, 'Segmented film', SCENE.replace("import type { FrameContext } from '@mografy/runtime';", "import type { FrameContext } from '@mografy/runtime';\nimport edits from './timeline.json';").replace(/\]\);\nexport const meta/, '], edits);\nexport const meta'));
  await writeFile(join(dir, 'scenes/timeline.json'), '{}\n');
  const before = (await f.stage()).version;
  await setting(page, { segmentGroups: true });
  await page.reload();
  await page.getByRole('button', { name: /Segmented film/ }).first().click();
  await page.waitForFunction(v => { const s = document.querySelector<HTMLElement>('[data-testid=stage]'); return s?.dataset.version && s.dataset.version !== v; }, before, { timeout: 30_000 });
  const names = page.locator('.tl-names li.layer .tl-name');
  await names.first().waitFor();
  const edits = async () => (await f.api('snapshot')).data.scene.meta.layers.edits;
  await names.nth(0).click();
  await names.nth(1).click({ modifiers: ['Shift'] });
  await page.keyboard.press('ControlOrMeta+g');
  await page.waitForFunction(() => document.querySelectorAll('.tl-names li.segment').length === 1);
  for (let i = 0; i < 50 && !(await edits()).segments; i++) await page.waitForTimeout(100);
  assert.deepEqual((await edits()).segments, [{ id: 'seg1', name: 'Segment 1', layers: ['S01-title', 'S02-card'], in: 0, out: 4.5 }]);
  assert.equal(await page.locator('.tl-names li.layer').count(), 0, 'grouped layers fold into the segment');
  // A click on the segment's row lists its layers under it; another click folds them again.
  await page.locator('.tl-names li.segment .tl-name').click();
  await page.waitForFunction(() => document.querySelectorAll('.tl-names li.layer.in-comp').length === 2);
  assert.deepEqual((await page.locator('.tl-names li.segment .tl-name span').allInnerTexts()), ['Segment 1'], 'the row is named after the segment');
  await page.locator('.tl-names li.segment .tl-caret').click();
  await page.waitForFunction(() => document.querySelectorAll('.tl-names li.layer.in-comp').length === 0);
  // A segment is not merged again: ⌘G on it says so and changes nothing.
  await page.locator('.tl-names li.segment .tl-name').click({ modifiers: ['Shift'] });
  await page.keyboard.press('ControlOrMeta+g');
  await page.getByText(/cannot be merged again/).first().waitFor({ timeout: 5000 });
  assert.equal((await edits()).segments.length, 1);
  // Double-click opens it in place, as a click does: no tab, no other view.
  await page.locator('.solid.segment-clip').dblclick();
  await page.waitForFunction(() => document.querySelectorAll('.tl-names li.layer.in-comp').length === 2);
  assert.equal(await page.locator('.tl-tab, .tl-crumbs').count(), 0, 'no tabs row');
  await page.locator('.tl-names li.segment .tl-caret').click();
  await page.waitForFunction(() => document.querySelectorAll('.tl-names li.layer.in-comp').length === 0);
  // One click on its block in the lane opens it too, and a second click closes it.
  await page.locator('.solid.segment-clip').click();
  await page.waitForFunction(() => document.querySelectorAll('.tl-names li.layer.in-comp').length === 2);
  await page.waitForTimeout(400);
  await page.locator('.solid.segment-clip').click();
  await page.waitForFunction(() => document.querySelectorAll('.tl-names li.layer.in-comp').length === 0);
  await page.locator('.tl-names li.segment .tl-name').click();
  await page.keyboard.press('ControlOrMeta+Shift+g');
  await page.waitForFunction(() => document.querySelectorAll('.tl-names li.layer').length === 2);
  for (let i = 0; i < 50 && (await edits()).segments; i++) await page.waitForTimeout(100);
  assert.deepEqual(await edits(), {}, 'dissolving leaves the timeline file as it was');
  // With the setting off there is no segment button, and ⌘G does nothing.
  await setting(page, { segmentGroups: false });
  await page.reload();
  await names.first().waitFor();
  assert.equal(await page.getByRole('button', { name: 'New segment…' }).count(), 0);
  assert.equal(await page.locator('[data-rail="segments"]').count(), 0, 'no 分段 tab in the rail');
  await names.nth(0).click(); await names.nth(1).click({ modifiers: ['Shift'] });
  await page.keyboard.press('ControlOrMeta+g');
  await page.waitForTimeout(600);
  assert.equal(await page.locator('.tl-names li.segment').count(), 0);
  assert.deepEqual(await edits(), {});
});

test('segments v2: shot markers move shot times, a segment opens in place and draws the same, folded rows still draw', { timeout: 150_000 }, async () => {
  const f = fixture!, { page } = f;
  const dir = join(process.env.MOGRAFY_HOME!, 'precomp');
  await createProject(dir, 'Precomp film', SCENE.replace("import type { FrameContext } from '@mografy/runtime';", "import type { FrameContext } from '@mografy/runtime';\nimport edits from './timeline.json';").replace(/\]\);\nexport const meta/, '], edits);\nexport const meta'));
  await writeFile(join(dir, 'scenes/timeline.json'), '{}\n');
  let before = (await f.stage()).version;
  await setting(page, { segmentGroups: true });
  await page.reload();
  await page.getByRole('button', { name: /Precomp film/ }).first().click();
  await page.waitForFunction(v => { const s = document.querySelector<HTMLElement>('[data-testid=stage]'); return s?.dataset.version && s.dataset.version !== v; }, before, { timeout: 30_000 });
  const names = page.locator('.tl-names li.layer .tl-name');
  await names.first().waitFor();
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
  const plain = await frame();
  // Precompose both layers: the segment is one row, opens in place, and the film draws the same.
  await names.nth(0).click(); await names.nth(1).click({ modifiers: ['Shift'] });
  before = (await f.stage()).version;
  await page.keyboard.press('ControlOrMeta+g');
  await page.waitForFunction(() => document.querySelectorAll('.tl-names li.segment').length === 1);
  assert.equal(await page.locator('.tl-names li.layer').count(), 0, 'the layers show only inside the segment');
  await newVersion(before);
  assert.equal(await frame(), plain, 'a segment changes no pixel');
  await page.locator('.solid.segment-clip').dblclick();
  await page.waitForFunction(() => document.querySelectorAll('.tl-names li.layer.in-comp').length === 2);
  assert.equal(await page.locator('.tl-tab').count(), 0, 'it opens in place, with no tab');
  assert.equal(await frame(), plain, 'opened, the film draws the same');
  await page.locator('.tl-names li.segment .tl-caret').click();
  await page.waitForFunction(() => document.querySelectorAll('.tl-names li.layer.in-comp').length === 0);
  // Fold the segment out of the list: it still draws.
  await page.locator('.tl-names li.segment').hover();
  before = (await f.stage()).version;
  await page.locator('.tl-names li.segment .tl-shy').click();
  await newVersion(before);
  assert.deepEqual((await snap()).layers.edits.shy, ['seg1']);
  await page.locator('.tl-ruler-gap').click({ button: 'right' });
  await page.getByRole('menuitemcheckbox', { name: 'Hide folded layers', exact: true }).click();
  await page.locator('.tl-shy-note').waitFor();
  assert.equal(await page.locator('.tl-names li.segment').count(), 0);
  assert.match(await page.locator('.tl-shy-note').innerText(), /1 layer folded away \(Segment 1\)/);
  assert.equal(await frame(), plain, 'folded rows still draw');
  // The timeline file holds the segment, its shy mark and the shot ends; the scene code is untouched.
  const file = JSON.parse(await readFile(join(dir, 'scenes/timeline.json'), 'utf8'));
  assert.equal(file.segments.length, 1);
});

test('video track: a media item goes on the track, S cuts at the playhead, Delete closes the gap; off, nothing of it shows', { timeout: 150_000 }, async () => {
  const f = fixture!, { page } = f;
  const dir = join(process.env.MOGRAFY_HOME!, 'with-video');
  await createProject(dir, 'Video film', SCENE.replace("import type { FrameContext } from '@mografy/runtime';", "import type { FrameContext } from '@mografy/runtime';\nimport edits from './timeline.json';").replace(/\]\);\nexport const meta/, '], edits);\nexport const meta'));
  await writeFile(join(dir, 'scenes/timeline.json'), '{}\n');
  await ffmpegOutput(['-f', 'lavfi', '-i', 'testsrc2=s=320x180:r=30:d=4', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=4', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', '-f', 'mp4', '-y', join(dir, 'assets/clip.mp4')]);
  const before = (await f.stage()).version;
  await page.reload();
  await page.getByRole('button', { name: /Video film/ }).first().click();
  await page.waitForFunction(v => { const s = document.querySelector<HTMLElement>('[data-testid=stage]'); return s?.dataset.version && s.dataset.version !== v; }, before, { timeout: 30_000 });
  await page.locator('.track-area').waitFor();
  assert.equal(await page.locator('.tl-row.video-lane').count(), 0, 'no empty video row until media is dragged in');
  const video = async () => (await f.api('snapshot')).data.scene.meta.layers.edits.video as { id: string; from: number; to: number; start: number }[] | undefined;
  const settle = async (count: number) => { for (let i = 0; i < 80 && ((await video())?.length ?? 0) !== count; i++) await page.waitForTimeout(100); };
  // Media lives in the left rail now: drag it onto the start of the track.
  await page.locator('[data-rail="media"]').click();
  await dragMedia(page, 'clip.mp4', '.tl-row.video-lane');
  await page.locator('[data-rail="projects"]').click();
  await settle(1);
  assert.deepEqual((await video())?.map(c => [c.from, c.to, c.start < .5]), [[0, 4, true]], JSON.stringify(await video()));
  // Playhead to 1 s (of 6), then S on the selected clip.
  const ruler = (await page.locator('.ruler').boundingBox())!;
  await page.mouse.click(ruler.x + ruler.width / 6, ruler.y + 5);
  await page.locator('.video-clip').first().click({ position: { x: 4, y: 4 } });
  await page.keyboard.press('s');
  await settle(2);
  const [first, second] = (await video())!;
  assert.ok(Math.abs(first!.to - second!.from) < 1e-6 && Math.abs(second!.start - second!.from - first!.start) < 1e-6 && first!.from === 0 && second!.to === 4, JSON.stringify(await video()));
  // The second half is selected: Delete removes it.
  await page.keyboard.press('Delete');
  await settle(1);
  assert.deepEqual((await video())?.map(c => c.id), [first!.id]);
  // Off: no media button, no track, no player video, and S does nothing.
  await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('mografy.settings') ?? '{}'); localStorage.setItem('mografy.settings', JSON.stringify({ ...s, video: false })); });
  await page.reload();
  await page.locator('.tl-names li.layer .tl-name').first().waitFor();
  assert.equal(await page.locator('.timeline').getByRole('button', { name: 'Media', exact: true }).count(), 0);
  assert.equal(await page.locator('.tl-row.video-lane, .tl-names li.video-track').count(), 0);
  await page.keyboard.press('s');
  await page.waitForTimeout(600);
  assert.equal((await video())?.length, 1);
  assert.equal(await page.locator('video.stage-video').count(), 0);
});

test('tracks: add, reorder, hide, mute, lock, delete with a confirmation when the track holds clips; off, no track headers', { timeout: 150_000 }, async () => {
  const f = fixture!, { page } = f;
  const dir = join(process.env.MOGRAFY_HOME!, 'with-tracks');
  await createProject(dir, 'Track film', SCENE.replace("import type { FrameContext } from '@mografy/runtime';", "import type { FrameContext } from '@mografy/runtime';\nimport edits from './timeline.json';").replace(/\]\);\nexport const meta/, '], edits);\nexport const meta'));
  await writeFile(join(dir, 'scenes/timeline.json'), '{}\n');
  await ffmpegOutput(['-f', 'lavfi', '-i', 'testsrc2=s=320x180:r=30:d=2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-f', 'mp4', '-y', join(dir, 'assets/clip.mp4')]);
  const before = (await f.stage()).version;
  await page.reload();
  await page.getByRole('button', { name: /Track film/ }).first().click();
  await page.waitForFunction(v => { const s = document.querySelector<HTMLElement>('[data-testid=stage]'); return s?.dataset.version && s.dataset.version !== v; }, before, { timeout: 30_000 });
  await page.locator('.tl-names li.track-head').first().waitFor();
  type Tracks = { tracks?: { id: string; order: number; hidden?: boolean; muted?: boolean; locked?: boolean }[]; video?: { id: string; track: string }[] };
  const file = async () => JSON.parse(await readFile(join(dir, 'scenes/timeline.json'), 'utf8')) as Tracks;
  const until = async (ok: (t: Tracks) => boolean) => { for (let i = 0; i < 80 && !ok(await file()); i++) await page.waitForTimeout(100); return file(); };
  const heads = () => page.locator('.tl-names li.track-head').evaluateAll(els => els.map(e => (e as HTMLElement).dataset.track));
  // The animation has no header row, and an empty video track shows only while media is dragged in.
  assert.deepEqual(await heads(), ['a1']);
  await page.locator('.tl-ruler-gap').click({ button: 'right' }); // the timeline's tools are in the names column's menu
  await page.getByRole('menuitem', { name: 'Video track' }).click();
  await until(t => !!t.tracks?.some(x => x.id === 'v2'));
  assert.deepEqual(await heads(), ['v2', 'v1', 'a1'], 'two video tracks both show');
  // Hide v1, mute the audio, lock v2: each is stored on its track.
  await page.locator('li.track-head[data-track="v1"] .tl-eye').click();
  await page.locator('li.track-head[data-track="a1"] .tl-mute').click();
  await page.locator('li.track-head[data-track="v2"] .tl-lock').click();
  const flags = await until(t => !!t.tracks?.find(x => x.id === 'v2')?.locked);
  const flag = (id: string) => { const x = flags.tracks!.find(y => y.id === id)!; return [!!x.hidden, !!x.muted, !!x.locked]; };
  assert.deepEqual([flag('v2'), flag('v1'), flag('a1')], [[false, false, true], [true, false, false], [false, true, false]]);
  // A locked track takes no clips.
  await page.locator('[data-rail="media"]').click();
  await dragMedia(page, 'clip.mp4', '.tl-row[data-lane="v2"]', { x: 30, y: 10 });
  await page.waitForTimeout(800);
  assert.equal((await file()).video?.length ?? 0, 0);
  await page.locator('li.track-head[data-track="v2"] .tl-lock').click();
  await until(t => !t.tracks?.find(x => x.id === 'v2')?.locked);
  await dragMedia(page, 'clip.mp4', '.tl-row[data-lane="v2"]', { x: 30, y: 10 });
  await until(t => (t.video?.length ?? 0) === 1);
  assert.deepEqual((await file()).video!.map(c => c.track), ['v2']);
  await page.locator('[data-rail="projects"]').click();
  // Deleting a track with a clip asks first; Cancel keeps it, Delete removes both.
  await page.locator('li.track-head[data-track="v2"]').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Delete track…' }).click();
  await page.getByRole('dialog', { name: /Delete “Video 2”/ }).waitFor();
  await page.getByRole('button', { name: 'Cancel' }).click();
  assert.ok((await file()).tracks!.some(x => x.id === 'v2'));
  await page.locator('li.track-head[data-track="v2"]').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Delete track…' }).click();
  await page.getByRole('dialog', { name: /Delete “Video 2”/ }).getByRole('button', { name: 'Delete' }).click();
  const after = await until(t => !t.tracks?.some(x => x.id === 'v2'));
  assert.equal(after.video?.length ?? 0, 0);
  // An empty track goes at once; v1 cannot be deleted.
  await page.locator('.tl-ruler-gap').click({ button: 'right' }); // the timeline's tools are in the names column's menu
  await page.getByRole('menuitem', { name: 'Audio track' }).click();
  await until(t => !!t.tracks?.some(x => x.id === 'a2'));
  await page.locator('li.track-head[data-track="a2"]').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Delete track…' }).click();
  await until(t => !t.tracks?.some(x => x.id === 'a2'));
  assert.equal(await page.getByRole('dialog').count(), 0);
  // Off: the timeline lists layers without track headers.
  await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('mografy.settings') ?? '{}'); localStorage.setItem('mografy.settings', JSON.stringify({ ...s, video: false })); });
  await page.reload();
  await page.locator('.tl-names li.layer .tl-name').first().waitFor();
  assert.equal(await page.locator('.tl-names li.track-head, .tl-add-track').count(), 0);
});

test('left rail: ⌘B and the icons open and close the panel, media drags onto a track, a component becomes a segment, a video starts a project; off, the old sidebar', { timeout: 180_000 }, async () => {
  const f = fixture!, { page } = f;
  const dir = join(process.env.MOGRAFY_HOME!, 'with-rail');
  // The scene imports its timeline file, as a real film does, so the editor reads parts and segments back after a reload.
  await createProject(dir, 'Rail film', SCENE.replace("import type { FrameContext } from '@mografy/runtime';", "import type { FrameContext } from '@mografy/runtime';\nimport edits from './timeline.json';").replace(/\]\);\nexport const meta/, '], edits);\nexport const meta'));
  await writeFile(join(dir, 'scenes/timeline.json'), '{}\n');
  await ffmpegOutput(['-f', 'lavfi', '-i', 'testsrc2=s=320x180:r=30:d=2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-f', 'mp4', '-y', join(dir, 'assets/clip.mp4')]);
  const before = (await f.stage()).version;
  await setting(page, { segmentGroups: true });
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
  // 素材: drag the video onto the video track.
  await page.locator('[data-rail="media"]').click();
  assert.deepEqual(await saved().then(s => [s.railTab, s.railOpen]), ['media', true]);
  await dragMedia(page, 'clip.mp4', '.tl-row.video-lane', { x: 40, y: 10 });
  assert.deepEqual((await until(t => !!t.video?.length)).video?.map(c => c.file), ['assets/clip.mp4']);
  await page.locator('.rail-asset.video .rail-used').waitFor();
  // 元件: Add places a part and a segment that holds its layer; the component's module is copied into the project.
  await page.locator('[data-rail="components"]').click();
  await page.locator('.rail-components li[data-component="like-burst"]').getByRole('button', { name: 'Add' }).click();
  const placed = await until(t => !!t.parts?.length);
  assert.deepEqual(placed.parts?.map(p => p.component), ['like-burst']);
  assert.ok(placed.segments?.some(x => x.layers.includes(placed.parts![0]!.id)), JSON.stringify(placed));
  await readFile(join(dir, 'scenes/parts/like-burst.ts'), 'utf8');
  for (let i = 0; i < 100 && !(await f.api('snapshot')).data.scene?.meta.layers?.layers?.some((l: { id: string }) => l.id === placed.parts![0]!.id); i++) await page.waitForTimeout(100);
  assert.ok((await f.api('snapshot')).data.scene.meta.layers.layers.some((l: { id: string }) => l.id === placed.parts![0]!.id), 'the component is a layer of the film');
  // The component's own segment: Dissolve is disabled, Delete deletes the component (one ⌘Z brings it back).
  const own = placed.segments!.find(x => x.layers.includes(placed.parts![0]!.id))!;
  const row = page.locator(`.solid.segment-clip[data-segment="${own.id}"]`);
  await row.scrollIntoViewIfNeeded();
  await row.click({ button: 'right' });
  assert.equal(await page.getByRole('menuitem', { name: /Dissolve/ }).isDisabled(), true);
  await page.getByRole('menuitem', { name: 'Delete component…' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
  const deleted = await until(t => !t.parts?.length);
  assert.equal(deleted.parts, undefined);
  assert.equal(deleted.segments?.some(x => x.id === own.id) ?? false, false);
  await page.locator('.tl-ruler, .ruler').first().click();
  await page.keyboard.press('ControlOrMeta+z');
  assert.equal((await until(t => !!t.parts?.length)).parts?.length, 1, 'undo brings the component back');
  // 分段: the segment is listed; a click selects it in the timeline.
  await page.locator('[data-rail="segments"]').click();
  await page.locator('.rail-seg').first().click();
  await page.locator('.tl-names li.segment.current').first().waitFor({ timeout: 5000 });
  // Segments off: the component is a plain layer row, deleted from its menu.
  await setting(page, { segmentGroups: false });
  await page.reload();
  const partId = (await file()).parts![0]!.id;
  const partRow = page.locator('.tl-names li.layer', { hasText: /like/i }).first();
  await partRow.waitFor();
  assert.equal(await page.locator('.tl-names li.segment').count(), 0);
  await partRow.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Delete component' }).click();
  assert.equal((await until(t => !t.parts?.length)).parts, undefined, `${partId} deleted from the layer menu`);
  // 專案: 從影片開始 makes a new project with the video on v1 and opens it.
  // With segments off the 分段 tab is gone, so the rail fell back to 專案, already open.
  assert.equal(await page.locator('[data-rail="projects"]').getAttribute('aria-pressed'), 'true');
  await page.locator('.rail-projects input[type=file]').setInputFiles(join(dir, 'assets/clip.mp4'));
  for (let i = 0; i < 200 && (await f.api('snapshot')).data.projectDir === dir; i++) await page.waitForTimeout(100);
  const made = (await f.api('snapshot')).data.projectDir as string;
  assert.notEqual(made, dir);
  assert.deepEqual((await until(t => !!t.video?.length, made)).video?.map(c => [c.file, c.track]), [['assets/clip.mp4', 'v1']]);
  // Off: the original sidebar, toggled by P.
  await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('mografy.settings') ?? '{}'); localStorage.setItem('mografy.settings', JSON.stringify({ ...s, rail: false })); });
  await page.reload();
  await page.locator('.tl-names li').first().waitFor();
  assert.equal(await page.locator('.left-rail').count(), 0);
  assert.equal(await page.locator('.workspace > .projects').count(), 1);
  await page.keyboard.press('ControlOrMeta+b');
  assert.equal(await page.locator('.workspace > .projects').count(), 1, '⌘B does nothing without the rail');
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
  // The timeline's zoom shows only near its top-right corner.
  const tl = await page.locator('.tl-zoom-zone').evaluate(e => { const r = e.parentElement!.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; });
  await page.mouse.move(tl.x + tl.width / 2, tl.y + tl.height / 2);
  assert.equal(await page.locator('.tl-zoom-zone.near').count(), 0);
  await page.mouse.move(tl.x + tl.width - 60, tl.y + 12, { steps: 6 });
  await page.locator('.tl-zoom-zone.near').waitFor();
  await page.locator('.tl-zoom').getByRole('button', { name: 'Zoom the timeline in' }).click();
  await page.waitForFunction(() => parseFloat((document.querySelector('.track-area') as HTMLElement).style.width) > 100);
  await page.locator('.tl-zoom-fit').click();
  await page.waitForFunction(() => (document.querySelector('.track-area') as HTMLElement).style.width === '100%');
  // The panel's button jumps to the transition and plays from there.
  await page.locator('.shot-tr').first().click();
  await page.getByRole('button', { name: 'Play from here' }).click();
  const head = page.locator('.playhead b');
  const t0 = Number(await head.innerText());
  assert.ok(t0 >= 1.7 && t0 < 2.6, `jumped to the transition (${t0})`);
  await page.waitForFunction(x => Number(document.querySelector('.playhead b')?.textContent) > x + .3, t0, { timeout: 10_000 });
});

test('audio drop: a sound dropped on the timeline gets an audio track of its own and a clip where it landed; Delete and ⌘Z', { timeout: 150_000 }, async () => {
  const f = fixture!, { page } = f;
  const dir = join(process.env.MOGRAFY_HOME!, 'with-sound');
  await createProject(dir, 'Sound film', SCENE.replace("import type { FrameContext } from '@mografy/runtime';", "import type { FrameContext } from '@mografy/runtime';\nimport edits from './timeline.json';").replace(/\]\);\nexport const meta/, '], edits);\nexport const meta'));
  await writeFile(join(dir, 'scenes/timeline.json'), '{}\n');
  const tone = join(dir, 'tone.wav');
  await ffmpegOutput(['-f', 'lavfi', '-i', 'sine=frequency=440:duration=1.5', '-y', tone]);
  await page.reload();
  await page.getByRole('button', { name: /Sound film/ }).first().click();
  await page.locator('.tl-names li.track-head').first().waitFor({ timeout: 30_000 });
  const file = async () => JSON.parse(await readFile(join(dir, 'scenes/timeline.json'), 'utf8')) as { tracks?: { id: string; kind: string }[]; audio?: { file: string; start: number; to: number; track: string }[] };
  const until = async (check: (x: Awaited<ReturnType<typeof file>>) => boolean, what: string) => { for (let i = 0; i < 80; i++) { if (check(await file())) return; await new Promise(r => setTimeout(r, 250)); } assert.fail(`${what}: ${JSON.stringify(await file())}`); };
  // An empty subtitle row says how subtitles get there.
  assert.equal(await page.locator('.caption-lane .cap-empty').innerText(), 'Ask Claude to add subtitles, or press T to type one');
  const audioTracks = await page.locator('.tl-names li.track-head.audio').count();
  // Drag the file over the timeline: a guide marks where it lands; drop it at 1 s.
  const bytes = (await readFile(tone)).toString('base64');
  const area = (await page.locator('.track-area').boundingBox())!;
  await page.evaluate(({ bytes, x, y }) => {
    const data = Uint8Array.from(atob(bytes), c => c.charCodeAt(0));
    const dt = new DataTransfer(); dt.items.add(new File([data], 'tone.wav', { type: 'audio/wav' }));
    const target = document.elementFromPoint(x, y)!;
    for (const type of ['dragenter', 'dragover']) target.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt, clientX: x, clientY: y }));
    (window as unknown as { dropDt: DataTransfer }).dropDt = dt;
  }, { bytes, x: area.x + area.width / 6, y: area.y + 40 });
  await page.locator('.drop-guide').waitFor();
  await page.evaluate(({ x, y }) => {
    const dt = (window as unknown as { dropDt: DataTransfer }).dropDt;
    document.elementFromPoint(x, y)!.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt, clientX: x, clientY: y }));
  }, { x: area.x + area.width / 6, y: area.y + 40 });
  await page.locator('.solid.audio-clip').waitFor({ timeout: 20_000 });
  assert.equal(await page.locator('.drop-guide').count(), 0, 'the guide goes when the file lands');
  assert.equal(await page.locator('.tl-names li.track-head.audio').count(), audioTracks + 1, 'a new audio track');
  await until(x => x.audio?.length === 1 && Math.abs(x.audio[0]!.start - 1) < .1 && Math.abs(x.audio[0]!.to - 1.5) < .05 && x.audio[0]!.file === 'assets/tone.wav', 'the clip is saved where it landed');
  // Select it, Delete removes it, ⌘Z brings it back.
  await page.locator('.solid.audio-clip').click();
  await page.keyboard.press('Delete');
  await until(x => !x.audio?.length, 'Delete removes the clip');
  await page.keyboard.press('ControlOrMeta+z');
  await until(x => x.audio?.length === 1, 'undo brings it back');
  // Subtitles written from outside (as the MCP does) show at once, and the hint goes.
  await new Promise(r => setTimeout(r, 1500));
  const current = await file();
  await writeFile(join(dir, 'scenes/timeline.json'), JSON.stringify({ ...current, captions: [{ id: 'c1', text: 'From Claude', in: 0.5, out: 1.5 }] }, null, 2) + '\n');
  await page.locator('.caption-lane .solid.cap', { hasText: 'From Claude' }).waitFor({ timeout: 20_000 });
  assert.equal(await page.locator('.caption-lane .cap-empty').count(), 0);
});

test('shots merge in place: ⇧ picks a range, ⌘G makes one block on the shot row, a click opens it, ⇧⌘G dissolves; side by side only, never a segment again', { timeout: 150_000 }, async () => {
  const f = fixture!, { page } = f;
  const dir = join(process.env.MOGRAFY_HOME!, 'shots-merge');
  // A film without its own layers: each shot is a shot layer.
  await createProject(dir, 'Shots film', SCENE.replace(/const tl = timeline\(\[[\s\S]*?\]\);\n/, '').replace('  layers: tl.meta,\n', '').replace(/  for \(const \{ layer, look \}[\s\S]*?\n  \}\n/, ''));
  await writeFile(join(dir, 'scenes/timeline.json'), '{}\n');
  await setting(page, { segmentGroups: true });
  await page.reload();
  await page.getByRole('button', { name: /Shots film/ }).first().click();
  const markers = page.locator('.shot-marker');
  await page.waitForFunction(() => document.querySelectorAll('.shot-marker').length === 3, null, { timeout: 30_000 });
  assert.equal(await page.locator('.tl-names li.layer').count(), 0, 'shot layers have no rows of their own');
  const segments = async () => (JSON.parse(await readFile(join(dir, 'scenes/timeline.json'), 'utf8')).segments ?? []) as { name: string; layers: string[] }[];
  const toast = page.locator('.tl-toast');
  const fileOf = async () => JSON.parse(await readFile(join(dir, 'scenes/timeline.json'), 'utf8'));
  const until = async (check: (x: any) => boolean, what: string) => { for (let i = 0; i < 80; i++) { if (check(await fileOf())) return; await new Promise(r => setTimeout(r, 250)); } assert.fail(`${what}: ${JSON.stringify(await fileOf())}`); };
  // Double-click a shot to rename it: the shot layer's name; ⌘Z takes it back.
  await markers.nth(0).dblclick();
  await page.locator('input.shot-rename').fill('S01 Hello'); await page.keyboard.press('Enter');
  await until(x => x.layers?.['shot-1']?.name === 'S01 Hello', 'the new name is saved');
  await page.keyboard.press('ControlOrMeta+z');
  await until(x => !x.layers?.['shot-1']?.name, 'undo takes the name back');
  // Right-click a shot: rename, jump, merge, add a subtitle there — only what a shot already does.
  await markers.nth(1).click({ button: 'right' });
  const shotMenu = page.locator('.layer-menu.shot-menu');
  assert.deepEqual((await shotMenu.getByRole('menuitem').allInnerTexts()).map(x => x.split('\n')[0]!.trim()), ['Rename', 'Jump to this shot', 'Merge into a segment', 'Add a subtitle in this shot']);
  await shotMenu.getByRole('menuitem', { name: /Add a subtitle in this shot/ }).click();
  await page.locator('.cap-input').fill('Hi'); await page.locator('.cap-input').press('Enter');
  await until(x => (x.captions ?? []).some((c: { in: number }) => Math.abs(c.in - 2) < 1e-3), 'a subtitle at the shot start');
  await page.keyboard.press('ControlOrMeta+z');
  await until(x => !(x.captions ?? []).length, 'undo takes it away');
  // ⌘K finds the names column's commands.
  await page.keyboard.press('ControlOrMeta+k');
  await page.locator('.spot-input input').fill('shortcuts');
  await page.keyboard.press('Enter');
  await page.locator('.keys-dialog').first().waitFor();
  await page.keyboard.press('Escape');
  // ⇧ picks a range; the panel names how many.
  await markers.nth(0).click(); await markers.nth(1).click({ modifiers: ['Shift'] });
  assert.equal(await page.locator('.shot-marker.on').count(), 2);
  await page.locator('.inspector .insp-title').filter({ hasText: '2 shots' }).first().waitFor();
  await page.keyboard.press('ControlOrMeta+g');
  const block = page.locator('.shot-seg');
  await block.waitFor();
  assert.match(await block.innerText(), /2 shots/);
  assert.equal(await page.locator('.tl-names li.segment').count(), 0, 'no extra row');
  for (let i = 0; i < 40 && !(await segments()).length; i++) await new Promise(r => setTimeout(r, 250));
  assert.deepEqual((await segments()).map(x => x.layers), [['shot-1', 'shot-2']]);
  // A click opens it in place: the shots again, a line under them; a click on the line closes it.
  await block.click();
  await page.locator('.shot-seg-line').waitFor();
  assert.equal(await page.locator('.shot-marker.in-block').count(), 0);
  await page.locator('.shot-seg-line').click();
  await block.waitFor();
  // Right-click: a colour from the menu.
  await block.click({ button: 'right' });
  await page.locator('.layer-menu .menu-swatches .swatch').nth(1).click();
  await until(x => typeof x.segments?.[0]?.colour === 'string', 'the segment takes the colour');
  // A segment in the pick cannot merge again.
  await markers.nth(2).click(); await block.click({ modifiers: ['ControlOrMeta'] });
  await page.keyboard.press('ControlOrMeta+g');
  await toast.filter({ hasText: 'cannot be merged again' }).waitFor();
  // ⇧⌘G dissolves the selected block.
  await block.click(); await page.keyboard.press('ControlOrMeta+Shift+g');
  await page.waitForFunction(() => !document.querySelector('.shot-seg'));
  // Shots that are not side by side do not merge.
  await markers.nth(0).click(); await markers.nth(2).click({ modifiers: ['ControlOrMeta'] });
  await page.keyboard.press('ControlOrMeta+g');
  await toast.filter({ hasText: 'side by side' }).waitFor();
  // All of them: one block for the whole film.
  await markers.nth(0).click(); await markers.nth(2).click({ modifiers: ['Shift'] });
  await page.keyboard.press('ControlOrMeta+g');
  await block.filter({ hasText: 'Whole film · 3 shots' }).waitFor();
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
  assert.equal((await page.locator('.inspector .insp-kind').innerText()).split('\n')[0], 'Shot');
  assert.match(await page.locator('.inspector .insp-title').innerText(), /^S02\b/);
  // The shots row opens into one row per shot.
  await page.getByRole('button', { name: 'Show one row per shot' }).click();
  assert.equal(await page.locator('.shot-rows .shot-row').count(), await page.locator('.shot-marker').count());
  await page.getByRole('button', { name: 'Show one row per shot' }).click();
  assert.deepEqual(await page.locator('.inspector .x-caps input').evaluateAll(els => els.map(e => (e as HTMLInputElement).value)), ['world']);
  await page.locator('.inspector').getByRole('button', { name: '＋ Add subtitle' }).click();
  await page.locator('.cap-input').waitFor();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.getByRole('radio', { name: 'Subtitles at the top' }).click();
  await waitFor(async () => (await edits()).captionStyle?.position === 'top', 'the style is saved');
  assert.equal(await f.banner(), 0);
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
  await page.locator('.inspector .insp-kind').filter({ hasText: 'Whole film' }).waitFor();
  assert.match(await page.locator('.inspector .x-meta').innerText(), /^640 × 360 · 0:06 · 30 fps$/);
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
