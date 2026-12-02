import type { Layer, TextSpec } from './types.ts';

export const LINE_HEIGHT = 1.3;
export const lineHeightOf = (t: TextSpec) => (t.lineHeight && t.lineHeight > 0 ? t.lineHeight : LINE_HEIGHT);
/** Each line of a text layer with the y of its centre, the block centred in a box `h` tall. */
export function textLines(l: Layer, h: number): { s: string; y: number }[] {
  const t = l.text!, lines = t.content.split('\n'), lh = t.size * lineHeightOf(t);
  const top = h / 2 - (lines.length * lh) / 2 + lh / 2;
  return lines.map((s, i) => ({ s, y: top + i * lh }));
}
