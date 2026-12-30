import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { findWorkspace, linkCode, linkFileName, openMotion, siteUrl } from '../src/commands/open.js';

let sandbox: string, server: Server, asked: string[] = [];
const kept = { MOGRAFY_HOME: process.env.MOGRAFY_HOME, MOGRAFY_SITE: process.env.MOGRAFY_SITE };
const animation = (fill: string, width = 1080) => JSON.stringify({ version: 1, name: '今天的心情', render: { fps: 60 }, motion: { v: 4, width, height: 1920, background: '#ffffff', mode: 'keyframes',
  layers: [{ id: 'a', name: 'Box', kind: 'rect', base: { x: 0, y: 0, w: 300, h: 300, fill } }], timeline: { duration: 3, fps: 60, loop: 'loop', tracks: {} } } });
// The site's side of the agreement: POST gives the file once, everything else is 410.
const links = new Map<string, string>([['Aaaaaaaaaaa1', animation('#ff0000')], ['Aaaaaaaaaaa2', animation('#00ff00')], ['Aaaaaaaaaaa3', animation('#00ff00', 9000)], ['Aaaaaaaaaaa4', '<html>']]);
before(async () => {
  sandbox = await realpath(await mkdtemp(join(tmpdir(), 'mografy-open-test-')));
  server = createServer((req, res) => {
    asked.push(`${req.method} ${req.url}`);
    const code = req.url!.slice(3), body = req.method === 'POST' ? links.get(code) : undefined;
    if (code === 'Busybusybusy') { res.writeHead(429).end(); return; }
    if (body === undefined) { res.writeHead(410, { 'content-type': 'application/json' }).end('{"error":"expired"}'); return; }
    links.delete(code);
    res.writeHead(200, { 'content-type': 'application/json', 'content-disposition': `attachment; filename="motion.mografy"; filename*=UTF-8''${encodeURIComponent('今天的心情.mografy')}` }).end(body);
  });
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
  process.env.MOGRAFY_HOME = join(sandbox, 'projects');
  process.env.MOGRAFY_SITE = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(async () => {
  for (const [key, value] of Object.entries(kept)) if (value === undefined) delete process.env[key]; else process.env[key] = value;
  await new Promise(done => server.close(done));
  await rm(sandbox, { recursive: true, force: true });
});

test('only links to mografy.app are Motion links', () => {
  for (const ok of ['mografy.app/o/7KqP2xAbCdEf', 'https://www.mografy.app/o/7KqP2xAbCdEf', ' https://mografy.app/o/7KqP2xAbCdEf/ ']) assert.equal(linkCode(ok), '7KqP2xAbCdEf');
  for (const no of ['http://mografy.app/o/7KqP2xAbCdEf', 'mografy.app.evil.com/o/7KqP2xAbCdEf', 'https://evil.com/mografy.app/o/7KqP2xAbCdEf', 'mografy.app/o/../../x', 'mografy.app/o/abc', 'projects/launch']) assert.equal(linkCode(no), undefined, no);
  assert.throws(() => siteUrl({ MOGRAFY_SITE: 'https://evil.com' }), /on this computer/);
  assert.equal(siteUrl({}), 'https://www.mografy.app');
});

test('the name from the site stays inside its folder', () => {
  const name = (value: string) => linkFileName(`attachment; filename*=UTF-8''${encodeURIComponent(value)}`);
  assert.equal(name('今天的心情.mografy'), '今天的心情.mografy');
  assert.equal(name('../../.ssh/keys.mografy'), 'ssh keys.mografy');
  assert.equal(name('..'), 'motion.mografy');
  assert.equal(linkFileName(null), 'motion.mografy');
  assert.equal(linkFileName('attachment; filename="Launch.mografy"'), 'Launch.mografy');
  assert.ok(Buffer.byteLength(name('字'.repeat(500))) < 255);
});

test('a link becomes a film once; the next link replaces its clip and keeps the rest', async () => {
  const dir = await openMotion(['mografy.app/o/Aaaaaaaaaaa1']);
  assert.equal(dir, join(sandbox, 'projects', '今天的心情'));
  assert.deepEqual(asked, ['POST /o/Aaaaaaaaaaa1']);
  await assert.rejects(openMotion(['mografy.app/o/Aaaaaaaaaaa1']), /has been used or is older than 10 minutes/);

  const file = join(dir, 'scenes/timeline.json'), timeline = JSON.parse(await readFile(file, 'utf8'));
  timeline.captions = [{ id: 'c1', start: 0, end: 1, text: '你好' }];
  await writeFile(file, JSON.stringify(timeline));
  assert.equal(await openMotion(['https://mografy.app/o/Aaaaaaaaaaa2']), dir);
  assert.match(await readFile(join(dir, 'clips/今天的心情.mografy'), 'utf8'), /#00ff00/);
  assert.equal(JSON.parse(await readFile(file, 'utf8')).captions[0].text, '你好');
  assert.deepEqual(await readdir(join(sandbox, 'projects')).then(names => names.filter(n => !n.startsWith('.'))), ['今天的心情']);
});

test('what goes wrong is said plainly, and a used-up download is kept', async () => {
  const failed = await openMotion(['mografy.app/o/Aaaaaaaaaaa3']).then(() => '', (error: Error) => error.message);
  assert.match(failed, /a film can be 2 to 7680 pixels/);
  const path = /kept in (.+)$/.exec(failed)![1]!;
  assert.match(await readFile(path, 'utf8'), /#00ff00/);
  await rm(join(path, '..'), { recursive: true });
  await assert.rejects(openMotion(['mografy.app/o/Aaaaaaaaaaa4']), /is not a Mografy Motion file/);
  await assert.rejects(openMotion(['mografy.app/o/Busybusybusy']), /Wait a minute/);
  await assert.rejects(openMotion([]), /Usage: mografy open/);
  await assert.rejects(openMotion(['https://evil.com/o/Aaaaaaaaaaa1']), /not a Mografy Motion link/);
  await assert.rejects(openMotion(['gone.mografy']), /was not found/);
  const site = process.env.MOGRAFY_SITE;
  process.env.MOGRAFY_SITE = 'http://127.0.0.1:9';
  await assert.rejects(openMotion(['mografy.app/o/Aaaaaaaaaaa9']), /Could not reach mografy.app/);
  process.env.MOGRAFY_SITE = site;
});

test('pasted outside the workspace, the film still goes to the workspace', async () => {
  const home = join(sandbox, 'home'), elsewhere = join(sandbox, 'elsewhere');
  await mkdir(join(home, 'mografy'), { recursive: true }); await mkdir(elsewhere, { recursive: true });
  await writeFile(join(home, 'mografy', 'mografy.workspace.json'), '{}');
  assert.equal(await findWorkspace(elsewhere, home), join(home, 'mografy'));
  // A workspace of another name, somewhere else, that was used last.
  const films = join(sandbox, 'my films'), state = join(home, '.mografy/installations/0123456789abcdef');
  await mkdir(join(films, 'projects/one'), { recursive: true }); await mkdir(state, { recursive: true });
  await writeFile(join(films, 'mografy.workspace.json'), '{}');
  await writeFile(join(state, 'recent.json'), JSON.stringify({ projects: [join(sandbox, 'deleted'), join(films, 'projects/one')] }));
  assert.equal(await findWorkspace(elsewhere, home), films);
});
