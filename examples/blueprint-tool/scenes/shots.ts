// Shots for launch films: ready-made ones whose camera, light, type and pace are set. A film is a table of them plus its
// content. A shot never moves itself out of the way: how one becomes the next belongs to `launchFilm`, which moves both
// along one path at one speed, so any two that may stand side by side join without a step.
import { at as tween, beats, clamp, colorLerp, ease, layer, lerp, roundRect, springs, steady, text } from '@mografy/runtime';
import type { Context2D, Curve, FrameContext, SetupContext, TextStyle } from '@mografy/runtime';
import { aim, arrive, flood, hand, handPath, inCubic, iris, light, mixPose, part, phrase, poses, prepareLaunch, project, slab, swift, view } from './launch.js';
import type { Box, Launch, PhraseOptions, Pose, SlabOptions } from './launch.js';
import { pictures } from './screens.js';
import type { Look, Rect, Screen, State } from './screens.js';

// ---------------------------------------------------------------- what a film is made of

export type Tone = 'night' | 'day';
/**
 * How a shot becomes the next. On one ground: `swap` (soft, in place), `through` (past the eye), `slide` and `rise` (one
 * strip that travels), `zoom` (into the thing handed on), `pull` (back out), `lift` (the part stays, the rest falls away).
 * To the other ground: `flood` and `iris` (it opens out of the thing handed on), `fold` (the frame becomes a card and leaves).
 */
export type Via = 'swap' | 'through' | 'slide' | 'rise' | 'zoom' | 'pull' | 'lift' | 'flood' | 'iris' | 'fold';
export const GROUND_CHANGES: readonly Via[] = ['flood', 'iris', 'fold'];
export interface Slots {
  say: { line: string };
  type: { line: string };
  run: { line: string };
  swarm: { line: string; bits: readonly Screen[] };
  name: { tagline: string };
  tilt: { screen: Screen; line?: string; focus?: string };
  press: { screen: Screen; spot: string };
  detail: { screen: Screen; spot: string; line: string };
  read: { screen: Screen; line: readonly [left: string, right: string]; spots: readonly string[] };
  drop: { screen: Screen; spot: string; item: Screen; line: string; lights?: string };
  choose: { screen: Screen; spots: readonly [string, string]; button: string };
  stack: { rows: readonly (readonly [name: string, role: string])[]; done: string; line: string };
  phones: { screens: readonly [Screen, Screen, Screen]; line: string };
  fan: { cards: readonly [Screen, Screen, Screen, Screen]; line: string };
  count: { from: number; to: number; before?: string; after?: string; line: string };
  done: { line: string };
  wall: { screens: readonly Screen[]; line: string };
  cta: { line: string };
  end: { line?: string };
}
export type ShotKind = keyof Slots;
export type Job = 'hook' | 'problem' | 'pause' | 'reveal' | 'demo' | 'moment' | 'end';
/** One row of a blueprint. `via` is how it becomes the next; the last row has none. */
export interface Row { id: string; kind: ShotKind; seconds: number; job: Job; tone: Tone; via?: Via; see: string; big?: true }
export interface Blueprint { name: string; shots: readonly Row[] }
/** One slot per shot, of the type its component takes. */
export type Content<B extends Blueprint> = { [R in B['shots'][number] as R['id']]: Slots[R['kind']] };
export interface Brand { name: string; /** A web address or handle for the last card. */ url: string; /** Draws the mark round (0, 0), `s` high. Or `logo`, a picture in `pictures`. Default: a tile with the first letter. */ mark?: (c: Context2D, s: number, look: Look, tone: Tone) => void; logo?: string }
export interface FilmContent<B extends Blueprint> { brand: Brand; look: Look; pictures?: Readonly<Record<string, string>>; shots: Content<B> }

const at = (t: number, a: number, b: number, curve: Curve = ease.inOutSine) => tween(t, a, b, curve);
const FRAME = [1920, 1080] as const, MID: readonly [number, number] = [960, 540];
/** The size at which a line fits: never over `max`, never wider than `width`. Known before anything is drawn. */
export const fit = (line: string, max: number, width = 1620) => Math.round(Math.min(max, width / (Math.max(4, [...line].length) * .54)));
const ended = (n: number, d: number, share = .5) => Math.min(.16, d * share / Math.max(1, n));
const words = (s: string) => s.trim().split(/\s+/).length;

// ---------------------------------------------------------------- one strip for two shots

interface Cam { k: number; x: number; y: number; blur: number; alpha: number }
const STILL: Cam = { k: 1, x: 0, y: 0, blur: 0, alpha: 1 };
/** Grow by `k` round a point that meanwhile travels to the middle of the frame by the share `go`. */
const round = (k: number, p: readonly [number, number], go = 0) => ({ k, x: p[0] * (1 - k) + (960 - p[0]) * go, y: p[1] * (1 - k) + (540 - p[1]) * go });
const DEEP = 3.2, WIDE = 1980, TALL = 1180;
/** Seconds before and after the cut in which a handoff is on. */
const SPAN: Record<Via, readonly [number, number]> = { swap: [.3, .46], through: [.36, .46], slide: [.4, .42], rise: [.4, .46], zoom: [.36, .4], pull: [.36, .4], lift: [.36, .3], flood: [.36, .46], iris: [.36, .46], fold: [.5, .6] };
const hump = (k: number) => Math.sin(Math.PI * clamp(k));
/** The shot that leaves, `q` seconds from the cut. */
function leaving(via: Via, q: number, from: readonly [number, number]): Cam {
  if (via === 'swap') { const k = at(q, -.28, .04, inCubic); return { ...round(1 - .16 * k, MID), blur: 16 * k, alpha: (1 - k) ** 2 }; }
  if (via === 'through') { const k = at(q, -.36, .1, inCubic); return { ...round(1 + 2.2 * k, MID), blur: 26 * k, alpha: 1 - at(k, .12, .8) }; }
  if (via === 'slide') { const m = at(q, -.4, .42); return { k: 1, x: -WIDE * m, y: 0, blur: 9 * hump(m), alpha: 1 - at(m, .3, .72) }; }
  if (via === 'rise') { const m = at(q, -.4, .46); return { k: 1, x: 0, y: -TALL * m, blur: 8 * hump(m), alpha: 1 - at(m, .3, .72) }; }
  if (via === 'zoom') { const m = at(q, -.36, .4); return { ...round(DEEP ** m, from, m), blur: 12 * hump(m), alpha: 1 - at(m, .34, .7) }; }
  if (via === 'pull') { const m = at(q, -.36, .4); return { ...round(DEEP ** -m, MID), blur: 12 * hump(m), alpha: 1 - at(m, .34, .7) }; }
  if (via === 'lift') { const k = at(q, -.36, .16); return { ...round(1 - .08 * k, MID), blur: 20 * k, alpha: (1 - k) ** 2 }; }
  return { ...round(1 + .05 * at(q, -.36, .4), from), blur: 0, alpha: 1 };
}
/** The shot that arrives. */
function arriving(via: Via, q: number): Cam {
  if (via === 'slide') { const m = at(q, -.4, .42); return { k: 1, x: WIDE * (1 - m), y: 0, blur: 9 * hump(m), alpha: at(m, .28, .66) }; }
  if (via === 'rise') { const m = at(q, -.4, .46); return { k: 1, x: 0, y: TALL * (1 - m), blur: 8 * hump(m), alpha: at(m, .28, .66) }; }
  if (via === 'zoom') { const m = at(q, -.36, .4); return { ...round(DEEP ** (m - 1), MID), blur: 12 * hump(m), alpha: at(m, .32, .7) }; }
  if (via === 'pull') { const m = at(q, -.36, .4); return { ...round(DEEP ** (1 - m), MID), blur: 12 * hump(m), alpha: at(m, .32, .7) }; }
  if (via === 'lift') return { ...STILL, alpha: at(q, -.36, -.28) };
  const [a, from] = via === 'through' ? [-.14, .58] : via === 'fold' ? [-.06, .8] : via === 'swap' ? [-.06, 1.3] : [-.02, 1.22], k = at(q, a, a + .52, arrive);
  return { ...round(lerp(from, 1, k), MID), blur: 15 * (1 - k), alpha: at(q, a, a + .26) };
}
const after = (a: Cam, b: Cam): Cam => ({ k: a.k * b.k, x: a.x * b.k + b.x, y: a.y * b.k + b.y, blur: Math.max(a.blur, b.blur), alpha: a.alpha * b.alpha });

// ---------------------------------------------------------------- what a shot draws with

/** What a shot hands on: the box on the frame the next ground opens from or the camera goes into, and the part that can be lifted. */
export interface Handed { box: Box; part?: { screen: Screen; spot: string; way: (u: number) => Pose } }
interface Setup { d: number; look: Look; brand: Brand; tone: Tone; into: Via | undefined; out: Via | undefined; big: boolean; /** The part lifted out of the shot before, in this shot's time. */ lifted?: { screen: Screen; spot: string; way: (u: number) => Pose } }
class Stage {
  constructor(readonly c: Context2D, readonly g: Launch, readonly id: string, readonly u: number, readonly o: Setup, readonly cam: (u: number) => Cam, readonly color: string, readonly tail: string) {}
  get now() { return this.cam(this.u); }
  /** Type or flat drawing in frame coordinates, under the shot's camera; `z` is a slow push or settle of its own. */
  flat(name: string, draw: (c: Context2D) => void, z = 1, o: { blur?: number; alpha?: number; y?: number } = {}) {
    const m = this.now, k = m.k * z; view(this.c, `${this.id}-${name}`, { scale: k, x: m.k * 960 + m.x - 960, y: m.k * (540 + (o.y ?? 0)) + m.y - 540, blur: Math.max(m.blur, o.blur ?? 0), alpha: m.alpha * (o.alpha ?? 1) }, draw);
  }
  /** A line of type in the film's display face. Words are readable at `step`; the end of the line glows in the accent. */
  line(c: Context2D, value: string, x: number, y: number, size: number, start: number, o: PhraseOptions & { align?: 'left' | 'right'; color?: string; color2?: string } = {}) {
    const l = this.o.look; return phrase(c, value, x, y, { family: l.head, weight: l.weight, size, color: o.color ?? this.color, align: o.align ?? 'center', tracking: -size * .022 }, this.u, start, { duration: .44, tail: o.color2 ?? this.tail, reach: 3.6, ...o });
  }
  /** A screen in space. `way` is where it stands at any time of the shot. */
  slab(screen: Screen, way: (u: number) => Pose, state: State = {}, o: Partial<SlabOptions> & { rect?: Rect; name?: string } = {}) {
    const l = this.o.look, dark = this.o.tone === 'night', size = o.rect ? [o.rect[2], o.rect[3]] as const : screen.size, real = (u: number) => onto(way(u), this.cam(u)), m = this.now, live = [...Object.values(state.on ?? {}), ...Object.values(state.press ?? {})].some(v => v > 0 && v < 1);
    const { rect, name, ...rest } = o; void name;
    slab(this.c, this.g, {
      size, pose: real(this.u), radius: screen.radius ?? 26, lens: 22,
      rim: dark ? { color: l.accent, color2: l.warm, at: -120, glow: 110, width: 2.6 } : { color: l.accent, color2: l.warm, at: -150, glow: 46, width: 2.2, alpha: .75 },
      shadow: dark ? { color: '#000000', alpha: .5, y: 50, blur: 110 } : { color: colorLerp(l.accent, l.ink, .55), alpha: .24, y: 54, blur: 110 },
      ...(dark ? { shade: { color: l.night, by: .72, to: 46, from: .3 } } : {}), sheen: .05, sheenAt: this.u * .5,
      ...(live ? {} : { key: `${this.id}${o.name ?? ''}|${rect?.join() ?? ''}|${JSON.stringify(state)}` }), ...rest,
      blur: (o.blur ?? 0) + m.blur + swift(real, this.u, size), alpha: (o.alpha ?? 1) * m.alpha,
    }, c => { if (rect) c.translate(-rect[0], -rect[1]); screen.draw(c, l, state); });
  }
  /** Where a part of a screen stands on the frame now. */
  spot(screen: Screen, way: (u: number) => Pose, name: string) { const r = rectOf(screen, name), q = project(onto(way(this.u), this.now), screen.size, [r[0] + r[2] / 2, r[1] + r[3] / 2]); return { x: q.x, y: q.y, w: r[2] * q.scale, h: r[3] * q.scale, scale: q.scale }; }
  hand(x: number, y: number, press: number, alpha = 1) { const l = this.o.look; hand(this.c, x, y, { size: 112, press, alpha: alpha * this.now.alpha, fill: '#ffffff', line: colorLerp(l.ink, '#000000', .3) }); }
  glow(x: number, y: number, rx: number, ry: number, color: string, alpha: number) { const m = this.now; light(this.c, { x: m.k * x + m.x, y: m.k * y + m.y, rx: rx * m.k, ry: ry * m.k, color, alpha: alpha * m.alpha }); }
}
/** A pose under a flat camera: what is drawn lands where the camera would have put it. */
function onto(p: Pose, m: Cam): Pose { const f = 2000 / (2000 + (p.z ?? 0)); return { ...p, scale: (p.scale ?? 1) * m.k, x: 960 + m.k * (p.x - 960) + (m.k * 960 + m.x - 960) / f, y: 540 + m.k * (p.y - 540) + (m.k * 540 + m.y - 540) / f }; }
const rectOf = (s: Screen, name: string): Rect => { const r = s.spots[name]; if (!r) throw new Error(`The screen has no spot "${name}". It has: ${Object.keys(s.spots).join(', ') || 'none'}.`); return r; };
const middle = (r: Rect) => [r[0] + r[2] / 2, r[1] + r[3] / 2] as const;
const dip = (u: number, p: number) => at(u, p - .12, p) * (1 - at(u, p + .08, p + .32));
/** The hand comes in from below, waits on the thing and presses at `p`. */
function comes(s: Stage, u: number, p: number, to: { x: number; y: number }, from: readonly [number, number] = [1560, 1330], leave = Infinity) {
  if (u < p - 1.05) return; const way = handPath([[p - 1.05, from[0], from[1]], [p - .5, lerp(from[0], to.x, .72), lerp(from[1], to.y, .62)], [p - .16, to.x, to.y]])(u), k = at(u, p - .5, p - .16), gone = at(u, leave, leave + .4, inCubic);
  s.hand(lerp(way.x, to.x, k) + 90 * gone, lerp(way.y, to.y, k) + 8 + 620 * gone, dip(u, p), (1 - gone) ** 2);
}
/** The moment of the press: late when the press opens the next shot, else just past the middle. */
const pressAt = (o: Setup) => o.out && ['flood', 'iris', 'zoom'].includes(o.out) ? o.d - .42 : Math.max(1.15, o.d * .56);
/** Lit glass: a dark pill whose edge light runs round it. */
function pill(c: Context2D, l: Look, w: number, h: number, u: number, o: { r?: number; body?: string; edge?: number } = {}) {
  const r = o.r ?? h / 2, a = u * 1.7, g = c.createLinearGradient(Math.cos(a) * w / 2, Math.sin(a) * h, -Math.cos(a) * w / 2, -Math.sin(a) * h); g.addColorStop(0, l.warm); g.addColorStop(.35, l.tint); g.addColorStop(.75, l.accent); g.addColorStop(1, colorLerp(l.accent, l.night, .7));
  c.save(); c.shadowColor = l.accent; c.shadowBlur = 60; c.fillStyle = o.body ?? colorLerp(l.night, l.accent, .12); c.fill(roundRect(-w / 2, -h / 2, w, h, r)); c.restore();
  c.strokeStyle = g; c.lineWidth = o.edge ?? 4; c.stroke(roundRect(-w / 2, -h / 2, w, h, r));
}
function markOf(c: Context2D, b: Brand, l: Look, s: number, tone: Tone) {
  if (b.mark) return b.mark(c, s, l, tone); const p = b.logo ? pictures.get(b.logo) : undefined;
  if (p) { const k = s / p.height; c.drawImage(p, -p.width * k / 2, -s / 2, p.width * k, s); return; }
  c.fillStyle = l.accent; c.fill(roundRect(-s / 2, -s / 2, s, s, s * .28)); text(c, b.name[0]!.toUpperCase(), 0, s * .25, { family: l.head, weight: 700, size: s * .7, color: l.snow, align: 'center' });
}

// ---------------------------------------------------------------- the shots

interface Made { draw(s: Stage): void; /** What stands ready for the next shot at `u`. */ hands?(u: number): Handed }
export interface Kind<K extends ShotKind> {
  /** The shortest and longest it can be. */
  seconds: readonly [number, number];
  /** Most words and letters of its line; the smallest size it is then set in follows. */
  words: number; letters: number;
  lines(slot: Slots[K]): readonly string[];
  size(slot: Slots[K], big: boolean): number;
  /** It hands on a box, so `zoom`, `flood` and `iris` may follow; `part` also `lift`. */
  gives?: 'box' | 'part'; takes?: 'lift';
  /** How strongly the ground is lit, 0–1. */
  glow: number;
  make(slot: Slots[K], o: Setup): Made;
}
const breathe = (u: number, rate = .05, from = 1.04) => from - rate * u;
const tall = (s: Screen) => s.size[1] > s.size[0] * 1.2;
/** The pose that shows a screen `share` high or wide, whichever binds. */
const filling = (s: Screen, w: number, h: number) => Math.min(w / s.size[0], h / s.size[1]);

export const SHOTS: { [K in ShotKind]: Kind<K> } = {
  /** A short line, alone. With `big` it nearly fills the frame. A stroke of light is drawn under its last word. */
  say: { seconds: [1.1, 2.6], words: 5, letters: 28, glow: 1, lines: s => [s.line], size: (s, big) => fit(s.line, big ? 300 : 176), make(slot, o) {
    const size = SHOTS.say.size(slot, o.big), n = words(slot.line), step = ended(n, o.d, .34), last = Math.max(0, slot.line.trimEnd().lastIndexOf(' ') + 1);
    return { draw(s) { s.flat('line', c => { const p = s.line(c, slot.line, 960, 540, size, .02, { step: n > 1 ? step : 0, by: n > 1 ? ' ' : '', ...(n > 1 ? {} : { step: .035 }) }); const k = at(s.u, n * step + .12, n * step + .62, arrive), a = p.at(last), b = p.left + p.width; if (k > 0 && b > a) { const y = 540 + size * .56, g = c.createLinearGradient(a, 0, b, 0), l = o.look; g.addColorStop(0, colorLerp(l.accent, l.warm, .1)); g.addColorStop(1, l.warm); c.strokeStyle = g; c.lineWidth = Math.max(5, size * .045); c.lineCap = 'round'; c.beginPath(); c.moveTo(a + size * .05, y); c.quadraticCurveTo(lerp(a, b, .5 * k), y + size * .07, lerp(a + size * .05, b, k), y - size * .01); c.globalAlpha *= clamp(k * 5); c.stroke(); } }, breathe(s.u, .055, 1.05)); } };
  } },
  /** A line that is being typed, unevenly, with its caret. */
  type: { seconds: [1.7, 3.6], words: 8, letters: 34, glow: 1, lines: s => [s.line], size: s => fit(s.line, 128), make(slot, o) {
    const size = SHOTS.type.size(slot, false), n = [...slot.line].length, each = Math.min(.075, (o.d - .95) / n), step = [...slot.line].map((_, i) => .12 + i * each + .016 * Math.sin(i * 2.7) + (i > n * .55 ? each * 2 : 0)), end = step[n - 1]!;
    return { draw(s) { const on = s.u < end + .1 ? 1 : .5 + .5 * Math.tanh(5 * Math.cos((s.u - end) * 8)); s.flat('line', c => s.line(c, slot.line, 960, 540, size, 0, { by: '', step, duration: .16, reach: 4, caret: `rgba(${o.tone === 'night' ? '226, 232, 255' : '40, 50, 60'}, ${(.8 * on).toFixed(3)})` }), breathe(s.u, .036, 1.06)); } };
  } },
  /** A line too long for the frame: the camera follows its writing edge. */
  run: { seconds: [1.8, 3], words: 8, letters: 40, glow: .5, lines: s => [s.line], size: () => 224, make(slot, o) {
    const n = words(slot.line), step = Math.min(.2, (o.d - .75) / n); return { draw(s) { s.flat('line', c => s.line(c, slot.line, 960, 540, 224, .08, { step, duration: .5, reach: 2.6, stop: 1770 }), breathe(s.u, .03, 1.03)); } };
  } },
  /** A line in the middle of everything that wants attention: small cards at many depths while the camera backs away. */
  swarm: { seconds: [2.4, 4], words: 5, letters: 28, glow: 1, lines: s => [s.line], size: s => fit(s.line, 124, 1100), make(slot, o) {
    const size = SHOTS.swarm.size(slot, false), step = ended(words(slot.line), o.d, .2), STAND = [[-700, -330, 260], [690, -350, -240], [-760, 300, -420], [640, 330, 320], [-60, -430, 520], [80, 440, 60], [-1010, -20, 620], [1010, -10, 480]] as const;
    return { draw(s) { slot.bits.slice(0, 8).forEach((b, i) => { const [x, y, z] = STAND[i]!, a = .12 + i * .09, way = (u: number): Pose => { const k = at(u, a, a + .8, arrive), back = 1 - .04 * u; return { x: 960 + x * back * (1.25 - .25 * k), y: 540 + y * back * (1.25 - .25 * k), z: z + 110 * u - 900 * (1 - k), scale: .82, rx: 5, ry: x < 0 ? 16 - 3 * u : -16 + 3 * u, rz: (i % 2 ? 1 : -1) * (3 + u) }; }; s.slab(b, way, {}, { name: `b${i}`, blur: z < -300 ? 5 : z > 400 ? 4 : 1.2, lens: 0, alpha: at(s.u, a, a + .3), ...(o.tone === 'night' ? { shade: { color: o.look.night, by: .5, to: i % 2 ? 60 : 130, from: .3 } } : {}) }); }); s.flat('line', c => s.line(c, slot.line, 960, 540, size, .1, { step }), breathe(s.u, .03, 1.05)); } };
  } },
  /** The product's name as a word, then what it does in a lit pill. */
  name: { seconds: [1.9, 3], words: 5, letters: 30, glow: .6, lines: s => [s.tagline], size: () => 64, make(slot, o) {
    const name = o.brand.name, size = fit(name, 250, 1300), w = Math.max(420, [...slot.tagline].length * 34 + 130);
    return { draw(s) { const up = at(s.u, .48, 1.05, arrive); s.flat('name', c => { s.line(c, name, 960, lerp(540, 450, up), size * lerp(1.14, 1, up), .02, { by: '', step: .04, duration: .46 }); if (up > 0) { c.save(); c.globalAlpha *= clamp(up * 2); c.translate(960, lerp(760, 690, up)); pill(c, o.look, lerp(220, w, up), 128, s.u); s.line(c, slot.tagline, 0, 0, 64, .8, { step: .1, color: o.look.snow, color2: o.look.tint }); c.restore(); } }, breathe(s.u, .04, 1.05)); } };
  } },
  /** A whole screen in perspective, always turning a little; the far side is out of focus. With a line, the line stands over it. */
  tilt: { seconds: [1.9, 4], words: 5, letters: 30, glow: .75, gives: 'part', lines: s => s.line ? [s.line] : [], size: s => s.line ? fit(s.line, 108, tall(s.screen) ? 900 : 1500) : 108, make(slot, o) {
    const { screen } = slot, phone = tall(screen), line = slot.line, S = phone ? filling(screen, 800, 1010) : filling(screen, line ? 1500 : 1660, line ? 900 : 1060), x = phone && line ? 1400 : 985, y = phone ? 560 : line ? 690 : 570, focus = slot.focus ?? Object.keys(screen.spots)[0]!, r = rectOf(screen, focus), dx = phone ? 0 : (r[0] + r[2] / 2 - screen.size[0] / 2) * S, dy = phone ? 0 : (r[1] + r[3] / 2 - screen.size[1] / 2) * S, side = dx > 0 ? -1 : 1, d = o.d;
    const way = poses([[-.45, { x, y: y + 260, z: 420, scale: S * .94, rx: 26, ry: side * 30, rz: side * 4 }], [.62, { x, y, scale: S, rx: 11, ry: side * 20, rz: side * 2.4 }], [Math.max(1.1, d * .66), { x: x - dx * .05, y: y - dy * .05 - 8, scale: S * 1.045, rx: 8, ry: side * 14, rz: side * 1.6 }], [d + .5, { x: x - dx * .24, y: y - dy * .24 - 14, scale: S * 1.15, rx: 5, ry: side * 7, rz: side * .7 }]]), size = line ? SHOTS.tilt.size(slot, false) : 0;
    return { draw(s) { const up = o.out === 'lift' && s.u > d - .36; s.slab(screen, way, up ? { hide: focus } : {}, { focus: middle(r), lens: 34 }); if (line) s.flat('line', c => s.line(c, line, phone ? 600 : 960, phone ? 540 : 138, size, .3, { step: .09 }), breathe(s.u, .025, 1.03)); },
      hands(u) { const q = project(way(u), screen.size, middle(r)); return { box: [q.x - r[2] * q.scale / 2, q.y - r[3] * q.scale / 2, r[2] * q.scale, r[3] * q.scale, 24], part: { screen, spot: focus, way } }; } };
  } },
  /** One control, as large as a hand: the camera is already there, the hand comes and presses. */
  press: { seconds: [1.6, 3], words: 0, letters: 0, glow: .6, gives: 'box', lines: () => [], size: () => 120, make(slot, o) {
    const { screen, spot } = slot, r = rectOf(screen, spot), p = pressAt(o), S = clamp(Math.min(760 / r[2], 250 / r[3]), 1, 4), m = middle(r), d = o.d;
    const way = poses([[-.4, aim(screen.size, m, [1010, 600], { scale: S * .78, rx: 12, ry: -20, rz: -2 })], [.6, aim(screen.size, m, [975, 560], { scale: S * .92, rx: 7, ry: -12, rz: -1.2 })], [p, aim(screen.size, m, [960, 540], { scale: S, rx: 4, ry: -5, rz: -.4 })], [Math.max(d, p) + .6, aim(screen.size, m, [960, 540], { scale: S * 1.07, rx: 3, ry: -2 })]]);
    return { draw(s) { const q = s.spot(screen, way, spot), k = at(s.u, p, p + .6, ease.outCubic); s.slab(screen, way, { press: { [spot]: dip(s.u, p) } }, { focus: m, lens: 46 }); s.glow(q.x, q.y, q.w * .9, q.h * 1.7, o.look.accent, .3 * at(s.u, p - .3, p) * (1 - at(s.u, p + .1, p + .6))); if (k > 0 && k < 1) s.flat('ring', c => { c.globalAlpha *= (1 - k) ** 2 * .7; c.strokeStyle = o.look.accent; c.lineWidth = 10 * (1 - k) + 2; const g = 110 * k; c.stroke(roundRect(960 - q.w / 2 - g, 540 - q.h / 2 - g, q.w + 2 * g, q.h + 2 * g, 30 + g)); }); comes(s, s.u, p, { x: q.x + q.w * .16, y: q.y + q.h * .12 }, [1560, 1330], p + .35); },
      hands(u) { const q = project(way(u), screen.size, m), k = .9; return { box: [q.x - r[2] * q.scale * k / 2, q.y - r[3] * q.scale * k / 2, r[2] * q.scale * k, r[3] * q.scale * k, 30] }; } };
  } },
  /** One part of a screen on its own, flat and large; it switches on, with a line under it. */
  detail: { seconds: [1.6, 3], words: 5, letters: 30, glow: .7, gives: 'box', takes: 'lift', lines: s => [s.line], size: s => fit(s.line, 112, 1400), make(slot, o) {
    const { screen, spot } = slot, r = rectOf(screen, spot), size = [r[2], r[3]] as const, S = Math.min(1560 / r[2], 360 / r[3]), p = Math.max(.95, o.d * .5), n = SHOTS.detail.size(slot, false);
    const own = poses([[-.4, { x: 960, y: 520, z: 300, scale: S * .9, rx: 16, ry: 14, rz: 1 }], [.55, { x: 960, y: 430, scale: S * .97, rx: 5, ry: 4, rz: .4 }], [o.d + .5, { x: 960, y: 418, scale: S * 1.05, rx: 1, ry: -3, rz: 0 }]]), from = o.lifted, way = (u: number): Pose => { const k = from ? at(u, -.36, .42, ease.inOutCubic) : 1; return k >= 1 ? own(u) : mixPose(part(from!.way(u), screen.size, r), own(u), k); };
    return { draw(s) { const on = at(s.u, p, p + .4, arrive); s.slab(screen, way, { on: { [spot]: on } }, { rect: r, radius: 20, lens: 0, ...(o.tone === 'night' ? { shade: { color: o.look.night, by: .35, to: 40, from: .5 } } : {}) }); s.flat('line', c => s.line(c, slot.line, 960, 800, n, .28, { step: .09 }), breathe(s.u, .03, 1.04)); const q = project(onto(way(s.u), s.now), size, [r[2] * .86, r[3] * .6]); comes(s, s.u, p, q, [1660, 1330], p + .4); },
      hands(u) { const q = project(way(u), size, [r[2] / 2, r[3] / 2]); return { box: [q.x - r[2] * q.scale / 2, q.y - r[3] * q.scale / 2, r[2] * q.scale, r[3] * q.scale, 30] }; } };
  } },
  /** A document hangs in the air between two halves of a line, turns to face us, and is read from top to bottom. */
  read: { seconds: [3.2, 5], words: 3, letters: 14, glow: .4, gives: 'box', lines: s => s.line, size: s => Math.min(...s.line.map(v => fit(v, 108, 560))), make(slot, o) {
    const { screen, line } = slot, d = o.d, H = screen.size[1], a = Math.min(1.65, d * .4), b = a + .6, size = SHOTS.read.size(slot, false), S = filling(screen, 900, 800), B = 900 / screen.size[0], n = slot.spots.length, step = (d - b - .75) / n, when = (i: number) => b + .12 + i * step;
    const way = poses([[-.45, { x: 960, y: 620, z: 700, scale: S, rx: 18, ry: -52, rz: -8 }], [.6, { x: 960, y: 545, scale: S, rx: 6, ry: -18, rz: -1.5 }], [a, { x: 960, y: 540, scale: S * 1.05, rx: 5, ry: 14, rz: 2 }], [b, { x: 960, y: 540 + (H * B - 1000) * .32, scale: B * .94, rx: 3, ry: 4, rz: .4 }], [d + .5, { x: 960, y: 540 - (H * B - 1000) * .2, scale: B * 1.02, rx: 0, ry: -2, rz: 0 }]]);
    return { draw(s) { const gone = at(s.u, a - .1, a + .24, inCubic), g = 365 + 12 * s.u, bar = at(s.u, b - .15, d - .55), on = Object.fromEntries(slot.spots.map((k, i) => [k, at(s.u, when(i), when(i) + .34, arrive)])); s.glow(960, 540, 900, 760, o.look.accent, .32);
      s.slab(screen, way, { on }, { lens: 14 }); if (bar > 0 && bar < 1) { const p = onto(way(s.u), s.now), y = H * (.18 + .8 * bar), l = project(p, screen.size, [0, y]), r = project(p, screen.size, [screen.size[0], y]); s.glow((l.x + r.x) / 2, (l.y + r.y) / 2, (r.x - l.x) * .62, 46, o.look.accent, .85 * hump(bar) ** .4); }
      if (gone < 1) s.flat('words', c => { s.line(c, line[0], 960 - g, 540, size, .3, { step: .12, align: 'right' }); s.line(c, line[1], 960 + g, 540, size, .55, { step: .12, align: 'left' }); }, 1 + .3 * gone, { blur: 14 * gone, alpha: (1 - gone) ** 2 }); },
      hands(u) { const q = project(way(u), screen.size, [screen.size[0] / 2, H / 2]); return { box: [q.x - 400, 200, 800, 680, 40] }; } };
  } },
  /** Something is carried in by the hand and let go over a window, which takes it. */
  drop: { seconds: [2.5, 4], words: 5, letters: 30, glow: .5, gives: 'part', lines: s => [s.line], size: s => fit(s.line, 104, 1500), make(slot, o) {
    const { screen, item } = slot, r = rectOf(screen, slot.spot), d = o.d, p = Math.max(1.15, d * .5), S = tall(screen) ? filling(screen, 900, 1000) : filling(screen, 1500, 960), lit = slot.lights, size = SHOTS.drop.size(slot, false), I = filling(item, 430, 520);
    const way = poses([[-.45, { x: 900, y: 660, z: 320, scale: S * .92, rx: 18, ry: 30, rz: 3 }], [.6, { x: 900, y: 560, scale: S, rx: 8, ry: 20, rz: 2 }], [p, { x: 900, y: 570, scale: S * 1.03, rx: 7, ry: 14, rz: 1.6 }], [p + .6, { x: 960, y: 690, scale: S * .99, rx: 5, ry: 4, rz: .3 }], [d + .5, { x: 960, y: 680, scale: S * 1.04, rx: 3, ry: 0, rz: 0 }]]);
    const to = (u: number) => { const q = project(way(u), screen.size, middle(r)); return q; }, path = handPath([[.2, 1700, 1380], [p * .66, 1400, 720], [p - .06, 1200, 640], [p + .5, 1620, 1380]]);
    return { draw(s) { const into = at(s.u, p - .16, p + .16), over = at(s.u, p - .5, p - .15) * (1 - at(s.u, p + .1, p + .5)), got = lit ? at(s.u, p + .18, p + .6, arrive) : 0; s.slab(screen, way, { on: { [slot.spot]: over, ...(lit ? { [lit]: got } : {}) } }, { lens: 18, focus: middle(r) });
      const h = path(s.u), hold = (u: number): Pose => { const v = path(u), q = to(u); return mixPose({ x: v.x - 60, y: v.y - 210, scale: I, rx: 8, ry: -10, rz: lerp(9, 2, at(u, .3, p)) }, { x: q.x, y: q.y, scale: I * .42, rx: 5, ry: 6, rz: 0 }, at(u, p - .16, p + .16)); }; if (into < 1) s.slab(item, hold, {}, { name: 'item', lens: 0, alpha: at(s.u, .2, .4) * (1 - at(into, .6, 1)), shadow: { color: '#000000', alpha: .34, y: 34, blur: 60 } }); if (s.u > .2) s.hand(h.x, h.y, 1 - at(s.u, p, p + .14), 1 - at(s.u, p + .3, p + .5));
      s.flat('line', c => s.line(c, slot.line, 960, 132, size, p + .2, { step: .08 }), breathe(s.u - p, .03, 1.04)); },
      hands(u) { const q = to(u); return { box: [q.x - r[2] * q.scale / 2, q.y - r[3] * q.scale / 2, r[2] * q.scale, r[3] * q.scale, 30], part: { screen, spot: lit ?? slot.spot, way } }; } };
  } },
  /** The camera walks down a form: one answer, another, the button. */
  choose: { seconds: [3, 4.8], words: 0, letters: 0, glow: .55, gives: 'box', lines: () => [], size: () => 120, make(slot, o) {
    const { screen } = slot, d = o.d, [A, B, C] = [rectOf(screen, slot.spots[0]), rectOf(screen, slot.spots[1]), rectOf(screen, slot.button)], W = screen.size[0], p3 = o.out && ['flood', 'iris', 'zoom'].includes(o.out) ? d - .42 : d - .75, p1 = Math.max(1.05, p3 * .4), p2 = lerp(p1, p3, .5), K = 1240 / W;
    const way = poses([[-.45, { x: 980, y: 900, z: 300, scale: K * .8, rx: 20, ry: -22, rz: -2.5 }], [.6, aim(screen.size, [W / 2, A[1] - 40], [1000, 470], { scale: K * .92, rx: 10, ry: -13, rz: -1.6 })], [p1, aim(screen.size, [W / 2, A[1] + A[3]], [985, 560], { scale: K, rx: 9, ry: -7, rz: -1 })], [p2, aim(screen.size, [W / 2, B[1] + B[3] / 2], [960, 560], { scale: K * 1.06, rx: 9, ry: 5, rz: 1 })], [p3, aim(screen.size, middle(C), [960, 575], { scale: K * 1.14, rx: 5, ry: 2, rz: .3 })], [d + .5, aim(screen.size, middle(C), [960, 550], { scale: K * 1.22, rx: 3, ry: 0 })]]);
    return { draw(s) { const u = s.u, on = { [slot.spots[0]]: at(u, p1, p1 + .32, arrive), [slot.spots[1]]: at(u, p2, p2 + .32, arrive) }; s.slab(screen, way, { on, press: { [slot.button]: dip(u, p3) } }, { lens: 30, focus: [W / 2, lerp(lerp(A[1], B[1], at(u, p1 + .1, p2)), C[1], at(u, p2 + .1, p3))] });
      const q = [slot.spots[0], slot.spots[1], slot.button].map(n => s.spot(screen, way, n)), off = (i: number) => ({ x: q[i]!.x + q[i]!.w * .12, y: q[i]!.y + q[i]!.h * .14 }), k0 = at(u, p1 - .85, p1 - .14), k1 = at(u, p1 + .24, p2 - .14), k2 = at(u, p2 + .24, p3 - .14), x = lerp(lerp(lerp(1500, off(0).x, k0), off(1).x, k1), off(2).x, k2), y = lerp(lerp(lerp(1380, off(0).y, k0), off(1).y, k1), off(2).y, k2); if (u > p1 - .85) s.hand(x, y, dip(u, p1) + dip(u, p2) + dip(u, p3)); },
      hands(u) { const q = project(way(u), screen.size, middle(C)); return { box: [q.x - C[2] * q.scale / 2, q.y - C[3] * q.scale / 2, C[2] * q.scale, C[3] * q.scale, 30] }; } };
  } },
  /** Names arrive one under the other, each is ticked, and together they close into one lit line. */
  stack: { seconds: [2.6, 4], words: 4, letters: 24, glow: .9, gives: 'box', lines: s => [s.line], size: s => fit(s.line, 112, 900), make(slot, o) {
    const rows = slot.rows.slice(0, 3), n = rows.length, d = o.d, j = d - 1.35, size = SHOTS.stack.size(slot, false), W = 1180, h = 176, gap = 24, inn = (i: number) => .04 + i * Math.min(.26, (j - .7) / n), ok = (i: number) => inn(i) + .46, l = o.look, w = Math.max(760, [...slot.line].length * size * .56 + 220);
    return { draw(s) { const join = at(s.u, j, j + .5, ease.inOutCubic), face = 1 - at(join, .25, .6); s.flat('rows', c => {
      for (let i = n - 1; i >= 0; i--) { const k = at(s.u, inn(i), inn(i) + .5, arrive); if (k <= 0 || join >= 1) continue; const y = lerp(540 + (i - (n - 1) / 2) * (h + gap) + 120 * (1 - k), 540, join), on = at(s.u, ok(i), ok(i) + .3, arrive), [name, role] = rows[i]!, ww = lerp(W, w, join), hh = lerp(h, 190, join); layer(c, `row${i}`, clamp(k * 1.7) * (1 - at(join, .72, 1)), b => { b.save(); b.shadowColor = colorLerp(l.accent, l.night, .4); b.shadowBlur = 46; b.shadowOffsetY = 16; b.fillStyle = colorLerp(l.paper, colorLerp(l.night, l.accent, .12), at(join, .3, .9)); b.fill(roundRect(960 - ww / 2, y - hh / 2, ww, hh, lerp(32, hh / 2, join))); b.restore(); if (face <= 0) return; b.globalAlpha *= face;
        b.fillStyle = colorLerp(l.accent, l.warm, i / 3); b.beginPath(); b.arc(960 - W / 2 + 96, y, 44, 0, 7); b.fill(); const T = (v: string, x: number, yy: number, sz: number, col: string, wt: number, al: 'left' | 'center') => text(b, v, x, yy + sz * .36, { family: l.body, weight: wt, size: sz, color: col, align: al, tracking: -.5 }); T(name.split(' ').map(v => v[0]).join(''), 960 - W / 2 + 96, y, 34, l.paper, 700, 'center'); T(name, 960 - W / 2 + 170, y - 22, 46, l.text, 680, 'left'); T(role, 960 - W / 2 + 170, y + 32, 31, l.soft, 500, 'left');
        const x = 960 + W / 2 - 180; b.fillStyle = colorLerp(l.fill, l.accent, on); b.fill(roundRect(x - 124, y - 40, 248, 80, 40)); if (on < 1) { b.globalAlpha = b.globalAlpha * (1 - on); T('Waiting', x, y, 32, l.soft, 600, 'center'); b.globalAlpha = 1 * face * clamp(k * 1.7); } if (on > 0) { b.globalAlpha *= on; T(slot.done, x, y, 32, l.paper, 680, 'center'); } }); }
      if (join > .6) { c.save(); c.globalAlpha *= at(join, .6, 1); c.translate(960, 540); pill(c, l, lerp(w, w * .97, at(s.u, j + .5, d)), 190, s.u); c.restore(); } if (s.u > j + .2) s.line(c, slot.line, 960, 540, size, j + .34, { step: .08, color: l.snow, color2: l.tint }); }, breathe(s.u, .03, 1.04)); },
      hands() { return { box: [960 - w / 2, 445, w, 190, 95] }; } };
  } },
  /** Three phones stand up side by side at three depths under a line, and the camera walks past them. */
  phones: { seconds: [2.4, 4.2], words: 5, letters: 30, glow: .7, gives: 'box', lines: s => [s.line], size: s => fit(s.line, 112, 1500), make(slot, o) {
    const size = SHOTS.phones.size(slot, false), d = o.d, ORDER = [0, 2, 1] as const, STAND = [[455, 14, 260, .1], [960, 0, 0, 0], [1465, -14, 260, .2]] as const, ways = STAND.map(([x, ry, z, wait]) => poses([[wait - .1, { x: x + (x - 960) * .5, y: 1500, z: z + 300, scale: .74, rx: 30, ry: ry * 2.6 }], [wait + .85, { x, y: 800, z, scale: .74, rx: 6, ry: ry * 1.5 }], [d + .5, { x: x - 70, y: 690, z: z - 60, scale: .78, rx: 2, ry: ry * .7 - 3 }]]));
    return { draw(s) { for (const i of ORDER) s.slab(slot.screens[i], ways[i]!, {}, { name: `p${i}`, lens: 0, blur: i === 1 ? 0 : 1.6, alpha: at(s.u, STAND[i]![3] - .1, STAND[i]![3] + .16), rim: { color: '#101114', color2: colorLerp('#101114', o.look.accent, .4), at: -90, glow: 0, width: 7 } }); s.flat('line', c => s.line(c, slot.line, 960, 150, size, .12, { step: .1 }), breathe(s.u, .022, 1.03)); },
      hands(u) { const p = ways[1]!(u); return { box: [p.x - 200, 300, 400, 780, 60] }; } };
  } },
  /** Four cards come out from behind a line and stand round it. */
  fan: { seconds: [2.2, 4], words: 5, letters: 28, glow: .9, lines: s => [s.line], size: s => fit(s.line, 120, 1000), make(slot, o) {
    const size = SHOTS.fan.size(slot, false), STAND: readonly Pose[] = [{ x: 345, y: 235, z: -40, rx: 6, ry: 16, rz: -5 }, { x: 1590, y: 220, z: 160, rx: 8, ry: -14, rz: 6 }, { x: 375, y: 860, z: 220, rx: -8, ry: 14, rz: 5 }, { x: 1570, y: 850, z: -80, rx: -6, ry: -16, rz: -4 }];
    return { draw(s) { slot.cards.forEach((b, i) => { const p = STAND[i]!, a = .04 + i * .07, S = filling(b, 600, 380), way = (u: number): Pose => { const k = at(u, a, a + .75, arrive), v = u * 14; return { ...mixPose({ x: 960, y: 540, z: 1500, scale: S, rx: 0, ry: p.ry! * 4, rz: 0 }, { ...p, scale: S }, k), x: lerp(960, p.x + (p.x < 960 ? -v : v), k), y: lerp(540, p.y + (p.y < 540 ? -v : v) * .5, k), rz: p.rz! * k + (i % 2 ? u : -u) }; }; s.slab(b, way, {}, { name: `c${i}`, lens: 0, alpha: at(s.u, a, a + .26), ...(o.tone === 'night' ? { shade: { color: o.look.night, by: .4, to: i % 2 ? 60 : 130, from: .4 } } : {}) }); }); s.flat('line', c => s.line(c, slot.line, 960, 540, size, .34, { step: .1 }), breathe(s.u, .035, 1.06)); } };
  } },
  /** One number, as large as the frame allows, rolls to its value while light rises inside it. */
  count: { seconds: [1.9, 3.4], words: 5, letters: 30, glow: .8, gives: 'box', lines: s => [s.line], size: s => fit(s.line, 100, 1300), make(slot, o) {
    const show = (n: number) => `${slot.before ?? ''}${Math.round(n).toLocaleString('en-US')}${slot.after ?? ''}`, last = show(slot.to), size = fit(last, 440, 1560), under = SHOTS.count.size(slot, false), l = o.look, end = Math.min(o.d - .7, 1.5), style: TextStyle = { family: l.head, weight: l.weight, size, color: '#fff', align: 'center', tracking: 0 };
    return { draw(s) { const k = at(s.u, -.1, end, arrive), n = lerp(slot.from, slot.to, k), v = show(n), y = 490, top = y + size * .42 - size * .95 * at(s.u, .1, end + .3); s.flat('number', c => { const g = c.createLinearGradient(0, top - size * .16, 0, top + size * .16), dim = o.tone === 'night' ? colorLerp(l.night, l.snow, .3) : colorLerp(l.day, l.accent, .34); g.addColorStop(0, dim); g.addColorStop(1, o.tone === 'night' ? l.snow : l.accent);
      const cell = size * .62, narrow = size * .3, w = [...v].map(ch => /\d/.test(ch) ? cell : /[.,: ]/.test(ch) ? narrow : size * .6), W = w.reduce((a, b) => a + b, 0); steady(c, 'n', [960 - W / 2 - size, y - size, W + size * 2, size * 2], b => { let x = 960 - W / 2; [...v].forEach((ch, i) => { text(b, ch, x + w[i]! / 2, y + size * .35, { ...style, color: g }); x += w[i]!; }); }); s.line(c, slot.line, 960, 850, under, .3, { step: .09 }); }, breathe(s.u, .035, 1.06)); s.glow(960, 560, 900, 420, l.accent, .16 + .16 * hump(s.u / o.d)); },
      hands() { return { box: [560, 300, 800, 400, 120] }; } };
  } },
  /** A ring is drawn, a tick lands in it, and a line says what is true now. */
  done: { seconds: [1.7, 3], words: 5, letters: 30, glow: 1, gives: 'box', lines: s => [s.line], size: s => fit(s.line, 104, 1400), make(slot, o) {
    const size = SHOTS.done.size(slot, false), l = o.look; return { draw(s) { const u = s.u, k = at(u, -.05, .72, arrive), t = at(u, .42, .8, arrive), up = at(u, .5, 1, ease.inOutCubic), y = lerp(540, 440, up), R = 176 * (1 + .05 * hump((u - .42) / .5)); s.glow(960, y, 620, 520, l.accent, .34); s.flat('ring', c => { const g = c.createLinearGradient(960 - R, y - R, 960 + R, y + R); g.addColorStop(0, l.tint); g.addColorStop(.55, l.accent); g.addColorStop(1, l.warm); c.save(); c.shadowColor = l.accent; c.shadowBlur = 50; c.strokeStyle = g; c.lineWidth = 15; c.lineCap = c.lineJoin = 'round'; const a = -Math.PI / 2 + 1.1 * k + u * .25; if (k > 0) { c.beginPath(); c.arc(960, y, R, a, a + Math.PI * 2 * k); c.stroke(); } if (t > 0) { c.lineWidth = 19; c.strokeStyle = s.color; c.setLineDash([250 * t, 600]); c.beginPath(); c.moveTo(960 - 74, y + 6); c.lineTo(960 - 20, y + 60); c.lineTo(960 + 84, y - 60); c.stroke(); } c.restore(); s.line(c, slot.line, 960, 760, size, .7, { step: .08 }); }, breathe(u, .04, 1.07)); },
      hands() { return { box: [960 - 176, 440 - 176, 352, 352, 176] }; } };
  } },
  /** Everything there is, laid out as a floor the camera glides over; then it falls out of focus under a line. */
  wall: { seconds: [2.4, 4.2], words: 5, letters: 28, glow: .6, lines: s => [s.line], size: s => fit(s.line, 168, 1500), make(slot, o) {
    const W = 3300, H = 2300, cols = 4, gap = 56, cw = (W - gap * (cols + 1)) / cols, y0 = Array.from({ length: cols }, (_, i) => -120 - 170 * (i % 2)), tiles: [Screen, number, number, number][] = []; for (let i = 0, n = 0; n < 24; n++, i = y0.indexOf(Math.min(...y0))) { const s = slot.screens[(n * 2 + i) % slot.screens.length]!, k = cw / s.size[0]; if (y0[i]! > H) break; tiles.push([s, gap + i * (cw + gap), y0[i]!, k]); y0[i] = y0[i]! + s.size[1] * k + gap; }
    const floor: Screen = { size: [W, H], radius: 0, spots: {}, draw(c, l) { for (const [s, x, y, k] of tiles) { c.save(); c.translate(x, y); c.scale(k, k); c.save(); c.shadowColor = 'rgba(0, 0, 0, .25)'; c.shadowBlur = 40; c.fillStyle = l.paper; c.fill(roundRect(0, 0, ...s.size, (s.radius ?? 26) / 1)); c.restore(); c.beginPath(); c.roundRect(0, 0, ...s.size, s.radius ?? 26); c.clip(); s.draw(c, l, {}); c.restore(); } } }, d = o.d, f = Math.max(.8, d * .36), size = SHOTS.wall.size(slot, false), n = words(slot.line);
    const way = poses([[-.45, { x: 900, y: 860, z: 500, scale: 1, rx: 50, rz: -14 }], [.7, { x: 930, y: 620, z: 160, scale: 1, rx: 42, rz: -9 }], [d + .5, { x: 1000, y: 420, z: 60, scale: 1, rx: 36, rz: -3 }]]);
    return { draw(s) { const soft = at(s.u, f, f + .55); s.slab(floor, way, {}, { lens: 24, rim: { color: '#000000', glow: 0, width: 0, alpha: 0 }, shadow: { alpha: 0 }, sheen: 0, shade: { color: o.tone === 'night' ? o.look.night : o.look.day, by: .5, to: -70, from: .35 }, blur: 13 * soft, res: .5, alpha: 1 - .62 * soft }); if (s.u > f - .1) s.flat('line', c => s.line(c, slot.line, 960, 540, size, f + .12, { step: ended(n, d - f, .3) }), breathe(s.u - f, .05, 1.07)); } };
  } },
  /** One lit button, as large as the frame allows. */
  cta: { seconds: [1.6, 3.2], words: 4, letters: 22, glow: .8, gives: 'box', lines: s => [s.line], size: s => fit(s.line, 132, 1100), make(slot, o) {
    const size = SHOTS.cta.size(slot, false), w = [...slot.line].length * size * .56 + 260, h = size * 2.3, l = o.look; return { draw(s) { const k = at(s.u, -.05, .62, arrive), z = breathe(s.u, .045, 1.08); s.glow(960, 540, w * .75, h * 1.5, l.accent, .42); s.flat('pill', c => { [1.35, 1.8, 2.35].forEach((r, i) => { c.strokeStyle = colorLerp(s.o.tone === 'night' ? l.night : l.day, l.accent, (.3 - .08 * i) * k); c.lineWidth = 2; const g = (r - 1) * 240 * (.8 + .2 * k) + 12 * s.u; c.stroke(roundRect(960 - w / 2 - g, 540 - h / 2 - g, w + g * 2, h + g * 2, h / 2 + g)); }); c.save(); c.translate(960, 540); pill(c, l, lerp(h, w, k), h, s.u, { edge: 6 }); c.restore(); s.line(c, slot.line, 960, 540, size, .28, { by: '', step: .028, duration: .3, color: l.snow, color2: l.tint }); }, z); },
      hands() { return { box: [960 - w / 2, 540 - h / 2, w, h, h / 2] }; } };
  } },
  /** The last card: a ring of light closes into the mark, the name is written beside it, the address under both. */
  end: { seconds: [2.8, 4.6], words: 6, letters: 34, glow: 1, lines: s => s.line ? [s.line] : [], size: s => s.line ? fit(s.line, 72, 1300) : 72, make(slot, o) {
    const l = o.look, name = o.brand.name, size = fit(name, 190, 1050), w = [...name].length * size * .55, M = size * 1.12, gap = size * .34, left = 960 - (M + gap + w) / 2, url = o.brand.url; return { draw(s) { const u = s.u, k = at(u, -.1, .7, arrive), go = at(u, .5, 1.05, ease.inOutCubic), y = slot.line ? 450 : 500, x = lerp(960, left + M / 2, go), a = at(u, .3, .58); s.flat('end', c => {
      const r = lerp(1180, M * .74, k); c.save(); c.strokeStyle = colorLerp(l.accent, l.warm, k); c.shadowColor = l.accent; c.shadowBlur = 40; c.lineWidth = lerp(70, 8, k); c.globalAlpha *= at(u, -.1, .2) * (1 - at(u, .55, .95)); c.beginPath(); c.arc(x, y, r, 0, 7); c.stroke(); c.restore();
      layer(c, 'mark', a, b => { b.translate(x, y); const z = lerp(.6, 1, at(u, .3, .85, springs.pop)); b.scale(z, z); markOf(b, o.brand, l, M, o.tone); }); if (u > .6) s.line(c, name, left + M + gap, y - size * .02, size, .74, { by: '', step: .045, duration: .4, align: 'left', color2: s.color }); if (slot.line) s.line(c, slot.line, 960, 660, SHOTS.end.size(slot, false), 1.15, { step: .08 });
      const b = at(u, 1.35, 1.8, arrive); if (b > 0) { c.save(); c.globalAlpha *= clamp(b * 1.6); const ww = [...url].length * 26 + 110; c.translate(960, (slot.line ? 850 : 800) + 40 * (1 - b)); pill(c, l, lerp(140, ww, b), 96, u, { edge: 3 }); s.line(c, url, 0, 0, 46, 1.5, { by: '', step: .02, duration: .24, color: l.snow, color2: l.snow }); c.restore(); } }, 1.05 - .016 * u); } };
  } },
};

// ---------------------------------------------------------------- the film

/** The kinds of handoff that may stand between two shots, in the order to prefer them. */
export function allowed(a: ShotKind, b: ShotKind, change = false): Via[] {
  const from = SHOTS[a] as Kind<ShotKind>, to = SHOTS[b] as Kind<ShotKind>; if (change) return [...(from.gives ? ['iris', 'flood'] as const : []), 'fold'];
  return [...(from.gives === 'part' && to.takes === 'lift' ? ['lift'] as const : []), ...(from.gives ? ['zoom'] as const : []), 'swap', 'through', 'slide', 'rise', 'pull'];
}
/** What is wrong with a table and its content, in words someone can act on. */
export function problems(b: Blueprint, content: Readonly<Record<string, unknown>>): string[] {
  const out: string[] = []; b.shots.forEach((r, i) => {
    const k = SHOTS[r.kind] as Kind<ShotKind>, slot = content[r.id] as Slots[ShotKind] | undefined, next = b.shots[i + 1];
    if (r.seconds < k.seconds[0] - 1e-6 || r.seconds > k.seconds[1] + 1e-6) out.push(`${r.id} ${r.kind}: ${r.seconds} s, it takes ${k.seconds[0]}–${k.seconds[1]} s.`);
    if (next && (!r.via || !allowed(r.kind, next.kind, r.tone !== next.tone).includes(r.via))) out.push(`${r.id} ${r.kind}: cannot become ${next.kind} by '${r.via ?? ''}'. Use ${allowed(r.kind, next.kind, r.tone !== next.tone).join(', ')}.`);
    if (!slot) { out.push(`${r.id} ${r.kind}: its content is missing. It shows: ${r.see}.`); return; }
    for (const line of k.lines(slot)) { const w = words(line), n = [...line].length; if (w > k.words || n > k.letters) out.push(`${r.id} ${r.kind}: "${line}" is ${w} words and ${n} letters; at most ${k.words} words and ${k.letters} letters.`); }
  });
  for (const id of Object.keys(content)) if (!b.shots.some(r => r.id === id)) out.push(`${id} is not a shot of this film.`);
  return out;
}
function ground(c: Context2D, tone: Tone, l: Look, t: number, k: number) {
  c.fillStyle = tone === 'night' ? l.night : l.day; c.fillRect(-300, -300, 2520, 1680); const s = Math.sin(t * .9), v = Math.cos(t * .7);
  if (tone === 'night') { light(c, { x: 1780 - 160 * s, y: 80 + 90 * v, rx: 900, ry: 700, color: colorLerp(l.night, l.warm, .3), alpha: .5 }); light(c, { x: 960 + 260 * s, y: 1230, rx: 1700, ry: 800, color: colorLerp(l.accent, l.night, .15), alpha: .85 * k }); light(c, { x: 960 + 420 * s, y: 1260, rx: 1050, ry: 560, color: l.tint, alpha: .8 * k }); light(c, { x: 960 - 320 * s, y: 1250, rx: 560, ry: 280, color: l.warm, alpha: .7 * k }); }
  else { light(c, { x: 80 + 260 * s, y: 1080, rx: 1000, ry: 640, color: colorLerp(l.day, l.accent, .3), alpha: .75 }); light(c, { x: 1560 - 260 * s, y: 1180, rx: 1000, ry: 460, color: colorLerp(l.day, l.tint, .6), alpha: .7 }); light(c, { x: 1900, y: 240 + 220 * v, rx: 700, ry: 560, color: colorLerp(l.day, l.warm, .4), alpha: .6 }); }
}
/** A film from a blueprint and its content: `export const { meta, params, setup, renderFrame } = launchFilm(blueprint, content)`. */
export function launchFilm<const B extends Blueprint>(b: B, film: FilmContent<B>, o: { /** Set when the table is no longer the blueprint's: the person asked for a free design. */ free?: boolean } = {}) {
  const content = film.shots as unknown as Record<string, Slots[ShotKind]>, wrong = problems(b, content); if (wrong.length) throw new Error(`This film cannot be built yet:\n${wrong.join('\n')}`);
  const { look, brand } = film, rows = b.shots, ends: number[] = []; rows.reduce((t, r, i) => ends[i] = Math.round((t + r.seconds) * 1000) / 1000, 0);
  const starts = rows.map((_, i) => ends[i - 1] ?? 0), made: { m: Made; s: Setup }[] = [];
  rows.forEach((r, i) => { const into = rows[i - 1]?.via, before = made[i - 1], d = rows[i - 1]?.seconds ?? 0, p = into === 'lift' ? before?.m.hands?.(d).part : undefined; const s: Setup = { d: r.seconds, look, brand, tone: r.tone, into, out: i < rows.length - 1 ? r.via : undefined, big: !!r.big, ...(p ? { lifted: { ...p, way: (u: number) => p.way(u + d) } } : {}) }; made.push({ s, m: (SHOTS[r.kind] as Kind<ShotKind>).make(content[r.id]!, s) }); });
  const anchor = rows.map((r, i): readonly [number, number] => { const h = made[i]!.m.hands?.(r.seconds - .1); return h ? [h.box[0] + h.box[2] / 2, h.box[1] + h.box[3] / 2] : MID; });
  const table = beats(rows.map((r, i) => ({ title: `${r.id} ${r.kind}`, end: ends[i]!, job: r.job, handoff: .3, note: r.see, ...(i < rows.length - 1 && r.via ? { via: r.via } : {}) })));
  const meta = { width: FRAME[0], height: FRAME[1], duration: table.duration, fps: 30, background: rows[0]!.tone === 'night' ? look.night : look.day, pace: 'launch' as const, ...(o.free ? {} : { blueprint: b.name }),
    shots: table.shots.map((s, i) => { const k = SHOTS[rows[i]!.kind] as Kind<ShotKind>, slot = content[rows[i]!.id]!; return k.lines(slot).length ? { ...s, type: k.size(slot, !!rows[i]!.big) } : s; }) };
  const level = (t: number) => { let v = SHOTS[rows[0]!.kind].glow; rows.forEach((r, i) => { if (i) v = lerp(v, SHOTS[r.kind].glow, at(t, starts[i]! - .4, starts[i]! + .5)); }); return v; };
  const cam = (i: number) => (u: number): Cam => { const { s } = made[i]!, A = s.into ? arriving(s.into, u) : STILL; return s.out && u > s.d - SPAN[s.out][0] ? after(A, leaving(s.out, u - s.d, anchor[i]!)) : A; };
  const draw = (c: Context2D, g: Launch, i: number, t: number) => { const { m, s } = made[i]!, night = s.tone === 'night'; m.draw(new Stage(c, g, rows[i]!.id, t - starts[i]!, s, cam(i), night ? look.snow : look.ink, night ? look.tint : look.accent)); };
  return {
    meta, params: {},
    async setup(ctx: SetupContext) { ctx.assets.launch = prepareLaunch(ctx); for (const [n, path] of Object.entries(film.pictures ?? {})) pictures.set(n, await ctx.loadImage(path)); },
    renderFrame(ctx: FrameContext, t: number) {
      const g = ctx.assets.launch as Launch; let i = 0; while (i < rows.length - 1 && t >= ends[i]! + SPAN[rows[i]!.via!][1]) i++;
      const a = rows[i]!, next = rows[i + 1], q = t - ends[i]!, on = next && q > -SPAN[a.via!][0], k = level(t);
      ctx.withCanvas(c => {
        if (!on) { ground(c, a.tone, look, t, k); draw(c, g, i, t); return; }
        if (a.tone === next.tone) { ground(c, a.tone, look, t, k); if (a.via === 'lift') { draw(c, g, i, t); draw(c, g, i + 1, t); } else if (a.via === 'through') { draw(c, g, i + 1, t); draw(c, g, i, t); } else { draw(c, g, i, t); draw(c, g, i + 1, t); } return; }
        if (a.via === 'fold') {
          const w = at(q, -.5, .02, ease.inOutCubic), up = at(q, -.14, .6), S = lerp(1, .62, w), y = -1180 * up;
          ground(c, next.tone, look, t, k); if (q > -.1) draw(c, g, i + 1, t); if (up >= 1) return;
          c.save(); c.translate(960, 540 + y); c.rotate(-.05 * up); c.scale(S, S); c.translate(-960, -540); const edge = roundRect(0, 0, 1920, 1080, 90 * at(w, 0, .25));
          if (w > 0) { c.save(); c.shadowColor = 'rgba(0, 0, 0, .35)'; c.shadowBlur = 90 * w; c.fillStyle = a.tone === 'night' ? look.night : look.day; c.fill(edge); c.restore(); c.clip(edge); }
          ground(c, a.tone, look, t, k); draw(c, g, i, t); c.restore(); return;
        }
        ground(c, a.tone, look, t, k); if (q < .4) draw(c, g, i, t);
        const box = made[i]!.m.hands!(q + a.seconds).box, o = at(q, -.36, .4, ease.linear), paper = (b: Context2D) => ground(b, next.tone, look, t, k);
        if (a.via === 'iris') iris(c, box[0] + box[2] / 2, box[1] + box[3] / 2, o, paper, { colors: [look.tint, look.warm] }); else flood(c, box, o, paper, { rim: look.tint });
        if (q > -.02) draw(c, g, i + 1, t);
      });
    },
  };
}
