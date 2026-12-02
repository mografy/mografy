// Physical springs (mass 1) with Material 3 motion-physics tokens.
// Spatial springs (position, size, rotation, scale) may bounce; effects springs (opacity, colour) never do.
import type { SpringSpec } from './types.ts';

export interface SpringParams { damping: number; stiffness: number }

export const SPATIAL: Record<SpringSpec['scheme'], Record<SpringSpec['speed'], SpringParams>> = {
  expressive: { fast: { damping: 0.6, stiffness: 800 }, default: { damping: 0.8, stiffness: 380 }, slow: { damping: 0.8, stiffness: 200 } },
  standard: { fast: { damping: 0.9, stiffness: 1400 }, default: { damping: 0.9, stiffness: 700 }, slow: { damping: 0.9, stiffness: 300 } },
};
export const EFFECTS: Record<SpringSpec['speed'], SpringParams> = {
  fast: { damping: 1, stiffness: 3800 }, default: { damping: 1, stiffness: 1600 }, slow: { damping: 1, stiffness: 800 },
};

/** Progress 0 → 1 of a spring released at t = 0 from rest. Overshoots when damping < 1. */
export function springValue({ damping: z, stiffness: k }: SpringParams, t: number): number {
  if (t <= 0) return 0;
  const w = Math.sqrt(k);
  if (z >= 1) return 1 - (1 + w * t) * Math.exp(-w * t);
  const wd = w * Math.sqrt(1 - z * z);
  return 1 - Math.exp(-z * w * t) * (Math.cos(wd * t) + (z * w / wd) * Math.sin(wd * t));
}

const settleCache = new Map<string, number>();
/** Seconds until the spring stays within 0.1 % of its target. */
export function settleTime(p: SpringParams, epsilon = 0.001): number {
  const key = `${p.damping}/${p.stiffness}/${epsilon}`;
  const hit = settleCache.get(key);
  if (hit !== undefined) return hit;
  const dt = 1 / 600;
  let last = 0;
  for (let t = 0; t < 6; t += dt) if (Math.abs(1 - springValue(p, t)) > epsilon) last = t;
  const out = Math.min(6, last + dt);
  settleCache.set(key, out);
  return out;
}

/** A spring's progress that is exactly 1 from its settle time on, so baked exports end on clean values. */
export function springProgress(p: SpringParams, t: number): number {
  return t >= settleTime(p) ? 1 : springValue(p, t);
}

export const spatialOf = (s: SpringSpec) => SPATIAL[s.scheme][s.speed];
export const effectsOf = (s: SpringSpec) => EFFECTS[s.speed];

export const SPRING_LABELS: Record<SpringSpec['scheme'], string> = { expressive: 'Expressive (bouncy)', standard: 'Standard (crisp)' };
export const SPEED_LABELS: Record<SpringSpec['speed'], string> = { fast: 'Fast', default: 'Default', slow: 'Slow' };
