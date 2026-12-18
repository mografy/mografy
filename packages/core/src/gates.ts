// What a launch film (meta.pace 'launch') must pass before `mografy export` writes a file. The same findings are warnings
// of `mografy check`; here each has a limit, and over it there is no file. Set on the films the Skill's launch-film.md was
// measured on and on the three blueprints, which all pass.
import { BLINK, blinkNames } from './blinks.js';
import { CONTINUITY, type Join, type JoinFault } from './continuity.js';
import { SHOT_ID } from './scene-checks.js';
import { POINTER_FIX, POINTER_LIMIT, type PointerFault } from './pointer.js';
import { CONTRAST, CONTRAST_FIX } from './contrast.js';
import type { SceneMeta } from './scene-meta.js';
import { DEAD_TIME, type MotionEventKind, type Smoothness } from './smoothness.js';

/**
 * fps and mbits: above these a browser drops frames of a full-frame film. shot and end: the longest shot, and the longest
 * last one; long: the one long take a film may mark. median: half of the shots are shorter. still and run: share of the film and the longest stretch with nothing
 * moving. twice and share: one handoff may be used this often, or for this share of the cuts. type: the smallest line of
 * type, in pixels of a frame 1080 high. moment: the shot that matters most, in seconds and against the median shot.
 */
export const GATES = { fps: 30, mbits: 30, shot: 5, end: 6, median: 2.6, still: DEAD_TIME.share, run: DEAD_TIME.run, twice: 2, share: .25, long: 7, type: 60, moment: 1.8, momentShare: .75 } as const;

export type GateName = PointerFault | 'heavy' | 'jump' | 'hard-start' | 'hard-stop' | 'skipped-frame' | 'blink' | 'not-joined' | 'shot-too-long' | 'slow-cutting' | 'still-too-long' | 'repeated-handoff' | 'type-too-small' | 'low-contrast' | 'moment-too-short' | 'blueprint-changed';
export interface GateFailure { gate: GateName; /** Seconds into the film. */ time?: number; /** S01, S02, … */ shot?: string; value: string; limit: string; fix: string }
export interface GateReport { /** False for a film of another pace: nothing is asked of it. */ applies: boolean; failures: GateFailure[]; /** Seconds of film. */ duration?: number }

/**
 * The tables of the blueprints in the `launch` extra (blueprints.ts): shot kind, seconds, handoff. A film that says it is made
 * from one is held to it. launch-shots.test.ts compares them with the extra.
 */
export const BLUEPRINTS: Readonly<Record<string, string>> = {
  tool: 'say 1.4 rise | swarm 3 sink | name 2.2 slide | run 2 rise | press 1.9 stay | drop 3 zoom | read 4.2 rise | say 1.4 sink | tilt 2.6 stay | press 1.8 iris | type 2.2 rise | tilt 2.4 lift | detail 2.2 flood | choose 3.6 zoom | stack 3.2 zoom | done 2.4 fold | say 1.8 slide | end 3.6',
  app: 'say 1.3 rise | type 2 slide | drop 2.8 zoom | phones 3.4 sink | count 2.4 rise | done 2 zoom | tilt 2.4 lift | detail 2.2 slide | fan 2.8 rise | press 1.9 iris | say 2 slide | cta 2.2 flood | end 3.6',
  statement: 'say 1.5 slide | type 2.2 rise | wall 3.2 sink | say 1.3 slide | run 2.2 rise | name 2.3 sink | tilt 2.6 lift | detail 2.2 zoom | count 2.2 sink | fan 3 slide | type 2.2 rise | press 1.9 iris | say 1.6 fold | cta 2.2 zoom | end 3.6',
};
const secs = (n: number) => Number(n.toFixed(2));
/** A film's table in the same form. */
export const tableOf = (shots: NonNullable<SceneMeta['shots']>) => shots.map((s, i) => `${(s.title ?? '').split(' ')[1] ?? ''} ${secs(s.end - (shots[i - 1]?.end ?? 0))}${i < shots.length - 1 && s.via ? ` ${s.via}` : ''}`).join(' | ');

const EVENT: Partial<Record<MotionEventKind, { gate: GateName; value: (d: number) => string; limit: string; fix: string }>> = {
  jump: { gate: 'jump', value: d => `one frame changes ${d}`, limit: 'no frame over 4× the frames round it', fix: 'something appears, vanishes or moves all at once here. Let it come from where it was: carry it across the cut, or give it a start and an end' },
  start: { gate: 'hard-start', value: d => `the first frame of the move already changes ${d}`, limit: '60 % of the move at most', fix: 'start the move slower (an in-out curve, or begin it a few frames earlier)' },
  stop: { gate: 'hard-stop', value: d => `the last frame of the move still changes ${d}`, limit: '60 % of the move at most', fix: 'let the move settle (an out curve, or two more tenths of a second)' },
  hitch: { gate: 'skipped-frame', value: d => `one frame inside a move changes only ${d}`, limit: 'no frame under 40 % of its neighbours', fix: 'the same picture is shown twice inside a move: a key where the speed falls to zero, or a thing that is not drawn on that frame' },
};
const JOIN: Record<JoinFault, { value: (j: Join) => string; limit: string }> = {
  empty: { value: j => `${Math.round(j.left * 100)} % of the picture is left`, limit: `${CONTINUITY.thin * 100} % at least, or one thing whole` },
  unrelated: { value: j => `${Math.round(j.carried * 100)} % of the new picture comes from the one before`, limit: `${CONTINUITY.lost * 100} % at least` },
  flash: { value: j => `the light changes ${j.light} of 255 in one frame`, limit: `${CONTINUITY.light} at most` },
  reverses: { value: () => 'the movement turns back at the cut', limit: 'one direction' },
  unheld: { value: () => 'a straight cut that nothing carries', limit: 'a straight cut only where the ground flips and the line stays at its place and size' },
};

/** Everything that keeps a launch film from being exported. `fps`: the frame rate it is exported at. */
export function launchGates(meta: Pick<SceneMeta, 'shots' | 'pace' | 'duration' | 'height' | 'blueprint'>, motion: Smoothness, o: { fps?: number | undefined } = {}): GateReport {
  if (meta.pace !== 'launch') return { applies: false, failures: [] };
  const out: GateFailure[] = [], shots = meta.shots ?? [], starts = shots.map((_, i) => shots[i - 1]?.end ?? 0), lengths = shots.map((s, i) => s.end - starts[i]!), last = shots.length - 1;
  const name = (i: number) => SHOT_ID.exec(shots[i]?.title ?? '')?.[0] ?? `S${String(i + 1).padStart(2, '0')}`, at = (t: number) => { const i = shots.findIndex(s => t < s.end - 1e-6); return shots.length ? { shot: name(i < 0 ? last : i) } : {}; };
  if ((o.fps ?? 30) > GATES.fps) out.push({ gate: 'heavy', value: `${o.fps} frames a second`, limit: `${GATES.fps}`, fix: 'set "fps": 30 with "samples": 16 and "shutter": 180 under "render" in mografy.json: browsers drop frames of a film this busy at more' });
  const table = meta.blueprint === undefined ? undefined : BLUEPRINTS[meta.blueprint];
  if (table && table !== tableOf(shots)) { const a = table.split(' | '), b = tableOf(shots).split(' | '), i = a.findIndex((r, n) => r !== b[n]); out.push({ gate: 'blueprint-changed', ...(i >= 0 ? { shot: name(Math.min(i, last)) } : {}), value: b[i] ?? `${b.length} shots`, limit: i >= 0 ? a[i]! : `${a.length} shots`, fix: `the '${meta.blueprint}' blueprint is what makes the film work: put its table back and change the content only. When the person asked for a design of their own, build it with launchFilm(table, content, { free: true })` }); }
  // A straight cut changes the whole picture on purpose: `unheld` judges it, not the jump of its one frame.
  const cuts = shots.flatMap(s => s.via === 'cut' ? [s.end] : []), atCut = (t: number) => cuts.some(c => Math.abs(t - c) <= 1.5 / (o.fps ?? 30));
  for (const e of motion.events) { const g = EVENT[e.kind]; if (g && !(e.kind === 'jump' && atCut(e.time))) out.push({ gate: g.gate, time: e.time, ...at(e.time), value: g.value(e.diff), limit: g.limit, fix: g.fix }); }
  for (const b of motion.blinks ?? []) out.push({ gate: 'blink', time: b.time, ...at(b.time), value: `${blinkNames(b)} gone for ${b.frames} frame${b.frames > 1 ? 's' : ''}, then back`, limit: `nothing that stands there may go and come back within ${BLINK.most} frames`, fix: 'keep the old one drawn until the new one covers it whole, and only then take it away' });
  for (const p of motion.pointer ?? []) out.push({ gate: p.fault, time: p.time, ...at(p.time), value: p.value, limit: POINTER_LIMIT[p.fault], fix: POINTER_FIX[p.fault] });
  for (const c of motion.contrast ?? []) out.push({ gate: 'low-contrast', time: c.time, ...at(c.time), value: `"${c.text}" at ${c.ratio.toFixed(1)}:1 over its photograph`, limit: `${CONTRAST.least}:1`, fix: CONTRAST_FIX });
  for (const j of motion.joins ?? []) for (const f of j.faults) out.push({ gate: 'not-joined', time: j.at, shot: `${name(j.shot)}→${name(j.shot + 1)}`, value: JOIN[f].value(j), limit: JOIN[f].limit, fix: 'one thing must carry the cut: both shots on one strip, a thing that opens or is lifted into the next shot, or the same screen that stays' });
  // One long take per film may run to GATES.long; the still-too-long runs below still hold inside it, so it has to keep moving.
  const longTake = shots.findIndex((s, i) => s.long && i !== last);
  lengths.forEach((n, i) => { const most = i === last ? GATES.end : i === longTake ? GATES.long : GATES.shot; if (n > most + 1e-6) out.push({ gate: 'shot-too-long', time: secs(starts[i]!), shot: name(i), value: `${secs(n)} s`, limit: `${most} s`, fix: i === longTake ? 'even a long take ends by 7 s: cut it in two' : 'cut it in two, show less in it, or mark it `long: true` (one long take per film, up to 7 s, that keeps moving)' }); });
  const sorted = [...lengths].sort((a, b) => a - b), median = sorted[Math.floor((sorted.length - 1) / 2)] ?? 0;
  if (shots.length > 1 && median > GATES.median + 1e-6) out.push({ gate: 'slow-cutting', value: `half of the shots last ${secs(median)} s or more`, limit: `${GATES.median} s`, fix: `show something new about every 2 s: ${Math.round(meta.duration / 2.3)} shots or so in ${secs(meta.duration)} s` });
  const dead = motion.dead;
  if (dead && dead.share > GATES.still + 1e-6) out.push({ gate: 'still-too-long', value: `nothing moves for ${Math.round(dead.share * 100)} % of the film`, limit: `${GATES.still * 100} %`, fix: 'let what is read keep settling, turn the screens, move the light' });
  for (const r of dead?.runs ?? []) out.push({ gate: 'still-too-long', time: r.from, ...at(r.from), value: `nothing moves for ${secs(r.to - r.from)} s`, limit: `${GATES.run} s`, fix: 'let what is read keep settling, turn the screen, move the light, or leave earlier' });
  const via = shots.slice(0, -1).map(s => s.via), most = Math.max(GATES.twice, Math.ceil(via.length * GATES.share));
  for (const v of new Set(via)) { const n = via.filter(x => x === v).length; if (v && n > most) out.push({ gate: 'repeated-handoff', value: `'${v}' ${n} times`, limit: `${most} times in ${via.length} cuts`, fix: 'join some of these cuts another way' }); }
  const least = GATES.type * meta.height / 1080;
  shots.forEach((s, i) => { if (s.type !== undefined && s.type < least - 1e-6) out.push({ gate: 'type-too-small', time: secs(starts[i]!), shot: name(i), value: `${Math.round(s.type)} px`, limit: `${Math.round(least)} px`, fix: 'use fewer words, so the line can be larger' }); });
  const moments = shots.flatMap((s, i) => s.job === 'moment' ? [i] : []);
  if (moments.length) { const i = moments.reduce((a, b) => lengths[b]! > lengths[a]! ? b : a), need = Math.max(GATES.moment, median * GATES.momentShare); if (lengths[i]! < need - 1e-6) out.push({ gate: 'moment-too-short', time: secs(starts[i]!), shot: name(i), value: `${secs(lengths[i]!)} s`, limit: `${secs(need)} s at least`, fix: 'this is the shot the film is for: give it more time, or less to read' }); }
  return { applies: true, failures: out, duration: meta.duration };
}

/** The file itself: too many bits a second for a browser to play every frame. ProRes is a master, not for playing. */
export function weightGate(bytes: number, duration: number): GateFailure | undefined {
  const n = bytes * 8 / Math.max(.1, duration) / 1e6; return n > GATES.mbits ? { gate: 'heavy', value: `${n.toFixed(0)} Mbit a second`, limit: `${GATES.mbits}`, fix: 'use less film grain, or a smaller size (the Skill\'s video-compression.md)' } : undefined;
}

/** One block for each failure: where, how much, how much it may be, and what to do. */
export function gateLines(failures: readonly GateFailure[]): string[] {
  return failures.map(f => `${f.gate}${f.time !== undefined ? ` at ${f.time.toFixed(2)}s` : ''}${f.shot ? ` (${f.shot})` : ''}: ${f.value}; limit ${f.limit}.\n    Fix: ${f.fix}.`);
}
/** What an export says when it makes no file. */
export function gateRefusal(failures: readonly GateFailure[]): string {
  return `No file was made: this film does not pass ${failures.length} of the checks a launch film must pass.\n${gateLines(failures).map(l => `  ✗ ${l}`).join('\n')}\n  Fix these and export again. Only the person whose film it is may decide to export it as it is: --despite-gates.`;
}
