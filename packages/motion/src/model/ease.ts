import { springs } from '@mografy/runtime';
import type { Ease } from './types.ts';

export type Bezier = [number, number, number, number];

/** After Effects' Easy Ease is 33 % influence on both sides. */
export const BEZIERS: Record<'linear' | 'in' | 'out' | 'inOut', Bezier> = {
  linear: [0, 0, 1, 1],
  in: [0.42, 0, 1, 1],
  out: [0, 0, 0.58, 1],
  inOut: [0.33, 0, 0.67, 1],
};

export const EASE_LABELS: Record<Exclude<Ease, Bezier>, string> = {
  linear: 'Linear', in: 'Ease in', out: 'Ease out', inOut: 'Ease in out', hold: 'Hold', spring: 'Spring',
  springOut: 'Spring out', springPop: 'Spring pop', springCamera: 'Camera spring',
};

export function cubicBezier([x1, y1, x2, y2]: Bezier): (p: number) => number {
  if (x1 === y1 && x2 === y2) return p => p;
  const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx;
  const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
  const sx = (u: number) => ((ax * u + bx) * u + cx) * u;
  const sy = (u: number) => ((ay * u + by) * u + cy) * u;
  const dx = (u: number) => (3 * ax * u + 2 * bx) * u + cx;
  return p => {
    if (p <= 0) return 0;
    if (p >= 1) return 1;
    let u = p;
    for (let i = 0; i < 6; i++) {
      const e = sx(u) - p, d = dx(u);
      if (Math.abs(e) < 1e-6) return sy(u);
      if (Math.abs(d) < 1e-6) break;
      u -= e / d;
    }
    let lo = 0, hi = 1;
    u = p;
    for (let i = 0; i < 24; i++) {
      const e = sx(u) - p;
      if (Math.abs(e) < 1e-6) break;
      if (e > 0) hi = u; else lo = u;
      u = (lo + hi) / 2;
    }
    return sy(u);
  };
}

const SPRING_END = 1 - Math.exp(-7) * Math.cos(11);
/** A bouncy arrival (about 16 % overshoot) that lands exactly on 1 at p = 1. */
export const springEase = (p: number) => (p <= 0 ? 0 : p >= 1 ? 1 : (1 - Math.exp(-7 * p) * Math.cos(11 * p)) / SPRING_END);

const cache = new Map<string, (p: number) => number>();
export function easeFn(e: Ease): (p: number) => number {
  if (e === 'hold') return p => (p >= 1 ? 1 : 0);
  if (e === 'spring') return springEase;
  if (e === 'springOut') return springs.out;
  if (e === 'springPop') return springs.pop;
  if (e === 'springCamera') return springs.camera;
  const b = Array.isArray(e) ? e : BEZIERS[e] ?? BEZIERS.linear;
  const key = b.join(',');
  let f = cache.get(key);
  if (!f) { f = cubicBezier(b); cache.set(key, f); }
  return f;
}

export function easeLabel(e: Ease): string {
  return Array.isArray(e) ? 'Custom curve' : EASE_LABELS[e];
}
export const sameEase = (a: Ease, b: Ease) => (Array.isArray(a) && Array.isArray(b) ? a.every((n, i) => n === b[i]) : a === b);
