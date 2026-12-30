// Shots for launch films: ready-made ones whose camera, light, type and pace are set. A film is a table of them plus its
// content. A shot never moves itself out of the way: how one becomes the next belongs to `launchFilm`, which moves both
// along one path at one speed, so any two that may stand side by side join without a step.
import { at as tween, beats, clamp, colorLerp, ease, layer, lerp, measure, roundRect, springs, steady, text } from '../scene.js';
import type { Context2D, Curve, FrameContext, SetupContext, TextStyle } from '../index.js';
import { aim, arrive, flood, hand, inCubic, iris, light, mixPose, part, phrase, poses, prepareLaunch, project, slab, swift, trace, view } from './launch.js';
import type { Box, Launch, PhraseOptions, Pose, SlabOptions } from './launch.js';
import { contrast, grey, keep, lightness, pictures, setFields, told } from './screens.js';
import type { Look, Rect, Screen, State } from './screens.js';

// ---------------------------------------------------------------- what a film is made of

export type Tone = 'night' | 'day';
/**
 * How a shot becomes the next. Every one has a carrier: nothing fades out for the next to fade in. On one ground: `slide`,
 * `rise` and `sink` (both shots on one strip, which the camera follows right, down or up), `stay` (the same screen, the
 * camera moves on), `lift` (the part stays, the rest falls away), `zoom` (the thing handed on opens, the next is inside).
 * To the other ground: `flood` and `iris` (it opens out of the thing handed on), `fold` (the frame becomes a card, and the
 * next follows it up), `cut` (a straight cut: only between two lines alone, the second at the same place and size as the first,
 * so the line is what carries it while the ground flips).
 */
export type Via = 'slide' | 'rise' | 'sink' | 'stay' | 'lift' | 'zoom' | 'flood' | 'iris' | 'fold' | 'cut';
export const GROUND_CHANGES: readonly Via[] = ['flood', 'iris', 'fold', 'cut'];
export interface Slots {
  say: { line: string };
  type: { line: string };
  run: { line: string };
  swarm: { line: string; bits: readonly Screen[] };
  name: { tagline: string };
  tilt: { screen: Screen; line?: string; focus?: string; /** A control that is pressed on the way: what it does shows on the screen. */ tap?: string };
  press: { screen: Screen; spot: string };
  detail: { screen: Screen; spot: string; line: string; /** A control inside the part, which is what gets pressed. */ tap?: string };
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
  /** A photograph in a rounded card, which carries the shot: up to four small parts of the interface land on its edge, one can grow out from behind it. */
  frame: { screen: Screen; bits?: readonly Screen[]; grow?: Screen; line?: string };
  /** A photograph fills the frame and keeps pushing in; a headline stands over it, a pane of the interface beside it. The same photograph goes on into the next shot by \`stay\`. */
  backdrop: { screen: Screen; line: string; glass?: Screen };
  /** Cards slide by, fast and soft, slower and sharper, until one stands in the middle, larger: it is the one the next shot is about. */
  carousel: { cards: readonly Screen[]; keep: number; line?: string };
  /** A line on the left, two or three short rows; on the right the interface scrolls by. */
  aside: { line: string; screen: Screen };
  /** A request is typed into one large field, and the pointer sends it. */
  ask: { prompt: string; line?: string };
  /** Answers arrive one after another and settle under two or three labels. */
  sort: { groups: readonly (readonly [label: string, cards: readonly Screen[]])[]; line?: string };
  end: { line?: string };
}
export type ShotKind = keyof Slots;
export type Job = 'hook' | 'problem' | 'pause' | 'reveal' | 'demo' | 'moment' | 'end';
/** One row of a blueprint. `via` is how it becomes the next; the last row has none. */
export interface Row { id: string; kind: ShotKind; seconds: number; job: Job; tone: Tone; via?: Via; see: string; big?: true }
export interface Blueprint { name: string; shots: readonly Row[]; /** Made from a rhythm sheet: what each line suggested, what was chosen and why. */ choices?: readonly { shot: string; options: readonly string[]; chose: string; why?: string; from?: string }[];
  /** Why the film is what it is (sheets.ts `Reasoning`): kept in the choice record beside every export. */ reasoning?: { studied: readonly string[]; sold: string; to: string; moment: string; sections?: readonly { section: string; from: string; why: string }[] } }
/** One slot per shot, of the type its component takes. */
export type Content<B extends Blueprint> = { [R in B['shots'][number] as R['id']]: Slots[R['kind']] };
export interface Brand { name: string; /** A web address or handle for the last card. */ url: string; /** Draws the mark round (0, 0), `s` high. Or `logo`, a picture in `pictures`. Default: a tile with the first letter. */ mark?: (c: Context2D, s: number, look: Look, tone: Tone) => void; logo?: string }
export interface FilmContent<B extends Blueprint> { brand: Brand; look: Look; pictures?: Readonly<Record<string, string>>; shots: Content<B>;
  /** What is true in the film: numbers and words that more than one shot shows. */
  state?: FilmState;
}
/**
 * The film's fields. `{name}` in any text of the content shows one, so a number is written once. `totals`: which fields add up
 * to which, checked before anything is drawn. `then`: what a shot's press changes; every later shot shows the new value.
 */
export interface FilmState { fields: Readonly<Record<string, string | number>>; totals?: Readonly<Record<string, readonly string[]>>; then?: Readonly<Record<string, Readonly<Record<string, string | number>>>> }

const at = (t: number, a: number, b: number, curve: Curve = ease.inOutSine) => tween(t, a, b, curve);
const FRAME = [1920, 1080] as const, MID: readonly [number, number] = [960, 540];
/** The size at which a line fits: never over `max`, never wider than `width`. Known before anything is drawn. */
export const fit = (line: string, max: number, width = 1620) => Math.round(Math.min(max, width / (Math.max(4, [...line].length) * .54)));
const ended = (n: number, d: number, share = .5) => Math.min(.16, d * share / Math.max(1, n));
const words = (s: string) => s.trim().split(/\s+/).length;
/** A line broken into two or three rows of about the same length, at spaces. */
function rows(line: string): string[] { const w = line.trim().split(/\s+/); if (w.length < 3 && line.length < 18) return [line]; const n = line.length > 30 ? 3 : 2, aim = line.length / n, out: string[] = []; let row = ''; for (const v of w) { if (row && (row + ' ' + v).length > aim + 3 && out.length < n - 1) { out.push(row); row = v; } else row = row ? `${row} ${v}` : v; } out.push(row); return out; }

// ---------------------------------------------------------------- what carries one shot to the next

interface Cam { k: number; x: number; y: number; blur: number; alpha: number }
const STILL: Cam = { k: 1, x: 0, y: 0, blur: 0, alpha: 1 };
/** Grow by `k` round a point. */
const round = (k: number, p: readonly [number, number]) => ({ k, x: p[0] * (1 - k), y: p[1] * (1 - k) });
/** How far a shot's picture reaches from the middle of the frame: left, right, up, down. */
export type Reach = readonly [l: number, r: number, t: number, b: number];
/** Seconds before and after the cut in which a handoff is on. */
const SPAN: Record<Via, readonly [number, number]> = { slide: [.42, .42], rise: [.42, .42], sink: [.42, .42], stay: [.36, .44], lift: [.36, .3], zoom: [.38, .42], flood: [.36, .46], iris: [.36, .64], fold: [.5, .6], cut: [0, 0] };
/** Seconds a shot has been under way at its cut: on a strip its line is already there when it comes into sight. */
const LEAD: Record<Via, number> = { slide: .4, rise: .4, sink: .4, stay: 0, lift: 0, zoom: .3, flood: .16, iris: .16, fold: .3, cut: 0 };
const WAY: Partial<Record<Via, readonly [number, number]>> = { slide: [-1, 0], rise: [0, -1], sink: [0, 1] };
const hump = (k: number) => Math.sin(Math.PI * clamp(k));
/** The strip is as long as it must be for the first shot to be gone at its end and the second unseen at its start, no longer. */
function strip(via: Via, a: Reach, b: Reach): readonly [number, number] {
  const w = WAY[via]; if (!w) return [0, 0]; const [near, far, half, gap] = via === 'slide' ? [a[1], b[0], 960, 160] : via === 'rise' ? [a[3], b[2], 540, 90] : [a[2], b[3], 540, 90], n = Math.max(half + near, half + far, near + far + gap); return [w[0] * n, w[1] * n];
}
type Frame = readonly [x: number, y: number, w: number, h: number, r: number];
/** The opening at `m`: from the box of the thing handed on to the whole frame, by the same factor in every frame. */
function opening(b: Box, m: number): Frame { const w = b[2] * (2010 / b[2]) ** m, h = b[3] * (1130 / b[3]) ** m, k = (w - b[2]) / Math.max(1, 2010 - b[2]); return [lerp(b[0] + b[2] / 2, 960, k), lerp(b[1] + b[3] / 2, 540, k), w, h, (b[4] ?? 0) * (w / b[2]) ** .5 * (1 - m ** 3)]; }
const after = (a: Cam, b: Cam): Cam => ({ k: a.k * b.k, x: a.x * b.k + b.x, y: a.y * b.k + b.y, blur: Math.max(a.blur, b.blur), alpha: a.alpha * b.alpha });

// ---------------------------------------------------------------- what a shot draws with

/** What a shot hands on: the box on the frame the next ground opens from or the camera goes into, and the part that can be lifted. */
export interface Part { screen: Screen; spot: string; way: (u: number) => Pose; /** It was pressed in this shot. */ pressed?: true; /** How it is focused. */ lens?: number; focus?: readonly [number, number] }
export interface Handed { box: Box; part?: Part }
interface Setup { d: number; /** Across a straight cut both lines are set at this one size, the smaller of the two. */ cut?: number; /** When the screen the shot shows first came into the film, if the shots before it handed it on by \`stay\`. */ since?: number; /** When the shot's own time starts in the film. */ zero: number; look: Look; brand: Brand; tone: Tone; into: Via | undefined; out: Via | undefined; big: boolean; /** What the shot before hands on when it goes on in this one, in this shot's time. */ from?: Part;
  /** What has happened on a screen by now: the film keeps it, so it stays as it is in every later shot. */
  world?: (screen: Screen, u: number) => State; fields?: (u: number) => Readonly<Record<string, string | number>>;
  /** Where the pointer is on the frame. */
  pointer?: (u: number) => { x: number; y: number } | undefined }
/**
 * Something done with the pointer, in the shot's time. The film moves one pointer from act to act: in from outside the frame,
 * there, a moment of rest, the press at `u`, and only then what it does; then on to the next or out.
 */
export interface Act {
  u: number; kind: 'click' | 'drop'; way: (u: number) => Pose; size: readonly [number, number]; /** The control on that surface, and where in it the tip lands. */ rect: Rect; tip?: readonly [number, number];
  screen?: Screen; /** Spots it switches on, and rows it brings. */ on?: readonly string[]; brings?: readonly string[];
  /** It comes and goes at the side, clear of a line under the control. */ side?: boolean; /** On glass: a finger all the time. */ touch?: boolean; /** How many times its real size the control is drawn, when it is not on a screen (a large button of its own): the pointer is that much larger too. */ ui?: number }
const names = new WeakMap<Screen, number>(); let named = 0;
const nameOf = (s: Screen, spot: string) => { let n = names.get(s); if (n === undefined) names.set(s, n = ++named); return `${n} ${spot}`; };
const corners = (p: Pose, size: readonly [number, number], r: Rect) => [[r[0], r[1]], [r[0] + r[2], r[1]], [r[0] + r[2], r[1] + r[3]], [r[0], r[1] + r[3]]].flatMap(q => { const v = project(p, size, q as [number, number]); return [v.x, v.y]; });
/** How a screen falls into the dark at night. */
const SHADE = { by: .72, to: 46, from: .3 } as const;
class Stage {
  constructor(readonly c: Context2D, readonly g: Launch, readonly id: string, readonly u: number, readonly o: Setup, readonly cam: (u: number) => Cam, readonly color: string, readonly tail: string, /** The screen that goes on in the next shot, which draws it (`true`: every screen). The shot's other screens leave with its type. */ readonly bare: boolean | Screen = false) {}
  get now() { return this.cam(this.u); }
  /** Type or flat drawing in frame coordinates, under the shot's camera; `z` is a slow push or settle of its own. */
  flat(name: string, draw: (c: Context2D) => void, z = 1, o: { blur?: number; alpha?: number; y?: number } = {}) {
    const m = this.now, k = m.k * z; view(this.c, `${this.id}-${name}`, { scale: k, x: m.k * 960 + m.x - 960, y: m.k * (540 + (o.y ?? 0)) + m.y - 540, blur: Math.max(m.blur, o.blur ?? 0), alpha: m.alpha * (o.alpha ?? 1) }, draw);
  }
  /** A line of type in the film's display face. Words are readable at `step`; the end of the line glows in the accent. */
  line(c: Context2D, value: string, x: number, y: number, size: number, start: number, o: PhraseOptions & { align?: 'left' | 'right'; color?: string; color2?: string } = {}) {
    const l = this.o.look, m = this.now, follow = trace(); if (follow && x > 100 && this.u > start + .1 && this.u < this.o.d && m.alpha * c.globalAlpha > .6) { const w = [...value].length * size * .5, left = o.align === 'left' ? x : o.align === 'right' ? x - w : x - w / 2; follow.lines.push({ text: value, box: [m.k * left + m.x, m.k * (y - size * .5) + m.y, m.k * w, m.k * size] }); }
    return phrase(c, value, x, y, { family: l.head, weight: l.weight, size, color: o.color ?? this.color, align: o.align ?? 'center', tracking: -size * .022 }, this.u, start, { duration: .44, tail: o.color2 ?? this.tail, reach: 3.6, ...o });
  }
  /** A screen in space. `way` is where it stands at any time of the shot. */
  slab(screen: Screen, way: (u: number) => Pose, state: State = {}, o: Partial<SlabOptions> & { rect?: Rect; name?: string } = {}) {
    if (this.bare === true || this.bare === screen) return; const been = this.o.world?.(screen, this.u), say = this.o.fields?.(this.u) ?? {}; setFields(say); if (been) state = { ...state, on: { ...been.on, ...state.on }, gone: been.gone ?? {} };
    const held = this.o.into === 'stay' && this.o.from?.screen === screen ? this.o.from : undefined; if (held) { const k = going(this.u); o = { ...o, lens: lerp(held.lens ?? 22, o.lens ?? 22, k), ...(o.focus && held.focus ? { focus: [lerp(held.focus[0], o.focus[0], k), lerp(held.focus[1], o.focus[1], k)] } : {}), ...(o.shade && this.o.tone === 'night' ? { shade: { ...o.shade, by: lerp(SHADE.by, o.shade.by ?? SHADE.by, k), to: lerp(SHADE.to, o.shade.to ?? SHADE.to, k), from: lerp(SHADE.from, o.shade.from ?? SHADE.from, k) } } : {}) }; }
    const l = this.o.look, dark = this.o.tone === 'night', size = o.rect ? [o.rect[2], o.rect[3]] as const : screen.size, real = (u: number) => onto(way(u), this.cam(u)), m = this.now, live = [state.on, state.press, state.gone].flatMap(v => Object.values(v ?? {})).some(v => v > 0 && v < 1);
    const { rect, name, ...rest } = o; void name;
    const follow = trace(); if (follow && m.alpha * (o.alpha ?? 1) > .3) for (const [n, r] of Object.entries(screen.spots)) { if (n === state.hide || rect && (r[0] < rect[0] - 1 || r[1] < rect[1] - 1 || r[0] + r[2] > rect[0] + rect[2] + 1 || r[1] + r[3] > rect[1] + rect[3] + 1)) continue; follow.spots.push({ name: nameOf(screen, n), box: corners(real(this.u), size, rect ? [r[0] - rect[0], r[1] - rect[1], r[2], r[3]] : r), click: !screen.areas?.includes(n), on: state.on?.[n] ?? 0 }); }
    const dim = rest.shade ?? (dark ? { color: l.night, ...SHADE } : undefined), black = screen.dark?.() ? .3 : 1; /* a dark screen has no light to lose */
    slab(this.c, this.g, {
      size, pose: real(this.u), radius: screen.radius ?? 26, lens: 22,
      rim: dark ? { color: l.accent, color2: l.warm, at: -120, glow: 110, width: 2.6 } : { color: l.accent, color2: l.warm, at: -150, glow: 46, width: 2.2, alpha: .75 },
      shadow: dark ? { color: '#000000', alpha: .5, y: 50, blur: 110 } : { color: colorLerp(l.accent, l.ink, .55), alpha: .24, y: 54, blur: 110 },
      sheen: .05, sheenAt: (this.o.zero + this.u) * .5,
      ...(live ? {} : { key: `${this.id}${o.name ?? ''}|${rect?.join() ?? ''}|${JSON.stringify(state)}|${Object.values(say).join()}` }), ...rest, ...(dim ? { shade: { ...dim, by: dim.by * black } } : {}),
      blur: (o.blur ?? 0) + m.blur + swift(real, this.u, size), alpha: (o.alpha ?? 1) * m.alpha,
    }, c => { if (rect) c.translate(-rect[0], -rect[1]); screen.draw(c, l, state); });
  }
  /** Where a part of a screen stands on the frame now. */
  spot(screen: Screen, way: (u: number) => Pose, name: string) { const r = rectOf(screen, name), q = project(onto(way(this.u), this.now), screen.size, [r[0] + r[2] / 2, r[1] + r[3] / 2]); return { x: q.x, y: q.y, w: r[2] * q.scale, h: r[3] * q.scale, scale: q.scale }; }
  glow(x: number, y: number, rx: number, ry: number, color: string, alpha: number) { const m = this.now; light(this.c, { x: m.k * x + m.x, y: m.k * y + m.y, rx: rx * m.k, ry: ry * m.k, color, alpha: alpha * m.alpha }); }
}
/** A pose under a flat camera: what is drawn lands where the camera would have put it. */
function onto(p: Pose, m: Cam): Pose { const f = 2000 / (2000 + (p.z ?? 0)); return { ...p, scale: (p.scale ?? 1) * m.k, x: 960 + m.k * (p.x - 960) + (m.k * 960 + m.x - 960) / f, y: 540 + m.k * (p.y - 540) + (m.k * 540 + m.y - 540) / f }; }
const rectOf = (s: Screen, name: string): Rect => { const r = s.spots[name]; if (!r) throw new Error(`The screen has no spot "${name}". It has: ${Object.keys(s.spots).join(', ') || 'none'}.`); return r; };
const middle = (r: Rect) => [r[0] + r[2] / 2, r[1] + r[3] / 2] as const;
const dip = (u: number, p: number) => at(u, p - .12, p) * (1 - at(u, p + .08, p + .32));
const going = (u: number) => tween(u, -.36, .44, ease.inOutCubic);
/** The same screen as in the shot before: it starts from where that shot had it. The part handed on goes straight to its new place and the rest opens round it, so a control in a corner does not swing the window out of the frame. */
const stays = (o: Setup, screen: Screen, own: (u: number) => Pose) => { const f = o.into === 'stay' ? o.from : undefined; if (f && f.screen !== screen) throw new Error('`stay` needs the same screen in both shots.'); return f ? (u: number): Pose => { const k = going(u); if (k >= 1) return own(u); const a = f.way(u), b = own(u); if (k <= 0) return a; const m = middle(rectOf(screen, f.spot)), p = project(a, screen.size, m), q = project(b, screen.size, m); return aim(screen.size, m, [lerp(p.x, q.x, k), lerp(p.y, q.y, k)], mixPose(a, b, k)); } : own; };
/** The moment of the press: late when the press opens the next shot, else just past the middle. */
/** Where the loose screens of a swarm stand round its line. */
const STRAY = [[-700, -330, 260], [690, -350, -240], [-760, 300, -420], [640, 330, 320], [-60, -430, 520], [80, 440, 60], [-1330, -30, 620], [1270, -20, 480]] as const;
/** The press opens the next shot. */
const opens = (o: Setup) => o.out === 'flood' || o.out === 'iris';
const pressAt = (o: Setup) => o.out && ['flood', 'iris', 'zoom'].includes(o.out) ? o.d - .42 : o.out === 'stay' ? Math.max(1, o.d - .85) : Math.max(1.15, o.d * .56);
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

interface Made { draw(s: Stage): void; acts?: readonly Act[]; /** What stands ready for the next shot at `u`. */ hands?(u: number): Handed }
export interface Kind<K extends ShotKind> {
  /** The shortest and longest it can be. */
  seconds: readonly [number, number];
  /** Most words and letters of its line; the smallest size it is then set in follows. */
  words: number; letters: number;
  lines(slot: Slots[K]): readonly string[];
  size(slot: Slots[K], big: boolean): number;
  /** It hands on a box, so `zoom`, `flood` and `iris` may follow; `part` also `lift`. */
  gives?: 'box' | 'part'; takes?: 'lift' | 'stay';
  /** How far its picture reaches, for the strips. */
  reach(slot: Slots[K], o: { big: boolean; brand: Brand }): Reach;
  /** The same when it leaves, where its camera has gone on since. */
  leaves?(slot: Slots[K]): Reach;
  /** Ways out that do not suit it, and ways in. */
  not?: readonly Via[]; nor?: readonly Via[];
  /** How strongly the ground is lit, 0–1. */
  glow: number;
  /** Its line stands alone in the middle, so a straight cut to the other ground may leave it (`out`) or also come into it (`both`). */
  cuts?: 'out' | 'both';
  make(slot: Slots[K], o: Setup): Made;
}
/** A turn too small to see, so the browser draws type exactly where it is instead of on whole pixels: in a still shot a whole line otherwise steps by a pixel at once. */
const unsnapped = (c: Context2D) => { c.translate(960, 540); c.rotate(.0005); c.translate(-960, -540); };
const breathe = (u: number, rate = .05, from = 1.04) => from - rate * u;
/** The slow settle of a line; across a straight cut both lines are at 1 on the cut, so the line keeps its size through it. */
const settle = (o: Setup, rate: number, from: number) => (u: number) => o.into === 'cut' ? 1 - .03 * u : o.out === 'cut' ? 1 + .03 * (o.d - u) : breathe(u, rate, from);
const glass = (s: Screen) => s.size[1] > s.size[0] * 1.9;
const tall = (s: Screen) => s.size[1] > s.size[0] * 1.2;
const lineReach = (line: string, size: number): Reach => { const w = [...line].length * size * .3 + 50; return [w, w, size * .75, size * .85]; };
const even = (x: number, y: number): Reach => [x, x, y, y];
/** The pose that shows a screen `share` high or wide, whichever binds. */
const filling = (s: Screen, w: number, h: number) => Math.min(w / s.size[0], h / s.size[1]);
/** How large a control is shown to be pressed: as large as a hand, but never larger than its picture can bear. */
const close = (s: Screen, r: Rect) => Math.min(clamp(Math.min(760 / r[2], 250 / r[3]), 1, 4), s.sharp ?? 4);
/** The highest point of a screen inside the frame, as a distance from the middle, with the light on its edge. */
const above = (s: Screen, p: Pose) => { let y = 540; for (let i = 0; i <= 24; i++) { const q = project(p, s.size, [s.size[0] * i / 24, 0]); if (q.x > -60 && q.x < 1980) y = Math.min(y, q.y); } return 540 - y + 130; };

export const SHOTS: { [K in ShotKind]: Kind<K> } = {
  /** A short line, alone. With `big` it nearly fills the frame. A stroke of light is drawn under its last word. */
  say: { seconds: [1, 2.6], reach: (s, o) => lineReach(s.line, SHOTS.say.size(s, o.big)), words: 5, letters: 28, glow: 1, cuts: 'both', lines: s => [s.line], size: (s, big) => fit(s.line, big ? 300 : 176), make(slot, o) {
    const size = o.cut ?? SHOTS.say.size(slot, o.big), z = settle(o, .055, 1.05), held = o.into === 'cut', n = words(slot.line), step = ended(n, o.d, .34), last = Math.max(0, slot.line.trimEnd().lastIndexOf(' ') + 1);
    return { draw(s) { s.flat('line', c => { const p = s.line(c, slot.line, 960, 540, size, held ? -2 : .02, { step: n > 1 ? step : 0, by: n > 1 ? ' ' : '', ...(n > 1 ? {} : { step: .035 }) }); const k = at(s.u, n * step + .12, n * step + .62, arrive), a = p.at(last), b = p.left + p.width; if (k > 0 && b > a) { const y = 540 + size * .56, g = c.createLinearGradient(a, 0, b, 0), l = o.look; g.addColorStop(0, colorLerp(l.accent, l.warm, .1)); g.addColorStop(1, l.warm); c.strokeStyle = g; c.lineWidth = Math.max(5, size * .045); c.lineCap = 'round'; c.beginPath(); c.moveTo(a + size * .05, y); c.quadraticCurveTo(lerp(a, b, .5 * k), y + size * .07, lerp(a + size * .05, b, k), y - size * .01); c.globalAlpha *= clamp(k * 5); c.stroke(); } }, z(s.u)); } };
  } },
  /** A line that is being typed, unevenly, with its caret. */
  type: { seconds: [1, 3.6], reach: s => lineReach(s.line, SHOTS.type.size(s, false)), words: 8, letters: 34, glow: 1, cuts: 'out', lines: s => [s.line], size: s => fit(s.line, 128), make(slot, o) {
    const size = o.cut ?? SHOTS.type.size(slot, false), z = settle(o, .036, 1.06), n = [...slot.line].length, each = Math.min(.075, Math.max(.018, (o.d - .6) / n)), chars = [...slot.line], step = chars.map((_, n) => n - .7 * chars.slice(0, n + 1).filter(c => c === ' ').length).map(i => .12 + i * each + .01 * Math.sin(i * 2.7)), end = step[n - 1]!;
    return { draw(s) { const on = s.u < end + .1 ? 1 : .5 + .5 * Math.tanh(5 * Math.cos((s.u - end) * 8)); s.flat('line', c => s.line(c, slot.line, 960, 540, size, 0, { by: '', step, duration: .2, reach: 4, caret: `rgba(${o.tone === 'night' ? '226, 232, 255' : '40, 50, 60'}, ${(.8 * on).toFixed(3)})` }), z(s.u)); } };
  } },
  /** A line too long for the frame: the camera follows its writing edge. */
  run: { seconds: [1.8, 3], reach: () => [960, 830, 190, 190], words: 8, letters: 40, glow: .5, lines: s => [s.line], size: () => 224, make(slot, o) {
    const n = words(slot.line), step = Math.min(.2, (o.d - .75) / n); return { draw(s) { s.flat('line', c => s.line(c, slot.line, 960, 540, 224, .08, { step, duration: .5, reach: 2.6, stop: 1770 }), breathe(s.u, .03, 1.03)); } };
  } },
  /** A line in the middle of everything that wants attention: small cards at many depths while the camera backs away. */
  swarm: { seconds: [2.4, 4], reach: () => even(1500, 680), words: 5, letters: 28, glow: 1, lines: s => [s.line], size: s => fit(s.line, 124, 1100), make(slot, o) {
    const size = SHOTS.swarm.size(slot, false), step = ended(words(slot.line), o.d, .2);
    return { draw(s) { slot.bits.slice(0, 8).forEach((b, i) => { const [x, y, z] = STRAY[i]!, a = (o.into && WAY[o.into] ? -.7 : .12) + i * .09, way = (u: number): Pose => { const k = at(u, a, a + .8, arrive), back = 1 - .04 * u; return { x: 960 + x * back * (1.25 - .25 * k), y: 540 + y * back * (1.25 - .25 * k), z: z + 110 * u - 900 * (1 - k), scale: .82 * Math.min(1, 640 / b.size[1]), rx: 5, ry: x < 0 ? 16 - 3 * u : -16 + 3 * u, rz: (i % 2 ? 1 : -1) * (3 + u) }; }; s.slab(b, way, {}, { name: `b${i}`, blur: z < -300 ? 5 : z > 400 ? 4 : 1.2, lens: 0, alpha: at(s.u, a, a + .3), ...(o.tone === 'night' ? { shade: { color: o.look.night, by: .5, to: i % 2 ? 60 : 130, from: .3 } } : {}) }); }); s.flat('line', c => s.line(c, slot.line, 960, 540, size, .1, { step }), breathe(s.u, .03, 1.05)); } };
  } },
  /** The product's name as a word, then what it does in a lit pill. */
  name: { seconds: [1.9, 3], reach: (s, o) => even(Math.max([...o.brand.name].length * fit(o.brand.name, 250, 1300) * .32, [...s.tagline].length * 17 + 70) + 60, 260), words: 5, letters: 30, glow: .6, lines: s => [s.tagline], size: () => 64, make(slot, o) {
    const name = o.brand.name, size = fit(name, 250, 1300), w = Math.max(420, [...slot.tagline].length * 34 + 130);
    return { draw(s) { const up = at(s.u, .48, 1.05, arrive); s.flat('name', c => { s.line(c, name, 960, lerp(540, 450, up), size * lerp(1.14, 1, up), .02, { by: '', step: .04, duration: .46 }); if (up > 0) { c.save(); c.globalAlpha *= clamp(up * 2); c.translate(960, lerp(760, 690, up)); pill(c, o.look, lerp(220, w, up), 128, s.u); s.line(c, slot.tagline, 0, 0, 64, .8, { step: .1, color: o.look.snow, color2: o.look.tint }); c.restore(); } }, breathe(s.u, .04, 1.05)); } };
  } },
  /** A whole screen in perspective, always turning a little; the far side is out of focus. With a line, the line stands over it. */
  tilt: { seconds: [1.2, 5], reach: s => tall(s.screen) ? [960, 960, 620, 640] : even(1180, 820), words: 5, letters: 30, glow: .75, gives: 'part', lines: s => s.line ? [s.line] : [], size: s => s.line ? fit(s.line, 108, tall(s.screen) ? 900 : 1500) : 108, make(slot, o) {
    const { screen } = slot, phone = tall(screen), line = slot.line, S = phone ? filling(screen, 800, 1010) : filling(screen, line ? 1500 : 1660, line ? 900 : 1060), x = phone && line ? 1400 : 985, y = phone ? 560 : line ? 735 : 570, focus = slot.focus ?? Object.keys(screen.spots)[0]!, hit = slot.tap ? rectOf(screen, slot.tap) : undefined, pt = Math.max(.95, Math.min(1.2, o.d - 1.05)), r = rectOf(screen, focus), dx = phone ? 0 : (r[0] + r[2] / 2 - screen.size[0] / 2) * S, dy = phone ? 0 : (r[1] + r[3] / 2 - screen.size[1] / 2) * S, side = dx > 0 ? -1 : 1, d = o.d;
    const way = poses([[-.45, { x, y: y + 260, z: 420, scale: S * .94, rx: 26, ry: side * 30, rz: side * 4 }], [.62, { x, y, scale: S, rx: 11, ry: side * 20, rz: side * 2.4 }], [Math.max(1.1, d * .66), { x: x - dx * .05, y: y - dy * .05 - 8, scale: S * 1.045, rx: 8, ry: side * 14, rz: side * 1.6 }], [d + .5, { x: x - dx * .24, y: y - dy * .24 - 14, scale: S * 1.15, rx: 5, ry: side * 7, rz: side * .7 }]]), size = line ? SHOTS.tilt.size(slot, false) : 0;
    return { draw(s) { const up = o.out === 'lift' && s.u > d - .24; /* only once the lifted one stands over it */ s.slab(screen, way, { ...(up ? { hide: focus } : {}), ...(hit ? { press: { [slot.tap!]: dip(s.u, pt) } } : {}) }, { focus: hit ? [lerp(middle(hit)[0], middle(r)[0], at(s.u, pt + .2, o.d - .3)), lerp(middle(hit)[1], middle(r)[1], at(s.u, pt + .2, o.d - .3))] : middle(r), lens: 34 }); if (line) s.flat('line', c => s.line(c, line, phone ? 600 : 960, phone ? 540 : 138, size, .3, { step: .09 }), breathe(s.u, .025, 1.03)); },
      ...(hit ? { acts: [{ u: pt, kind: 'click' as const, way, size: screen.size, rect: hit, tip: [.62, .62] as const, screen, touch: glass(screen), on: [slot.tap!] }] } : {}),
      hands(u) { const q = project(way(u), screen.size, middle(r)); return { box: [q.x - r[2] * q.scale / 2, q.y - r[3] * q.scale / 2, r[2] * q.scale, r[3] * q.scale, 24], part: { screen, spot: focus, way, lens: 34, focus: middle(r) } }; } };
  } },
  /** One control, as large as a hand: the camera is already there, the hand comes and presses. */
  press: { seconds: [1.6, 3], reach: s => { const r = rectOf(s.screen, s.spot), m = middle(r), S = close(s.screen, r), k = .66 * S; return [m[0] * k + 90, (s.screen.size[0] - m[0]) * k + 90, Math.max(m[1] * k + 90, above(s.screen, aim(s.screen.size, m, [1000, 560], { scale: S * .5, rx: 12, ry: -16, rz: -2 }))), (s.screen.size[1] - m[1]) * k + 90]; }, takes: 'stay', not: ['lift', 'slide', 'rise', 'sink'], nor: ['slide', 'sink'], words: 0, letters: 0, glow: .6, gives: 'part', lines: () => [], size: () => 120, make(slot, o) {
    const { screen, spot } = slot, r = rectOf(screen, spot), p = pressAt(o), S = close(screen, r), m = middle(r), d = o.d;
    const strip = o.into && WAY[o.into], way = stays(o, screen, poses([...(strip ? [[-.4, aim(screen.size, m, [1000, 560], { scale: S * .5, rx: 12, ry: -16, rz: -2 })], [.35, aim(screen.size, m, [990, 560], { scale: S * .57, rx: 9, ry: -13, rz: -1.6 })]] as const
      : [[-.4, aim(screen.size, m, [1010, 600], { scale: S * .78, rx: 12, ry: -20, rz: -2 })], [.6, aim(screen.size, m, [975, 560], { scale: S * .92, rx: 7, ry: -12, rz: -1.2 })]] as const), [p, aim(screen.size, m, [960, 540], { scale: S, rx: 4, ry: -5, rz: -.4 })], [Math.max(d, p) + .6, aim(screen.size, m, [960, 540], { scale: S * 1.07, rx: 3, ry: -2 })]]));
    return { draw(s) { const q = s.spot(screen, way, spot), k = at(s.u, p, p + .6, ease.outCubic); s.slab(screen, way, { press: { [spot]: dip(s.u, p) } }, { focus: m, lens: 46 }); s.glow(q.x, q.y, q.w * .9, q.h * 1.7, o.look.accent, .3 * at(s.u, p - .3, p) * (1 - at(s.u, p + .1, p + .6))); if (k > 0 && k < 1) s.flat('ring', c => { c.globalAlpha *= (1 - k) ** 2 * .7; c.strokeStyle = o.look.accent; c.lineWidth = 10 * (1 - k) + 2; const g = 110 * k; c.stroke(roundRect(960 - q.w / 2 - g, 540 - q.h / 2 - g, q.w + 2 * g, q.h + 2 * g, 30 + g)); }); },
      acts: [{ u: p, kind: 'click', way, size: screen.size, rect: r, tip: [.66, .62], screen, touch: glass(screen), ...(screen.after?.[spot] ? { on: [spot] } : {}) }],
      hands(u) { const q = project(way(u), screen.size, m), k = .9; return { box: [q.x - r[2] * q.scale * k / 2, q.y - r[3] * q.scale * k / 2, r[2] * q.scale * k, r[3] * q.scale * k, 30], part: { screen, spot, way, lens: 46, focus: m, pressed: true } }; } };
  } },
  /** One part of a screen on its own, flat and large; it switches on, with a line under it. */
  detail: { seconds: [1.2, 3], reach: () => [880, 880, 400, 420], words: 5, letters: 30, glow: .7, gives: 'box', takes: 'lift', lines: s => [s.line], size: s => fit(s.line, 112, 1400), make(slot, o) {
    const { screen, spot } = slot, r = rectOf(screen, spot), size = [r[2], r[3]] as const, S = Math.min(1560 / r[2], Math.max(360, Math.min(540, r[2] * .9)) / r[3], screen.sharp ?? 9), hit = slot.tap ? rectOf(screen, slot.tap) : undefined, goes = opens(o), p = goes ? o.d - .42 : Math.max(1, o.d * .5), target = slot.tap ?? spot, n = SHOTS.detail.size(slot, false);
    const own = poses([[-.4, { x: 960, y: 520, z: 300, scale: S * .9, rx: 16, ry: 14, rz: 1 }], [.55, { x: 960, y: 430, scale: S * .97, rx: 5, ry: 4, rz: .4 }], [o.d + .5, { x: 960, y: 418, scale: S * 1.05, rx: 1, ry: -3, rz: 0 }]]), from = o.into === 'lift' ? o.from : undefined, way = (u: number): Pose => { const k = from ? at(u, -.36, .42, ease.inOutCubic) : 1; return k >= 1 ? own(u) : mixPose(part(from!.way(u), screen.size, r), own(u), k); };
    return { draw(s) { s.slab(screen, way, { press: { [target]: dip(s.u, p) } }, { rect: r, radius: 20, lens: 0, alpha: from ? at(s.u, -.36, -.24) : 1, ...(o.tone === 'night' ? { shade: { color: o.look.night, by: .35, to: 40, from: .5 } } : {}) }); s.flat('line', c => { c.globalAlpha *= o.out === 'zoom' ? 1 - at(s.u, o.d - .38, o.d - .16) : 1; s.line(c, slot.line, 960, 800, n, .28, { step: .09 }); }, breathe(s.u, .03, 1.04)); },
      acts: [{ u: p, kind: 'click', way, size, rect: hit ? [hit[0] - r[0], hit[1] - r[1], hit[2], hit[3]] : [0, 0, r[2], r[3]], tip: hit ? [.62, .7] : [.86, .6], screen, side: true, touch: glass(screen), ...(goes ? {} : { on: [target] }) }],
      hands(u) { const q = project(way(u), size, [r[2] / 2, r[3] / 2]); return { box: [q.x - r[2] * q.scale / 2, q.y - r[3] * q.scale / 2, r[2] * q.scale, r[3] * q.scale, 30] }; } };
  } },
  /** A document hangs in the air between two halves of a line, turns to face us, and is read from top to bottom. */
  read: { seconds: [3.2, 5], reach: s => even(700, s.screen.size[1] * 460 / s.screen.size[0] + 200), words: 3, letters: 14, glow: .4, gives: 'box', lines: s => s.line, size: s => Math.min(...s.line.map(v => fit(v, 108, 560))), make(slot, o) {
    const { screen, line } = slot, d = o.d, H = screen.size[1], a = Math.min(1.65, d * .4), b = a + .6, size = SHOTS.read.size(slot, false), S = filling(screen, 900, 800), B = 900 / screen.size[0], n = slot.spots.length, step = (d - b - .75) / n, when = (i: number) => b + .12 + i * step;
    const way = poses([[-.45, { x: 960, y: 620, z: 700, scale: S, rx: 18, ry: -52, rz: -8 }], [.6, { x: 960, y: 545, scale: S, rx: 6, ry: -18, rz: -1.5 }], [a, { x: 960, y: 540, scale: S * 1.05, rx: 5, ry: 14, rz: 2 }], [b, { x: 960, y: 540 + (H * B - 1000) * .32, scale: B * .94, rx: 3, ry: 4, rz: .4 }], [d + .5, { x: 960, y: 540 - (H * B - 1000) * .2, scale: B * 1.02, rx: 0, ry: -2, rz: 0 }]]);
    return { draw(s) { const gone = at(s.u, a - .1, a + .24, inCubic), g = 365 + 12 * s.u, bar = at(s.u, b - .15, d - .55), on = Object.fromEntries(slot.spots.map((k, i) => [k, at(s.u, when(i), when(i) + .34, arrive)])); s.glow(960, 540, 900, 760, o.look.accent, .32);
      s.slab(screen, way, { on }, { lens: 14 }); if (bar > 0 && bar < 1) { const p = onto(way(s.u), s.now), y = H * (.18 + .8 * bar), l = project(p, screen.size, [0, y]), r = project(p, screen.size, [screen.size[0], y]); s.glow((l.x + r.x) / 2, (l.y + r.y) / 2, (r.x - l.x) * .62, 46, o.look.accent, .85 * hump(bar) ** .4); }
      if (gone < 1) s.flat('words', c => { s.line(c, line[0], 960 - g, 540, size, .3, { step: .12, align: 'right' }); s.line(c, line[1], 960 + g, 540, size, .55, { step: .12, align: 'left' }); }, 1 + .3 * gone, { blur: 14 * gone, alpha: (1 - gone) ** 2 }); },
      hands(u) { const q = project(way(u), screen.size, [screen.size[0] / 2, H / 2]); return { box: [q.x - 400, 200, 800, 680, 40] }; } };
  } },
  /** Something is carried in by the hand and let go over a window, which takes it. */
  drop: { seconds: [2.5, 4], reach: () => even(1100, 800), takes: 'stay', words: 5, letters: 30, glow: .5, gives: 'part', lines: s => [s.line], size: s => fit(s.line, 104, 1500), make(slot, o) {
    const { screen, item } = slot, r = rectOf(screen, slot.spot), d = o.d, p = Math.max(1.15, d * .5), S = tall(screen) ? filling(screen, 900, 1000) : filling(screen, 1500, 960), lit = slot.lights, size = SHOTS.drop.size(slot, false), I = filling(item, 430, 520);
    const way = stays(o, screen, poses([[-.45, { x: 900, y: 660, z: 320, scale: S * .92, rx: 18, ry: 30, rz: 3 }], [.6, { x: 900, y: 560, scale: S, rx: 8, ry: 20, rz: 2 }], [p, { x: 900, y: 570, scale: S * 1.03, rx: 7, ry: 14, rz: 1.6 }], [p + .6, { x: 960, y: 690, scale: S * .99, rx: 5, ry: 4, rz: .3 }], [d + .5, { x: 960, y: 680, scale: S * 1.04, rx: 3, ry: 0, rz: 0 }]]));
    // The thing hangs from the pointer, which holds it low on its right side; let go, it goes where its result will stand.
    const to = (u: number) => project(way(u), screen.size, middle(r)), home = lit ? middle(rectOf(screen, lit)) : middle(r), asked = o.into === 'stay' && o.from?.pressed, grip = [item.size[0] * I * .14, item.size[1] * I * .34] as const;
    return { draw(s) { const into = at(s.u, p, p + .34, ease.inOutCubic), over = (asked ? at(s.u, -.3, .16) : at(s.u, p - .62, p - .24)) * (1 - at(s.u, p + .02, p + .34)), h = s.o.pointer?.(s.u); s.slab(screen, way, screen.areas?.includes(slot.spot) ? { on: { [slot.spot]: over } } : { press: { [slot.spot]: .6 * over } }, { lens: 18, focus: middle(r) });
      const hold = (u: number): Pose => { const v = s.o.pointer?.(u) ?? h ?? { x: 1700, y: 1500 }, q = project(way(u), screen.size, home), k = at(u, p, p + .34, ease.inOutCubic), f = s.o.pointer?.(Math.min(u, p)) ?? v, m = s.cam(u), w = { x: (f.x - m.x) / m.k, y: (f.y - m.y) / m.k }; return mixPose({ x: w.x - grip[0], y: w.y - grip[1], scale: I, rx: 8, ry: -10, rz: lerp(9, 2, at(u, .3, p)) }, { x: q.x, y: q.y, scale: I * .36, rx: 5, ry: 6, rz: 0 }, k); }; if (into < 1 && h) s.slab(item, hold, {}, { name: 'item', lens: 0, alpha: 1 - at(into, .8, 1), shadow: { color: '#000000', alpha: .34, y: 34, blur: 60 } });
      s.flat('line', c => s.line(c, slot.line, 960, 132, size, p + .4, { step: .07 }), breathe(s.u - p, .03, 1.04)); },
      acts: [{ u: p, kind: 'drop', way, size: screen.size, rect: r, tip: [.5, .5], screen, touch: glass(screen), ...(lit ? { on: [lit], brings: [lit] } : {}) }],
      hands(u) { const q = to(u); return { box: [q.x - r[2] * q.scale / 2, q.y - r[3] * q.scale / 2, r[2] * q.scale, r[3] * q.scale, 30], part: { screen, spot: lit ?? slot.spot, way } }; } };
  } },
  /** The camera walks down a form: one answer, another, the button. */
  choose: { seconds: [3, 4.8], reach: s => { const k = 1240 / s.screen.size[0], top = rectOf(s.screen, s.spots[0])[1]; return [800, 800, top * k + 60, (s.screen.size[1] - top) * k]; }, leaves: () => [860, 860, 1500, 400], not: ['sink', 'lift'], takes: 'stay', words: 0, letters: 0, glow: .55, gives: 'box', lines: () => [], size: () => 120, make(slot, o) {
    const { screen } = slot, d = o.d, [A, B, C] = [rectOf(screen, slot.spots[0]), rectOf(screen, slot.spots[1]), rectOf(screen, slot.button)], W = screen.size[0], p3 = o.out && ['flood', 'iris', 'zoom'].includes(o.out) ? d - .42 : d - .75, p1 = Math.max(1.05, p3 * .4), p2 = lerp(p1, p3, .5), K = 1240 / W;
    const way = stays(o, screen, poses([[-.45, { x: 980, y: 900, z: 300, scale: K * .8, rx: 20, ry: -22, rz: -2.5 }], [.6, aim(screen.size, [W / 2, A[1] - 40], [1000, 470], { scale: K * .92, rx: 10, ry: -13, rz: -1.6 })], [p1, aim(screen.size, [W / 2, A[1] + A[3]], [985, 560], { scale: K, rx: 9, ry: -7, rz: -1 })], [p2, aim(screen.size, [W / 2, B[1] + B[3] / 2], [960, 560], { scale: K * 1.06, rx: 9, ry: 5, rz: 1 })], [p3, aim(screen.size, middle(C), [960, 575], { scale: K * 1.14, rx: 5, ry: 2, rz: .3 })], [d + .5, aim(screen.size, middle(C), [960, 550], { scale: K * 1.22, rx: 3, ry: 0 })]]));
    return { draw(s) { const u = s.u; s.slab(screen, way, { press: { [slot.spots[0]]: dip(u, p1), [slot.spots[1]]: dip(u, p2), [slot.button]: dip(u, p3) } }, { lens: 30, ...(o.tone === 'night' ? { shade: { color: o.look.night, by: .45, to: 46, from: .42 } } : {}), focus: [W / 2, lerp(lerp(A[1], B[1], at(u, p1 + .1, p2)), C[1], at(u, p2 + .1, p3))] }); },
      acts: [[p1, A, slot.spots[0]], [p2, B, slot.spots[1]], [p3, C, undefined]].map(([u, rect, on]) => ({ u: u as number, kind: 'click' as const, way, size: screen.size, rect: rect as Rect, tip: [.62, .64] as const, screen, touch: glass(screen), ...(on ? { on: [on as string] } : {}) })),
      hands(u) { const q = project(way(u), screen.size, middle(C)); return { box: [q.x - C[2] * q.scale / 2, q.y - C[3] * q.scale / 2, C[2] * q.scale, C[3] * q.scale, 30] }; } };
  } },
  /** Names arrive one under the other, each is ticked, and together they close into one lit line. */
  stack: { seconds: [2.6, 4], reach: () => even(700, 360), words: 4, letters: 24, glow: .9, gives: 'box', lines: s => [s.line], size: s => fit(s.line, 112, 900), make(slot, o) {
    const rows = slot.rows.slice(0, 3), n = rows.length, d = o.d, j = d - 1.35, size = SHOTS.stack.size(slot, false), W = 1180, h = 176, gap = 24, inn = (i: number) => .04 + i * Math.min(.26, (j - .7) / n), ok = (i: number) => inn(i) + .46, l = o.look, w = Math.max(760, [...slot.line].length * size * .56 + 220);
    return { draw(s) { const join = at(s.u, j, j + .5, ease.inOutCubic), face = 1 - at(join, .25, .6); s.flat('rows', c => {
      for (let i = n - 1; i >= 0; i--) { const k = at(s.u, inn(i), inn(i) + .5, arrive); if (k <= 0 || join >= 1) continue; const y = lerp(540 + (i - (n - 1) / 2) * (h + gap) + 120 * (1 - k), 540, join), on = at(s.u, ok(i), ok(i) + .3, arrive), [name, role] = rows[i]!, ww = lerp(W, w, join), hh = lerp(h, 190, join); layer(c, `row${i}`, clamp(k * 1.7) * (1 - at(join, .72, 1)), b => { b.save(); b.shadowColor = colorLerp(l.accent, l.night, .4); b.shadowBlur = 46; b.shadowOffsetY = 16; b.fillStyle = colorLerp(l.paper, colorLerp(l.night, l.accent, .12), at(join, .3, .9)); b.fill(roundRect(960 - ww / 2, y - hh / 2, ww, hh, lerp(32, hh / 2, join))); b.restore(); if (face <= 0) return; b.globalAlpha *= face;
        b.fillStyle = colorLerp(l.accent, l.warm, i / 3); b.beginPath(); b.arc(960 - W / 2 + 96, y, 44, 0, 7); b.fill(); const T = (v: string, x: number, yy: number, sz: number, col: string, wt: number, al: 'left' | 'center') => text(b, v, x, yy + sz * .36, { family: l.body, weight: wt, size: sz, color: col, align: al, tracking: -.5 }); T(name.split(' ').map(v => v[0]).join(''), 960 - W / 2 + 96, y, 34, l.paper, 700, 'center'); T(name, 960 - W / 2 + 170, y - 22, 46, l.text, 680, 'left'); T(role, 960 - W / 2 + 170, y + 32, 31, l.soft, 500, 'left');
        const x = 960 + W / 2 - 180; b.fillStyle = colorLerp(l.fill, l.accent, on); b.fill(roundRect(x - 124, y - 40, 248, 80, 40)); if (on < 1) { b.globalAlpha = b.globalAlpha * (1 - on); T('Waiting', x, y, 32, l.soft, 600, 'center'); b.globalAlpha = 1 * face * clamp(k * 1.7); } if (on > 0) { b.globalAlpha *= on; T(slot.done, x, y, 32, l.paper, 680, 'center'); } }); }
      if (join > .6) { c.save(); c.globalAlpha *= at(join, .6, 1); c.translate(960, 540); pill(c, l, lerp(w, w * .97, at(s.u, j + .5, d)), 190, s.u); c.restore(); } if (s.u > j + .2) s.line(c, slot.line, 960, 540, size, j + .34, { step: .08, color: l.snow, color2: l.tint }); }, breathe(s.u, .03, 1.04)); },
      hands() { return { box: [960 - w / 2, 445, w, 190, 95] }; } };
  } },
  /** Three phones stand up side by side at three depths under a line, and the camera walks past them. */
  phones: { seconds: [2.4, 4.2], reach: () => [960, 960, 480, 1000], words: 5, letters: 30, glow: .7, gives: 'box', lines: s => [s.line], size: s => fit(s.line, 112, 1500), make(slot, o) {
    const size = SHOTS.phones.size(slot, false), d = o.d, ORDER = [0, 2, 1] as const, STAND = [[455, 14, 260, .1], [960, 0, 0, 0], [1465, -14, 260, .2]] as const, ways = STAND.map(([x, ry, z, wait]) => poses([[wait - .1, { x: x + (x - 960) * .5, y: o.into === 'zoom' ? 1060 : 1500, z: z + 300, scale: .74, rx: 30, ry: ry * 2.6 }], [wait + .85, { x, y: 800, z, scale: .74, rx: 6, ry: ry * 1.5 }], [d + .5, { x: x - 70, y: 775, z: z - 50, scale: .75, rx: 2, ry: ry * .7 - 3 }]]));
    return { draw(s) { for (const i of ORDER) s.slab(slot.screens[i], ways[i]!, {}, { name: `p${i}`, lens: 0, blur: i === 1 ? 0 : 1.6, alpha: o.into === 'zoom' ? 1 : at(s.u, STAND[i]![3] - .1, STAND[i]![3] + .16), rim: { color: '#101114', color2: colorLerp('#101114', o.look.accent, .4), at: -90, glow: 0, width: 7 } }); s.flat('line', c => s.line(c, slot.line, 960, 150, size, .12, { step: .1 }), breathe(s.u, .022, 1.03)); },
      hands(u) { const p = ways[1]!(u); return { box: [p.x - 200, 300, 400, 780, 60] }; } };
  } },
  /** Four cards come out from behind a line and stand round it. */
  fan: { seconds: [2.2, 4], reach: () => even(1080, 560), words: 5, letters: 28, glow: .9, lines: s => [s.line], size: s => fit(s.line, 120, 1000), make(slot, o) {
    const size = SHOTS.fan.size(slot, false), STAND: readonly Pose[] = [{ x: 345, y: 235, z: -40, rx: 6, ry: 16, rz: -5 }, { x: 1590, y: 220, z: 160, rx: 8, ry: -14, rz: 6 }, { x: 375, y: 860, z: 220, rx: -8, ry: 14, rz: 5 }, { x: 1570, y: 850, z: -80, rx: -6, ry: -16, rz: -4 }];
    return { draw(s) { slot.cards.forEach((b, i) => { const p = STAND[i]!, a = (o.into && WAY[o.into] ? -.3 : .04) + i * .07, S = filling(b, 600, 380), way = (u: number): Pose => { const k = at(u, a, a + .75, arrive), v = u * 14; return { ...mixPose({ x: 960, y: 540, z: 1500, scale: S, rx: 0, ry: p.ry! * 4, rz: 0 }, { ...p, scale: S }, k), x: lerp(960, p.x + (p.x < 960 ? -v : v), k), y: lerp(540, p.y + (p.y < 540 ? -v : v) * .5, k), rz: p.rz! * k + (i % 2 ? u : -u) }; }; s.slab(b, way, {}, { name: `c${i}`, lens: 0, alpha: at(s.u, a, a + .26), ...(o.tone === 'night' ? { shade: { color: o.look.night, by: .4, to: i % 2 ? 60 : 130, from: .4 } } : {}) }); }); s.flat('line', c => s.line(c, slot.line, 960, 540, size, .34, { step: .1 }), breathe(s.u, .035, 1.06)); } };
  } },
  /** One number, as large as the frame allows, rolls to its value while light rises inside it. */
  count: { seconds: [1.9, 3.4], reach: s => [Math.max(820, [...s.line].length * 30), Math.max(820, [...s.line].length * 30), 320, 430], words: 5, letters: 30, glow: .8, gives: 'box', lines: s => [s.line], size: s => fit(s.line, 100, 1300), make(slot, o) {
    const form = `${slot.before ?? ''}${Math.max(slot.from, slot.to).toLocaleString('en-US')}${slot.after ?? ''}`, size = fit(form, 440, 1560), under = SHOTS.count.size(slot, false), l = o.look, end = Math.min(o.d - .7, 1.7), style: TextStyle = { family: l.head, weight: l.weight, size, color: '#fff', align: 'center', tracking: 0 };
    // The place of every sign is the place it has in the longest number. Every digit rolls on its own, at most thirteen steps, so
    // that it can be read on its way; a digit the smaller number does not have rolls in from nothing.
    const from = (slot.before ?? '').length, until = form.length - (slot.after ?? '').length, way = Math.sign(slot.to - slot.from) || 1, change = Math.abs(slot.to - slot.from), cells = [...form].map((ch, i) => { if (i < from || i >= until || !/\d/.test(ch)) return; const p = 10 ** form.slice(i + 1, until).replace(/\D/g, '').length, a = Math.floor(slot.from / p), b = Math.floor(slot.to / p), own = (((b - a) * way) % 10 + 10) % 10; return { p, a, b, steps: own + (own < 4 && change >= p * 10 ? 10 : 0) }; });
    return { draw(s) { const k = at(s.u, -.1, end, arrive), y = 490, top = y + size * .42 - size * .95 * at(s.u, .1, end + .3); s.flat('number', c => { const g = c.createLinearGradient(0, top - size * .16, 0, top + size * .16), dim = o.tone === 'night' ? colorLerp(l.night, l.snow, .3) : colorLerp(l.day, l.accent, .34); g.addColorStop(0, dim); g.addColorStop(1, o.tone === 'night' ? l.snow : l.accent);
      const cell = measure(c, '0', style) * 1.03, w = [...form].map((ch, i) => cells[i] ? cell : measure(c, ch, style)), W = w.reduce((a, b) => a + b, 0); steady(c, 'n', [960 - W / 2 - size, y - size, W + size * 2, size * 2], b => { let x = 960 - W / 2; [...form].forEach((ch, i) => { const p = cells[i], X = x + w[i]! / 2; x += w[i]!;
        if (!p) { const first = cells.slice(0, i).reverse().find(Boolean), shown = i < from || i >= until || !first || Math.min(first.a, first.b) > 0 ? 1 : first.b > 0 ? at(k, .1, .5) : 1 - at(k, .5, .9); if (shown > 0) { b.save(); b.globalAlpha *= shown; text(b, ch, X, y + size * .35, { ...style, color: g }); b.restore(); } return; }
        const left = p.steps * (1 - k), whole = Math.ceil(left - 1e-9), f = whole - left, shown = (n: number) => { const still = n === p.steps ? p.a : p.b; return (n === 0 || n === p.steps) && still === 0 && p.p > 1 ? '' : String((((p.b - n * way) % 10) + 10) % 10); };
        b.save(); b.beginPath(); b.rect(X - cell, y - size * .5, cell * 2, size); b.clip(); const base = b.globalAlpha; b.globalAlpha = base * (1 - f * .6); text(b, shown(whole), X, y + size * (.35 - f * way), { ...style, color: g }); b.globalAlpha = base; if (f > 0) text(b, shown(whole - 1), X, y + size * (.35 + (1 - f) * way), { ...style, color: g }); b.restore(); }); }); s.line(c, slot.line, 960, 850, under, .3, { step: .09 }); }, breathe(s.u, .035, 1.06)); s.glow(960, 560, 900, 420, l.accent, .16 + .16 * hump(s.u / o.d)); },
      hands() { return { box: [560, 300, 800, 400, 120] }; } };
  } },
  /** A ring is drawn, a tick lands in it, and a line says what is true now. */
  done: { seconds: [1.2, 3], reach: s => even(Math.max(380, lineReach(s.line, SHOTS.done.size(s, false))[0]), 400), words: 5, letters: 30, glow: 1, gives: 'box', lines: s => [s.line], size: s => fit(s.line, 104, 1400), make(slot, o) {
    const size = SHOTS.done.size(slot, false), l = o.look; return { draw(s) { const u = s.u, k = at(u, o.into && !WAY[o.into] ? -.3 : -.05, .72, arrive), t = at(u, .42, .8, arrive), up = at(u, .5, 1, ease.inOutCubic), y = lerp(540, 440, up), R = 176 * (1 + .05 * hump((u - .42) / .5)); s.glow(960, y, 620, 520, l.accent, .34); s.flat('ring', c => { const g = c.createLinearGradient(960 - R, y - R, 960 + R, y + R); g.addColorStop(0, l.tint); g.addColorStop(.55, l.accent); g.addColorStop(1, l.warm); c.save(); c.shadowColor = l.accent; c.shadowBlur = 50; c.strokeStyle = g; c.lineWidth = 15; c.lineCap = c.lineJoin = 'round'; const a = -Math.PI / 2 + 1.1 * k + u * .25; if (k > 0) { c.beginPath(); if (k < .999) c.arc(960, y, R, a, a + Math.PI * 2 * k); else c.arc(960, y, R, 0, Math.PI * 2); c.stroke(); } if (t > 0) { c.lineWidth = 19; c.strokeStyle = s.color; c.setLineDash([250 * t, 600]); c.beginPath(); c.moveTo(960 - 74, y + 6); c.lineTo(960 - 20, y + 60); c.lineTo(960 + 84, y - 60); c.stroke(); } c.restore(); s.line(c, slot.line, 960, 760, size, .7, { step: .08 }); }, breathe(u, .04, 1.07)); },
      hands() { return { box: [960 - 176, 440 - 176, 352, 352, 176] }; } };
  } },
  /** Everything there is, laid out as a floor the camera glides over; then it falls out of focus under a line. */
  wall: { seconds: [2.4, 4.2], reach: () => [1900, 1900, 900, 860], leaves: s => lineReach(s.line, SHOTS.wall.size(s, false)), words: 5, letters: 28, glow: .6, lines: s => [s.line], size: s => fit(s.line, 168, 1500), make(slot, o) {
    const W = 3300, H = 2300, cols = 4, gap = 56, cw = (W - gap * (cols + 1)) / cols, y0 = Array.from({ length: cols }, (_, i) => -120 - 170 * (i % 2)), tiles: [Screen, number, number, number][] = []; for (let i = 0, n = 0; n < 24; n++, i = y0.indexOf(Math.min(...y0))) { const s = slot.screens[(n * 2 + i) % slot.screens.length]!, k = cw / s.size[0]; if (y0[i]! > H) break; tiles.push([s, gap + i * (cw + gap), y0[i]!, k]); y0[i] = y0[i]! + s.size[1] * k + gap; }
    const floor: Screen = { size: [W, H], radius: 0, spots: {}, draw(c, l) { for (const [s, x, y, k] of tiles) { c.save(); c.translate(x, y); c.scale(k, k); c.save(); c.shadowColor = 'rgba(0, 0, 0, .25)'; c.shadowBlur = 40; c.fillStyle = l.paper; c.fill(roundRect(0, 0, ...s.size, (s.radius ?? 26) / 1)); c.restore(); c.beginPath(); c.roundRect(0, 0, ...s.size, s.radius ?? 26); c.clip(); s.draw(c, l, {}); c.restore(); } } }, d = o.d, f = Math.max(.8, d * .36), size = SHOTS.wall.size(slot, false), n = words(slot.line);
    const way = poses([[-.45, o.into && WAY[o.into] ? { x: 915, y: 650, z: 220, scale: 1, rx: 46, rz: -12 } : { x: 900, y: 860, z: 500, scale: 1, rx: 50, rz: -14 }], [.7, { x: 930, y: 620, z: 160, scale: 1, rx: 42, rz: -9 }], [d + .5, { x: 1000, y: 420, z: 60, scale: 1, rx: 36, rz: -3 }]]);
    return { draw(s) { const soft = at(s.u, f - .4, f + .2); s.slab(floor, way, {}, { lens: 24, rim: { color: '#000000', glow: 0, width: 0, alpha: 0 }, shadow: { alpha: 0 }, sheen: 0, shade: { color: o.tone === 'night' ? o.look.night : o.look.day, by: .5, to: -70, from: .35 }, blur: 13 * soft, res: .5, alpha: (1 - .62 * soft) * (1 - at(s.u, d - .4, d + .16)) }); if (s.u > f - .1) s.flat('line', c => s.line(c, slot.line, 960, 540, size, f + .12, { step: ended(n, d - f, .3) }), breathe(s.u - f, .05, 1.07)); } };
  } },
  /** One lit button, as large as the frame allows. */
  cta: { seconds: [1.6, 3.2], reach: () => even(900, 420), words: 4, letters: 22, glow: .8, gives: 'box', lines: s => [s.line], size: s => fit(s.line, 132, 1100), make(slot, o) {
    const size = SHOTS.cta.size(slot, false), w = [...slot.line].length * size * .56 + 260, h = size * 2.3, l = o.look, p = o.d - (opens(o) || o.out === 'zoom' ? .42 : .6), zoom = (u: number) => breathe(u, .045, 1.08); return { draw(s) { const k = at(s.u, -.05, .62, arrive), z = zoom(s.u) * (1 - .02 * dip(s.u, p)); s.glow(960, 540, w * .75, h * 1.5, l.accent, .42); s.flat('pill', c => { [1.35, 1.8, 2.35].forEach((r, i) => { c.strokeStyle = colorLerp(s.o.tone === 'night' ? l.night : l.day, l.accent, (.3 - .08 * i) * k); c.lineWidth = 2; const g = (r - 1) * 240 * (.8 + .2 * k) + 12 * s.u; c.stroke(roundRect(960 - w / 2 - g, 540 - h / 2 - g, w + g * 2, h + g * 2, h / 2 + g)); }); c.save(); c.translate(960, 540); pill(c, l, lerp(h, w, k), h, s.u, { edge: 6 }); c.restore(); s.line(c, slot.line, 960, 540, size, .28, { by: '', step: .028, duration: .3, color: l.snow, color2: l.tint }); }, z); },
      acts: [{ u: p, kind: 'click', way: u => ({ x: 960, y: 540, scale: zoom(u) }), size: [w, h], rect: [0, 0, w, h], tip: [1 - 70 / w, .56], ui: h / 72 }],   // a button of 72 px, seen from close
      hands() { return { box: [960 - w / 2, 540 - h / 2, w, h, h / 2] }; } };
  } },
  frame: { seconds: [2, 4], reach: s => [s.grow ? 900 : 760, s.grow ? 900 : 760, s.line ? 470 : 520, 470], words: 5, letters: 30, glow: .7, gives: 'part', takes: 'stay', lines: s => s.line ? [s.line] : [], size: s => s.line ? fit(s.line, 104, 1500) : 104, make(slot, o) {
    const { screen } = slot, line = slot.line, y = line ? 610 : 560, S = filling(screen, slot.grow ? 900 : 1080, line ? 600 : 700), W = screen.size[0] * S, H = screen.size[1] * S, size = line ? SHOTS.frame.size(slot, false) : 0, dx = slot.grow ? -190 : 0;
    const way = stays(o, screen, poses([[-.45, { x: 960 + dx, y: y + 120, z: 360, scale: S * .94, rx: 10, ry: 12, rz: -2 }], [.6, { x: 960 + dx, y, scale: S, rx: 4, ry: 7, rz: -1.2 }], [o.d + .5, { x: 950 + dx, y: y - 10, scale: S * 1.06, rx: 2, ry: 3, rz: -.6 }]]));
    const SPOT = [[-.5, -.28], [.5, .18], [-.42, .5], [.46, -.46]] as const, bits = (slot.bits ?? []).slice(0, 4);
    const bitWay = (i: number) => { const b = bits[i]!, k = filling(b, 360, 190), a = .3 + i * .2, [fx, fy] = SPOT[i]!; return (u: number): Pose => { const card = way(u), m = at(u, a, a + .55, arrive), q = (card.scale ?? S) / S; return { x: card.x + fx * W * q, y: card.y + fy * H * q + 60 * (1 - m), z: -140 - 260 * (1 - m), scale: k * lerp(.86, 1, m) * q, rx: 4, ry: fx < 0 ? 10 : -8, rz: fx < 0 ? -2 : 2 }; }; };
    const grow = slot.grow, G = grow ? filling(grow, 560, 640) : 1, growWay = (u: number): Pose => { const card = way(u), m = at(u, .5, 1.3, arrive); return { x: card.x + lerp(0, W / 2 + grow!.size[0] * G * .38, m), y: card.y + 10, z: 120, scale: G * lerp(.9, 1, m), rx: 4, ry: -6, rz: 1 }; };
    return { draw(s) { if (grow) s.slab(grow, growWay, {}, { name: 'grow', lens: 20 }); s.slab(screen, way, {}, { lens: 18, rim: { color: '#000000', glow: 0, width: 0, alpha: 0 } }); bits.forEach((b, i) => { const w = bitWay(i), a = .3 + i * .2; if (s.u > a - .02) s.slab(b, w, {}, { name: `bit${i}`, lens: 0, alpha: at(s.u, a - .02, a + .14) }); }); if (line) s.flat('line', c => s.line(c, line, 960, 132, size, .2, { step: .08 }), breathe(s.u, .025, 1.03)); },
      hands(u) { const q = project(way(u), screen.size, [screen.size[0] / 2, screen.size[1] / 2]); return { box: [q.x - W * q.scale / S / 2, q.y - H * q.scale / S / 2, W * q.scale / S, H * q.scale / S, 34], part: { screen, spot: whole(screen), way, lens: 18 } }; } };
  } },
  backdrop: { seconds: [2, 4.5], reach: () => [1300, 1300, 820, 820], words: 6, letters: 34, glow: .3, gives: 'part', takes: 'stay', not: ['zoom'], lines: s => [s.line], size: s => fit(s.line, 132, s.glass ? 1000 : 1500), make(slot, o) {
    const { screen, glass } = slot, [W, H] = screen.size, S0 = Math.max(2040 / W, 1150 / H), since = o.since ?? o.zero, size = SHOTS.backdrop.size(slot, false), x = 150, y = 820;
    // The push goes on at one speed for as long as the photograph is in the film, through every shot that hands it on.
    const own = (u: number): Pose => ({ x: 960, y: 540, scale: S0 * (1 + .016 * (o.zero + u - since)) }), way = stays(o, screen, own);
    const G = glass ? filling(glass, 600, 620) : 1, glassWay = (u: number): Pose => { const m = at(u, .25, .95, arrive); return { x: 1470 + 80 * (1 - m), y: 520 + 30 * (1 - m) - 6 * u, z: 220 * (1 - m), scale: G * lerp(.94, 1, m), rx: 3, ry: -9 + 2 * u, rz: .6 }; };
    // What stands under the line, and so its colour and the shade behind it, are chosen once for the shot, for the lightest and darkest it passes over.
    const w = [...slot.line].length * size * .5, box = (u: number) => { const p = own(u), k = p.scale!; return [((x - p.x) / k + W / 2) / W, ((y - size * .55 - p.y) / k + H / 2) / H, w / k / W, size * 1.1 / k / H] as const; };
    // Chosen when first drawn: the photographs are loaded in setup, after the film is made.
    let chosen: { white: boolean; shade: number; ink: string; under: string } | undefined;
    const choose = () => {
      if (chosen) return chosen;
      const seen = screen.picture ? [0, .25, .5, .75, 1].map(f => lightness(screen.picture!, box(o.d * f), screen.size)) : [], mid = seen.length ? { low: Math.min(...seen.map(v => v.low)), high: Math.max(...seen.map(v => v.high)) } : { low: 30, high: 60 }, light = o.look.snow, dark = o.look.ink;
      const shadeOf = (white: boolean) => { for (let a = 0; a <= .9; a += .025) if (contrast(grey(white ? light : dark), white ? lerp(mid.high, 0, a) : lerp(mid.low, 255, a)) >= 5.2) return a; return 1; };
      const forWhite = shadeOf(true), forDark = shadeOf(false), white = forWhite <= forDark + .15;
      return chosen = { white, shade: Math.min(.9, white ? forWhite : forDark), ink: white ? light : dark, under: white ? '#000000' : '#ffffff' };
    };
    return { draw(s) {
      const { white, shade, ink, under } = choose();
      // Handed on as a card, it loses its corners, its lit edge and its shadow as it grows to the frame, not on the first frame.
      const card = o.into === 'stay' && o.from?.screen === screen ? 1 - going(s.u) : 0, night = o.tone === 'night', l = o.look;
      s.slab(screen, way, {}, { lens: 0, radius: (screen.radius ?? 26) * card, sheen: .05 * card, shadow: { alpha: (night ? .5 : .24) * card, y: 50, blur: 110, color: night ? '#000000' : colorLerp(l.accent, l.ink, .55) },
        rim: card > 0 ? { color: l.accent, color2: l.warm, at: night ? -120 : -150, glow: (night ? 110 : 46) * card, width: night ? 2.6 : 2.2, alpha: (night ? 1 : .75) * card } : { color: '#000000', glow: 0, width: 0, alpha: 0 } });
      const follow = trace(); if (follow && screen.picture && s.u > .3 && s.u < o.d) { const v = lightness(screen.picture, box(s.u), screen.size); follow.contrast?.push({ text: slot.line, ratio: Math.round(contrast(grey(ink), white ? lerp(v.high, 0, shade) : lerp(v.low, 255, shade)) * 100) / 100 }); }
      s.flat('shade', c => { const top = y - size * 2.2, g = c.createLinearGradient(0, top, 0, y - size * .8); g.addColorStop(0, `${under}00`); g.addColorStop(1, under + Math.round(shade * 255).toString(16).padStart(2, '0')); c.fillStyle = g; c.fillRect(-200, top, 2320, y - size * .8 - top); c.fillStyle = under + Math.round(shade * 255).toString(16).padStart(2, '0'); c.fillRect(-200, y - size * .8, 2320, 1400 - y); }, 1, { alpha: at(s.u, -.36, .3) });   // it comes in with the shot, also over the same photograph
      if (glass) s.slab(glass, glassWay, {}, { name: 'glass', lens: 0, alpha: at(s.u, .2, .45), shade: { color: o.look.night, by: .2, to: 60, from: .5 } });
      s.flat('line', c => s.line(c, slot.line, x, y, size, o.into === 'stay' ? 0 : .25, { step: .09, align: 'left', color: ink, color2: ink }), breathe(s.u, .02, 1.02)); },   // over the same photograph the new line comes while the old one leaves
      hands(u) { if (glass) { const q = project(glassWay(u), glass.size, [glass.size[0] / 2, glass.size[1] / 2]), gw = glass.size[0] * q.scale, gh = glass.size[1] * q.scale; return { box: [q.x - gw / 2, q.y - gh / 2, gw, gh, 26], part: { screen, spot: whole(screen), way } }; } return { box: [x, y - size * .6, w, size * 1.2, 20], part: { screen, spot: whole(screen), way } }; } };
  } },
  carousel: { seconds: [2.4, 5], reach: () => [1500, 1500, 460, 440], words: 5, letters: 28, glow: .7, gives: 'part', not: ['sink'], lines: s => s.line ? [s.line] : [], size: s => s.line ? fit(s.line, 104, 1500) : 104, make(slot, o) {
    const cards = slot.cards.slice(0, 7), n = cards.length, keep = clamp(Math.round(slot.keep), 0, n - 1), line = slot.line, y = line ? 600 : 545, size = line ? SHOTS.carousel.size(slot, false) : 0, CW = 520, gap = 70, step = CW + gap, d = o.d;
    // The row moves left at one long, slowing glide and stops with the kept card in the middle.
    const shift = (u: number) => lerp(2.6 * step, 0, at(u, -.45, Math.min(d - .35, 3.4), arrive)), xOf = (i: number, u: number) => 960 + (i - keep) * step + shift(u), K = cards.map(c => filling(c, CW, 600));
    const ways = cards.map((c, i) => (u: number): Pose => { const x = xOf(i, u), near = clamp(1 - Math.abs(x - 960) / step), up = arrive(near); return { x, y: y - 14 * up, z: 160 * (1 - up), scale: K[i]! * (1 + .2 * up), rx: 3, ry: clamp((960 - x) / 60, -16, 16), rz: 0 }; });
    return { draw(s) { const order = cards.map((_, i) => i).sort((a, b) => Math.abs(xOf(b, s.u) - 960) - Math.abs(xOf(a, s.u) - 960)); for (const i of order) { const x = xOf(i, s.u); if (x < -700 || x > 2620) continue; s.slab(cards[i]!, ways[i]!, {}, { name: `card${i}`, lens: 0, blur: i === keep ? 0 : 1.5 }); } if (line) s.flat('line', c => s.line(c, line, 960, 140, size, .3, { step: .08 }), breathe(s.u, .025, 1.03)); },
      hands(u) { const c = cards[keep]!, q = project(ways[keep]!(u), c.size, [c.size[0] / 2, c.size[1] / 2]), w = c.size[0] * q.scale, h = c.size[1] * q.scale; return { box: [q.x - w / 2, q.y - h / 2, w, h, c.radius ?? 26], part: { screen: c, spot: Object.keys(c.spots)[0] ?? 'all', way: ways[keep]! } }; } };
  } },
  aside: { seconds: [2.4, 4.2], reach: () => [900, 900, 560, 560], words: 8, letters: 42, glow: .6, gives: 'box', not: ['slide'], lines: s => rows(s.line), size: s => Math.min(...rows(s.line).map(v => fit(v, 112, 760))), make(slot, o) {
    const { screen } = slot, [W, H] = screen.size, vh = Math.min(Math.round(H * .75), Math.round(W * (tall(screen) ? 1.7 : .9))), S = filling({ ...screen, size: [W, vh] }, 640, 900), list = rows(slot.line), size = SHOTS.aside.size(slot, false), d = o.d;
    const off = (u: number) => (H - vh) * at(u, .35, d - .2, ease.inOutSine), way = poses([[-.45, { x: 1460, y: 640, z: 300, scale: S * .94, rx: 8, ry: -22, rz: 1.5 }], [.6, { x: 1400, y: 545, scale: S, rx: 4, ry: -13, rz: .8 }], [d + .5, { x: 1390, y: 535, scale: S * 1.04, rx: 3, ry: -9, rz: .5 }]]);
    return { draw(s) { const top = Math.round(off(s.u)); s.slab(screen, way, {}, { rect: [0, top, W, vh], lens: 24, key: undefined } as never); s.flat('line', c => list.forEach((v, i) => s.line(c, v, 150, 540 + (i - (list.length - 1) / 2) * size * 1.12, size, .15 + i * .22, { step: .08, align: 'left' })), breathe(s.u, .02, 1.02)); },
      hands(u) { const q = project(way(u), [W, vh], [W / 2, vh / 2]); return { box: [q.x - W * q.scale / 2, q.y - vh * q.scale / 2, W * q.scale, vh * q.scale, screen.radius ?? 26] }; } };
  } },
  ask: { seconds: [2.4, 4.2], reach: s => [760, 760, s.line ? 470 : 200, 200], words: 5, letters: 30, glow: .9, gives: 'box', lines: s => s.line ? [s.line] : [], size: s => s.line ? fit(s.line, 104, 1500) : 104, make(slot, o) {
    const chars = [...slot.prompt], n = chars.length; if (n > 64) throw new Error(`"${slot.prompt}" is ${n} letters: a request in \`ask\` has at most 64.`);
    const l = o.look, line = slot.line, W = 1440, H = 156, Y = line ? 600 : 540, T = 62, p = o.out && ['flood', 'iris', 'zoom'].includes(o.out) ? o.d - .42 : Math.max(1.6, o.d - .7), each = Math.min(.055, (p - 1.05) / n), when = chars.map((_, i) => .3 + i * each + (chars[i - 1] === ' ' ? each * .6 : 0) + .012 * Math.sin(i * 2.3)), done = when[n - 1]!, size = line ? SHOTS.ask.size(slot, false) : 0;
    const z = (u: number) => breathe(u, .05, 1.06), fy = (u: number) => 540 + (Y - 540) * z(u) + 10 - 12 * u, btn: Rect = [W - 140, 26, 112, 104], dark = o.tone === 'night';
    return { draw(s) { const k = at(s.u, -.2, .5, arrive), sent = at(s.u, p, p + .35, arrive); s.glow(960, Y, W * .7, H * 2.2, l.accent, .25 + .25 * sent);
      s.flat('field', c => { c.save(); unsnapped(c); c.translate(960 - W / 2, Y - H / 2 + 30 * (1 - k)); c.globalAlpha *= k; c.save(); c.shadowColor = dark ? 'rgba(0, 0, 0, .5)' : colorLerp(l.accent, l.ink, .5) + '55'; c.shadowBlur = 60; c.shadowOffsetY = 18; c.fillStyle = dark ? colorLerp(l.night, '#ffffff', .07) : '#ffffff'; c.fill(roundRect(0, 0, W, H, H / 2)); c.restore();
        c.strokeStyle = colorLerp(dark ? colorLerp(l.night, '#ffffff', .2) : l.line, l.accent, .4 + .6 * sent); c.lineWidth = 3; c.stroke(roundRect(0, 0, W, H, H / 2));
        const room = W - 260, base = { family: l.body, weight: 500, size: T, color: dark ? l.snow : l.ink, tracking: -T * .012 }, fits = Math.min(1, room / Math.max(1, measure(c, slot.prompt, base))), ts = T * fits, style = { ...base, size: ts, tracking: -ts * .012 }, shown = chars.filter((_, i) => s.u >= when[i]!).join(''), wide = measure(c, shown, style), shift = 0;   // the whole request is set to fit, so the line never scrolls under the typing
        c.save(); c.beginPath(); c.rect(56, 0, room + 10, H); c.clip(); if (!shown) text(c, 'Describe what you want', 64, H / 2 + T * .36, { ...style, color: colorLerp(dark ? l.snow : l.ink, dark ? l.night : '#ffffff', .6) }); else text(c, shown, 64 - shift, H / 2 + ts * .36, style); c.restore();
        const caret = 1 - sent; if (caret > .01) { c.save(); c.fillStyle = colorLerp(dark ? l.snow : l.ink, l.accent, .3); c.globalAlpha *= caret; c.fillRect(64 + Math.min(wide, room) + 6, H / 2 - ts * .5, 4, ts); c.restore(); }   // a caret that does not blink: a blink is a flash every half second
        const ready = at(s.u, done, done + .25), press = dip(s.u, p); c.save(); c.translate(btn[0] + btn[2] / 2, btn[1] + btn[3] / 2); c.scale(1 - .08 * press, 1 - .08 * press); c.fillStyle = colorLerp(dark ? colorLerp(l.night, '#ffffff', .18) : l.fill, l.accent, ready); c.beginPath(); c.arc(0, 0, btn[3] / 2, 0, Math.PI * 2); c.fill();
        c.strokeStyle = colorLerp(l.soft, '#ffffff', ready); c.lineWidth = 7; c.lineCap = c.lineJoin = 'round'; c.beginPath(); c.moveTo(0, 22); c.lineTo(0, -22); c.moveTo(-18, -4); c.lineTo(0, -22); c.lineTo(18, -4); c.stroke(); c.restore(); c.restore(); }, z(s.u), { y: 10 - 12 * s.u });   // it drifts as well as pushes: a field that only types is the stillest frame of a film
      if (line) s.flat('line', c => { unsnapped(c); s.line(c, line, 960, 300, size, .1, { step: .08 }); }, breathe(s.u, .055, 1.06)); },
      acts: [{ u: p, kind: 'click', way: u => ({ x: 960, y: fy(u), scale: z(u) }), size: [W, H], rect: btn, tip: [.5, .55], ui: H / 64 }],
      hands(u) { const k = z(u); return { box: [960 - W / 2 * k, fy(u) - H / 2 * k, W * k, H * k, H / 2 * k] }; } };
  } },
  sort: { seconds: [2.6, 4.2], reach: s => [s.groups.length > 2 ? 900 : 700, s.groups.length > 2 ? 900 : 700, 470, 500], words: 5, letters: 30, glow: .7, gives: 'part', lines: s => s.line ? [s.line] : [], size: s => s.line ? fit(s.line, 96, 1500) : 96, make(slot, o) {
    const groups = slot.groups.slice(0, 3), G = groups.length, gap = G > 2 ? 580 : 680, top = slot.line ? 300 : 210, l = o.look, line = slot.line, size = line ? SHOTS.sort.size(slot, false) : 0, d = o.d;
    const all = groups.flatMap(([, cards], g) => cards.slice(0, 3).map((card, i) => ({ card, g, i }))).sort((a, b) => a.i - b.i || a.g - b.g), step = Math.min(.32, (d - 1.2) / Math.max(1, all.length));
    const K = all.map(({ card }) => filling(card, 460, 190)), slotY = (g: number, i: number) => top + 150 + groups[g]![1].slice(0, i).reduce((y, c) => y + Math.min(190, c.size[1] * filling(c, 460, 190)) + 26, 0);
    const ways = all.map(({ card, g, i }, n) => { const a = .25 + n * step, x = 960 + (g - (G - 1) / 2) * gap, h = Math.min(190, card.size[1] * K[n]!), y = slotY(g, i) + h / 2; return (u: number): Pose => { const k = at(u, a, a + .62, arrive), b = Math.sin(Math.PI * k) * 120; return { x: x + b * (g - (G - 1) / 2) * .04, y: lerp(1320, y, k) - 6 * u, z: 420 * (1 - k), scale: K[n]! * lerp(.86, 1, k), rx: 6 * (1 - k) + 2, ry: (g - (G - 1) / 2) * -6, rz: (1 - k) * (g - (G - 1) / 2) * 6 }; }; });
    return { draw(s) {
      s.flat('labels', c => groups.forEach(([label], g) => { const k = at(s.u, .05 + g * .1, .55 + g * .1, arrive), x = 960 + (g - (G - 1) / 2) * gap; c.save(); c.globalAlpha *= k; c.translate(x, top + 40 * (1 - k)); const w = [...label].length * 30 + 90; c.fillStyle = colorLerp(o.tone === 'night' ? l.night : l.day, l.accent, .22); c.fill(roundRect(-w / 2, -38, w, 76, 38)); text(c, label, 0, 20, { family: l.head, weight: l.weight, size: 60, color: o.tone === 'night' ? l.snow : l.ink, align: 'center', tracking: -1 }); c.restore(); }), breathe(s.u, .02, 1.02));
      all.forEach(({ card }, n) => { const a = .25 + n * step; if (s.u > a - .02) s.slab(card, ways[n]!, {}, { name: `sort${n}`, lens: 0, alpha: at(s.u, a - .02, a + .16) }); });
      if (line) s.flat('line', c => s.line(c, line, 960, 110, size, .1, { step: .08 }), breathe(s.u, .02, 1.02)); },
      hands(u) { const n = all.findIndex(v => v.g === 0 && v.i === 0), c = all[n]!.card, q = project(ways[n]!(u), c.size, [c.size[0] / 2, c.size[1] / 2]), w = c.size[0] * q.scale, h = c.size[1] * q.scale; return { box: [q.x - w / 2, q.y - h / 2, w, h, c.radius ?? 26], part: { screen: c, spot: Object.keys(c.spots)[0] ?? 'all', way: ways[n]! } }; } };
  } },
  /** The last card: a ring of light closes into the mark, the name is written beside it, the address under both. */
  end: { seconds: [2.8, 5.6], reach: () => even(900, 420), words: 6, letters: 34, glow: 1, lines: s => s.line ? [s.line] : [], size: s => s.line ? fit(s.line, 72, 1300) : 72, make(slot, o) {
    const l = o.look, name = o.brand.name, size = fit(name, 190, 1050), w = [...name].length * size * .55, M = size * 1.12, gap = size * .34, left = 960 - (M + gap + w) / 2, url = o.brand.url; return { draw(s) { const u = s.u, k = at(u, -.1, .7, arrive), go = at(u, .5, 1.05, ease.inOutCubic), y = slot.line ? 450 : 500, x = lerp(960, left + M / 2, go), a = at(u, .3, .58); s.flat('end', c => {
      const r = lerp(o.into === 'fold' || !o.into ? 1180 : 430, M * .74, k); c.save(); c.strokeStyle = colorLerp(l.accent, l.warm, k); c.shadowColor = l.accent; c.shadowBlur = 40; c.lineWidth = lerp(70, 8, k); c.globalAlpha *= at(u, -.1, .2) * (1 - at(u, .55, .95)); c.beginPath(); c.arc(x, y, r, 0, 7); c.stroke(); c.restore();
      if (u > .6) { c.save(); c.beginPath(); c.rect(x + M * .56, -400, 2400, 2000); c.clip(); s.line(c, name, left + M + gap, y - size * .02, size, .74, { by: '', step: .045, duration: .4, align: 'left', color2: s.color }); c.restore(); }
      layer(c, 'mark', a, b => { b.translate(x, y); const z = lerp(.6, 1, at(u, .3, .85, springs.pop)); b.scale(z, z); markOf(b, o.brand, l, M, o.tone); }); if (slot.line) s.line(c, slot.line, 960, 660, SHOTS.end.size(slot, false), 1.15, { step: .08 });
      const b = at(u, 1.35, 1.8, arrive); if (b > 0) { c.save(); c.globalAlpha *= clamp(b * 1.6); const ww = [...url].length * 26 + 110; c.translate(960, (slot.line ? 850 : 800) + 40 * (1 - b)); pill(c, l, lerp(140, ww, b), 96, u, { edge: 3 }); s.line(c, url, 0, 0, 46, 1.5, { by: '', step: .02, duration: .24, color: l.snow, color2: l.snow }); c.restore(); } }, 1.05 - .016 * u); } };
  } },
};

// ---------------------------------------------------------------- the film

/** Pairs that measured badly by one way and well by every other (launch-shots.test.ts with LAUNCH_PAIRS=all). */
const CLASH: ReadonlySet<string> = new Set(['read rise press', 'swarm rise press', 'stack zoom phones', 'stack zoom choose', 'drop sink read', 'swarm slide drop', 'drop slide drop', 'read flood done', 'tilt iris name', 'tilt slide drop', 'cta zoom fan', 'swarm slide end', 'detail sink say', 'detail sink name', 'tilt sink end']);
/** The kinds of handoff that may stand between two shots, in the order to prefer them. `same`: both show the same screen. */
export function allowed(a: ShotKind, b: ShotKind, change = false, same = true): Via[] {
  const from = SHOTS[a] as Kind<ShotKind>, to = SHOTS[b] as Kind<ShotKind>, all: Via[] = change ? [...(from.gives ? ['iris', 'flood'] as const : []), 'fold', ...(from.cuts && to.cuts === 'both' ? ['cut'] as const : [])]
    : [...(from.gives === 'part' && to.takes && same ? [to.takes] : []), ...(from.gives ? ['zoom'] as const : []), 'slide', 'rise', 'sink'];
  return all.filter(v => !from.not?.includes(v) && !to.nor?.includes(v) && !CLASH.has(`${a} ${v} ${b}`));
}
/** The screen a shot hands on or takes up: its own, or the card a carousel keeps. */
/** The spot that is the whole of a screen: `all` on a photograph, else its first one. */
const whole = (s: Screen) => s.spots.all ? 'all' : Object.keys(s.spots)[0] ?? 'all';
const shownBy = (slot: unknown): Screen | undefined => { const v = slot as { screen?: Screen; cards?: readonly Screen[]; keep?: number; groups?: readonly (readonly [string, readonly Screen[]])[] } | undefined; return v?.screen ?? (v?.cards ? v.cards[clamp(Math.round(v.keep ?? 0), 0, v.cards.length - 1)] : v?.groups?.[0]?.[1][0]); };
/** The photographs a slot shows, by name. */
const photos = (slot: unknown): string[] => { const v = slot as { screen?: Screen; cards?: readonly Screen[]; grow?: Screen; groups?: readonly (readonly [string, readonly Screen[]])[] } | undefined; return [v?.screen, v?.grow, ...(v?.cards ?? []), ...(v?.groups ?? []).flatMap(g => g[1])].flatMap(x => x?.picture && x.spots.all ? [x.picture] : []); };
/** The screen and the control a slot presses at its end. */
const pressed = (slot: unknown): readonly [Screen, string] | undefined => { const v = slot as { screen?: Screen; spot?: string; button?: string; tap?: string; spots?: unknown; item?: unknown } | undefined; if (!v?.screen || v.item) return undefined; const c = v.button ?? v.tap ?? (v.spots ? undefined : v.spot); return c ? [v.screen, c] : undefined; };
/** What is wrong with a table and its content, in words someone can act on. */
export function problems(b: Blueprint, content: Readonly<Record<string, unknown>>): string[] {
  const out: string[] = []; b.shots.forEach((r, i) => {
    const k = SHOTS[r.kind] as Kind<ShotKind>, slot = content[r.id] as Slots[ShotKind] | undefined, next = b.shots[i + 1];
    if (r.seconds < k.seconds[0] - 1e-6 || r.seconds > k.seconds[1] + 1e-6) out.push(`${r.id} ${r.kind}: ${r.seconds} s, it takes ${k.seconds[0]}–${k.seconds[1]} s.`);
    if (next) { const x = shownBy(content[r.id]), can = allowed(r.kind, next.kind, r.tone !== next.tone, !!x && x === shownBy(content[next.id])); if (!r.via || !can.includes(r.via)) out.push(`${r.id} ${r.kind}: cannot become ${next.kind} by '${r.via ?? ''}'. Use ${can.join(', ')}${r.via === 'stay' || r.via === 'lift' ? '; or show the same screen in both' : ''}.`); }
    if (next && r.via !== 'stay' && r.via !== 'lift') { const both = photos(slot).filter(n => photos(content[next.id]).includes(n)); if (both.length) out.push(`${r.id} ${r.kind} → ${next.id} ${next.kind}: the photograph ${both.join(', ')} is in both, and by '${r.via ?? ''}' it would go and come back. Hand it on by stay, or show another one in ${next.id}.`); }
    { const was = i ? pressed(content[b.shots[i - 1]!.id]) : undefined, now = pressed(slot); if (was && now && was[0] === now[0] && was[1] === now[1]) out.push(`${r.id} ${r.kind}: presses '${now[1]}' again, which ${b.shots[i - 1]!.id} has just pressed. Press what comes next, or show what the press did.`); }
    if (!slot) { out.push(`${r.id} ${r.kind}: its content is missing. It shows: ${r.see}.`); return; }
    for (const line of k.lines(slot)) { const w = words(line), n = [...line].length; if (w > k.words || n > k.letters) out.push(`${r.id} ${r.kind}: "${line}" is ${w} words and ${n} letters; at most ${k.words} words and ${k.letters} letters.`); }
  });
  for (const id of Object.keys(content)) if (!b.shots.some(r => r.id === id)) out.push(`${id} is not a shot of this film.`);
  return out;
}
// ---------------------------------------------------------------- what is true, and who causes it

/** The fields in the texts of a slot itself. Screens fill in theirs when they are drawn, as of that moment. */
const filled = (v: unknown, f: Readonly<Record<string, string | number>>): unknown => typeof v === 'string' ? told(v, f) : Array.isArray(v) ? v.map(x => filled(x, f)) : v;
/** The fields as they stand after each shot. */
function stages(rows: readonly Row[], state: FilmState | undefined) { let f = { ...state?.fields }; return rows.map(r => f = { ...f, ...state?.then?.[r.id] }); }
const screensOf = (slot: unknown): Screen[] => !slot || typeof slot !== 'object' ? [] : 'draw' in slot && 'size' in slot ? [slot as Screen] : Object.values(slot).flatMap(screensOf);
/** One says everything the other does, word for word: “Rye · 34” and “Rye”, but not “34” and “340”. */
const says = (a: string, b: string) => { const all = new Set(a.toLowerCase().split(/[\s·,]+/)); return b.toLowerCase().split(/[\s·,]+/).every(w => all.has(w)); };
/** Totals that do not add up, and things that read one way in one shot and another way in the next. */
export function contradictions(rows: readonly Row[], content: Readonly<Record<string, unknown>>, state?: FilmState): string[] {
  const out: string[] = [], after = stages(rows, state), said = new Map<string, { id: string; value: string; raw: string }>();
  for (const id of Object.keys(state?.then ?? {})) { if (!rows.some(r => r.id === id)) out.push(`state.then names ${id}, which is not a shot of this film.`); for (const k of Object.keys(state!.then![id]!)) if (!(k in state!.fields)) out.push(`state.then.${id} changes "${k}", which state.fields does not have.`); }
  [state?.fields ?? {}, ...after].forEach((f, i) => { for (const [sum, parts] of Object.entries(state?.totals ?? {})) { const add = parts.reduce((n, k) => n + Number(f[k]), 0); if (!(Math.abs(add - Number(f[sum])) < 1e-6)) { const m = `${i ? `After ${rows[i - 1]!.id}` : 'From the start'}: ${sum} is ${f[sum]}, but ${parts.join(' + ')} is ${parts.map(k => f[k]).join(' + ')} = ${add}. Correct the fields.`; if (!out.some(o => o.endsWith(m.slice(m.indexOf(':'))))) out.push(m); } } });
  // One message per detail that disagrees, naming every shot of each reading, not one per screen that shows it.
  const differ = new Map<string, { who: string; what: string; readings: { value: string; ids: string[] }[] }>();
  rows.forEach((r, i) => { for (const s of new Set(screensOf(content[r.id]))) {
    const keys = (s.cells ?? []).map(([who, what]) => `${who}|${what}`.toLowerCase()); (s.cells ?? []).forEach(([who, what, value], n) => { if (keys.indexOf(keys[n]!) !== keys.lastIndexOf(keys[n]!)) return; const v = told(value, i ? after[i - 1]! : state?.fields ?? {}), was = said.get(keys[n]!); if (!was) { said.set(keys[n]!, { id: r.id, value: v, raw: value }); return; } if (was.raw === value || says(was.value, v) || says(v, was.value)) return;
      const d = differ.get(keys[n]!) ?? { who, what, readings: [{ value: was.value, ids: [was.id] }] }; differ.set(keys[n]!, d); const same = d.readings.find(x => x.value === v); if (same) { if (!same.ids.includes(r.id)) same.ids.push(r.id); } else d.readings.push({ value: v, ids: [r.id] }); });
  } });
  for (const d of differ.values()) out.push(`"${d.who}", ${d.what || 'detail'} reads ${d.readings.map(x => `"${x.value}" in ${x.ids.join(', ')}`).join(' but ')}. Make them the same, or write one field in all of them.`);
  return out;
}
/** The pointer's times, in seconds: the way in, the rest before the press, the rest after it, the way out. */
const TRAVEL = .8, CARRY = 1.1, REST = .34, STAY = .14, OFF = .44, ON = .4, DOWN = .26, UP = .34;
interface Timed { act: Act; shot: number; at: number }
/** One pointer for the whole film, from act to act. */
/**
 * The pointer is the size it would be on the interface: an arrow 3 % of the frame high when the interface fills the frame,
 * a fingertip on a phone 5.5 %. It grows and shrinks only with the camera, never by itself.
 */
export const POINTER_SIZE = { arrow: 34, touch: 60 } as const;
interface Hot { x: number; y: number; w: number; h: number; size: number }
function pointing(list: readonly Timed[], hot: (n: number, t: number) => Hot) {
  const last = (n: number) => list[n]!.at + STAY, there = (n: number) => list[n]!.at - (n && direct(n) ? Math.min(REST, Math.max(.26, (list[n]!.at - last(n - 1)) * .4)) : REST), from = (n: number) => list[n]!.at - REST - (list[n]!.act.kind === 'drop' ? CARRY : TRAVEL);
  // No time to leave and come back: it goes straight over.
  function direct(n: number) { return n > 0 && list[n]!.act.kind === 'click' && !finger(n) && !finger(n - 1) && from(n) < last(n - 1) + OFF + .3 && near(n); }
  /** Going straight over, it may change its size only a little on the way: between a close shot and a far one it leaves and comes back. */
  function near(n: number) { const a = hot(n - 1, list[n - 1]!.at).size, b = hot(n, list[n]!.at).size; return Math.max(a, b) / Math.min(a, b) < 1.4; }
  /** A fingertip on a phone does not travel: it is put down on the control, presses and is lifted. */
  function finger(n: number) { return !!list[n]!.act.touch && list[n]!.act.kind !== 'drop'; }
  const start = list.map((_, n) => finger(n) ? list[n]!.at - DOWN : direct(n) ? last(n - 1) : n ? Math.max(from(n), (finger(n - 1) ? list[n - 1]!.at + UP : last(n - 1) + OFF) + .02) : from(n)), end = list.map((_, n) => finger(n) ? list[n]!.at + UP : n + 1 < list.length && direct(n + 1) ? last(n) : last(n) + OFF);
  /** Along a shallow bow, which is how a hand moves. */
  const bow = (a: { x: number; y: number }, b: { x: number; y: number }, k: number) => { const d = Math.sin(Math.PI * k) * .09; return { x: lerp(a.x, b.x, k) - (b.y - a.y) * d, y: lerp(a.y, b.y, k) + (b.x - a.x) * d }; };
  return (t: number) => {
    const n = list.findIndex((_, i) => t >= start[i]! && t <= end[i]!); if (n < 0) return; const { act, at: T } = list[n]!, q = hot(n, t), held = act.kind === 'drop' && t < T; let p: { x: number; y: number } = q;
    if (finger(n)) { const size = hot(n, Math.min(t, T)).size, alpha = at(t, T - DOWN, T - DOWN + .12) * (1 - at(t, T + UP - .16, T + UP)); return { shot: list[n]!.shot, x: q.x, y: q.y, held: false, press: dip(t, T), size, alpha, shape: 'dot' as const, over: 0 }; }
    // Its size follows the camera only while it rests on the control: on the way in and out it keeps the size it lands and leaves with.
    let size = hot(n, Math.min(Math.max(t, there(n)), T)).size;
    if (t < there(n)) { const near = hot(n, there(n)), a = direct(n) ? hot(n - 1, start[n]!) : act.kind === 'drop' ? { x: near.x + 560, y: 1560 } : act.side ? { x: 2090, y: 640 } : { x: near.x + 440, y: 1260 }; const k = tween(t, start[n]!, there(n), direct(n) || there(n) - start[n]! < .4 ? ease.inOutCubic : ease.outCubic), j = k * k; /* it heads for where the control will be, not after it while it still flies in */ p = bow(a, { x: lerp(near.x, q.x, j), y: lerp(near.y, q.y, j) }, k); if (direct(n) && !!list[n - 1]!.act.touch === !!act.touch) size = lerp(hot(n - 1, list[n - 1]!.at).size, size, k); }
    else if (t > last(n)) { const a = hot(n, last(n)); p = bow(a, act.side ? { x: 2110, y: a.y + 120 } : { x: a.x + 260, y: 1300 }, tween(t, last(n), end[n]!, ease.inQuad)); }
    // It turns into a hand as it comes over the control, over the last stretch of the way in, not on one frame.
    const over = act.kind === 'click' && q.w > 0 && q.h > 0 ? clamp(Math.min(1 - Math.abs(p.x - q.x) / q.w, 1 - Math.abs(p.y - q.y) / q.h) / .4) : 0;
    return { shot: list[n]!.shot, x: p.x, y: p.y, held, press: act.kind === 'drop' ? at(t, start[n]!, start[n]! + .01) * (1 - at(t, T, T + .14)) : dip(t, T), size, alpha: 1, shape: act.touch ? 'dot' as const : over >= .5 ? 'hand' as const : 'arrow' as const, over };
  };
}
function ground(c: Context2D, tone: Tone, l: Look, t: number, k: number) {
  c.fillStyle = tone === 'night' ? l.night : l.day; c.fillRect(-300, -300, 2520, 1680); const s = Math.sin(t * .9), v = Math.cos(t * .7);
  if (tone === 'night') { light(c, { x: 1780 - 160 * s, y: 80 + 90 * v, rx: 900, ry: 700, color: colorLerp(l.night, l.warm, .3), alpha: .5 }); light(c, { x: 960 + 260 * s, y: 1230, rx: 1700, ry: 800, color: colorLerp(l.accent, l.night, .15), alpha: .85 * k }); light(c, { x: 960 + 420 * s, y: 1260, rx: 1050, ry: 560, color: l.tint, alpha: .8 * k }); light(c, { x: 960 - 320 * s, y: 1250, rx: 560, ry: 280, color: l.warm, alpha: .7 * k }); }
  else { light(c, { x: 80 + 260 * s, y: 1080, rx: 1000, ry: 640, color: colorLerp(l.day, l.accent, .3), alpha: .75 }); light(c, { x: 1560 - 260 * s, y: 1180, rx: 1000, ry: 460, color: colorLerp(l.day, l.tint, .6), alpha: .7 }); light(c, { x: 1900, y: 240 + 220 * v, rx: 700, ry: 560, color: colorLerp(l.day, l.warm, .4), alpha: .6 }); }
}
/** A film from a table (usually `sheetTable(...)`) and its content: `export const { meta, params, setup, renderFrame } = launchFilm(table, content)`. */
export function launchFilm<const B extends Blueprint>(b: B, film: FilmContent<B>) {
  const known = stages(b.shots, film.state), content = Object.fromEntries(Object.entries(film.shots as unknown as Record<string, Slots[ShotKind]>).map(([id, slot]) => [id, Object.fromEntries(Object.entries(slot).map(([k, v]) => [k, filled(v, known[b.shots.findIndex(r => r.id === id)] ?? {})]))])) as unknown as Record<string, Slots[ShotKind]>, wrong = [...problems(b, content), ...contradictions(b.shots, content, film.state)]; if (wrong.length) throw new Error(`This film cannot be built yet:\n${wrong.join('\n')}`);
  const { look, brand } = film, rows = b.shots, ends: number[] = []; rows.reduce((t, r, i) => ends[i] = Math.round((t + r.seconds) * 1000) / 1000, 0);
  const starts = rows.map((_, i) => ends[i - 1] ?? 0), made: { m: Made; s: Setup }[] = [];
  const sizes = rows.map(r => (SHOTS[r.kind] as Kind<ShotKind>).size(content[r.id]!, !!r.big)), shared = rows.map((_, i) => { if (rows[i]?.via !== 'cut' && rows[i - 1]?.via !== 'cut') return undefined; let a = i, b = i; while (rows[a - 1]?.via === 'cut') a--; while (rows[b]?.via === 'cut') b++; return Math.min(...sizes.slice(a, b + 1)); });   // lines joined by straight cuts, one after another, all keep one size
  rows.forEach((r, i) => { const into = rows[i - 1]?.via, before = made[i - 1], p = into === 'lift' || into === 'stay' ? before?.m.hands?.(before.s.d).part : undefined, lead = into ? LEAD[into] : 0; const scr = (content[r.id] as { screen?: Screen }).screen, since = into === 'stay' && scr && scr === (content[rows[i - 1]!.id] as { screen?: Screen }).screen ? made[i - 1]!.s.since ?? made[i - 1]!.s.zero : undefined; const s: Setup = { d: r.seconds + lead, zero: starts[i]! - lead, ...(shared[i] !== undefined ? { cut: shared[i] } : {}), ...(since !== undefined ? { since } : {}), look, brand, tone: r.tone, into, out: i < rows.length - 1 ? r.via : undefined, big: !!r.big, world: (screen, u) => world(screen, starts[i]! - lead + u), fields: u => fieldsAt(starts[i]! - lead + u), pointer: u => { const v = pointer(starts[i]! - lead + u); return v?.shot === i ? v : undefined; }, ...(p && before ? { from: { ...p, way: (u: number) => p.way(u + before.s.d) } } : {}) }; made.push({ s, m: (SHOTS[r.kind] as Kind<ShotKind>).make(content[r.id]!, s) }); });
  const reach = rows.map((r): Reach => (SHOTS[r.kind] as Kind<ShotKind>).reach(content[r.id]!, { big: !!r.big, brand })), strips = rows.map((r, i) => i < rows.length - 1 ? strip(r.via!, (SHOTS[r.kind] as Kind<ShotKind>).leaves?.(content[r.id]!) ?? reach[i]!, reach[i + 1]!) : [0, 0] as const), zero = starts.map((v, i) => v - (rows[i - 1]?.via ? LEAD[rows[i - 1]!.via!] : 0));
  const table = beats(rows.map((r, i) => ({ title: `${r.id} ${r.kind}`, end: ends[i]!, job: r.job, handoff: .3, note: r.see, ...(i < rows.length - 1 && r.via ? { via: r.via } : {}) })));
  const meta = { width: FRAME[0], height: FRAME[1], duration: table.duration, fps: 30, background: rows[0]!.tone === 'night' ? look.night : look.day, pace: 'launch' as const, blueprint: b.name, ...(b.choices ? { choices: b.choices.map(c => ({ ...c, options: [...c.options] })) } : {}), ...(b.reasoning ? { reasoning: { ...b.reasoning, studied: [...b.reasoning.studied], ...(b.reasoning.sections ? { sections: b.reasoning.sections.map(x => ({ ...x })) } : {}) } } : {}),
    shots: table.shots.map((s, i) => { const k = SHOTS[rows[i]!.kind] as Kind<ShotKind>, slot = content[rows[i]!.id]!; return k.lines(slot).length ? { ...s, type: made[i]!.s.cut ?? k.size(slot, !!rows[i]!.big) } : s; }) };
  const level = (t: number) => { let v = SHOTS[rows[0]!.kind].glow; rows.forEach((r, i) => { if (i) v = lerp(v, SHOTS[r.kind].glow, at(t, starts[i]! - .4, starts[i]! + .5)); }); return v; };
  const boxOf = (i: number, t: number) => made[i]!.m.hands!(t - zero[i]!).box;
  // Both shots of a strip take their place from the same curve, fastest at the cut.
  const along = (t: number, cut: number) => { const u = tween(t, cut - .42, cut + .42, ease.linear); return u * u * u * (u * (u * 6 - 15) + 10); }, openAt = (t: number, cut: number) => at(t, cut - .38, cut + .42);
  const arriving = (i: number, t: number): Cam => {
    const via = rows[i - 1]?.via, cut = starts[i]!; if (!via) return STILL; const [x, y] = strips[i - 1]!, m = 1 - along(t, cut);
    if (WAY[via]) return { ...STILL, x: -x * m, y: -y * m };
    if (via === 'fold') return { ...STILL, y: 1180 * (1 - at(t, cut - .14, cut + .6)) };
    if (via === 'zoom') { const [X, Y, w, h] = opening(boxOf(i - 1, t), openAt(t, cut)), k = Math.max(w / 2010, h / 1130); return openAt(t, cut) >= 1 ? STILL : { ...STILL, k, x: X - 960 * k, y: Y - 540 * k }; }
    if (via === 'flood' || via === 'iris') return { ...STILL, ...round(lerp(.86, 1, at(t, cut - .3, cut + .5, arrive)), MID) };
    return STILL;
  };
  const leaving = (i: number, t: number): Cam => {
    const via = rows[i]!.via, cut = ends[i]!, q = t - cut; if (!via || i === rows.length - 1 || q < -SPAN[via][0]) return STILL; const [x, y] = strips[i]!, m = along(t, cut);
    if (WAY[via]) return { ...STILL, x: x * m, y: y * m };
    if (via === 'zoom') { const b = boxOf(i, t), [X, Y, w] = opening(b, openAt(t, cut)), k = w / b[2], cx = b[0] + b[2] / 2, cy = b[1] + b[3] / 2; return { ...STILL, k, x: X - cx * k, y: Y - cy * k }; }
    if (via === 'stay') { const k = at(t, cut - .36, cut + .4, ease.inOutCubic); return { ...STILL, y: -760 * k, alpha: (1 - k) ** 2 }; }   // what does not go on rises out and fades: nothing of it may be left standing when the shot stops being drawn
    if (via === 'lift' && rows[i]!.tone === 'day' && (content[rows[i]!.id] as { screen?: Screen }).screen?.dark?.()) { const k = at(q, -.36, .2); return { ...STILL, y: 1460 * k * k, blur: 6 * k }; } /* dark glass fading over daylight is only grey: it drops out of the frame */
    if (via === 'lift') { const k = at(q, -.36, .16); return { ...STILL, ...round(1 - .08 * k, MID), blur: 20 * k, alpha: (1 - k) ** 2 }; }
    return { ...STILL, ...round(1 + .05 * at(q, -.36, .4), MID) };
  };
  const cam = (i: number) => (u: number): Cam => after(arriving(i, zero[i]! + u), leaving(i, zero[i]! + u));
  const acts: Timed[] = made.flatMap(({ m }, i) => (m.acts ?? []).map(act => ({ act, shot: i, at: zero[i]! + act.u }))).sort((x, y) => x.at - y.at);
  const surface = ({ act, shot }: Timed, t: number) => { const u = t - zero[shot]!; return onto(act.way(u), cam(shot)(u)); };
  const pointer = pointing(acts, (n, t) => { const { act } = acts[n]!, [fx, fy] = act.tip ?? [.5, .5], r = act.rect, q = project(surface(acts[n]!, t), act.size, [r[0] + r[2] * fx, r[1] + r[3] * fy]); const whole = act.screen?.size, fill = whole ? Math.min(1920 / whole[0], 1080 / whole[1]) : 1; return { x: q.x, y: q.y, w: r[2] * q.scale * Math.min(fx, 1 - fx), h: r[3] * q.scale * Math.min(fy, 1 - fy), size: (act.touch ? POINTER_SIZE.touch : POINTER_SIZE.arrow) * q.scale * (act.ui ?? 1) / fill }; });
  // A row can only come in with a drop when no shot before it has shown that row.
  const shows = (i: number, screen: Screen, spot: string) => rows.slice(0, i).some(r => { const slot = content[r.id] as { screen?: Screen }; return slot.screen === screen && Object.values(slot).flat().includes(spot as never); });
  const events = acts.flatMap(({ act, shot, at: T }) => act.screen ? [...(act.on ?? []).map(spot => ({ screen: act.screen!, spot, T, brings: false })), ...(act.brings ?? []).filter(spot => !shows(shot, act.screen!, spot)).map(spot => ({ screen: act.screen!, spot, T, brings: true }))] : []);
  const world = (screen: Screen, t: number): State => { const on: Record<string, number> = {}, gone: Record<string, number> = {}; for (const e of events) if (e.screen === screen) { const late = events.some(x => x.brings && x.screen === screen && x.spot === e.spot && x.T === e.T) ? .2 : 0; if (e.brings) gone[e.spot] = 1 - at(t, e.T + .02, e.T + .42, ease.inOutSine); else on[e.spot] = Math.max(on[e.spot] ?? 0, at(t, e.T + late, e.T + late + ON, arrive)); } return { on, gone }; };
  const turns = rows.map((r, i) => ({ t: acts.filter(a => a.shot === i).at(-1)?.at ?? starts[i]!, f: film.state?.then?.[r.id] })), fieldsAt = (t: number) => turns.reduce((f, v) => v.f && t >= v.t ? { ...f, ...v.f } : f, film.state?.fields ?? {});
  const point = (c: Context2D, t: number) => {
    const follow = trace(); if (follow) for (const a of acts) if (!a.act.screen && Math.abs(t - a.at) < 1) follow.spots.push({ name: `${rows[a.shot]!.id} button`, box: corners(surface(a, t), a.act.size, a.act.rect), click: true, on: 0 });
    const p = pointer(t); if (p) {
      const o = { size: p.size, press: p.press, held: p.held, fill: '#ffffff', line: colorLerp(look.ink, '#000000', .3) }, k = p.shape === 'dot' ? 0 : p.over;
      if (k > 0 && k < 1) { hand(c, p.x, p.y, { ...o, shape: 'arrow', alpha: 1 - k, trace: false }); hand(c, p.x, p.y, { ...o, shape: 'hand', alpha: k, trace: false }); trace()?.pointers.push({ x: p.x, y: p.y, size: p.size, alpha: 1, press: p.press, shape: p.shape }); }
      else hand(c, p.x, p.y, { ...o, shape: p.shape, alpha: p.alpha });
    }
  };
  const draw = (c: Context2D, g: Launch, i: number, t: number, bare = false) => { const { m, s } = made[i]!, night = s.tone === 'night', kept = bare ? m.hands?.(s.d).part?.screen ?? true : false; m.draw(new Stage(c, g, rows[i]!.id, t - zero[i]!, s, cam(i), night ? look.snow : look.ink, night ? look.tint : look.accent, kept)); };
  return {
    meta, params: {},
    async setup(ctx: SetupContext) { ctx.assets.launch = prepareLaunch(ctx); for (const [n, path] of Object.entries(film.pictures ?? {})) keep(n, await ctx.loadImage(path)); },
    renderFrame(ctx: FrameContext, t: number) { picture(ctx, t); ctx.withCanvas(c => point(c, t)); },
  };
  function picture(ctx: FrameContext, t: number) {
      const g = ctx.assets.launch as Launch; let i = 0; while (i < rows.length - 1 && t >= ends[i]! + SPAN[rows[i]!.via!][1]) i++;
      const a = rows[i]!, next = rows[i + 1], q = t - ends[i]!, on = next && q > -SPAN[a.via!][0], k = level(t);
      ctx.withCanvas(c => {
        if (!on) { ground(c, a.tone, look, t, k); draw(c, g, i, t); return; }
        if (a.tone === next.tone) {
          ground(c, a.tone, look, t, k);
          if (a.via === 'stay') { draw(c, g, i + 1, t); draw(c, g, i, t, true); return; }
          draw(c, g, i, t); if (a.via !== 'zoom') { draw(c, g, i + 1, t); return; }
          const m = openAt(t, ends[i]!), [X, Y, w, h, r] = opening(boxOf(i, t), m), pane = roundRect(X - w / 2, Y - h / 2, w, h, Math.min(r, w / 2, h / 2)); if (m <= 0) return;
          layer(c, 'pane', at(m, .04, .34), b => { b.save(); b.clip(pane); ground(b, a.tone, look, t, k); draw(b, g, i + 1, t); b.restore(); b.strokeStyle = look.accent; b.lineWidth = 5; b.globalAlpha *= 1 - at(m, .55, 1); b.stroke(pane); }); return;
        }
        if (a.via === 'fold') {
          const w = at(q, -.5, .02, ease.inOutCubic), up = at(q, -.14, .6), S = lerp(1, .62, w), y = -1180 * up;
          ground(c, next.tone, look, t, k); if (up > 0) draw(c, g, i + 1, t); if (up >= 1) return;
          c.save(); c.translate(960, 540 + y); c.rotate(-.05 * up); c.scale(S, S); c.translate(-960, -540); const edge = roundRect(0, 0, 1920, 1080, 90 * at(w, 0, .25));
          if (w > 0) { c.save(); c.shadowColor = 'rgba(0, 0, 0, .35)'; c.shadowBlur = 90 * w; c.fillStyle = a.tone === 'night' ? look.night : look.day; c.fill(edge); c.restore(); c.clip(edge); }
          ground(c, a.tone, look, t, k); draw(c, g, i, t); c.restore(); return;
        }
        ground(c, a.tone, look, t, k); if (q < .4) draw(c, g, i, t);
        const box = boxOf(i, t), o = at(q, -.36, a.via === 'iris' ? .62 : .4, ease.linear), paper = (b: Context2D) => { ground(b, next.tone, look, t, k); draw(b, g, i + 1, t); };
        if (a.via === 'iris') iris(c, box[0] + box[2] / 2, box[1] + box[3] / 2, o, paper, { colors: [look.tint, look.warm] }); else layer(c, 'opens', at(o, 0, .16), b => flood(b, box, o, paper, { rim: look.tint }));
      });
  }
}
