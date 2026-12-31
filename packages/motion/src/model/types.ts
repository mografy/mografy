// A .mografy file: the whole animation is this one JSON document.
// A file animates in one of two ways (`mode`):
//   keyframes: per-property keyframes on a timeline (After Effects style)
//   states:    named states plus spring transitions fired by taps or timers (files from the first beta)

import type { ArrowHead } from './arrows.ts';
import type { DocStyle } from './styles.ts';

export type LayerKind = 'rect' | 'ellipse' | 'polygon' | 'star' | 'path' | 'text' | 'image' | 'group' | 'film' | '3d';

/**
 * Animatable props. x/y is the top-left of the box; rotation and scale pivot on the box centre.
 * Everything here can carry keyframes. `fill` and `stroke` are paint strings (see paint.ts): a colour,
 * a gradient, or a stack of them. `d` is path data that replaces the layer's own path (shape morphing).
 */
export interface Props {
  x: number; y: number; w: number; h: number;
  rotation: number; scale: number; opacity: number;
  radius: number; fill: string; stroke: string; strokeWidth: number;
  // Shape
  /** Corner smoothing, 0 (round) … 1 (squircle, 0.6 is the iOS icon). */
  smooth: number;
  /** Per-corner radii, used when the layer has `corners: 'each'`. */
  rtl: number; rtr: number; rbr: number; rbl: number;
  /** Polygon sides / star points. */
  sides: number;
  /** Star: inner radius as a share of the outer one. Ellipse: the hole of a ring, 0 … 1. */
  inner: number;
  /** Ellipse arcs, in degrees clockwise from 12 o'clock. */
  arcStart: number; arcSweep: number;
  d: string;
  // Stroke
  dash: number; gap: number; dashOffset: number;
  /** Trim path, in percent of the outline. */
  trimStart: number; trimEnd: number; trimOffset: number;
  // Effects
  blur: number;
  shadow: string; shadowX: number; shadowY: number; shadowBlur: number;
  inset: string; insetX: number; insetY: number; insetBlur: number;
  // Liquid Glass (used when the layer has `glass: true`)
  /** Frost: how much what is behind the glass blurs, in px. */
  glassBlur: number;
  /** Refraction: how far the rim bends what is behind it, in px. */
  glassRefract: number;
  /** Depth: how wide the curved rim is, in px. */
  glassDepth: number;
  /** Dispersion (colour fringes at the rim), 0 … 100. */
  glassDisperse: number;
  glassTint: string;
  /** Rim light strength, 0 … 100, and the direction it comes from in degrees. */
  glassLight: number; glassAngle: number;
  /** Saturation of what shows through, 100 = unchanged. */
  glassSat: number;
  /** Melt: how far separate parts of the shape flow into each other, in px. */
  glassMelt: number;
  /** Progressive blur: 0 = even frost, 100 = clear on one side and fully frosted on the other. */
  glassProg: number; glassProgAngle: number;
  /** The point the layer turns and scales about, as a share of its box (0.5, 0.5 = the middle). */
  pivotX: number; pivotY: number;
  /** How far along its motion path the layer is, 0 … 100. */
  pathProgress: number;
  /** How strong the layer's wiggle is, 0 … 100 (see `Layer.wiggle`). Keyframe it to let a shake build up or die away. */
  wiggle: number;
  /** Text: how far the words (or letters) have come in, 0 … 100. Used when the text has a `reveal` style. */
  reveal: number;
  /**
   * Film layers: the moment of the film the layer shows, in seconds. Below 0 (the default) it follows the timeline
   * (from the layer's `film.start`); keyframes on it retime the film.
   */
  filmTime: number;
}

export const DEFAULT_PROPS: Props = {
  x: 0, y: 0, w: 100, h: 100, rotation: 0, scale: 1, opacity: 1, radius: 0, fill: '#2dd4bf', stroke: 'transparent', strokeWidth: 0,
  smooth: 0, rtl: 0, rtr: 0, rbr: 0, rbl: 0, sides: 5, inner: 0, arcStart: 0, arcSweep: 360, d: '',
  dash: 0, gap: 0, dashOffset: 0, trimStart: 0, trimEnd: 100, trimOffset: 0,
  blur: 0, shadow: 'transparent', shadowX: 0, shadowY: 8, shadowBlur: 24, inset: 'transparent', insetX: 0, insetY: 2, insetBlur: 6,
  glassBlur: 12, glassRefract: 28, glassDepth: 22, glassDisperse: 30, glassTint: '#ffffff1f', glassLight: 60, glassAngle: -45, glassSat: 140, glassMelt: 0, glassProg: 0, glassProgAngle: 90,
  pivotX: 0.5, pivotY: 0.5, pathProgress: 0, wiggle: 100, reveal: 100, filmTime: -1,
};

export type PropKey = keyof Props;
export const PROP_KEYS = Object.keys(DEFAULT_PROPS) as PropKey[];
/** Keys every file writes out; the rest are only written when they differ from the default. */
export const CORE_KEYS: readonly PropKey[] = ['x', 'y', 'w', 'h', 'rotation', 'scale', 'opacity', 'radius', 'fill', 'stroke', 'strokeWidth'];
export const STRING_KEYS: readonly PropKey[] = PROP_KEYS.filter(k => typeof DEFAULT_PROPS[k] === 'string');
export const NUMERIC_KEYS: readonly PropKey[] = PROP_KEYS.filter(k => typeof DEFAULT_PROPS[k] === 'number');
/** Strings that hold a paint (may be a gradient or a stack) and strings that hold one colour. */
export const PAINT_KEYS: readonly PropKey[] = ['fill', 'stroke'];
export const COLOR_KEYS: readonly PropKey[] = ['fill', 'stroke', 'shadow', 'inset', 'glassTint'];
export const GLASS_KEYS: readonly PropKey[] = ['glassBlur', 'glassRefract', 'glassDepth', 'glassDisperse', 'glassTint', 'glassLight', 'glassAngle', 'glassSat', 'glassMelt', 'glassProg', 'glassProgAngle'];
/** Effects use the non-bouncy effects spring; everything else is spatial. */
export const EFFECT_KEYS: readonly PropKey[] = ['opacity', 'fill', 'stroke', 'shadow', 'inset', 'glassTint'];
export const PROP_LABELS: Record<PropKey, string> = {
  x: 'X', y: 'Y', w: 'Width', h: 'Height', rotation: 'Rotation', scale: 'Scale', opacity: 'Opacity',
  radius: 'Radius', fill: 'Fill', stroke: 'Stroke', strokeWidth: 'Stroke width',
  smooth: 'Corner smoothing', rtl: 'Top-left radius', rtr: 'Top-right radius', rbr: 'Bottom-right radius', rbl: 'Bottom-left radius',
  sides: 'Points', inner: 'Inner radius', arcStart: 'Arc start', arcSweep: 'Arc sweep', d: 'Path',
  dash: 'Dash', gap: 'Gap', dashOffset: 'Dash offset', trimStart: 'Trim start', trimEnd: 'Trim end', trimOffset: 'Trim offset',
  blur: 'Layer blur', shadow: 'Shadow', shadowX: 'Shadow X', shadowY: 'Shadow Y', shadowBlur: 'Shadow blur',
  inset: 'Inner shadow', insetX: 'Inner shadow X', insetY: 'Inner shadow Y', insetBlur: 'Inner shadow blur',
  glassBlur: 'Frost', glassRefract: 'Refraction', glassDepth: 'Depth', glassDisperse: 'Dispersion', glassTint: 'Tint',
  glassLight: 'Light', glassAngle: 'Light angle', glassSat: 'Saturation', glassMelt: 'Melt', glassProg: 'Progressive blur', glassProgAngle: 'Progressive angle',
  pivotX: 'Pivot X', pivotY: 'Pivot Y', pathProgress: 'Path progress', wiggle: 'Jitter', reveal: 'Reveal', filmTime: 'Film time',
};

/**
 * One wave of a wiggle: `amp` · sin(2π · (`freq` · t + `phase`)) is added to `prop` (px, or degrees for rotation).
 * `freq` is in turns per second, `phase` in turns. `from` / `to` (seconds) keep it to a stretch of the timeline.
 */
export interface Wave { prop: 'x' | 'y' | 'rotation'; amp: number; freq: number; phase?: number; from?: number; to?: number }

/** `lineHeight` is a multiple of the size (1.3 when absent); `spacing` is extra px between letters. */
export interface TextSpec {
  content: string; size: number; weight: number; align: 'left' | 'center' | 'right'; font?: string; lineHeight?: number; spacing?: number;
  /** Word-by-word entrance, driven by the `reveal` prop: rise out of a mask, sharpen from a blur, or fade. */
  reveal?: TextReveal;
  /** What comes in one at a time (words by default). */
  revealBy?: 'word' | 'letter';
}
export type TextReveal = 'rise' | 'blur' | 'fade';
export const TEXT_REVEALS: readonly TextReveal[] = ['rise', 'blur', 'fade'];

/** start = left / top, end = right / bottom, both = left and right (stretches), center, scale (the default). */
export type Constraint = 'start' | 'end' | 'both' | 'center' | 'scale';
export type ImageFit = 'fill' | 'fit' | 'tile' | 'stretch';
export type StrokeAlign = 'center' | 'inside' | 'outside';
export type LineCap = 'round' | 'butt' | 'square';
export type LineJoin = 'round' | 'miter' | 'bevel';
export type BoolOp = 'union' | 'subtract' | 'intersect' | 'exclude';
export const BOOL_OPS: BoolOp[] = ['union', 'subtract', 'intersect', 'exclude'];
export const BOOL_LABELS: Record<BoolOp, string> = { union: 'Union', subtract: 'Subtract', intersect: 'Intersect', exclude: 'Exclude' };
export const BLEND_MODES = ['normal', 'multiply', 'screen', 'overlay', 'darken', 'lighten', 'color-dodge', 'color-burn', 'hard-light', 'soft-light', 'difference', 'exclusion', 'hue', 'saturation', 'color', 'luminosity', 'lighter'] as const;
export type BlendMode = typeof BLEND_MODES[number];

export interface Layer {
  id: string; name: string; kind: LayerKind; base: Props;
  /** path: SVG path data drawn in a `vw` × `vh` box, stretched to w × h. Supports M L H V C S Q T Z. */
  path?: { d: string; vw: number; vh: number };
  text?: TextSpec;
  /** image: data URL (PNG / SVG / JPEG). */
  src?: string;
  /**
   * film: draws a Mografy film kept in `MotionDoc.films` (its compiled scene draws every frame, so it looks as it
   * does in Mografy). `layers`: the film's own timeline layers this layer shows (all of them when left out).
   * `start`: where on the timeline the film's 0 s is. `blend`: how the film itself lays this part over what is
   * under it, used when the layer has no `blend` of its own.
   */
  film?: { id: string; layers?: string[]; start?: number; blend?: BlendMode };
  hidden?: boolean; locked?: boolean;
  /** The group this layer sits in. A group's layers come right before it in `layers` (they draw first). */
  parent?: string;
  /** group: combine the shapes inside into one shape that takes this layer's fill, stroke and effects. */
  op?: BoolOp;
  /** Clips the layers above it in the same group to its shape; a mask itself is not drawn. */
  mask?: boolean;
  /**
   * Groups only: the group's width and height stretch what is inside it around the group's pivot (squash and
   * stretch), and x / y move that pivot. Without it a group only moves, turns and scales its layers evenly.
   */
  stretch?: boolean;
  /**
   * When the layer is on stage, in seconds on the timeline: it shows from `in` up to (not including) `out`.
   * Either may be left out (from the start, to the end). On a group it holds for everything inside. This is
   * how a layer appears and leaves without keyframes; opacity stays free for fades.
   */
  in?: number; out?: number;
  /**
   * Wiggle: steady shakes added on top of the layer's own motion, with no keyframes. Each wave moves one
   * property back and forth; the `wiggle` property (0 … 100) says how strong all of them are at each moment.
   */
  wiggle?: Wave[];
  /** Liquid Glass: the shape refracts and frosts what is behind it. */
  glass?: boolean;
  /** rect: use the four corner radii instead of `radius`. */
  corners?: 'each';
  strokeAlign?: StrokeAlign; cap?: LineCap; join?: LineJoin;
  /** A picture that fills the shape, over its fill paint. `fit`: cover (fill), contain (fit), tile, or stretch. */
  fillImage?: { src: string; fit: ImageFit; scale?: number; /** 0 … 1, 1 when left out. */ opacity?: number };
  /** Inside a group: what each edge holds on to when the group is resized (Figma-style constraints). */
  constraints?: { h?: Constraint; v?: Constraint };
  /** The saved styles this layer follows (ids from `MotionDoc.styles`). */
  styles?: Partial<Record<'fill' | 'stroke' | 'glass', string>>;
  /** Arrowheads on the open ends of the stroke. */
  arrowStart?: ArrowHead; arrowEnd?: ArrowHead;
  /** Rides along another layer's outline: `pathProgress` says how far; `orient` turns it to face the way it goes. */
  motionPath?: { layer: string; orient?: boolean };
  blend?: BlendMode;
  /** A soft two-layer shadow (a wide ambient one and a tight contact one), as Mografy's surface(): 1 rests on the page, 2–3 lift it. */
  elevation?: number;
  /** The camera: this rectangle is what the finished film shows. Zoom and pan follow it; it is never drawn itself. */
  camera?: boolean;
  /**
   * A button's background: this shape wraps the text layer `layer` with `pad` (top, right, bottom, left, like CSS)
   * around it and resizes whenever the text changes (Sketch-style smart button). `padX` / `padY` are read from
   * files made before `pad`.
   */
  hug?: { layer: string; pad?: [number, number, number, number]; padX?: number; padY?: number; textFill?: string };
}

export const VECTOR_KINDS: readonly LayerKind[] = ['rect', 'ellipse', 'polygon', 'star', 'path'];
export const isVector = (l: Pick<Layer, 'kind' | 'op'>) => VECTOR_KINDS.includes(l.kind) || (l.kind === 'group' && !!l.op);

// ── Keyframes ────────────────────────────────────────────────────────────────
/** How the value travels from this keyframe to the next one. A 4-tuple is a cubic-bezier. */
export type Ease = 'linear' | 'in' | 'out' | 'inOut' | 'hold' | 'spring' | SpringEase | [number, number, number, number] | PhysicalSpring;
/**
 * An adjustable physical spring (mass 1), SwiftUI's `Spring(duration:bounce:)`: `bounce` 0..0.4 sets the damping ratio
 * (1 − bounce); its speed is the time to the next keyframe, which is when it has settled.
 */
export interface PhysicalSpring { spring: { bounce: number; duration?: number } }
/** Mografy's own tuned springs (@mografy/runtime `springs`): `out` for entrances, `pop` for cards and buttons, `camera` for moves. */
export type SpringEase = 'springOut' | 'springPop' | 'springCamera';
export const SPRING_EASES: readonly SpringEase[] = ['springOut', 'springPop', 'springCamera'];
export interface Keyframe { t: number; v: number | string; ease: Ease }
export type Tracks = Record<string, Partial<Record<PropKey, Keyframe[]>>>;
export type LoopMode = 'once' | 'loop' | 'pingpong';
export interface TimelineSpec { duration: number; fps: number; loop: LoopMode; tracks: Tracks }

// ── States ───────────────────────────────────────────────────────────────────
export interface State { id: string; name: string; overrides: Record<string, Partial<Props>> }
export type SpringScheme = 'expressive' | 'standard';
export type SpringSpeed = 'fast' | 'default' | 'slow';
export interface SpringSpec { scheme: SpringScheme; speed: SpringSpeed }
export type Trigger =
  | { type: 'tap'; layer: string }
  | { type: 'auto'; delay: number };
export interface LayerTiming { delay?: number; spring?: SpringSpec }
export interface Transition {
  id: string;
  /** '*' = from any state. */
  from: string; to: string;
  trigger: Trigger;
  spring: SpringSpec;
  /** Seconds between layers, in layer order, among layers that change. */
  stagger: number;
  layers?: Record<string, LayerTiming>;
}

export type Mode = 'keyframes' | 'states';

export interface MotionDoc {
  format: 'mografy-motion'; version: 3;
  name: string; width: number; height: number; background: string;
  mode: Mode;
  layers: Layer[];
  timeline: TimelineSpec;
  states: State[]; initial: string; transitions: Transition[];
  /** Saved colours and glass looks (see styles.ts). */
  styles?: DocStyle[];
  /** A soundtrack: plays with the timeline and goes into MP4 exports. `start` is where on the timeline it begins. */
  audio?: DocAudio;
  /** Mografy films packed into the file, by id; film layers draw them. */
  films?: Record<string, FilmSource>;
  /** The rest of the file's mografy.json fields (render settings, fonts, review times …), kept as they were. */
  project?: Record<string, unknown>;
}
export interface DocAudio { src: string; name: string; volume?: number; start?: number }

export const FILE_EXT = '.mografy';
/** The extension used before the format was finalised. Still opened, and renamed on disk. */
export const LEGACY_EXT = '.motion.mografy';

/** Layers that are a picture in a box (an image, or a Mografy film): no fill, stroke or outline of their own. */
export const isPicture = (l: Pick<Layer, 'kind'>) => l.kind === 'image' || l.kind === 'film';

/**
 * A Mografy code film packed into the file (`mografy export --format mografy`): the compiled scene with Mografy's
 * runtime (`code`, one ES module), the project files it uses as data URLs, and what the runtime needs to draw it.
 * Film layers point at it. The code only ever runs inside a sandboxed frame (see the workspace's film host).
 */
export interface FilmSource {
  name: string; width: number; height: number; duration: number; fps: number; background: string;
  seed?: number; params?: Record<string, unknown>; colors?: Record<string, string>; aspectRatio?: string;
  fonts?: { family: string; path: string; weight?: number }[];
  beat?: { bpm: number; offset: number; beatsPerBar: number };
  /** The film's own timeline layers, bottom first. */
  layers?: { id: string; name: string; in: number; out: number }[];
  /** A small still of the film, shown until its frames are ready. */
  poster?: string;
  code: string; assets: Record<string, string>;
}
