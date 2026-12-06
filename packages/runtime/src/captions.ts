// Subtitles from the editor's subtitle row (scenes/timeline.json `captions`), drawn over the whole film in one
// film-wide style. The build's scene wrapper calls drawCaptions after the scene, its components and its clips, so the
// player and every export draw them the same way. Pure function of time: nothing is kept between frames.
import { captionStyleOf } from '@mografy/core/timeline';
import type { Caption, CaptionStyle } from '@mografy/core';
import type { FrameContext } from './canvas.js';

/** Type size as a share of the film's shorter side. */
// One type size for every film: an old captionStyle.size is still read but no longer changes the size.
const SIZE = .045;
const FONT = '"Noto Sans TC", "PingFang TC", "Hiragino Sans", "Microsoft JhengHei", "Avenir Next", Figtree, system-ui, sans-serif';

/** The subtitle on screen at `time` (the later one where two overlap). */
export function captionAt(captions: readonly Caption[] | undefined, time: number): Caption | undefined {
  let best: Caption | undefined;
  // The wrapper passes the timeline file as written: a hand-edited entry that is not a subtitle is skipped.
  for (const c of Array.isArray(captions) ? captions : []) if (c && typeof c.text === 'string' && Number.isFinite(c.in) && Number.isFinite(c.out) && time >= c.in - 1e-9 && time < c.out - 1e-9 && (!best || c.in >= best.in)) best = c;
  return best;
}

/**
 * Break `text` into lines no wider than `max`: at the author's line breaks, then between words, and between any two
 * characters of Chinese or Japanese (which has no spaces). At most `lines` lines; the last one ends in … when cut.
 */
export function wrapCaption(text: string, max: number, lines: number, measure: (s: string) => number): string[] {
  const out: string[] = [];
  for (const para of text.split('\n')) {
    const tokens = para.match(/[⺀-鿿豈-﫿＀-￯][　-〿，．：；！？]*|\S+\s*|\s+/g) ?? [];
    let line = '';
    for (const token of tokens) {
      if (line && measure((line + token).trimEnd()) > max) { out.push(line.trimEnd()); line = token.trimStart(); }
      else line += token;
    }
    out.push(line.trimEnd());
  }
  if (out.length <= lines) return out;
  const kept = out.slice(0, lines);
  let last = kept[lines - 1]!;
  while (last.length > 1 && measure(`${last}…`) > max) last = last.slice(0, -1);
  kept[lines - 1] = `${last}…`;
  return kept;
}

/** Draw the subtitle on screen at `time`, if any, in the film's caption style. */
export function drawCaptions(ctx: FrameContext, captions: readonly Caption[] | undefined, style: Partial<CaptionStyle> | undefined, time: number) {
  // The player's live subtitles, while the editor changes them, win over the ones the build carries.
  const live = (ctx as { captions?: { captions?: readonly Caption[]; style?: Partial<CaptionStyle> } }).captions;
  if (live) { captions = live.captions; style = live.style; }
  const c = captionAt(captions, time);
  if (!c) return;
  const s = captionStyleOf(style), g = ctx.canvas, w = ctx.width, h = ctx.height;
  const size = Math.round(Math.min(w, h) * SIZE), lineHeight = size * 1.35, padX = size * .55;
  g.save();
  g.font = `500 ${size}px ${FONT}`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  const lines = wrapCaption(c.text, w * .84 - padX * 2, s.lines, t => g.measureText(t).width);
  const block = lines.length * lineHeight, margin = h * .075;
  const top = s.position === 'top' ? margin : h - margin - block;
  lines.forEach((line, i) => {
    const y = top + lineHeight * (i + .5);
    if (s.background && line) {
      const lw = g.measureText(line).width + padX * 2, bh = lineHeight - 2;
      g.fillStyle = 'rgba(0, 0, 0, .62)';
      g.beginPath(); g.roundRect(w / 2 - lw / 2, y - bh / 2, lw, bh, size * .18); g.fill();
    }
    if (!s.background) { g.lineJoin = 'round'; g.lineWidth = size * .16; g.strokeStyle = 'rgba(0, 0, 0, .75)'; g.strokeText(line, w / 2, y); }
    g.fillStyle = '#ffffff';
    g.fillText(line, w / 2, y);
  });
  g.restore();
}
