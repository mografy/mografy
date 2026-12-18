// `mografy check --motion`: find where a film's motion is choppy rather than slow. Frame cost cannot see
// a jump, a hard start or a hard stop; the change between consecutive frames can.
import { blinkWarnings, type Blink, type SeenThing } from './blinks.js';
import { joinWarnings, type Join } from './continuity.js';
import { contrastWarnings, type ContrastProblem } from './contrast.js';
import { pointerWarnings, type FrameTrace, type PointerProblem } from './pointer.js';

/** Tiny greyscale frames sampled every `step` seconds from 0 (see the render host's `motion`). */
export interface MotionFrames {
  step: number; size: number; data: Uint8Array;
  /** Pixels in a row of a tiny frame; with it, `stillness` and `crossings` can tell where in the picture something changes. */
  width?: number | undefined;
  /** Words that stood unchanged in one place for a while, from frame `from` to frame `to`. The box is in fractions of the frame. */
  texts?: readonly StillText[] | undefined;
  /** For a launch film: the words and pictures that were drawn, and how visible each was on every frame. */
  seen?: readonly SeenThing[] | undefined;
  /** For a launch film: its pointer, controls and lines of type on every frame. */
  traces?: readonly FrameTrace[] | undefined;
}
export interface StillText { text: string; x: number; y: number; w: number; h: number; from: number; to: number }

/**
 * Limits on the mean change between consecutive tiny greyscale frames (0–255 per pixel, 1/30 s apart).
 * still: below this nothing visibly moves (grain and shimmer stay under it). moving: a change worth
 * reporting. jump: a single frame changes this many times more than the frames around it. edge: a start
 * or stop whose first or last frame already moves this fraction of the move's peak has no ease. calm: next to a change
 * of at least `big`, frames this much smaller count as still too (a ground whose light always wanders never stands still).
 * hitch: one frame inside a move of `flow` or more that changes less than this fraction of both its neighbours.
 */
export const MOTION_LIMITS = { step: 1 / 30, still: 0.12, moving: 1, jump: 4, edge: 0.6, calm: 0.12, big: 3, flow: 1.5, hitch: 0.4 } as const;

export type MotionEventKind = 'jump' | 'start' | 'stop' | 'hitch' | 'seam';
export interface MotionEvent { kind: MotionEventKind; time: number; diff: number }
export interface Smoothness {
  step: number; frames: number;
  /** The largest change between two consecutive frames and the time of the later frame. */
  max: { time: number; diff: number };
  events: MotionEvent[];
  /** Holds that are not still (`holdMotion`) and things that run over standing words (`crossings`). */
  holds?: HoldMotion[] | undefined; crossings?: Crossing[] | undefined;
  /** For a launch film (meta.pace 'launch'): how much of it stands still (`deadTime`). */
  dead?: DeadTime | undefined;
  /** For a launch film: what is carried across every cut (`joins` in continuity.ts). */
  joins?: Join[] | undefined;
  /** For a launch film: things that are gone for a few frames and come back (`blinks` in blinks.ts). */
  blinks?: Blink[] | undefined;
  /** For a launch film: where the pointer, or what it does, cannot be believed (`pointerProblems` in pointer.ts). */
  pointer?: PointerProblem[] | undefined;
  /** For a launch film: type over a photograph that cannot be read on some frames (`contrastProblems` in contrast.ts). */
  contrast?: ContrastProblem[] | undefined;
  /** For a looping film (meta.loop): the change from the last frame back to the first. */
  seam?: number | undefined;
}
export interface SmoothnessOptions {
  /** The film loops (meta.loop): its last frame must match its first, or the loop shows a seam. */
  loop?: boolean | undefined;
}

/** Mean absolute change between each frame and the next (length frames − 1). */
export function frameDiffs(frames: MotionFrames): number[] {
  const { size, data } = frames, count = Math.floor(data.length / size), out: number[] = [];
  for (let f = 1; f < count; f++) {
    let sum = 0;
    for (let p = 0, a = (f - 1) * size, b = f * size; p < size; p++) sum += Math.abs(data[b + p]! - data[a + p]!);
    out.push(sum / size);
  }
  return out;
}

/**
 * A launch film never stands still: under this much change between two tiny frames nothing seems to move. The films it is
 * measured against are under it 6–17 % of the time, and for 2 s at most outside the end card; a film of held cards 77 %.
 */
export const DEAD_TIME = { under: .25, share: .3, run: 1.5 } as const;
export interface DeadTime { share: number; runs: { from: number; to: number }[] }
/** Share of the film that stands still, and the stretches longer than DEAD_TIME.run before `end` (the last shot may rest). */
export function deadTime(frames: MotionFrames, end = Infinity): DeadTime {
  const d = frameDiffs(frames), still = d.map(v => v < DEAD_TIME.under), runs: DeadTime['runs'] = [], time = (i: number) => round(i * frames.step, 100);
  for (let i = 0; i < still.length; i++) { if (!still[i]) continue; const from = i; while (i < still.length && still[i]) i++; const to = Math.min(i * frames.step, end); if (to - from * frames.step > DEAD_TIME.run + 1e-6) runs.push({ from: time(from), to: round(to) }); }
  return { share: round(still.filter(Boolean).length / Math.max(1, still.length)), runs };
}

const median = (values: number[]) => { const s = [...values].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)]! : 0; };
const round = (n: number, k = 100) => Math.round(n * k) / k;

/**
 * Jumps: one frame changes far more than its neighbours (a pop, a teleport, or a hard cut).
 * Starts: motion begins at full speed straight out of a still frame. Stops: it ends at full speed into one.
 * Hitches: one frame inside a move hardly changes, then the move goes on.
 */
export function smoothness(frames: MotionFrames, limits = MOTION_LIMITS, options: SmoothnessOptions = {}): Smoothness {
  const d = frameDiffs(frames), time = (i: number) => round((i + 1) * frames.step, 1000);
  const events: MotionEvent[] = [];
  let max = { time: 0, diff: 0 };
  d.forEach((v, i) => {
    if (v > max.diff) max = { time: time(i), diff: round(v) };
    const prev = d[i - 1] ?? 0, next = d[i + 1] ?? 0;
    if (Math.min(prev, next) >= limits.flow && v < limits.hitch * Math.min(prev, next) && Math.min(d[i - 2] ?? 0, d[i + 2] ?? 0) >= limits.flow) {
      events.push({ kind: 'hitch', time: time(i), diff: round(v) });
      return;
    }
    if (v < limits.moving) return;
    const around = [...d.slice(Math.max(0, i - 4), i), ...d.slice(i + 1, i + 5)];
    const calm = (a: number, b: number) => a < limits.still || (v >= limits.big && Math.max(a, b) < limits.calm * v);
    if (v > limits.jump * Math.max(median(around), limits.still) && v > 2 * Math.max(prev, next)) {
      events.push({ kind: 'jump', time: time(i), diff: round(v) });
      return;
    }
    if (i > 0 && calm(prev, d[i - 2] ?? 0) && v >= limits.edge * Math.max(...d.slice(i, i + 6)))
      events.push({ kind: 'start', time: time(i), diff: round(v) });
    if (i < d.length - 1 && calm(next, d[i + 2] ?? 0) && v >= limits.edge * Math.max(...d.slice(Math.max(0, i - 5), i + 1)))
      events.push({ kind: 'stop', time: time(i), diff: round(v) });
  });
  let seam: number | undefined;
  const count = Math.floor(frames.data.length / frames.size);
  if (options.loop && count > 1) {
    // Frames are sampled from 0 to the duration inclusive, so a seamless loop's last frame equals its first.
    let sum = 0;
    for (let p = 0, a = (count - 1) * frames.size; p < frames.size; p++) sum += Math.abs(frames.data[a + p]! - frames.data[p]!);
    seam = round(sum / frames.size);
    if (seam >= limits.moving) events.push({ kind: 'seam', time: time(count - 2), diff: seam });
  }
  return { step: frames.step, frames: d.length + 1, max, events, ...(seam !== undefined ? { seam } : {}) };
}

/**
 * Where a picture changes is looked at in blocks of this many tiny pixels a side: a small thing that moves is lost in the
 * mean of the whole frame. `block` is the mean change of one block that counts as moving (grain stays under
 * .2, a dot of 18 px that drifts is over 1); `run` frames of it, with gaps of at most `gap`, are a movement (a caret that
 * fades in and out takes 4). `pixel` is the change of one pixel that counts when
 * something runs over words.
 */
const LOCAL = { side: 4, block: .6, run: 6, gap: 2, pixel: 5 } as const;

export interface HoldMotion { shot: number; title?: string | undefined; settle: number; until: number; from: number; to: number; x: number; y: number }
/**
 * The hold of a shot runs from its `settle` to its handoff: the table says that everything has arrived. This looks at the
 * frames: the stretches of the hold in which a part of the picture still moves, and where (x, y: fractions of the frame).
 */
export function holdMotion(frames: MotionFrames, shots: readonly { end: number; title?: string | undefined; handoff?: number | undefined; settle?: number | undefined }[] = [], /** Subtitles come and go during a hold: their band is left out while they do. */ subtitles: { captions?: readonly { in: number; out: number }[] | undefined; top?: boolean | undefined } = {}): HoldMotion[] {
  const { size, data, step, width } = frames, out: HoldMotion[] = [];
  if (!width) return out;
  const height = size / width, count = Math.floor(data.length / size), { side } = LOCAL;
  const moving = (f: number): [number, number] | undefined => {
    let best = 0, at: [number, number] | undefined;
    const t = f * step, comes = subtitles.captions?.some(c => [c.in, c.out].some(x => Math.abs(t - x) < .25));
    for (let y = 0; y < height; y += side) for (let x = 0; x < width; x += side) {
      if (comes && (subtitles.top ? y < height * .25 : y + side > height * .75)) continue;
      let sum = 0, n = 0;
      for (let j = y; j < Math.min(height, y + side); j++) for (let i = x; i < Math.min(width, x + side); i++, n++) sum += Math.abs(data[f * size + j * width + i]! - data[(f - 1) * size + j * width + i]!);
      if (sum / n > best) { best = sum / n; at = [(x + side / 2) / width, (y + side / 2) / height]; }
    }
    return best >= LOCAL.block ? at : undefined;
  };
  shots.forEach((shot, i) => {
    if (shot.settle === undefined) return;
    const until = i < shots.length - 1 ? shot.end - (shot.handoff ?? 0) / 2 : shot.end;
    // The frame after settle is the first that has to be still.
    const first = Math.max(1, Math.ceil(shot.settle / step - 1e-6) + 2), last = Math.min(count - 1, Math.floor(until / step + 1e-6));
    let from = 0, to = 0, where: [number, number] | undefined;
    const close = () => { if (where && to - from + 1 >= LOCAL.run) out.push({ shot: i, title: shot.title, settle: shot.settle!, until, from: round((from - 1) * step, 100), to: round(to * step, 100), x: round(where[0]), y: round(where[1]) }); where = undefined; };
    for (let f = first; f <= last; f++) {
      const at = moving(f);
      if (at) { if (!where) { where = at; from = f; } to = f; } else if (where && f - to > LOCAL.gap) close();
    }
    close();
  });
  return out;
}

export interface Crossing { text: string; from: number; to: number }
/**
 * Something that moves over (or behind) words that stand still: inside their box a part of the picture changes frame after
 * frame, the place of the change travels, and afterwards the words look as they did before. Words that fade, or a colour
 * that changes under them, do not come back and are no crossing. `skip`: the subtitles, which stand over the film.
 */
export function crossings(frames: MotionFrames, skip: readonly string[] = []): Crossing[] {
  const { size, data, step, width, texts } = frames, out: Crossing[] = [];
  if (!width || !texts) return out;
  const height = size / width, count = Math.floor(data.length / size);
  // Words in a layer that has faded out are still drawn: on the picture their box is one flat colour.
  const seen = (f: number, x0: number, x1: number, y0: number, y1: number) => { let lo = 255, hi = 0; for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const v = data[f * size + y * width + x]!; lo = Math.min(lo, v); hi = Math.max(hi, v); } return hi - lo >= 12; };
  const gap = (a: number, b: number, x0: number, x1: number, y0: number, y1: number) => { let most = 0; for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) most = Math.max(most, Math.abs(data[a * size + y * width + x]! - data[b * size + y * width + x]!)); return most; };
  for (const t of texts) {
    // A digit drawn alone is a counter: the one beside it rolls.
    if (/^[\d.,:%]$/.test(t.text.trim()) || skip.some(s => s.includes(t.text.trim()))) continue;
    const x0 = Math.max(0, Math.floor(t.x * width)), x1 = Math.min(width, Math.ceil((t.x + t.w) * width)), y0 = Math.max(0, Math.floor(t.y * height)), y1 = Math.min(height, Math.ceil((t.y + t.h) * height));
    const area = (x1 - x0) * (y1 - y0); if (x1 <= x0 || y1 <= y0) continue;
    let run: [number, number][] = [];
    const close = (end: number) => {
      if (run.length >= 3) {
        const xs = run.map(p => p[0]), ys = run.map(p => p[1]), far = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
        const a = Math.max(0, end - run.length), box = [x0, x1, y0, y1] as const;
        const peak = Math.max(...run.map((_, i) => gap(a, a + 1 + i, ...box)));
        if (far >= 1 && seen(a, ...box) && peak >= LOCAL.pixel * 2 && gap(a, end, ...box) <= peak * .3) out.push({ text: t.text, from: round((end - run.length) * step, 100), to: round(end * step, 100) });
      }
      run = [];
    };
    for (let f = Math.max(1, t.from + 1); f <= Math.min(count - 1, t.to); f++) {
      let n = 0, sx = 0, sy = 0;
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (Math.abs(data[f * size + y * width + x]! - data[(f - 1) * size + y * width + x]!) >= LOCAL.pixel) { n++; sx += x; sy += y; }
      if (n && (n <= area * .6 || area <= 4)) run.push([sx / n, sy / n]); else close(f - 1);
    }
    close(Math.min(count - 1, t.to));
  }
  // Glyphs of one word that are drawn one by one are one crossing.
  return out.sort((a, b) => a.from - b.from).reduce<Crossing[]>((all, c) => { const last = all.at(-1); if (last && c.from <= last.to + .1) { last.to = Math.max(last.to, c.to); if (!last.text.includes(c.text)) last.text += ` / ${c.text}`; } else all.push({ ...c }); return all; }, []);
}

const WHAT: Record<MotionEventKind, string> = {
  jump: 'Jumps (one frame changes far more than its neighbours: a pop, two tracks that do not meet, or a hard cut)',
  start: 'Hard starts (motion leaves a still frame at full speed: no ease-in, or an entrance that jumps on its first frame)',
  stop: 'Hard stops (motion halts at full speed: chained eases, a fade that ends above 0, or a spring cut short)',
  hitch: 'Hitches (one frame inside a move hardly changes: a gap with nothing on screen between two things, or a key where the speed falls to zero)',
  seam: 'Loop seam (meta.loop is set, but the last frame differs from the first: undo every change on screen and settle before the end)',
};

/** One summary line and the warnings for `mografy check --motion`. */
/** `gated`: a launch film, whose export gates say jumps, still time, joins, blinks, the pointer and contrast once with their limits; these are then left out here. */
export function smoothnessReport(s: Smoothness, o: { gated?: boolean } = {}): { summary: string; warnings: string[] } {
  const at = (t: number) => `${t.toFixed(2)}s`;
  const summary = `Motion at ${Math.round(1 / s.step)} fps (${s.frames} frames): largest frame change ${s.max.diff} at ${at(s.max.time)}, `
    + (s.events.length ? `${s.events.length} choppy moment${s.events.length === 1 ? '' : 's'}` : 'no jumps, hard starts or hard stops')
    + (s.seam !== undefined && !s.events.some(e => e.kind === 'seam') ? ', loop seam clean' : '');
  const warnings = ((o.gated ? ['seam'] : ['jump', 'start', 'stop', 'hitch', 'seam']) as readonly ('jump' | 'start' | 'stop' | 'hitch' | 'seam')[]).flatMap(kind => {
    const list = s.events.filter(e => e.kind === kind);
    if (!list.length) return [];
    const shown = list.slice(0, 8).map(e => at(e.time)).join(', ') + (list.length > 8 ? ` and ${list.length - 8} more` : '');
    return [`${WHAT[kind]}: ${shown}. Look at those frames; a deliberate cut is fine.`];
  });
  const where = (h: HoldMotion) => `${h.y < .34 ? 'top' : h.y > .66 ? 'bottom' : 'middle'} ${h.x < .34 ? 'left' : h.x > .66 ? 'right' : 'centre'}`;
  for (const h of (s.holds ?? []).slice(0, 8)) warnings.push(h.from <= h.settle + .15
    ? `not-settled: ${h.title ?? `Shot ${h.shot + 1}`} says it has settled at ${at(h.settle)}, but something still moves until ${at(h.to)} (${where(h)}), which leaves ${at(Math.max(0, h.until - h.to))} to read it. Set settle to ${at(h.to)}, or let it arrive sooner.`
    : `hold-moves: in the hold of ${h.title ?? `Shot ${h.shot + 1}`} (${at(h.settle)}–${at(h.until)}) something moves from ${at(h.from)} to ${at(h.to)} (${where(h)}). Nothing moves while a shot is read: start it after the hold, or take it out.`);
  if (s.dead && !o.gated) {
    const { share, runs } = s.dead;
    if (share > DEAD_TIME.share) warnings.push(`dead-time: the picture stands still ${Math.round(share * 100)} % of the time; good launch films 6–17 %. Keep a slow push on every slab, let held lines go on settling and let the light wander (the Skill's launch-film.md).`);
    if (runs.length) warnings.push(`dead-stretch: nothing moves at ${runs.slice(0, 8).map(r => `${at(r.from)}–${at(r.to)}`).join(', ')}${runs.length > 8 ? ` and ${runs.length - 8} more` : ''}.`);
  }
  if (!o.gated) warnings.push(...joinWarnings(s.joins ?? []), ...blinkWarnings(s.blinks ?? []), ...pointerWarnings(s.pointer ?? []), ...contrastWarnings(s.contrast ?? []));
  if ((s.holds?.length ?? 0) > 8) warnings.push(`${s.holds!.length - 8} more holds move.`);
  const over = s.crossings ?? [];
  if (over.length) warnings.push(`crosses-text: something moves over words that stand still: ${over.slice(0, 8).map(c => `"${c.text.length > 24 ? `${c.text.slice(0, 23)}…` : c.text}" at ${at(c.from)}–${at(c.to)}`).join(', ')}${over.length > 8 ? ` and ${over.length - 8} more` : ''}. Look at those frames: lead it round the words (a pointer clicks beside the label), or let them leave first.`);
  return { summary, warnings };
}
