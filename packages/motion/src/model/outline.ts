// Text → outlines. Lays a text layer out the way the canvas draws it (lines centred on the box,
// `middle` baseline, letter spacing after every character) and returns its glyphs as one path.
// The font is anything with opentype.js's shape, so tests can pass a parsed font file.
import { textLines } from './text.ts';
import type { Layer } from './types.ts';

export interface OutlineGlyph { index: number; advanceWidth?: number; getPath(x: number, y: number, size: number): { toPathData(decimals?: number): string } }
export interface OutlineFont {
  unitsPerEm: number; ascender: number; descender: number;
  charToGlyph(c: string): OutlineGlyph;
  getKerningValue?(a: OutlineGlyph, b: OutlineGlyph): number;
}

/** Which characters none of the fonts can draw (spaces and line breaks never count). */
export function missingChars(text: string, fonts: OutlineFont[]): string[] {
  const out = new Set<string>();
  for (const ch of text) if (!/\s/.test(ch) && !fonts.some(f => f.charToGlyph(ch).index > 0)) out.add(ch);
  return [...out];
}

/**
 * The text of `l` as SVG path data in the layer's own box (0..w × 0..h).
 * `fonts[0]` is the layer's font; later fonts fill in characters it lacks (for example Chinese in a Latin font).
 */
export function textOutlineD(l: Layer, w: number, h: number, fonts: OutlineFont[]): string {
  const t = l.text!, size = t.size, spacing = t.spacing ?? 0;
  if (!fonts.length) throw new Error('No font to outline with');
  const pick = (ch: string) => fonts.find(f => f.charToGlyph(ch).index > 0) ?? fonts[0]!;
  // Canvas `middle`: the middle of the em box, which sits (ascent + descent) / 2 above the baseline.
  const mid = (f: OutlineFont) => ((f.ascender + f.descender) / 2 / f.unitsPerEm) * size;
  const base = fonts[0]!;
  const parts: string[] = [];
  for (const ln of textLines(l, h)) {
    const chars = [...ln.s];
    const run = chars.map(ch => { const f = pick(ch); return { f, g: f.charToGlyph(ch) }; });
    const adv = run.map((r, i) => {
      const a = ((r.g.advanceWidth ?? 0) / r.f.unitsPerEm) * size;
      const next = run[i + 1];
      const kern = next && next.f === r.f && r.f.getKerningValue ? (r.f.getKerningValue(r.g, next.g) / r.f.unitsPerEm) * size : 0;
      return a + kern + spacing;
    });
    const width = adv.reduce((s, a) => s + a, 0);
    let x = t.align === 'left' ? 0 : t.align === 'right' ? w - width : w / 2 - width / 2;
    const y = ln.y + mid(base);
    run.forEach((r, i) => {
      const d = r.g.getPath(x, y, size).toPathData(3);
      if (d) parts.push(d);
      x += adv[i]!;
    });
  }
  return parts.join(' ');
}
