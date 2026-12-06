import assert from 'node:assert/strict';
import test from 'node:test';
import { timelineEditsSchema } from '@mografy/core';
import type { TimelineLayer } from '@mografy/core';
import { captionAt, wrapCaption } from '@mografy/runtime';
import { addCaption, captionsOf, deleteCaption, pasteCaptions, splitCaption, styleCaptions } from '../src/captions.ts';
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

test('Enter splits at the caret: time follows the share of the text, the tail becomes the next subtitle', () => {
  const a = addCaption(empty(), 0, 20, '你是不是也這樣一被貼上標籤');
  const r = splitCaption(a.state, a.id!, '你是不是也這樣一被貼上標籤', 7);
  assert.equal(r.error, undefined);
  const list = captionsOf(r.state);
  assert.deepEqual(list.map(c => c.text), ['你是不是也這樣', '一被貼上標籤']);
  assert.equal(list[0]!.out, list[1]!.in);
  assert.equal(list[1]!.id, r.id);
  assert.ok(Math.abs(list[0]!.out - 2 * 7 / 13) < 1e-3);
  assert.equal(splitCaption(a.state, a.id!, '你好', 2).error, 'nothing to split');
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
