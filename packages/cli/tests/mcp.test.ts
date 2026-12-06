// `mografy mcp` speaks MCP over stdio: handshake, tool list, a tool that needs no Chromium, and errors as tool results.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ffmpegOutput, probeVideo } from '@mografy/render';
import { TEMPLATE_DIR } from '@mografy/server';

const BIN = resolve(fileURLToPath(import.meta.url), '../../bin/mografy.js');

function mcp() {
  const child = spawn(process.execPath, [BIN, 'mcp'], { stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, MOGRAFY_CHECKOUT_CHECKED: '1' } });
  let buffer = '', next = 0;
  const waiting = new Map<number, (message: { result?: any; error?: any }) => void>();
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk: string) => {
    buffer += chunk;
    for (let i; (i = buffer.indexOf('\n')) >= 0;) {
      const message = JSON.parse(buffer.slice(0, i)); buffer = buffer.slice(i + 1);
      waiting.get(message.id)?.(message);
    }
  });
  const request = (method: string, params: unknown = {}) => new Promise<{ result?: any; error?: any }>(done => {
    const id = ++next; waiting.set(id, done);
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
  });
  const close = async () => { child.stdin.end(); await new Promise(done => child.once('close', done)); };
  return { child, request, close };
}

test('mografy mcp answers the MCP handshake, lists its tools and reports tool errors as results', async () => {
  const { child, request, close } = mcp();
  try {
    const init = await request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
    assert.equal(init.result.protocolVersion, '2025-06-18');
    assert.equal(init.result.serverInfo.name, 'mografy');
    assert.ok(init.result.capabilities.tools);
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');

    const names = (await request('tools/list')).result.tools.map((tool: { name: string }) => tool.name);
    for (const name of ['list_projects', 'project_info', 'check', 'render_frame', 'review', 'read_source', 'write_source', 'export', 'read_guide', 'asset_import', 'timeline_read', 'timeline_edit']) assert.ok(names.includes(name), name);

    const guide = await request('tools/call', { name: 'read_guide', arguments: { topic: 'taste' } });
    assert.match(guide.result.content[0].text, /^# Taste/);
    const video = await request('tools/call', { name: 'read_guide', arguments: { topic: 'video' } });
    assert.match(video.result.content[0].text, /^# Editing and compositing/);
    const section = await request('tools/call', { name: 'read_guide', arguments: { topic: 'editing', section: 'confirm points' } });
    assert.match(section.result.content[0].text, /^## Confirm points/);
    assert.doesNotMatch(section.result.content[0].text, /## Cutting/);
    const missing = await request('tools/call', { name: 'check', arguments: { project: '/definitely/not/a/project' } });
    assert.equal(missing.result.isError, true);
    assert.match(missing.result.content[0].text, /not a Mografy project/);
    assert.equal((await request('nope/method')).error.code, -32601);

  } finally {
    await close();
  }
});

test('asset_import copies a video into assets/ as H.264 MP4 and never overwrites', async () => {
  const root = await mkdtemp(join(tmpdir(), 'mografy-mcp-import-')), dir = join(root, 'film'), src = join(root, 'src');
  await cp(TEMPLATE_DIR, dir, { recursive: true });
  await mkdir(src, { recursive: true });
  // A WebM (VP9) clip a browser may not play everywhere, and a sound copied as it is.
  await ffmpegOutput(['-f', 'lavfi', '-i', 'testsrc=duration=2:size=160x90:rate=30', '-c:v', 'libvpx-vp9', '-y', join(src, 'clip one.webm')]);
  await ffmpegOutput(['-f', 'lavfi', '-i', 'sine=frequency=440:duration=1', '-y', join(src, 'beep.wav')]);
  const { request, close } = mcp();
  const call = async (name: string, args: Record<string, unknown>) => (await request('tools/call', { name, arguments: { project: dir, ...args } })).result;
  try {
    await request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
    const video = await call('asset_import', { path: join(src, 'clip one.webm') });
    assert.ok(!video.isError, video.content[0].text);
    assert.equal(video.structuredContent.path, 'assets/clip-one.mp4');
    assert.equal(video.structuredContent.kind, 'video');
    assert.ok(Math.abs(video.structuredContent.duration - 2) < 0.1, String(video.structuredContent.duration));
    assert.equal((await probeVideo(join(dir, 'assets/clip-one.mp4'))).codec, 'h264');
    // Another file under the same name gets -2; the first stays.
    await ffmpegOutput(['-f', 'lavfi', '-i', 'testsrc=duration=1:size=160x90:rate=30', '-c:v', 'libvpx-vp9', '-y', join(src, 'clip one.webm')]);
    const second = await call('asset_import', { path: join(src, 'clip one.webm') });
    assert.equal(second.structuredContent.path, 'assets/clip-one-2.mp4');
    const sound = await call('asset_import', { path: join(src, 'beep.wav'), name: 'hit' });
    assert.ok(!sound.isError, sound.content[0].text);
    assert.deepEqual([sound.structuredContent.path, sound.structuredContent.kind], ['assets/hit.wav', 'audio']);
    assert.deepEqual(await readFile(join(dir, 'assets/hit.wav')), await readFile(join(src, 'beep.wav')));
    // Nothing goes on the timeline.
    assert.equal(await readFile(join(dir, 'scenes/timeline.json'), 'utf8').catch(() => ''), '');
    for (const [path, message] of [[join(src, 'missing.mp4'), /No such file/], [src, /Not a regular file/], ['relative.mp4', /absolute path/], [join(src, 'beep.wav').replace('beep.wav', 'notes.txt'), /No such file/]] as const) {
      const bad = await call('asset_import', { path });
      assert.equal(bad.isError, true);
      assert.match(bad.content[0].text, message);
    }
    await writeFile(join(src, 'notes.txt'), 'hello');
    const wrongType = await call('asset_import', { path: join(src, 'notes.txt') });
    assert.equal(wrongType.isError, true);
    assert.match(wrongType.content[0].text, /Import a video/);
  } finally {
    await close();
    await rm(root, { recursive: true, force: true });
  }
});

test('timeline_edit refuses segment and shy ops, ignores old segments and adds subtitles in one write', async () => {
  const root = await mkdtemp(join(tmpdir(), 'mografy-mcp-merge-')), dir = join(root, 'film');
  await cp(TEMPLATE_DIR, dir, { recursive: true });
  const scene = join(dir, 'scenes/main.ts');
  await writeFile(scene, (await readFile(scene, 'utf8')).replace("background: '#f4f3ef' }", "background: '#f4f3ef', shots: [{ end: 1, title: 'S01 A' }, { end: 2, title: 'S02 B' }, { end: 3, title: 'S03 C' }] }"));
  const config = JSON.parse(await readFile(join(dir, 'mografy.json'), 'utf8'));
  await writeFile(join(dir, 'mografy.json'), JSON.stringify({ ...config, review: { ...config.review, transitions: [{ name: 'S01 → S02', start: 0.8, end: 1.2 }] } }, null, 2));
  await writeFile(join(dir, 'scenes/timeline.json'), JSON.stringify({ shy: ['shot-3'], segments: [{ id: 'seg1', name: 'Old', layers: ['shot-1', 'shot-2'], in: 0, out: 2 }] }));
  const onDisk = async () => JSON.parse(await readFile(join(dir, 'scenes/timeline.json'), 'utf8'));
  const { request, close } = mcp();
  const call = async (name: string, args: Record<string, unknown>) => (await request('tools/call', { name, arguments: { project: dir, ...args } })).result;
  try {
    await request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
    const read = await call('timeline_read', {});
    assert.ok(!read.isError, read.content[0].text);
    assert.deepEqual(read.structuredContent.layers.map((l: { id: string }) => l.id), ['shot-1', 'shot-2', 'shot-3']);
    assert.match(read.content[0].text, /Transitions \(1; read only\)\n"S01 → S02" 0\.8s–1\.2s/);
    assert.match(read.content[0].text, /the layers are these shots/);
    // Segments and folded rows are gone: an old file's segments and shy marks are not listed, and their ops are refused before anything is written.
    assert.doesNotMatch(read.content[0].text, /seg1|Segments|從清單收起/);
    assert.equal(read.structuredContent.segments, undefined);
    assert.equal(read.structuredContent.shy, undefined);
    for (const [op, why] of [[{ op: 'segment_create', layers: ['shot-1', 'shot-2'] }, 'segments \\(分段\\) were removed'], [{ op: 'segment_dissolve', id: 'seg1' }, 'segments'], [{ op: 'shy_set', ids: ['shot-1'], shy: true }, 'folding rows out of the list']] as const) {
      const refused = await call('timeline_edit', { ops: [{ op: 'caption_add', text: 'x', in: 0, out: 1 }, op] });
      assert.equal(refused.isError, true);
      assert.match(refused.content[0].text, new RegExp(`Op 2: ${op.op} is gone: ${why}`));
    }
    assert.equal((await onDisk()).captions, undefined, 'a refused call writes nothing');
    // A whole film's subtitles in one call and one write; deleting them undoes it.
    const batch = await call('timeline_edit', { ops: ['One', 'Two', 'Three', 'Four'].map((text, i) => ({ op: 'caption_add', text, in: 1 + i / 2, out: 1.5 + i / 2 })) });
    assert.ok(!batch.isError, batch.content[0].text);
    const withCaptions = await onDisk();
    assert.deepEqual(withCaptions.captions.map((c: { id: string; in: number; out: number }) => [c.id, c.in, c.out]), [['t1', 1, 1.5], ['t2', 1.5, 2], ['t3', 2, 2.5], ['t4', 2.5, 3]]);
    assert.deepEqual(withCaptions.shy, ['shot-3']);
    const shown = (await call('timeline_read', {})).content[0].text;
    assert.match(shown, /Subtitles \(4;[\s\S]*t4 2\.5s–3s "Four"/);
    const undo = await call('timeline_edit', { ops: ['t1', 't2', 't3', 't4'].map(id => ({ op: 'caption_delete', id })) });
    assert.ok(!undo.isError, undo.content[0].text);
    const after = await onDisk();
    assert.deepEqual(after.captions ?? [], []);
    assert.deepEqual(after.shy, ['shot-3']);
  } finally {
    await close();
    await rm(root, { recursive: true, force: true });
  }
});

test('timeline_read and timeline_edit place video clips in scenes/timeline.json', async () => {
  const root = await mkdtemp(join(tmpdir(), 'mografy-mcp-timeline-')), dir = join(root, 'film');
  await cp(TEMPLATE_DIR, dir, { recursive: true });
  await mkdir(join(dir, 'assets'), { recursive: true });
  await writeFile(join(dir, 'assets/talk.mp4'), 'not really a video');
  await ffmpegOutput(['-f', 'lavfi', '-i', 'testsrc=duration=3:size=160x90:rate=30', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-y', join(dir, 'assets/real.mp4')]);
  // Two shots, so the build gives the scene one layer per shot.
  const scene = join(dir, 'scenes/main.ts');
  await writeFile(scene, (await readFile(scene, 'utf8')).replace("background: '#f4f3ef' }", "background: '#f4f3ef', shots: [{ end: 2, title: 'S01 In' }, { end: 4, title: 'S02 Out' }] }"));
  const { request, close } = mcp();
  const call = async (name: string, args: Record<string, unknown>) => (await request('tools/call', { name, arguments: { project: dir, ...args } })).result;
  try {
    await request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
    const read = await call('timeline_read', {});
    assert.ok(!read.isError, read.content[0].text);
    const layers: { id: string }[] = read.structuredContent.layers;
    assert.equal(layers.length, 2, read.content[0].text);
    assert.match(read.content[0].text, /assets\/talk\.mp4 video \(length unknown: pass `to`\)/);
    assert.match(read.content[0].text, /assets\/real\.mp4 video 3s/);
    // A probed length is video_add's default end, and no clip may run past it.
    const whole = await call('timeline_edit', { ops: [{ op: 'video_add', file: 'real.mp4', start: 0, from: 1 }], dryRun: true });
    assert.match(whole.content[0].text, /file 1s–3s/);
    const past = await call('timeline_edit', { ops: [{ op: 'video_add', file: 'real.mp4', start: 0, to: 5 }], dryRun: true });
    assert.equal(past.isError, true);
    assert.match(past.content[0].text, /3s long/);
    const ops = [{ op: 'caption_add', text: 'Hi', in: 0, out: 1 }, { op: 'video_add', file: 'talk.mp4', start: 0, to: 2 }];
    const dry = await call('timeline_edit', { ops, dryRun: true });
    assert.ok(!dry.isError, dry.content[0].text);
    assert.match(dry.content[0].text, /c1/);
    const onDisk = () => readFile(join(dir, 'scenes/timeline.json'), 'utf8').catch(() => '');
    assert.doesNotMatch(await onDisk(), /video/, 'a dry run writes nothing');
    const overlap = await call('timeline_edit', { ops: [...ops, { op: 'video_add', file: 'talk.mp4', start: 1, to: 2 }] });
    assert.equal(overlap.isError, true);
    assert.match(overlap.content[0].text, /Op 3: .*overlap c1/);
    const done = await call('timeline_edit', { ops });
    assert.ok(!done.isError, done.content[0].text);
    const file = JSON.parse(await onDisk());
    assert.equal(file.captions.length, 1);
    assert.deepEqual(file.video, [{ id: 'c1', file: 'assets/talk.mp4', from: 0, to: 2, start: 0, volume: 1, track: 'v1' }]);
    const again = await call('timeline_read', {});
    assert.match(again.content[0].text, /c1 assets\/talk\.mp4 \[0s–2s\] at 0s–2s v1 vol 1/);

    // Shot markers round-trip; parts and video stay as they were.
    await mkdir(join(dir, 'scenes/parts'), { recursive: true });
    await writeFile(join(dir, 'scenes/parts/dot.ts'), "import type { FrameContext } from '@mografy/runtime';\nexport function renderFrame(ctx: FrameContext) { ctx.canvas.fillRect(0, 0, 10, 10); }\n");
    const part = { id: 'dot-1', component: 'dot', name: 'Dot', in: 0.5, out: 1.5 };
    const withPart = { ...JSON.parse(await onDisk()), parts: [part] };
    await writeFile(join(dir, 'scenes/timeline.json'), JSON.stringify(withPart, null, 2));
    const v2 = await call('timeline_edit', { ops: [
      { op: 'shot_set', index: 0, end: 1.5 },
    ] });
    assert.ok(!v2.isError, v2.content[0].text);
    const after = JSON.parse(await onDisk());
    // This film has no layers of its own: the shot marker moves the boundary between its two shot layers, as the editor does.
    assert.deepEqual([after.layers['shot-1'].out, after.layers['shot-2'].in], [1.5, 1.5]);
    assert.equal(after.shots, undefined);
    assert.deepEqual(after.captions, file.captions);
    assert.deepEqual(after.parts, [part]);
    assert.deepEqual(after.video, file.video);
    const shown = (await call('timeline_read', {})).content[0].text;
    assert.match(shown, /0\. S01 In 0s–1\.5s/);
    assert.match(shown, /dot-1 dot "Dot" 0\.5s–1\.5s/);
    const bad = await call('timeline_edit', { ops: [{ op: 'shot_set', index: 0, end: 9 }] });
    assert.equal(bad.isError, true);
    assert.match(bad.content[0].text, /must end between/);
    // An audio clip goes through the same write; the subtitles stay.
    await writeFile(join(dir, 'assets/hit.wav'), 'not really a sound');
    const sound = await call('timeline_edit', { ops: [{ op: 'audio_add', file: 'hit.wav', start: 0.5, to: 1, volume: 0.5 }] });
    assert.ok(!sound.isError, sound.content[0].text);
    const withSound = JSON.parse(await onDisk());
    assert.deepEqual(withSound.audio, [{ id: 'au1', file: 'assets/hit.wav', from: 0, to: 1, start: 0.5, volume: 0.5, track: 'a1' }]);
    assert.deepEqual(withSound.captions, file.captions);
  } finally {
    await close();
    await rm(root, { recursive: true, force: true });
  }
});
