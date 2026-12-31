import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildScene } from '@mografy/render';
import { validateSceneProject } from '@mografy/core';
import { clipNotes, importMotion } from '../src/motion-file.js';

let sandbox: string, before_: string | undefined;
before(async () => { before_ = process.env.MOGRAFY_HOME; sandbox = await realpath(await mkdtemp(join(tmpdir(), 'mografy-import-'))); process.env.MOGRAFY_HOME = join(sandbox, 'projects'); });
after(async () => { if (before_ === undefined) delete process.env.MOGRAFY_HOME; else process.env.MOGRAFY_HOME = before_; await rm(sandbox, { recursive: true, force: true }); });

const animation = (fill: string, duration = 3, more: object = {}) => ({
  version: 1, name: 'Launch', render: { fps: 60 },
  motion: { v: 4, width: 1080, height: 1920, background: '#ffffff', mode: 'keyframes', layers: [{ id: 'a', name: 'Box', kind: 'rect', base: { x: 100, y: 100, w: 300, h: 300, fill } }], timeline: { duration, fps: 60, loop: 'loop', tracks: {} }, ...more },
});
const save = async (file: string, value: unknown) => { const path = join(sandbox, file); await mkdir(join(path, '..'), { recursive: true }); await writeFile(path, JSON.stringify(value)); return path; };
const json = async (path: string) => JSON.parse(await readFile(path, 'utf8'));
const build = async (dir: string) => buildScene(dir, validateSceneProject(await json(join(dir, 'mografy.json'))));

test('a Motion file becomes an ordinary film with the animation as its first clip', async () => {
  const { dir, result } = await importMotion(await save('Launch.mografy', animation('#ff0000')));
  assert.equal(result, 'created');
  assert.equal(dir, join(sandbox, 'projects', 'Launch'));
  const manifest = await json(join(dir, 'mografy.json')), timeline = await json(join(dir, 'scenes/timeline.json'));
  assert.equal(manifest.motion, undefined);
  assert.equal(manifest.scene, 'scenes/main.ts');
  assert.deepEqual(timeline.clips.map((c: { file: string; start: number }) => [c.file, c.start]), [['clips/Launch.mografy', 0]]);
  assert.match(await readFile(join(dir, 'scenes/main.ts'), 'utf8'), /width: 1080, height: 1920, duration, .*shots: \[\{ title: .*, end: duration \}\]/);
  assert.match(await readFile(join(dir, 'scenes/main.ts'), 'utf8'), /^const duration = 3;/m);
  assert.match((await build(dir)).code, /motionClip/);
});

test('importing again replaces that clip only', async () => {
  const dir = join(sandbox, 'projects', 'Launch'), timelineFile = join(dir, 'scenes/timeline.json');
  // What somebody did in the editor: moved the clip, put a second Motion animation over it, wrote subtitles, picked music.
  await writeFile(join(dir, 'clips/logo.mografy'), JSON.stringify(animation('#0000ff', 1)));
  const timeline = await json(timelineFile);
  timeline.clips[0].start = 0.5;
  timeline.clips.push({ id: 'logo', file: 'clips/logo.mografy', start: 1, x: 0.5, y: 0.5, w: 0.25, h: 0.25 });
  timeline.captions = [{ id: 'c1', start: 0, end: 1, text: '你好' }];
  await writeFile(timelineFile, JSON.stringify(timeline));
  const manifest = { ...await json(join(dir, 'mografy.json')), name: '我的影片', render: { glow: 0.1, grain: 0 } };
  await writeFile(join(dir, 'mografy.json'), JSON.stringify(manifest));
  const scene = await readFile(join(dir, 'scenes/main.ts'), 'utf8');

  // The browser calls the second download "Launch (1).mografy".
  const again = await importMotion(await save('Launch (1).mografy', animation('#00ff00', 2)));
  assert.deepEqual([again.dir, again.result, again.note], [dir, 'replaced', undefined]);
  assert.deepEqual(await json(timelineFile), timeline);
  assert.deepEqual(await json(join(dir, 'mografy.json')), manifest);
  assert.equal(await readFile(join(dir, 'scenes/main.ts'), 'utf8'), scene);
  assert.equal((await json(join(dir, 'clips/Launch.mografy'))).motion.layers[0].base.fill, '#00ff00');
  assert.equal((await json(join(dir, 'clips/logo.mografy'))).motion.layers[0].base.fill, '#0000ff');
  await build(dir);
});

test('a longer animation makes the film longer, never shorter', async () => {
  const longer = await importMotion(await save('Launch.mografy', animation('#00ff00', 8)));
  assert.match(longer.note!, /8\.5 s/);
  const scene = () => readFile(join(longer.dir, 'scenes/main.ts'), 'utf8');
  assert.match(await scene(), /^const duration = 8\.5;/m);
  assert.equal((await importMotion(await save('Launch.mografy', animation('#00ff00', 2)))).note, undefined);
  assert.match(await scene(), /^const duration = 8\.5;/m);
});

test('the same file changes nothing, and a removed clip comes back', async () => {
  const file = await save('Launch.mografy', animation('#00ff00', 2)), { dir, result } = await importMotion(file);
  assert.equal(result, 'same');
  const timelineFile = join(dir, 'scenes/timeline.json'), timeline = await json(timelineFile);
  await writeFile(timelineFile, JSON.stringify({ ...timeline, clips: timeline.clips.slice(1) }));
  assert.equal((await importMotion(file)).result, 'replaced');
  assert.deepEqual((await json(timelineFile)).clips.map((c: { file: string }) => c.file), ['clips/logo.mografy', 'clips/Launch.mografy']);
});

test('a project of the same name that is somebody\'s own is left alone', async () => {
  const own = join(sandbox, 'projects', 'Mine');
  await mkdir(own, { recursive: true });
  await writeFile(join(own, 'mografy.json'), '{"version":1,"name":"Mine","motion":{}}');
  const { dir } = await importMotion(await save('Mine.mografy', animation('#ff0000')));
  assert.equal(dir, `${own}-2`);
  assert.equal(await readFile(join(own, 'mografy.json'), 'utf8'), '{"version":1,"name":"Mine","motion":{}}');
  assert.equal((await importMotion(join(sandbox, 'Mine.mografy'))).dir, `${own}-2`);
});

test('music in the file goes to the music row of a new film', async () => {
  const { dir } = await importMotion(await save('Song.mografy', animation('#ff0000', 3, { audio: { src: `data:audio/mpeg;base64,${Buffer.from('mp3').toString('base64')}`, name: 'song.mp3', volume: 0.5 } })));
  assert.equal(await readFile(join(dir, 'assets/song.mp3'), 'utf8'), 'mp3');
  const { audio } = validateSceneProject(await json(join(dir, 'mografy.json')));
  assert.deepEqual([audio?.path, audio?.gain], ['assets/song.mp3', 0.5]);
});

test('behind a transparent animation the stage is white', async () => {
  const { dir } = await importMotion(await save('Clear.mografy', animation('#111111', 3, { background: 'transparent' })));
  assert.match(await readFile(join(dir, 'scenes/main.ts'), 'utf8'), /background: '#ffffff'/);
});

test('sounds that begin later, or belong to one of several Frames, are pieces of the sound row', async () => {
  const audio = (text: string, start?: number) => ({ audio: { src: `data:audio/wav;base64,${Buffer.from(text).toString('base64')}`, name: `${text}.wav`, volume: .8, ...(start ? { start } : {}) } });
  const late = await importMotion(await save('Late.mografy', animation('#ff0000', 3, audio('tone', .5))));
  assert.deepEqual((await json(join(late.dir, 'scenes/timeline.json'))).audio, [{ id: 'au1', file: 'assets/tone.wav', from: 0, to: 2.5, start: .5, volume: .8, track: 'a1' }]);
  assert.equal((await json(join(late.dir, 'mografy.json'))).audio, undefined);
  assert.doesNotMatch((await build(late.dir)).code, /data:audio/);
  const two = await importMotion(await save('Two.mografy', animation('#ff0000', 3, { ...audio('one'), frame: 'f1', frames: [{ id: 'f1', name: 'A' }, { id: 'f2', name: 'B', ...animation('#00ff00', 2, audio('two', 1)).motion }] })));
  assert.deepEqual((await json(join(two.dir, 'scenes/timeline.json'))).audio.map((a: { file: string; start: number; to: number }) => [a.file, a.start, a.to]), [['assets/one.wav', 0, 3], ['assets/two.wav', 4, 1]]);
  const again = await importMotion(await save('Late.mografy', animation('#ff0000', 3, audio('other', .5))));
  assert.match(again.note!, /The sound of Late is another one/);
});

test('every Frame of a file is a clip, and each keeps its own clip when the file comes again', async () => {
  const layer = (fill: string) => [{ id: 'a', name: 'Box', kind: 'rect', base: { x: 0, y: 0, w: 300, h: 300, fill } }];
  const own = (id: string, name: string, fill: string, duration: number) => ({ id, name, width: 1080, height: 1920, background: '#ffffff', mode: 'keyframes', layers: layer(fill), timeline: { duration, fps: 60, loop: 'loop', tracks: {} } });
  // The second Frame is the one that is open: it lies at the top of the file.
  const shop = (more: object[] = [], fill = '#00ff00') => animation(fill, 2, { layers: layer(fill), frame: 'f2', frames: [own('f1', '首頁', '#ff0000', 3), { id: 'f2', name: '商品' }, ...more] });
  const { dir } = await importMotion(await save('Shop.mografy', shop([own('f3', '完成', '#0000ff', 1)])));
  const timeline = () => json(join(dir, 'scenes/timeline.json')), clipsNow = async () => (await timeline()).clips.map((c: { name: string; file: string; start: number }) => [c.name, c.file, c.start]);
  assert.deepEqual(await clipsNow(), [['首頁', 'clips/Shop.mografy', 0], ['商品', 'clips/Shop.2.mografy', 3], ['完成', 'clips/Shop.3.mografy', 5]]);
  assert.match(await readFile(join(dir, 'clips/Shop.2.mografy'), 'utf8'), /#00ff00/);
  assert.match(await readFile(join(dir, 'scenes/main.ts'), 'utf8'), /^const duration = 6;[^]*title: "首頁", end: 3 }, { title: "商品", end: 5 }, { title: "完成", end: duration }/m);
  assert.match((await build(dir)).code, /motionClip/);
  assert.equal((await importMotion(await save('Shop.mografy', shop([own('f3', '完成', '#0000ff', 1)])))).result, 'same');

  // In the editor 商品 was moved and 完成 taken away; in Motion 商品 got another colour, 完成 is open now and a Frame is new.
  const edited = await timeline();
  edited.clips[1].start = 3.5; edited.clips.pop();
  await writeFile(join(dir, 'scenes/timeline.json'), JSON.stringify(edited));
  const again = animation('#0000ff', 1, { layers: layer('#0000ff'), frame: 'f3', frames: [own('f1', '首頁', '#ff0000', 3), own('f2', '商品', '#ffff00', 2), { id: 'f3', name: '完成' }, own('f4', '感謝', '#123456', 1)] });
  const { result, note } = await importMotion(await save('Shop (1).mografy', again));
  assert.equal(result, 'replaced');
  assert.deepEqual(await clipsNow(), [['首頁', 'clips/Shop.mografy', 0], ['商品', 'clips/Shop.2.mografy', 3.5], ['感謝', 'clips/Shop.4.mografy', 5.5]]);
  assert.match(await readFile(join(dir, 'clips/Shop.2.mografy'), 'utf8'), /#ffff00/);
  assert.match(note!, /感謝 is new in the file: its clip starts at 5.5 s/);

  // A Frame that is gone from the file stays in the film, and that is said.
  const less = await importMotion(await save('Shop.mografy', { ...again, motion: { ...again.motion, frames: [own('f1', '首頁', '#ff0000', 3), { id: 'f3', name: '完成' }] } }));
  assert.equal((await clipsNow()).length, 3);
  assert.match(less.note!, /商品 is no longer in the file/);
});

test('a file that had one Frame and gets a second keeps its first clip', async () => {
  const { dir } = await importMotion(await save('Grow.mografy', animation('#ff0000')));
  const two = animation('#ff0000', 3, { frame: 'f1', frames: [{ id: 'f1', name: 'A' }, { id: 'f2', name: 'B', ...animation('#00ff00', 2).motion }] });
  await importMotion(await save('Grow.mografy', two));
  assert.deepEqual((await json(join(dir, 'scenes/timeline.json'))).clips.map((c: { file: string; start: number }) => [c.file, c.start]), [['clips/Grow.mografy', 0], ['clips/Grow.2.mografy', 3]]);
});

test('other files are refused before anything is written', async () => {
  const file = join(sandbox, 'Broken.mografy');
  await writeFile(file, 'not json');
  await assert.rejects(importMotion(file), /not a Mografy Motion file/);
  await writeFile(file, '{"version":1}');
  await assert.rejects(importMotion(file), /not a Mografy Motion file/);
  assert.equal(existsSync(join(sandbox, 'projects', 'Broken')), false);
  await assert.rejects(importMotion(await save('Wide.mografy', animation('#111111', 3, { width: 9000 }))), /9000×1920; a film can be 2 to 7680/);
  assert.equal(existsSync(join(sandbox, 'projects', 'Wide')), false);
});

test('a name Windows keeps for itself is not used for the folder', async () => {
  assert.equal((await importMotion(await save('CON.mografy', animation('#111111')))).dir, join(sandbox, 'projects', 'motion-CON'));
});

test('a 3D layer comes along with what draws it, and one this version cannot draw is named', async () => {
  const layer = (name: string, model: string) => ({ id: name, name, kind: '3d', base: { x: 0, y: 0, w: 300, h: 300, fill: '#ffffff' }, three: { v: 1, model, mv: 1, values: {}, look: { kind: 'riso' }, lights: [], room: .6, shadow: true } });
  const film = (...layers: object[]) => { const a = animation('#ff0000'); return { ...a, motion: { ...a.motion, layers: [...a.motion.layers, ...layers] } }; };
  const known = await importMotion(await save('Can.mografy', film(layer('Can', 'can'))));
  assert.equal(known.note, undefined); assert.deepEqual(await clipNotes(known.dir), []);
  assert.match((await build(known.dir)).code, /WebGLRenderer/);
  const newer = await importMotion(await save('Pot.mografy', film(layer('Can', 'can'), layer('Pot', 'teapot'))));
  assert.match(newer.note!, /^Not shown: "Pot"\./); assert.deepEqual(await clipNotes(newer.dir), [newer.note]);
});
