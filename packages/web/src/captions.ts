// Subtitles: the ones placed in scenes/timeline.json (`captions`), edited from each shot's panel with core's caption
// ops, the same ones the MCP's timeline_edit uses. A failed op leaves the state as it was and says why.
import type { Caption, CaptionStyle, ParameterValues, Snapshot, TimelineLayer } from '@mografy/core';
import { runOps } from './timeline-ops.js';
import type { OpResult } from './timeline-ops.js';
import type { TimelineState } from './timeline-edit.js';

/** A new subtitle lasts this long, or up to the next one or the film's end. */
export const CAPTION_LENGTH = 2;
const MIN = 1 / 30;

export const captionsOf = (s: TimelineState | null | undefined): Caption[] => s?.edits.captions ?? [];

/** Add a subtitle at `at`; it ends CAPTION_LENGTH later, before the next subtitle, or at the film's end. */
export function addCaption(s: TimelineState, at: number, duration: number, text: string): OpResult & { id?: string | undefined } {
  const next = captionsOf(s).filter(c => c.in > at + MIN).sort((a, b) => a.in - b.in)[0];
  const end = Math.min(at + CAPTION_LENGTH, duration, next ? next.in : Infinity);
  if (end - at < MIN) return { state: s, changes: [], error: 'no room' };
  const before = new Set(captionsOf(s).map(c => c.id));
  const r = runOps(s, [{ op: 'caption_add', text, in: at, out: end }]);
  return { ...r, id: captionsOf(r.state).find(c => !before.has(c.id))?.id };
}
export const setCaption = (s: TimelineState, id: string, change: { text?: string; in?: number; out?: number }) => runOps(s, [{ op: 'caption_set', id, ...change }]);
export const deleteCaption = (s: TimelineState, id: string) => runOps(s, [{ op: 'caption_delete', id }]);
export const styleCaptions = (s: TimelineState, change: Partial<CaptionStyle>) => runOps(s, [{ op: 'caption_style', ...change }]);

/**
 * Paste several lines: one subtitle per line, spread evenly over `span` (the shot being typed in), replacing the
 * subtitles already inside it. Empty lines are skipped.
 */
export function pasteCaptions(s: TimelineState, lines: readonly string[], span: { in: number; out: number }): OpResult {
  const list = lines.map(x => x.trim()).filter(Boolean);
  if (!list.length) return { state: s, changes: [], error: 'nothing to paste' };
  const step = (span.out - span.in) / list.length;
  const inside = captionsOf(s).filter(c => c.in >= span.in - 1e-6 && c.in < span.out - 1e-6);
  return runOps(s, [
    ...inside.map(c => ({ op: 'caption_delete', id: c.id })),
    ...list.map((text, i) => ({ op: 'caption_add', text, in: Math.round((span.in + step * i) * 1e4) / 1e4, out: Math.round((span.in + step * (i + 1)) * 1e4) / 1e4 })),
  ]);
}

/**
 * The shot a time belongs to, by the shots' end times: the first shot that ends after it, or the last shot for a
 * time past every cut. -1 when the film has no shots. A subtitle belongs to the shot its start falls in, so one that
 * crosses a cut stays with the shot it starts in.
 */
export function shotIndexAt(ends: readonly number[], time: number): number {
  if (!ends.length) return -1;
  const i = ends.findIndex(e => time < e - 1e-6);
  return i < 0 ? ends.length - 1 : i;
}

/** Shot `index`'s subtitles in time order (with no shots, index -1 holds them all). */
export const captionsInShot = (captions: readonly Caption[], ends: readonly number[], index: number): Caption[] =>
  captions.filter(c => shotIndexAt(ends, c.in) === index).sort((a, b) => a.in - b.in);

/**
 * Where a new subtitle typed into a shot starts: at `at` when that is inside the shot and no subtitle plays there,
 * else right after the shot's last subtitle, else at the shot's start. null when the shot has no room left.
 */
export function freeTimeIn(captions: readonly Caption[], span: { in: number; out: number }, at?: number): number | null {
  const busy = (x: number) => captions.some(c => x >= c.in - 1e-6 && x < c.out - 1e-6) || captions.some(c => c.in > x && c.in - x < MIN);
  const mine = captions.filter(c => c.in >= span.in - 1e-6 && c.in < span.out - 1e-6);
  const after = mine.length ? Math.max(...mine.map(c => c.out)) : undefined;
  for (const x of [at, after, span.in]) {
    if (x === undefined || x < span.in - 1e-6 || x > span.out - MIN) continue;
    const v = Math.round(x * 1e4) / 1e4;
    if (!busy(v)) return v;
  }
  return null;
}

/** The scene's own subtitles (string parameters with the subtitle role), timed by the layer that shows each. */
export function sceneSubtitles(snapshot: Snapshot | null, layers: readonly TimelineLayer[], values: ParameterValues) {
  return Object.entries(snapshot?.scene?.params ?? {}).filter(([, d]) => d.type === 'string' && d.role === 'subtitle').flatMap(([id, d]) => {
    const l = layers.find(x => x.base === x.id && x.subtitles.includes(id)) ?? layers.find(x => x.subtitles.includes(id));
    return l ? [{ id, name: d.name, in: l.in, out: l.out, text: String(values[id] ?? d.default ?? ''), def: String(d.default ?? '') }] : [];
  }).sort((a, b) => a.in - b.in);
}
