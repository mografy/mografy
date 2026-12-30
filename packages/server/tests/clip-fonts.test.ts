import assert from 'node:assert/strict';
import test from 'node:test';
import { clipMadeFrom, withFonts } from '../src/clip-fonts.js';

const file = (text: object | undefined, more: object = {}) => Buffer.from(JSON.stringify({ version: 1, name: 'T', motion: { v: 4, layers: [text ? { id: 't', kind: 'text', text } : { id: 'r', kind: 'rect' }] }, ...more }));
/** Google Fonts with one family, "Anton", that has only weight 400, and the stand-in. */
const google = (asked: string[] = []) => async (url: string) => {
  asked.push(url);
  const u = new URL(url);
  if (u.hostname === 'fonts.gstatic.com') return new Response(u.pathname);
  const [family, axis] = u.searchParams.get('family')!.split(':');
  if (family !== 'Anton' && family !== 'Noto Sans TC') return new Response('', { status: 400 });
  if (family === 'Anton' && axis && axis !== 'wght@400') return new Response('', { status: 400 });
  return new Response(`src: url(https://fonts.gstatic.com/${encodeURIComponent(`${family}-${axis ?? ''}-${[...u.searchParams.get('text')!].length}`)}) format('truetype')`);
};

test('a file without fonts gets the letters it uses', async () => {
  const source = file({ content: '跑步 5 公里', font: 'Anton', weight: 700 }), { data, missing } = await withFonts(source, google());
  const { embed } = JSON.parse(data.toString());
  assert.deepEqual(missing, []);
  assert.deepEqual(embed.fonts.map((f: { family: string; weight: number }) => [f.family, f.weight]), [['Anton', 700], ['system-ui', 700]]);
  assert.match(Buffer.from(embed.fonts[0].src.split(',')[1], 'base64').toString(), /Anton-wght%40400/);
  assert.equal(clipMadeFrom(data, source), true);
  assert.equal(clipMadeFrom(data, file({ content: 'other', font: 'Anton' })), false);
});
test('more letters than an address holds come in several files', async () => {
  const many = Array.from({ length: 900 }, (_, i) => String.fromCodePoint(0x4e00 + i)).join('');
  assert.equal(JSON.parse((await withFonts(file({ content: many }), google())).data.toString()).embed.fonts.length, 3);
});
test('fonts of its own, or no text: the file is kept as it is and nothing is asked', async () => {
  const asked: string[] = [];
  for (const f of [file(undefined), file({ content: 'a' }, { embed: { fonts: [{ family: 'A', weight: 400, src: 'data:,' }] } })]) assert.equal((await withFonts(f, google(asked))).data, f);
  assert.deepEqual(asked, []);
});
test('a font Google does not have is named; offline the file still comes in', async () => {
  const f = file({ content: 'a', font: 'My Own' }), some = await withFonts(f, google());
  assert.deepEqual(some.missing, ['My Own']);
  assert.equal(clipMadeFrom(some.data, f), false);
  const none = await withFonts(f, async () => { throw new Error('offline'); });
  assert.equal(none.data, f); assert.deepEqual(none.missing.sort(), ['My Own', 'Noto Sans TC']);
});
test('fonts a one-time link brings stay, and only the others are fetched', async () => {
  const mine = { family: 'My Own', weight: 400, src: 'data:font/ttf;base64,AAEA' }, asked: string[] = [];
  const source = Buffer.from(JSON.stringify({ version: 1, embed: { fonts: [mine], uploaded: true }, motion: { v: 4, layers: [
    { id: 'a', kind: 'text', text: { content: 'Mine', font: 'My Own' } }, { id: 'b', kind: 'text', text: { content: 'Run', font: 'Anton' } }] } }));
  const { data, missing } = await withFonts(source, google(asked)), { embed } = JSON.parse(data.toString());
  assert.deepEqual(missing, []);
  assert.deepEqual(embed.fonts[0], mine);
  assert.deepEqual(embed.fonts.map((f: { family: string }) => f.family), ['My Own', 'system-ui', 'Anton']);
  assert.ok(!asked.some(u => u.includes('My')));
  assert.equal(clipMadeFrom(data, source), true);
  // The project's own copy is done: nothing is asked again.
  assert.equal((await withFonts(data, async () => { throw new Error('asked'); })).data, data);
});
