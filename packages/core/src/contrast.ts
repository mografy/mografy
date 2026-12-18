// Type set over a photograph must be read on every frame: the launch shots measure, as they draw, the contrast of each such
// line against the worst tenth of what lies under its glyphs (`trace().contrast`, launch.ts). A photograph that pushes in can
// bring a bright sky under a white headline halfway through a shot; this finds that frame.
import type { FrameTrace } from './pointer.js';

/** WCAG AA for type: 4.5 to 1. The shots aim at 4.8, so a push that brings a little light under the line still passes. */
export const CONTRAST = { least: 4.5 } as const;
export interface ContrastProblem { time: number; text: string; ratio: number }

/** Every line over a photograph that falls under the limit, once per line and stretch of frames, at its worst. */
export function contrastProblems(frames: readonly FrameTrace[], step: number): ContrastProblem[] {
  const out: ContrastProblem[] = [], open = new Map<string, ContrastProblem>();
  frames.forEach((f, i) => {
    const now = new Set<string>();
    for (const c of f.contrast ?? []) { if (c.ratio >= CONTRAST.least) continue; now.add(c.text); const was = open.get(c.text); if (!was) { const p = { time: Math.round(i * step * 100) / 100, text: c.text, ratio: c.ratio }; open.set(c.text, p); out.push(p); } else if (c.ratio < was.ratio) was.ratio = c.ratio; }
    for (const text of [...open.keys()]) if (!now.has(text)) open.delete(text);
  });
  return out;
}
export const CONTRAST_FIX = 'choose a calmer part of the photograph for the line (its `line` slot sits bottom left), a darker or lighter photograph, or fewer words so the line stays over the shade';
export const contrastWarnings = (list: readonly ContrastProblem[]) => list.map(p => `low-contrast at ${p.time.toFixed(2)}s: "${p.text}" stands at ${p.ratio.toFixed(1)}:1 over its photograph; limit ${CONTRAST.least}:1. ${CONTRAST_FIX[0]!.toUpperCase()}${CONTRAST_FIX.slice(1)}.`);
