import { springs } from '@mografy/runtime';
import type { Ease, PhysicalSpring } from './types.ts';

export type Bezier = [number, number, number, number];

/** After Effects' Easy Ease is 33 % influence on both sides. */
export const BEZIERS: Record<'linear' | 'in' | 'out' | 'inOut', Bezier> = {
  linear: [0, 0, 1, 1],
  in: [0.42, 0, 1, 1],
  out: [0, 0, 0.58, 1],
  inOut: [0.33, 0, 0.67, 1],
};

export const EASE_LABELS: Record<Exclude<Ease, Bezier | PhysicalSpring>, string> = {
  linear: 'Linear', in: 'Ease in', out: 'Ease out', inOut: 'Ease in out', hold: 'Hold', spring: 'Bouncy spring',
  springOut: 'Gentle spring', springPop: 'Snappy spring', springCamera: 'Camera spring',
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
  if (typeof e === 'string' && e in NAMED_APPLE) e = { spring: { bounce: APPLE_SPRINGS[NAMED_APPLE[e]!].bounce } };
  if (isPhysicalSpring(e)) {
    const b = clampBounce(e.spring.bounce), key = `spring:${b.toFixed(3)}`;
    let f = cache.get(key);
    if (!f) { f = physicalSpringFn(b); cache.set(key, f); }
    return f;
  }
  const b = Array.isArray(e) ? e : BEZIERS[e] ?? BEZIERS.linear;
  const key = b.join(',');
  let f = cache.get(key);
  if (!f) { f = cubicBezier(b); cache.set(key, f); }
  return f;
}

export function easeLabel(e: Ease): string {
  return Array.isArray(e) ? 'Custom curve' : isPhysicalSpring(e) ? 'Custom spring' : EASE_LABELS[e];
}
export const sameEase = (a: Ease, b: Ease) =>
  Array.isArray(a) && Array.isArray(b) ? a.every((n, i) => n === b[i])
    : isPhysicalSpring(a) && isPhysicalSpring(b) ? Math.abs(clampBounce(a.spring.bounce) - clampBounce(b.spring.bounce)) < 1e-3
      : a === b;

// ── Adjustable springs ───────────────────────────────────────────────────────
/** Settled = within this fraction of the distance travelled. */
const SETTLE_EPS = 0.002;
/** Settle times the speed control spans, slowest first (seconds). */
export const SPRING_SPAN = { slow: 2, fast: 0.15 } as const;

export const isPhysicalSpring = (e: unknown): e is PhysicalSpring =>
  !!e && typeof e === 'object' && !Array.isArray(e) && !!(e as PhysicalSpring).spring && typeof (e as PhysicalSpring).spring === 'object';
/** Any of the springs: the named ones and the adjustable one. */
export const isSpringEase = (e: Ease) => isPhysicalSpring(e) || e === 'spring' || e === 'springOut' || e === 'springPop' || e === 'springCamera';
/**
 * Bounce is Apple's (SwiftUI `Spring(duration:bounce:)`): damping ratio = 1 − bounce. 0 does not bounce, 0.15 is snappy,
 * 0.3 is clearly bouncy; above about 0.4 is too much for UI (WWDC23 "Animate with springs"), so 0.4 is the top.
 */
export const MAX_BOUNCE = 0.4;
/**
 * The first adjustable springs (8 December 2026, before the SwiftUI switch) had damping ratio = 1 − 0.8 × bounce with
 * bounce 0..1. The same curve in Apple's terms is bounce × 0.8, up to 0.8: files from then are converted on reading
 * (upgradeSprings), so springs are drawn up to 0.8 even though the editor and MCP only offer up to MAX_BOUNCE.
 */
export const LEGACY_BOUNCE_SCALE = 0.8;
const DRAWN_MAX_BOUNCE = 0.8;
export const clampBounce = (b: unknown) => (typeof b === 'number' && Number.isFinite(b) ? Math.min(DRAWN_MAX_BOUNCE, Math.max(0, b)) : 0);
export const dampingOf = (bounce: number) => 1 - clampBounce(bounce);
export const bounceOf = (dampingRatio: number) => clampBounce(1 - dampingRatio);

/** A unit spring (natural frequency 1) released from rest: progress at time u. */
function unitSpring(z: number, u: number): number {
  if (u <= 0) return 0;
  if (z >= 1) return 1 - (1 + u) * Math.exp(-u);
  const wd = Math.sqrt(1 - z * z);
  return 1 - Math.exp(-z * u) * (Math.cos(wd * u) + (z / wd) * Math.sin(wd * u));
}
const settleCache = new Map<number, number>();
/** Unit-spring time after which it stays within SETTLE_EPS of 1. */
function unitSettle(z: number): number {
  const key = Math.round(z * 1000);
  const hit = settleCache.get(key);
  if (hit !== undefined) return hit;
  let last = 0;
  for (let u = 0; u < 80; u += 0.01) if (Math.abs(1 - unitSpring(z, u)) > SETTLE_EPS) last = u;
  const out = last + 0.01;
  settleCache.set(key, out);
  return out;
}
/** The adjustable spring as a 0..1 curve over its keyframe gap, which is its settle time. */
export function physicalSpringFn(bounce: number): (p: number) => number {
  const z = dampingOf(bounce), U = unitSettle(z), end = unitSpring(z, U);
  return p => (p <= 0 ? 0 : p >= 1 ? 1 : unitSpring(z, p * U) / end);
}
/** How far past the target the spring swings, 0..1. */
export const overshootOf = (bounce: number) => { const z = dampingOf(bounce); return z >= 1 ? 0 : Math.exp((-Math.PI * z) / Math.sqrt(1 - z * z)); };
/** Mass, stiffness and damping (SI units) of the spring that settles in `span` seconds. */
export function springPhysicsOf(bounce: number, span: number): { mass: number; stiffness: number; damping: number; dampingRatio: number } {
  const z = dampingOf(bounce), w = unitSettle(z) / Math.max(1e-3, span);
  return { mass: 1, stiffness: +(w * w).toFixed(1), damping: +(2 * z * w).toFixed(2), dampingRatio: +z.toFixed(3) };
}
/** Speed 0 (slow) .. 1 (fast) ↔ settle time in seconds, on a log scale. */
export const spanOfSpeed = (speed: number) => SPRING_SPAN.slow * (SPRING_SPAN.fast / SPRING_SPAN.slow) ** Math.min(1, Math.max(0, speed));
export const speedOfSpan = (span: number) => Math.min(1, Math.max(0, Math.log(SPRING_SPAN.slow / Math.max(1e-3, span)) / Math.log(SPRING_SPAN.slow / SPRING_SPAN.fast)));
/** The named springs' bounce, as the adjustable spring's closest match (for placing them on the feel pad). */
export const NAMED_SPRING_BOUNCE: Record<'spring' | 'springOut' | 'springPop' | 'springCamera', number> = { springOut: 0, springPop: 0.2, spring: 0.4, springCamera: 0 };
/** Every spring as [natural periods in the key's span, damping ratio]: the curve is a unit spring run that far, scaled to land on 1. */
export function springShape(e: Ease): [number, number] | null {
  if (e === 'spring') return [Math.sqrt(170), 7 / Math.sqrt(170)];
  if (e === 'springOut') return [5.5, 1];
  if (e === 'springPop') return [7.5, 0.8];
  if (e === 'springCamera') return [6.5, 1];
  if (isPhysicalSpring(e)) { const z = dampingOf(e.spring.bounce); return [+unitSettle(z).toFixed(3), +z.toFixed(3)]; }
  return null;
}
/** Mass 1, stiffness and damping (SI units) of any spring ease over a key `span` seconds long. */
export function springPhysicsFor(e: Ease, span: number): { stiffness: number; damping: number; dampingRatio: number } | null {
  const s = springShape(e);
  if (!s) return null;
  const w = s[0] / Math.max(1e-3, span);
  return { stiffness: +(w * w).toFixed(1), damping: +(2 * s[1] * w).toFixed(2), dampingRatio: s[1] };
}
/** A spring's bounce 0..1 (0 for curves): named springs give their closest match. */
export function springBounceOf(e: Ease): number {
  if (isPhysicalSpring(e)) return clampBounce(e.spring.bounce);
  return typeof e === 'string' && e in NAMED_SPRING_BOUNCE ? NAMED_SPRING_BOUNCE[e as keyof typeof NAMED_SPRING_BOUNCE] : 0;
}

// ── Apple's springs ──────────────────────────────────────────────────────────
/**
 * SwiftUI's built-in springs (`Spring.smooth`, `.snappy`, `.bouncy`): perceptual duration 0.5 s, bounce 0, 0.15 and 0.3.
 * Stiffness = (2π / duration)², damping ratio = 1 − bounce, mass 1.
 */
export const APPLE_SPRINGS = {
  smooth: { duration: 0.5, bounce: 0 },
  snappy: { duration: 0.5, bounce: 0.15 },
  bouncy: { duration: 0.5, bounce: 0.3 },
} as const;
export type AppleSpring = keyof typeof APPLE_SPRINGS;
/** The names agents use for them (the site's MCP: springSmooth, springSnappy, springBouncy). */
const NAMED_APPLE: Record<string, AppleSpring | undefined> = { springSmooth: 'smooth', springSnappy: 'snappy', springBouncy: 'bouncy' };
export const APPLE_SPRING_NAMES: readonly AppleSpring[] = ['smooth', 'snappy', 'bouncy'];
/** Mass 1, stiffness and damping ratio of a SwiftUI spring given as duration and bounce. */
export const appleSpringPhysics = (duration: number, bounce: number) => ({ stiffness: (2 * Math.PI / duration) ** 2, dampingRatio: 1 - clampBounce(bounce) });
/** Settle time (the key gap) of a SwiftUI spring with this perceptual duration and bounce. */
export const appleSpanOf = (duration: number, bounce: number) => { const ph = appleSpringPhysics(duration, bounce); return unitSettle(ph.dampingRatio) / Math.sqrt(ph.stiffness); };
/** SwiftUI's perceptual duration of the adjustable spring whose key gap (settle time) is `span`. */
export const appleDurationOf = (bounce: number, span: number) => (2 * Math.PI * Math.max(1e-3, span)) / unitSettle(dampingOf(bounce));
/** An Apple spring as the adjustable spring: its bounce, and its settle time (the gap to the next keyframe). */
export function appleSpring(name: AppleSpring): { bounce: number; span: number } {
  const s = APPLE_SPRINGS[name];
  return { bounce: s.bounce, span: appleSpanOf(s.duration, s.bounce) };
}
/** Which Apple spring this key's ease and gap are, if any (gap within half a frame at 24 fps, as keys snap to frames). */
export function appleSpringOf(e: Ease, span: number | null): AppleSpring | null {
  if (!isPhysicalSpring(e) || span === null) return null;
  for (const n of APPLE_SPRING_NAMES) {
    const m = appleSpring(n);
    if (Math.abs(m.bounce - clampBounce(e.spring.bounce)) < 0.005 && Math.abs(m.span - span) <= 0.022) return n;
  }
  return null;
}

// ── Springs saved before Apple's bounce ──────────────────────────────────────
/** `springs` on a document once its adjustable springs are in Apple's bounce (see LEGACY_BOUNCE_SCALE). */
export const SPRINGS_APPLE = 'apple';
/**
 * Brings a stored document's adjustable springs into Apple's bounce, the same curve as before, and marks it. `legacy`:
 * the file was last saved before Apple's bounce, so every spring in it is the old kind; otherwise only values above
 * MAX_BOUNCE are (nothing since could save them). `raw` is a .mografy file or a bare document. Changes it in place;
 * true when it changed. A marked document is left as it is.
 */
export function upgradeSprings(raw: unknown, legacy: boolean): boolean {
  if (!raw || typeof raw !== 'object') return false;
  const body = ((raw as { motion?: unknown }).motion && typeof (raw as { motion?: unknown }).motion === 'object' ? (raw as { motion: object }).motion : raw) as Record<string, unknown>;
  if (body.springs === SPRINGS_APPLE) return false;
  let found = false;
  const walk = (v: unknown): void => {
    if (!v || typeof v !== 'object') return;
    if (Array.isArray(v)) { for (const x of v) walk(x); return; }
    const o = v as Record<string, unknown>;
    if (isPhysicalSpring(o.ease)) {
      const s = o.ease.spring as { bounce: unknown };
      found = true;
      if (typeof s.bounce === 'number' && Number.isFinite(s.bounce) && (legacy || s.bounce > MAX_BOUNCE)) s.bounce = +(Math.min(1, Math.max(0, s.bounce)) * LEGACY_BOUNCE_SCALE).toFixed(4);
    }
    for (const x of Object.values(o)) walk(x);
  };
  walk(body);
  if (found) body.springs = SPRINGS_APPLE;
  return found;
}
