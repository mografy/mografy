import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { frameOf, splitFrames } from '../src/clip-frames.js';
import { saveClips } from '../src/files.js';

const body = (more: object = {}) => ({ width: 100, height: 200, background: '#fff', mode: 'keyframes', layers: [{ id: 'r', kind: 'rect' }], timeline: { duration: 2, loop: 'loop' }, ...more });
const file = (motion: object) => Buffer.from(JSON.stringify({ version: 1, name: 'T', motion }));

test('a file with one Frame is kept byte for byte', () => {
  const data = file(body());
  assert.deepEqual(splitFrames(data).map(f => [f.data, f.id, f.seconds]), [[data, '', 2]]);
});
test('each Frame becomes a file of its own, in order, with what the whole file shares', () => {
  const data = file(body({ v: 4, styles: [{ id: 's' }], links: [{ in: 'x' }], frame: 'b', frames: [{ id: 'a', name: 'First', ...body({ width: 50, timeline: { duration: 3, loop: 'pingpong' } }) }, { id: 'b', name: '' }, { id: 'gone', name: 'Empty stub' }] }));
  const [a, b, ...rest] = splitFrames(data);
  assert.equal(rest.length, 0);
  assert.deepEqual([a!.name, a!.width, a!.seconds, b!.name, b!.width, b!.seconds], ['First', 50, 6, 'Frame 2', 100, 2]);
  const first = JSON.parse(a!.data.toString()).motion;
  assert.deepEqual([first.v, first.styles, first.frame, first.frames, first.links], [4, [{ id: 's' }], 'a', undefined, undefined]);
  assert.deepEqual([a, b].map(f => frameOf(f!.data)), ['a', 'b']);
});
test('a dropped file is saved a clip for each Frame, its sound in assets/', async () => {
  const root = await mkdtemp(join(tmpdir(), 'clips-')), audio = { src: `data:audio/mpeg;base64,${Buffer.from('mp3').toString('base64')}`, name: 'song.mp3', start: 1 };
  const data = file(body({ frame: 'a', frames: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B', ...body({ audio }) }] }));
  const { clips, missing } = await saveClips(root, 'Shop.mografy', data);
  assert.deepEqual(clips.map(c => [c.path, c.name, c.sound]), [['clips/Shop.mografy', 'A', undefined], ['clips/Shop-2.mografy', 'B', { file: 'assets/song.mp3', start: 1, volume: 1 }]]);
  assert.deepEqual(missing, []);
  assert.equal(await readFile(join(root, 'assets/song.mp3'), 'utf8'), 'mp3');
  assert.deepEqual((await saveClips(root, 'Shop.mografy', data)).clips.map(c => c.path), clips.map(c => c.path));
  await assert.rejects(saveClips(root, 'x.mografy', Buffer.from('nope')), /not a \.mografy file/);
});

test('an imported film is made long enough for a clip added to it; another scene is left alone', async () => {
  const root = await mkdtemp(join(tmpdir(), 'mografy-grow-')), scene = join(root, 'scenes', 'main.ts');
  await mkdir(join(root, 'scenes'), { recursive: true });
  const file = Buffer.from(JSON.stringify({ version: 1, motion: { width: 100, height: 100, layers: [], timeline: { duration: 3, tracks: {} } } }));
  const stage = '// An empty stage: the Mografy Motion animation is a clip.\nconst duration = 2;\n';
  await writeFile(scene, stage);
  assert.equal((await saveClips(root, 'a.mografy', file, { at: 2, length: 2 })).length, 5);
  assert.match(await readFile(scene, 'utf8'), /^const duration = 5;$/m);
  assert.equal((await saveClips(root, 'a.mografy', file, { at: 1, length: 5 })).length, undefined);
  await writeFile(scene, 'const duration = 2;\n');
  assert.equal((await saveClips(root, 'a.mografy', file, { at: 2, length: 2 })).length, undefined);
  assert.equal(await readFile(scene, 'utf8'), 'const duration = 2;\n');
});
