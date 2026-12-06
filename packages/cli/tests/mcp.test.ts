// `mografy mcp` speaks MCP over stdio: handshake, tool list, a tool that needs no Chromium, and errors as tool results.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ffmpegOutput } from '@mografy/render';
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
    for (const name of ['list_projects', 'project_info', 'check', 'render_frame', 'review', 'read_source', 'write_source', 'export', 'read_guide', 'timeline_read', 'timeline_edit']) assert.ok(names.includes(name), name);

    const guide = await request('tools/call', { name: 'read_guide', arguments: { topic: 'taste' } });
    assert.match(guide.result.content[0].text, /^# Default taste/);
    const video = await request('tools/call', { name: 'read_guide', arguments: { topic: 'video' } });
    assert.match(video.result.content[0].text, /^# Simple video editing/);
    const missing = await request('tools/call', { name: 'check', arguments: { project: '/definitely/not/a/project' } });
    assert.equal(missing.result.isError, true);
    assert.match(missing.result.content[0].text, /not a Mografy project/);
    assert.equal((await request('nope/method')).error.code, -32601);

  } finally {
    await close();
  }
});

test('timeline_edit merges neighbouring shots one level deep and adds subtitles in one write', async () => {
  const root = await mkdtemp(join(tmpdir(), 'mografy-mcp-merge-')), dir = join(root, 'film');
  await cp(TEMPLATE_DIR, dir, { recursive: true });
  const scene = join(dir, 'scenes/main.ts');
  await writeFile(scene, (await readFile(scene, 'utf8')).replace("background: '#f4f3ef' }", "background: '#f4f3ef', shots: [{ end: 1, title: 'S01 A' }, { end: 2, title: 'S02 B' }, { end: 3, title: 'S03 C' }] }"));
  const config = JSON.parse(await readFile(join(dir, 'mografy.json'), 'utf8'));
  await writeFile(join(dir, 'mografy.json'), JSON.stringify({ ...config, review: { ...config.review, transitions: [{ name: 'S01 → S02', start: 0.8, end: 1.2 }] } }, null, 2));
  await writeFile(join(dir, 'scenes/timeline.json'), JSON.stringify({ shy: ['shot-3'] }));
  const onDisk = async () => JSON.parse(await readFile(join(dir, 'scenes/timeline.json'), 'utf8'));
  const { request, close } = mcp();
  const call = async (name: string, args: Record<string, unknown>) => (await request('tools/call', { name, arguments: { project: dir, ...args } })).result;
  try {
    await request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
    const read = await call('timeline_read', {});
    assert.ok(!read.isError, read.content[0].text);
    assert.deepEqual(read.structuredContent.layers.map((l: { id: string }) => l.id), ['shot-1', 'shot-2', 'shot-3']);
    assert.match(read.content[0].text, /Transitions \(1; read only[\s\S]*1\. "S01 → S02" 0\.8s–1\.2s/);
    assert.match(read.content[0].text, /shot layers/);
    // Shot layers merge only with their neighbours.
    const apart = await call('timeline_edit', { ops: [{ op: 'segment_create', layers: ['shot-1', 'shot-3'] }] });
    assert.equal(apart.isError, true);
    assert.match(apart.content[0].text, /Op 1: shots merge only with their neighbours/);
    const merged = await call('timeline_edit', { ops: [{ op: 'segment_create', name: 'S01–S02', layers: ['shot-1', 'shot-2'] }] });
    assert.ok(!merged.isError, merged.content[0].text);
    assert.deepEqual((await onDisk()).segments.map((x: { id: string; layers: string[] }) => [x.id, x.layers]), [['seg1', ['shot-1', 'shot-2']]]);
    // One level: no segment and no layer already in one is merged again, also within one call.
    for (const layers of [['seg1', 'shot-3'], ['shot-2', 'shot-3']]) {
      const again = await call('timeline_edit', { ops: [{ op: 'segment_create', layers }] });
      assert.equal(again.isError, true);
      assert.match(again.content[0].text, /one level/);
    }
    const chained = await call('timeline_edit', { ops: [{ op: 'segment_dissolve', id: 'seg1' }, { op: 'segment_create', layers: ['shot-3'] }, { op: 'segment_create', layers: ['shot-2', 'shot-3'] }] });
    assert.equal(chained.isError, true);
    assert.match(chained.content[0].text, /Op 3: shot-3 is already in segment/);
    // Split back into shots.
    const split = await call('timeline_edit', { ops: [{ op: 'segment_dissolve', id: 'seg1' }] });
    assert.ok(!split.isError, split.content[0].text);
    assert.deepEqual((await onDisk()).segments ?? [], []);
    // A whole film's subtitles in one op and one write; deleting the batch undoes it.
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

test('timeline_read and timeline_edit group layers and place video clips in scenes/timeline.json', async () => {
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
    const shots = await call('timeline_edit', { ops: [{ op: 'segment_create', by_shots: true }], dryRun: true });
    assert.match(shots.content[0].text, /\+ segment seg1 "S01 In"[\s\S]*\+ segment seg2 "S02 Out"/);
    assert.match(read.content[0].text, /assets\/talk\.mp4 video \(length unreadable: give to\)/);
    assert.match(read.content[0].text, /assets\/real\.mp4 video 3s/);
    // A probed length is video_add's default end, and no clip may run past it.
    const whole = await call('timeline_edit', { ops: [{ op: 'video_add', file: 'real.mp4', start: 0, from: 1 }], dryRun: true });
    assert.match(whole.content[0].text, /file 1s–3s/);
    const past = await call('timeline_edit', { ops: [{ op: 'video_add', file: 'real.mp4', start: 0, to: 5 }], dryRun: true });
    assert.equal(past.isError, true);
    assert.match(past.content[0].text, /3s long/);
    const ops = [{ op: 'segment_create', name: 'All', layers: layers.map(l => l.id) }, { op: 'video_add', file: 'talk.mp4', start: 0, to: 2 }];
    const dry = await call('timeline_edit', { ops, dryRun: true });
    assert.ok(!dry.isError, dry.content[0].text);
    assert.match(dry.content[0].text, /\+ segment seg1 "All"/);
    const onDisk = () => readFile(join(dir, 'scenes/timeline.json'), 'utf8').catch(() => '');
    assert.doesNotMatch(await onDisk(), /segments/, 'a dry run writes nothing');
    const overlap = await call('timeline_edit', { ops: [...ops, { op: 'video_add', file: 'talk.mp4', start: 1, to: 2 }] });
    assert.equal(overlap.isError, true);
    assert.match(overlap.content[0].text, /Op 3: .*overlap c1/);
    const done = await call('timeline_edit', { ops });
    assert.ok(!done.isError, done.content[0].text);
    const file = JSON.parse(await onDisk());
    assert.equal(file.segments[0].name, 'All');
    assert.deepEqual(file.video, [{ id: 'c1', file: 'assets/talk.mp4', from: 0, to: 2, start: 0, volume: 1, track: 'v1' }]);
    const again = await call('timeline_read', {});
    assert.match(again.content[0].text, /- seg1 "All"/);
    assert.match(again.content[0].text, /c1 assets\/talk\.mp4 file 0s–2s at 0s–2s track v1/);

    // Shot markers, rows folded out of the list and segment colours round-trip; parts and video stay as they were.
    await mkdir(join(dir, 'scenes/parts'), { recursive: true });
    await writeFile(join(dir, 'scenes/parts/dot.ts'), "import type { FrameContext } from '@mografy/runtime';\nexport function renderFrame(ctx: FrameContext) { ctx.canvas.fillRect(0, 0, 10, 10); }\n");
    const part = { id: 'dot-1', component: 'dot', name: 'Dot', in: 0.5, out: 1.5 };
    const withPart = { ...JSON.parse(await onDisk()), parts: [part] };
    withPart.segments.push({ id: 'seg9', name: 'Dot', layers: ['dot-1'], in: 0.5, out: 1.5 });
    await writeFile(join(dir, 'scenes/timeline.json'), JSON.stringify(withPart, null, 2));
    const v2 = await call('timeline_edit', { ops: [
      { op: 'shot_set', index: 0, end: 1.5 }, { op: 'shy_set', ids: ['seg1', 'dot-1'], shy: true }, { op: 'segment_colour', id: 'seg1', colour: '#C2668A' },
    ] });
    assert.ok(!v2.isError, v2.content[0].text);
    const after = JSON.parse(await onDisk());
    // This film has no layers of its own: the shot marker moves the boundary between its two shot layers, as the editor does.
    assert.deepEqual([after.layers['shot-1'].out, after.layers['shot-2'].in], [1.5, 1.5]);
    assert.equal(after.shots, undefined);
    assert.deepEqual(after.shy, ['seg1', 'dot-1']);
    assert.equal(after.segments.find((x: { id: string }) => x.id === 'seg1').colour, '#c2668a');
    assert.deepEqual(after.parts, [part]);
    assert.deepEqual(after.video, file.video);
    assert.deepEqual(after.segments.find((x: { id: string }) => x.id === 'seg9'), withPart.segments.find((x: { id: string }) => x.id === 'seg9'));
    const shown = (await call('timeline_read', {})).content[0].text;
    assert.match(shown, /0\. S01 In 0s–1\.5s/);
    assert.match(shown, /- seg1 "All" .*colour #c2668a.*從清單收起/);
    assert.match(shown, /dot-1 dot "Dot" 0\.5s–1\.5s/);
    const bad = await call('timeline_edit', { ops: [{ op: 'shot_set', index: 0, end: 9 }] });
    assert.equal(bad.isError, true);
    assert.match(bad.content[0].text, /must end between/);
    // An audio clip goes through the same write; the folded rows and segment colours stay.
    await writeFile(join(dir, 'assets/hit.wav'), 'not really a sound');
    const sound = await call('timeline_edit', { ops: [{ op: 'audio_add', file: 'hit.wav', start: 0.5, to: 1, volume: 0.5 }] });
    assert.ok(!sound.isError, sound.content[0].text);
    const withSound = JSON.parse(await onDisk());
    assert.deepEqual(withSound.audio, [{ id: 'au1', file: 'assets/hit.wav', from: 0, to: 1, start: 0.5, volume: 0.5, track: 'a1' }]);
    assert.deepEqual(withSound.shy, ['seg1', 'dot-1']);
  } finally {
    await close();
    await rm(root, { recursive: true, force: true });
  }
});
