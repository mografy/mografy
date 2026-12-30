// The two facts a delivery needs from a font file: which characters it holds, and where Chrome puts its text lines.

/** Reads an uncompressed TrueType or OpenType file (`sfnt`). A table that is missing or unknown leaves its answer empty. */
export function fontFacts(file: Uint8Array): { characters: Set<number>; line: number | undefined } {
  const v = new DataView(file.buffer, file.byteOffset, file.byteLength), tables = new Map<string, number>(), characters = new Set<number>();
  for (let i = 0, n = v.getUint16(4); i < n; i++) {
    const at = 12 + i * 16;
    tables.set(String.fromCharCode(...file.subarray(at, at + 4)), v.getUint32(at + 8));
  }
  const cmap = tables.get('cmap');
  if (cmap !== undefined) for (let i = 0, n = v.getUint16(cmap + 2); i < n; i++) {
    const t = cmap + v.getUint32(cmap + 8 + i * 8), format = v.getUint16(t);
    if (format === 12) {
      for (let g = 0, groups = v.getUint32(t + 12); g < groups; g++) {
        const at = t + 16 + g * 12;
        for (let c = v.getUint32(at), last = v.getUint32(at + 4); c <= last; c++) characters.add(c);
      }
    } else if (format === 4) {
      const half = v.getUint16(t + 6);
      for (let s = 0; s < half; s += 2) {
        const last = v.getUint16(t + 14 + s), first = v.getUint16(t + 16 + half + s), delta = v.getUint16(t + 16 + half * 2 + s), range = t + 16 + half * 3 + s, offset = v.getUint16(range);
        for (let c = first; c <= last && c < 0xffff; c++) {
          const glyph = offset ? v.getUint16(range + offset + (c - first) * 2) : c;
          if (glyph && (glyph + delta & 0xffff)) characters.add(c);
        }
      }
    }
  }
  // Chrome's rule: the typographic height of OS/2, else the line height of hhea, as a part of the two together.
  const share = (at: number | undefined, up: number) => {
    if (at === undefined) return undefined;
    const above = v.getInt16(at + up), below = -v.getInt16(at + up + 2);
    return above > 0 && below >= 0 ? above / (above + below) : undefined;
  };
  return { characters, line: share(tables.get('OS/2'), 68) ?? share(tables.get('hhea'), 4) };
}
