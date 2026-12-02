// Evaluates a motion document over time. The same code drives the editor preview, the
// interactive player and every exporter, so what you preview is what gets exported.
import { effectsOf, settleTime, spatialOf, springProgress } from './spring.ts';
import { mixValue, tidy } from './timeline.ts';
import { EFFECT_KEYS, NUMERIC_KEYS, STRING_KEYS, type MotionDoc, type PropKey, type Props, type SpringSpec, type Transition } from './types.ts';

export type Frame = Record<string, Props>;

export function stateProps(doc: MotionDoc, stateId: string): Frame {
  const st = doc.states.find(s => s.id === stateId);
  const out: Frame = {};
  for (const l of doc.layers) out[l.id] = { ...l.base, ...(st?.overrides[l.id] ?? {}) };
  return out;
}

export function changedKeys(a: Props, b: Props): PropKey[] {
  return (Object.keys(a) as PropKey[]).filter(k => a[k] !== b[k]);
}

export interface LayerPlan { delay: number; spring: SpringSpec; spatial: number; effects: number; changed: boolean }

/** Per-layer delay and spring for a transition from `from` to `to` props. */
export function planTransition(doc: MotionDoc, tr: Transition, from: Frame, to: Frame): Record<string, LayerPlan> {
  const out: Record<string, LayerPlan> = {};
  let idx = 0;
  for (const l of doc.layers) {
    const a = from[l.id]!, b = to[l.id]!;
    const changed = changedKeys(a, b).length > 0;
    const custom = tr.layers?.[l.id];
    const spring = custom?.spring ?? tr.spring;
    const delay = Math.max(0, custom?.delay ?? (changed ? idx * tr.stagger : 0));
    if (changed) idx++;
    out[l.id] = { delay, spring, changed, spatial: settleTime(spatialOf(spring)), effects: settleTime(effectsOf(spring)) };
  }
  return out;
}

export function planDuration(plan: Record<string, LayerPlan>): number {
  let d = 0;
  for (const p of Object.values(plan)) if (p.changed) d = Math.max(d, p.delay + Math.max(p.spatial, p.effects));
  return d;
}

export function mixProps(a: Props, b: Props, spatial: number, effects: number): Props {
  const out = { ...b } as unknown as Record<string, number | string>, x = a as unknown as Record<string, number | string>, y = b as unknown as Record<string, number | string>;
  for (const k of NUMERIC_KEYS) {
    if (x[k] === y[k]) continue;
    const p = EFFECT_KEYS.includes(k) ? effects : spatial;
    out[k] = (x[k] as number) + ((y[k] as number) - (x[k] as number)) * p;
  }
  for (const k of STRING_KEYS) if (x[k] !== y[k]) out[k] = mixValue(k, x[k] as string, y[k] as string, effects);
  // Opacity overshoot would be invisible at best and a flash at worst.
  return tidy(out as unknown as Props);
}

/** Props at `t` seconds after a transition started. */
export function sampleTransition(doc: MotionDoc, plan: Record<string, LayerPlan>, from: Frame, to: Frame, t: number): Frame {
  const out: Frame = {};
  for (const l of doc.layers) {
    const p = plan[l.id]!, a = from[l.id]!, b = to[l.id]!;
    if (!p.changed) { out[l.id] = b; continue; }
    const lt = t - p.delay;
    out[l.id] = mixProps(a, b, springProgress(spatialOf(p.spring), lt), springProgress(effectsOf(p.spring), lt));
  }
  return out;
}

export interface PlayEvent { at: number; transition: string }
interface Segment { at: number; tr: Transition; from: Frame; to: Frame; plan: Record<string, LayerPlan>; end: number }

/** A timeline of transitions starting from the initial state. Each transition starts from wherever the last one had got to, so interrupting is smooth. */
export class Playback {
  readonly segments: Segment[] = [];
  readonly start: Frame;
  constructor(readonly doc: MotionDoc, events: PlayEvent[] = []) {
    this.start = stateProps(doc, doc.initial);
    for (const e of [...events].sort((a, b) => a.at - b.at)) this.push(e);
  }
  push(e: PlayEvent) {
    const tr = this.doc.transitions.find(t => t.id === e.transition);
    if (!tr) return;
    const from = this.sample(e.at), to = stateProps(this.doc, tr.to);
    const plan = planTransition(this.doc, tr, from, to);
    this.segments.push({ at: e.at, tr, from, to, plan, end: e.at + planDuration(plan) });
  }
  sample(t: number): Frame {
    let seg: Segment | undefined;
    for (const s of this.segments) if (s.at <= t) seg = s; else break;
    if (!seg) return this.start;
    return sampleTransition(this.doc, seg.plan, seg.from, seg.to, t - seg.at);
  }
  get end(): number { return this.segments.reduce((m, s) => Math.max(m, s.end), 0); }
  stateAt(t: number): string {
    let st = this.doc.initial;
    for (const s of this.segments) if (s.at <= t) st = s.tr.to;
    return st;
  }
}

export function findTransition(doc: MotionDoc, state: string, pred: (t: Transition) => boolean): Transition | undefined {
  return doc.transitions.find(t => t.from === state && pred(t)) ?? doc.transitions.find(t => t.from === '*' && t.to !== state && pred(t));
}

export interface Sequence { events: PlayEvent[]; duration: number; loops: boolean }

/**
 * The timeline exported to Lottie / SVGA: from the initial state, take the automatic transition
 * when there is one, otherwise simulate the next tap (after the previous move settles).
 * When the chain comes back to a state it already visited, the export loops from the start.
 */
export function exportSequence(doc: MotionDoc, hold = 0.4): Sequence {
  const events: PlayEvent[] = [];
  let state = doc.initial, at = 0, loops = false, lastEnd = 0;
  const seen = new Set([state]);
  const taps = doc.transitions.filter(t => t.trigger.type === 'tap');
  const usedTaps = new Set<string>();
  const pb = new Playback(doc);
  const nextStart = (st: string, after: number, first: boolean): { tr: Transition; at: number } | null => {
    const auto = findTransition(doc, st, t => t.trigger.type === 'auto');
    if (auto && auto.trigger.type === 'auto') return { tr: auto, at: after + auto.trigger.delay };
    const tap = taps.find(t => !usedTaps.has(t.id) && (t.from === st || (t.from === '*' && t.to !== st))) ?? findTransition(doc, st, t => t.trigger.type === 'tap');
    return tap ? { tr: tap, at: first ? 0.3 : lastEnd + hold } : null;
  };
  for (let step = 0; step < 32; step++) {
    const next = nextStart(state, at, step === 0);
    if (!next) break;
    at = next.at;
    if (next.tr.trigger.type === 'tap') usedTaps.add(next.tr.id);
    const e = { at, transition: next.tr.id };
    events.push(e); pb.push(e);
    lastEnd = pb.segments[pb.segments.length - 1]!.end;
    state = next.tr.to;
    if (seen.has(state)) { loops = true; break; }
    seen.add(state);
  }
  let duration = Math.max(pb.end + hold, 0.5);
  if (loops) {
    // Loop point: when the chain's next move would start from the revisited state, and never before it settles.
    const next = nextStart(state, at, false);
    duration = Math.max(lastEnd, next ? next.at : lastEnd + hold);
  }
  return { events, duration, loops };
}
