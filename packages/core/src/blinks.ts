// `mografy check --motion` on a launch film: a word or a picture that stands there, is gone for a few frames and comes back.
// It is far too small for the mean change of a frame (`smoothness`) and for what a cut carries (`joins`), and it is seen at once.

/** One thing that was drawn, and how visible it was on every frame: one digit a frame, 0 (not there) to 9. */
export interface SeenThing { what: string; levels: string }

/**
 * there: from this level a thing can be seen. gone: at or under it, it cannot. before and after: the frames it has to stand
 * on both sides, so that things which only pass are left out. most: gone for longer than this, it went and came again.
 * rest: this share of what stood beside it has to stay meanwhile. A whole shot that leaves takes its words along, and the
 * same name in the next one is another thing.
 */
export const BLINK = { there: 6, gone: 3, before: 4, after: 3, most: 10, rest: .5 } as const;
export interface Blink { time: number; /** Frames it cannot be seen in full. */ frames: number; what: string[] }

/** Everything that goes and comes back, the things that do so together as one. */
export function blinks(seen: readonly SeenThing[], step: number): Blink[] {
  const out: (Blink & { from: number })[] = [], all = seen.map(s => Array.from(s.levels, Number));
  const stays = (from: number, to: number) => { let before = 0, left = 0; for (const v of all) if (v[from - 1]! >= BLINK.there) { before++; if (v.slice(from, to).every(n => n > BLINK.gone)) left++; } return left >= before * BLINK.rest; };
  for (const [n, { what }] of seen.entries()) {
    const v = all[n]!, there = (i: number) => v[i]! >= BLINK.there;
    for (let i = 1; i < v.length; i++) {
      if (there(i) || !there(i - 1)) continue;
      const from = i; while (i < v.length && !there(i)) i++;
      if (i >= v.length || i - from > BLINK.most || Math.min(...v.slice(from, i)) > BLINK.gone) continue;
      const stood = v.slice(Math.max(0, from - BLINK.before), from), back = v.slice(i, i + BLINK.after);
      if (stood.length < BLINK.before || back.length < BLINK.after || ![...stood, ...back].every(n => n >= BLINK.there) || !stays(from, i)) continue;
      const same = out.find(b => Math.abs(b.from - from) <= 3);
      if (same) { if (!same.what.includes(what)) same.what.push(what); same.frames = Math.max(same.frames, i - from); } else out.push({ from, time: Math.round(from * step * 100) / 100, frames: i - from, what: [what] });
    }
  }
  return out.sort((a, b) => a.from - b.from).map(({ time, frames, what }) => ({ time, frames, what }));
}
/** “Sourdough”, “8 left” and 3 more. */
export const blinkNames = (b: Blink) => { const list = b.what.slice(0, 2).map(w => w.startsWith('picture ') ? 'a picture' : `“${w}”`); return list.join(', ') + (b.what.length > 2 ? ` and ${b.what.length - 2} more` : ''); };
/** Warnings of `mografy check --motion`. */
export function blinkWarnings(list: readonly Blink[]): string[] {
  return list.length ? [`blink: ${list.map(b => `${blinkNames(b)} gone for ${b.frames} frame${b.frames > 1 ? 's' : ''} at ${b.time.toFixed(2)}s`).join('; ')}, then back. Keep the old one drawn until the new one covers it.`] : [];
}
