// Paints: what a fill or a stroke is made of. A paint is stored as a short string so it can sit in a
// keyframe like any colour:
//   '#2dd4bf'                                        a solid colour ('transparent' = none)
//   'linear(0.5 0 0.5 1, #ffffff 0, #000000 1)'      a gradient: two handles in box units (0..1), then stops
//   '#0f172a | linear(…)'                            a stack, bottom layer first
// Gradient kinds: linear, radial (a = centre, b = edge), angular (a = centre, b = start direction), diamond.
import { formatColor, mixColor, parseColor, type RGBA } from './color.ts';

export type GradientType = 'linear' | 'radial' | 'angular' | 'diamond';
export interface Stop { at: number; color: string }
export interface Gradient { type: GradientType; a: [number, number]; b: [number, number]; stops: Stop[] }
export interface Solid { type: 'solid'; color: string }
export type Paint = Solid | Gradient;

export const GRADIENT_TYPES: GradientType[] = ['linear', 'radial', 'angular', 'diamond'];
export const GRADIENT_LABELS: Record<GradientType, string> = { linear: 'Linear', radial: 'Radial', angular: 'Angular', diamond: 'Diamond' };

const n4 = (v: number) => +v.toFixed(4);
const isPlain = (s: string) => (s.charCodeAt(0) === 35 /* # */ && s.length <= 9) || s === 'transparent' || s === 'none' || s === '';

const cache = new Map<string, Paint[]>();
const GRAD = /^(linear|radial|angular|diamond)\(([^,]*),(.*)\)$/;

function parseOne(src: string): Paint | null {
  const s = src.trim();
  if (!s) return null;
  const m = GRAD.exec(s);
  if (!m) return { type: 'solid', color: s === 'none' ? 'transparent' : s };
  const g = m[2]!.trim().split(/\s+/).map(Number);
  const stops: Stop[] = [];
  for (const part of m[3]!.split(',')) {
    const [c, at] = part.trim().split(/\s+/);
    if (c) stops.push({ color: c, at: Math.min(1, Math.max(0, Number(at ?? 0) || 0)) });
  }
  if (stops.length === 0) return null;
  if (stops.length === 1) stops.push({ ...stops[0]!, at: 1 });
  stops.sort((x, y) => x.at - y.at);
  const f = (i: number, d: number) => (Number.isFinite(g[i]) ? g[i]! : d);
  return { type: m[1] as GradientType, a: [f(0, 0.5), f(1, 0)], b: [f(2, 0.5), f(3, 1)], stops };
}

/** The layers of a paint string, bottom first. Unknown text reads as a solid colour, an empty string as nothing. */
export function parsePaints(s: string): Paint[] {
  let p = cache.get(s);
  if (p) return p;
  p = isPlain(s) ? (s === '' ? [] : [{ type: 'solid', color: s === 'none' ? 'transparent' : s }]) : s.split('|').map(parseOne).filter((x): x is Paint => !!x);
  if (cache.size > 4000) cache.clear();
  cache.set(s, p);
  return p;
}

export function formatPaint(p: Paint): string {
  if (p.type === 'solid') return p.color;
  return `${p.type}(${n4(p.a[0])} ${n4(p.a[1])} ${n4(p.b[0])} ${n4(p.b[1])}, ${p.stops.map(s => `${s.color} ${n4(s.at)}`).join(', ')})`;
}
export function formatPaints(ps: Paint[]): string {
  if (ps.length === 0) return 'transparent';
  return ps.map(formatPaint).join(' | ');
}

export const isSolidPaint = (s: string) => isPlain(s);
const alphaOf = (c: string) => parseColor(c)[3];
/** True when nothing would be drawn. */
export function paintIsEmpty(s: string): boolean {
  if (isPlain(s)) return s === '' || s === 'transparent' || s === 'none' || alphaOf(s) === 0;
  return parsePaints(s).every(p => (p.type === 'solid' ? alphaOf(p.color) === 0 : p.stops.every(st => alphaOf(st.color) === 0)));
}
export const hasGradient = (s: string) => !isPlain(s) && parsePaints(s).some(p => p.type !== 'solid');
export const hasPaintType = (s: string, types: GradientType[]) => !isPlain(s) && parsePaints(s).some(p => p.type !== 'solid' && types.includes(p.type));

/** One colour that stands for the paint: swatches, thumbnails and formats that only know solid colours. */
export function paintColor(s: string): string {
  if (isPlain(s)) return s === '' || s === 'none' ? 'transparent' : s;
  const ps = parsePaints(s);
  for (let i = ps.length - 1; i >= 0; i--) {
    const p = ps[i]!;
    if (p.type === 'solid') { if (alphaOf(p.color) > 0) return p.color; continue; }
    return gradientColorAt(p, 0.5);
  }
  return 'transparent';
}

export function gradientColorAt(g: Gradient, at: number): string {
  const st = g.stops;
  if (at <= st[0]!.at) return st[0]!.color;
  for (let i = 1; i < st.length; i++) {
    const a = st[i - 1]!, b = st[i]!;
    if (at <= b.at) return mixColor(a.color, b.color, (at - a.at) / Math.max(1e-6, b.at - a.at));
  }
  return st[st.length - 1]!.color;
}

export const defaultGradient = (type: GradientType, from = '#2dd4bf', to = '#6366f1'): Gradient =>
  type === 'linear' ? { type, a: [0.5, 0], b: [0.5, 1], stops: [{ at: 0, color: from }, { at: 1, color: to }] }
    : type === 'angular' ? { type, a: [0.5, 0.5], b: [1, 0.5], stops: [{ at: 0, color: from }, { at: 0.5, color: to }, { at: 1, color: from }] }
      : { type, a: [0.5, 0.5], b: [1, 0.5], stops: [{ at: 0, color: from }, { at: 1, color: to }] };

/** A CSS background that looks like the paint (for swatches; angular and diamond are approximated). */
export function paintCss(s: string): string {
  const ps = parsePaints(s);
  if (!ps.length) return 'transparent';
  const one = (p: Paint): string => {
    if (p.type === 'solid') return `linear-gradient(${p.color}, ${p.color})`;
    const stops = p.stops.map(st => `${st.color} ${n4(st.at * 100)}%`).join(', ');
    if (p.type === 'linear') return `linear-gradient(${n4((Math.atan2(p.b[1] - p.a[1], p.b[0] - p.a[0]) * 180) / Math.PI + 90)}deg, ${stops})`;
    if (p.type === 'angular') return `conic-gradient(from ${n4((Math.atan2(p.b[1] - p.a[1], p.b[0] - p.a[0]) * 180) / Math.PI + 90)}deg at ${n4(p.a[0] * 100)}% ${n4(p.a[1] * 100)}%, ${stops})`;
    return `radial-gradient(circle at ${n4(p.a[0] * 100)}% ${n4(p.a[1] * 100)}%, ${stops})`;
  };
  // CSS paints the first background on top, we store the bottom layer first.
  return [...ps].reverse().map(one).join(', ');
}

// ── Mixing (keyframes) ───────────────────────────────────────────────────────
const lerp = (a: number, b: number, p: number) => a + (b - a) * p;

function withStops(g: Gradient, ats: number[]): Gradient {
  return { ...g, stops: ats.map(at => ({ at, color: gradientColorAt(g, at) })) };
}
function asGradient(solid: Solid, like: Gradient): Gradient {
  return { type: like.type, a: like.a, b: like.b, stops: like.stops.map(s => ({ at: s.at, color: solid.color })) };
}

function mixPaint(a: Paint, b: Paint, p: number): Paint {
  if (a.type === 'solid' && b.type === 'solid') return { type: 'solid', color: mixColor(a.color, b.color, p) };
  let ga = a.type === 'solid' ? asGradient(a, b as Gradient) : a, gb = b.type === 'solid' ? asGradient(b, a as Gradient) : b;
  // Different kinds of gradient cannot blend into each other: switch half way.
  if (ga.type !== gb.type) return p < 0.5 ? a : b;
  if (ga.stops.length !== gb.stops.length || ga.stops.some((s, i) => Math.abs(s.at - gb.stops[i]!.at) > 1e-4)) {
    if (ga.stops.length === gb.stops.length) {
      // Same number of stops: each one slides to its partner.
      return { type: ga.type, a: [lerp(ga.a[0], gb.a[0], p), lerp(ga.a[1], gb.a[1], p)], b: [lerp(ga.b[0], gb.b[0], p), lerp(ga.b[1], gb.b[1], p)],
        stops: ga.stops.map((s, i) => ({ at: lerp(s.at, gb.stops[i]!.at, p), color: mixColor(s.color, gb.stops[i]!.color, p) })) };
    }
    const ats = [...new Set([...ga.stops, ...gb.stops].map(s => n4(s.at)))].sort((x, y) => x - y);
    ga = withStops(ga, ats); gb = withStops(gb, ats);
  }
  return { type: ga.type, a: [lerp(ga.a[0], gb.a[0], p), lerp(ga.a[1], gb.a[1], p)], b: [lerp(ga.b[0], gb.b[0], p), lerp(ga.b[1], gb.b[1], p)],
    stops: ga.stops.map((s, i) => ({ at: s.at, color: mixColor(s.color, gb.stops[i]!.color, p) })) };
}

/** Blend two paint strings. Plain colours take the fast path; stacks blend layer by layer. */
export function mixPaints(a: string, b: string, p: number): string {
  if (a === b) return a;
  if (isPlain(a) && isPlain(b)) return mixColor(a, b, p);
  if (p <= 0) return a;
  if (p >= 1) return b;
  const pa = parsePaints(a), pb = parsePaints(b), n = Math.max(pa.length, pb.length);
  const clear: Solid = { type: 'solid', color: 'transparent' };
  const out: Paint[] = [];
  for (let i = 0; i < n; i++) out.push(mixPaint(pa[i] ?? clear, pb[i] ?? clear, p));
  return formatPaints(out);
}

/** Colours used by a paint string. */
export function paintColors(s: string): string[] {
  const out: string[] = [];
  for (const p of parsePaints(s)) { if (p.type === 'solid') out.push(p.color); else for (const st of p.stops) out.push(st.color); }
  return out;
}

export const rgbaOf = (c: string): RGBA => parseColor(c);
export { formatColor };
