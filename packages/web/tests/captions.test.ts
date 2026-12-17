import assert from 'node:assert/strict';
import test from 'node:test';
import { timelineEditsSchema } from '@mografy/core';
import type { TimelineLayer } from '@mografy/core';
import { captionAlpha, captionAt, wrapCaption } from '@mografy/runtime';
import { addCaption, captionsInShot, captionsOf, deleteCaption, freeTimeIn, pasteCaptions, sceneSubtitles, setCaption, shotIndexAt, styleCaptions } from '../src/captions.ts';
import type { Snapshot } from '@mografy/core';
import type { TimelineState } from '../src/timeline-edit.ts';

const layer = (id: string, start: number, end: number): TimelineLayer => ({ id, base: id, name: id, in: start, out: end, enter: 'none', exit: 'none', hidden: false, locked: false, subtitles: [], edited: [] });
const empty = (): TimelineState => ({ layers: [layer('bg', 0, 20)], edits: {} });

test('a new subtitle lasts two seconds, stops at the next one, and needs room', () => {
  let s = empty();
  const a = addCaption(s, 5, 20, '後面'); s = a.state;
  const b = addCaption(s, 4, 20, '前面'); s = b.state;
  assert.deepEqual(captionsOf(s).map(c => [c.text, c.in, c.out]), [['前面', 4, 5], ['後面', 5, 7]]);
  assert.equal(addCaption(s, 20, 20, '尾巴').error, 'no room');
  assert.doesNotThrow(() => timelineEditsSchema.parse(s.edits));
});

test('pasting lines makes one subtitle each across the shot, replacing the ones inside it', () => {
  let s = addCaption(empty(), 1, 20, '舊的').state;
  s = addCaption(s, 12, 20, '下一鏡').state;
  const r = pasteCaptions(s, ['一', '', '二', '三 '], { in: 0, out: 9 });
  assert.deepEqual(captionsOf(r.state).map(c => [c.text, c.in, c.out]), [['一', 0, 3], ['二', 3, 6], ['三', 6, 9], ['下一鏡', 12, 14]]);
  assert.equal(pasteCaptions(s, ['', ' '], { in: 0, out: 9 }).error, 'nothing to paste');
});

test('one film-wide style, deletions, and the runtime picks and wraps what is on screen', () => {
  const a = addCaption(empty(), 0, 20, '字幕');
  const styled = styleCaptions(a.state, { size: 'l', background: false });
  assert.deepEqual(styled.state.edits.captionStyle, { position: 'bottom', size: 'l', background: false, lines: 2 });
  assert.equal(captionsOf(deleteCaption(styled.state, a.id!).state).length, 0);
  const list = captionsOf(a.state);
  assert.equal(captionAt(list, 1)?.text, '字幕');
  assert.equal(captionAt(list, 2), undefined);
  assert.equal(captionAt([{ id: 'x', text: 3, in: 0, out: 1 } as never], .5), undefined);
  // One unit per character: CJK breaks anywhere, Latin between words, the last kept line ends in … when cut.
  assert.deepEqual(wrapCaption('一二三四五六', 3, 2, s => s.length), ['一二三', '四五六']);
  assert.deepEqual(wrapCaption('one two three', 7, 2, s => s.length), ['one two', 'three']);
  assert.deepEqual(wrapCaption('一二三四五六七', 3, 2, s => s.length), ['一二三', '四五…']);
});

test('a subtitle belongs to the shot it starts in, also when it crosses the cut; past the last cut, the last shot', () => {
  const ends = [3, 6, 9];
  let s = empty();
  for (const [text, start, end] of [['開場', .5, 2], ['跨過剪接點', 2.5, 4], ['第二鏡', 4.2, 5.5], ['正好在剪接點', 6, 7], ['片尾之後', 9.5, 10]] as const) s = runAdd(s, text, start, end);
  const caps = captionsOf(s);
  assert.deepEqual(ends.map((_, i) => captionsInShot(caps, ends, i).map(c => c.text)), [['開場', '跨過剪接點'], ['第二鏡'], ['正好在剪接點', '片尾之後']]);
  assert.equal(shotIndexAt([], 4), -1, 'no shots: the film holds them');
  assert.deepEqual(captionsInShot(caps, [], -1).length, 5);
});

test('editing a line on the shot panel writes the text back to captions; a new line goes at the playhead or after the last', () => {
  let s = runAdd(empty(), '舊的', 1, 2);
  const id = captionsOf(s)[0]!.id;
  s = setCaption(s, id, { text: '新的文案' }).state;
  assert.deepEqual(s.edits.captions, [{ id, text: '新的文案', in: 1, out: 2 }]);
  assert.doesNotThrow(() => timelineEditsSchema.parse(s.edits));
  const caps = captionsOf(s), shot = { in: 0, out: 3 };
  assert.equal(freeTimeIn(caps, shot, .5), .5, 'the playhead, when free');
  assert.equal(freeTimeIn(caps, shot, 1.5), 2, 'inside a subtitle: after the shot\'s last one');
  assert.equal(freeTimeIn(caps, { in: 1, out: 2.01 }, 1), null, 'a full shot has no room');
  assert.equal(freeTimeIn([], { in: 3, out: 6 }), 3, 'an empty shot starts at its start');
});

test('the scene\'s own subtitles are timed by the layer that shows them and read their current value', () => {
  const snapshot = { scene: { params: { title: { type: 'string', role: 'subtitle', name: 'Title', default: 'Hello' }, colour: { type: 'color', default: '#fff' } } } } as unknown as Snapshot;
  const layers = [{ ...layer('s02', 4, 6), subtitles: ['title'] }];
  assert.deepEqual(sceneSubtitles(snapshot, layers, { title: '你好' }), [{ id: 'title', name: 'Title', in: 4, out: 6, text: '你好', def: 'Hello' }]);
  assert.equal(shotIndexAt([3, 6], sceneSubtitles(snapshot, layers, {})[0]!.in), 1);
});

function runAdd(s: TimelineState, text: string, start: number, end: number): TimelineState {
  const r = addCaption(s, start, 20, text); assert.equal(r.error, undefined, text);
  return setCaption(r.state, r.id!, { out: end }).state;
}

test('a subtitle fades in and out inside its own time, and not between two that touch', () => {
  const a = { id: 'a', text: '一', in: 1, out: 3 }, b = { id: 'b', text: '二', in: 3, out: 5 }, alone = [a], both = [a, b];
  assert.ok(captionAlpha(alone, a, 1) > 0 && captionAlpha(alone, a, 1) < .1);
  assert.equal(captionAlpha(alone, a, 1.2), 1); assert.equal(captionAlpha(alone, a, 2.8), 1);
  assert.ok(captionAlpha(alone, a, 2.97) < .2);
  assert.equal(captionAlpha(both, a, 2.99), 1); assert.equal(captionAlpha(both, b, 3), 1);
});
