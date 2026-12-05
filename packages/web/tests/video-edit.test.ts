import assert from 'node:assert/strict';
import test from 'node:test';
import { timelineEditsSchema, videoAt } from '@mografy/core';
import type { TimelineLayer } from '@mografy/core';
import { addClip, clipsOf, MIN_CLIP, moveClip, rippleDelete, setClipVolume, splitClip, trimClip } from '../src/video-edit.ts';
import type { TimelineState } from '../src/timeline-edit.ts';

const layer = (id: string, start: number, end: number): TimelineLayer => ({ id, base: id, name: id, in: start, out: end, enter: 'none', exit: 'none', hidden: false, locked: false, subtitles: [], edited: [] });
const empty = (): TimelineState => ({ layers: [layer('bg', 0, 20)], edits: { layers: { bg: { hidden: true } } } });
/** Three clips back to back: a 0–4 (file 1–5), b 4–7 (file 0–3), c 9–11 (file 2–4). */
function three() {
  let s = empty();
  const ids: string[] = [];
  for (const [file, start, length] of [['assets/a.mp4', 0, 4], ['assets/b.mp4', 4, 3], ['assets/c.mp4', 9, 2]] as const) {
    const r = addClip(s, file, start, length); s = r.state; ids.push(r.id!);
  }
  s = { ...s, edits: { ...s.edits, video: clipsOf(s).map((c, i) => i === 0 ? { ...c, from: 1, to: 5 } : i === 2 ? { ...c, from: 2, to: 4 } : c) } };
  return { s, ids };
}
/** What plays at each frame (30 fps) from 0 to 12 s: file and source time. */
const plays = (s: TimelineState) => Array.from({ length: 360 }, (_, k) => { const at = videoAt(clipsOf(s), k / 30); return at ? `${at.clip.file}@${at.time.toFixed(3)}/${at.clip.volume}` : '-'; });

test('a cut leaves what plays exactly as it was; both halves keep the file and the volume', () => {
  const { s, ids } = three();
  const quiet = setClipVolume(s, ids[0]!, 0.4);
  const cut = splitClip(quiet, ids[0]!, 2.5);
  assert.ok(cut.id);
  assert.deepEqual(plays(cut.state), plays(quiet));
  const [first, second] = clipsOf(cut.state).filter(c => c.file === 'assets/a.mp4');
  assert.deepEqual([first!.from, first!.to, first!.start, second!.from, second!.to, second!.start, second!.volume], [1, 3.5, 0, 3.5, 5, 2.5, 0.4]);
  assert.doesNotThrow(() => timelineEditsSchema.parse(cut.state.edits));
  // Outside a clip, or too close to its ends, nothing happens.
  assert.equal(splitClip(s, ids[0]!, 6).state, s);
  assert.equal(splitClip(s, ids[0]!, MIN_CLIP / 2).id, undefined);
});

test('ripple delete moves the later clips on the track up by the deleted length', () => {
  const { s, ids } = three();
  const gone = rippleDelete(s, ids[1]!);
  assert.deepEqual(clipsOf(gone).map(c => [c.id, c.start]), [[ids[0], 0], [ids[2], 6]]);
  // The first clip: everything after it moves up 4 s.
  assert.deepEqual(clipsOf(rippleDelete(s, ids[0]!)).map(c => [c.id, c.start]), [[ids[1], 0], [ids[2], 5]]);
  // A cut, then deleting the second half: the rest closes up to the cut.
  const cut = splitClip(s, ids[0]!, 1);
  assert.deepEqual(clipsOf(rippleDelete(cut.state, cut.id!)).map(c => [c.file, c.start]), [['assets/a.mp4', 0], ['assets/b.mp4', 1], ['assets/c.mp4', 6]]);
});

test('trimming stops at the ends of the source, at the neighbours and at the shortest clip', () => {
  const { s, ids } = three();
  const [a, b, c] = ids as [string, string, string];
  const clip = (st: TimelineState, id: string) => clipsOf(st).find(x => x.id === id)!;
  // c's left end: its source starts 2 s before, but b ends at 7.
  assert.deepEqual([clip(trimClip(s, c, 'in', 0), c).start, clip(trimClip(s, c, 'in', 0), c).from], [7, 0]);
  assert.deepEqual([clip(trimClip(s, c, 'in', 8), c).start, clip(trimClip(s, c, 'in', 8), c).from], [8, 1]);
  // a's left end cannot pass 0; its right end cannot pass b, nor the end of a 6 s source.
  assert.equal(clip(trimClip(s, a, 'in', -3), a).from, 1);
  assert.equal(clip(trimClip(s, a, 'out', 6), a).to, 5);
  assert.equal(clip(trimClip(s, c, 'out', 30, 5), c).to, 5);
  // Never shorter than one frame.
  const short = clip(trimClip(s, b, 'out', 0), b);
  assert.ok(Math.abs(short.to - short.from - MIN_CLIP) < 1e-3);
  // Trimming keeps the picture in place: what plays inside the kept part is unchanged.
  const trimmed = trimClip(s, a, 'in', 1.5);
  assert.deepEqual(plays(trimmed).slice(45, 120), plays(s).slice(45, 120));
});

test('a drop inside a clip goes after it and pushes the rest; moves stay between neighbours', () => {
  const { s, ids } = three();
  const dropped = addClip(s, 'assets/d.mp4', 5, 2);
  assert.deepEqual(clipsOf(dropped.state).map(c => [c.file, c.start]).sort((x, y) => x[1] as number - (y[1] as number)),
    [['assets/a.mp4', 0], ['assets/b.mp4', 4], ['assets/d.mp4', 7], ['assets/c.mp4', 9]]);
  const crowded = addClip(s, 'assets/d.mp4', 7, 3);
  assert.equal(clipsOf(crowded.state).find(c => c.id === ids[2])!.start, 10);
  assert.equal(clipsOf(moveClip(s, ids[2]!, 2)).find(c => c.id === ids[2])!.start, 7);
  assert.equal(clipsOf(moveClip(s, ids[2]!, 12)).find(c => c.id === ids[2])!.start, 12);
});
