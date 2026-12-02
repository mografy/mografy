export type RGBA = [number, number, number, number];

/** '#rgb', '#rrggbb', '#rrggbbaa' or 'transparent' / 'none' → 0..1 channels. */
export function parseColor(c: string): RGBA {
  const s = c.trim().toLowerCase();
  if (s === 'none' || s === 'transparent' || s === '') return [0, 0, 0, 0];
  let h = s.startsWith('#') ? s.slice(1) : s;
  if (h.length === 3 || h.length === 4) h = [...h].map(ch => ch + ch).join('');
  const n = (i: number) => parseInt(h.slice(i, i + 2), 16) / 255;
  if (!/^[0-9a-f]{6}([0-9a-f]{2})?$/.test(h)) return [0, 0, 0, 1];
  return [n(0), n(2), n(4), h.length === 8 ? n(6) : 1];
}

const hex2 = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0');
export function formatColor([r, g, b, a]: RGBA): string {
  if (a <= 0) return 'transparent';
  return `#${hex2(r)}${hex2(g)}${hex2(b)}${a >= 1 ? '' : hex2(a)}`;
}

export function mixColor(a: string, b: string, p: number): string {
  if (a === b) return a;
  const x = parseColor(a), y = parseColor(b);
  // Fading from/to transparent keeps the visible colour instead of passing through black.
  if (x[3] === 0) { x[0] = y[0]; x[1] = y[1]; x[2] = y[2]; }
  if (y[3] === 0) { y[0] = x[0]; y[1] = x[1]; y[2] = x[2]; }
  return formatColor([0, 1, 2, 3].map(i => x[i]! + (y[i]! - x[i]!) * p) as RGBA);
}

/** A text colour that reads on `background`: near-black on light or transparent, white on dark. */
export function inkOn(background: string): string {
  const [r, g, b, a] = parseColor(background);
  return a < 0.5 || r * 0.3 + g * 0.59 + b * 0.11 > 0.45 ? '#18181b' : '#ffffff';
}
