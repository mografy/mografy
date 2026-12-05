// The subtitle row: subtitles the editor places in scenes/timeline.json (`captions`), edited with core's caption
// ops, the same ones the MCP's timeline_edit uses. A failed op leaves the state as it was and says why.
import type { Caption, CaptionStyle } from '@mografy/core';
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
 * Enter while typing: the text before the caret stays, the rest becomes the next subtitle. Time splits in the same
 * proportion as the text, so each half keeps about as long per character.
 */
export function splitCaption(s: TimelineState, id: string, text: string, caret: number): OpResult & { id?: string | undefined } {
  const c = captionsOf(s).find(x => x.id === id);
  const head = text.slice(0, caret).trim(), tail = text.slice(caret).trim();
  if (!c || !head || !tail) return { state: s, changes: [], error: 'nothing to split' };
  const at = Math.round((c.in + (c.out - c.in) * Math.min(.9, Math.max(.1, caret / text.length))) * 1e4) / 1e4;
  const before = new Set(captionsOf(s).map(x => x.id));
  const r = runOps(s, [{ op: 'caption_set', id, text: head }, { op: 'caption_split', id, at, text: tail }]);
  return { ...r, id: captionsOf(r.state).find(x => !before.has(x.id))?.id };
}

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
