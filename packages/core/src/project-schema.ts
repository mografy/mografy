// mografy.json: configuration only, never animation.
import { z } from 'zod';
import { renderSettingsSchema } from './export-settings.js';
import { aspectRatioSchema } from './scene-meta.js';
import { localPath, scalar } from './schema-parts.js';

export const audioSchema = z.strictObject({
  path: localPath,
  bpm: z.number().finite().positive().max(1000),
  /** Time in seconds of a beat (the grid origin). May be negative. */
  offset: z.number().finite().default(0),
  beatsPerBar: z.number().int().min(1).max(32).default(4),
  gain: z.number().finite().min(0).max(4).default(1),
});
export const transitionSchema = z.strictObject({
  name: z.string().max(80).optional(),
  start: z.number().finite().nonnegative(),
  end: z.number().finite().nonnegative(),
  step: z.number().finite().positive().default(1 / 30),
}).refine(t => t.end > t.start, 'Transition end must be after start');
export const reviewSchema = z.strictObject({
  times: z.array(z.number().finite().nonnegative()).max(64).default([0]),
  transitions: z.array(transitionSchema).max(32).default([]),
});

const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Colour must be #rrggbb').transform(v => v.toLowerCase());
/** Colour swaps from the colour panel: a colour the scene draws with → the colour to draw instead. */
export const colorSwapsSchema = z.record(hexColor, hexColor);

/**
 * mografy.json: a project's settings plus where its animation lives. A film written as code points `scene` at its
 * scene module (this file then never stores layers or keyframes). A Mografy Motion animation carries its document
 * in `motion` instead: a `.mografy` file is exactly this shape, so it opens as a film as it is.
 */
export const MOTION_SCENE = 'motion.mografy';
const motionDocSchema = z.looseObject({
  /** Version of the Motion document inside (layers, timeline); independent of this file's `version`. */
  v: z.number().int().min(1).optional(),
  width: z.number().finite().min(2).max(7680),
  height: z.number().finite().min(2).max(7680),
  layers: z.array(z.unknown()),
  timeline: z.looseObject({ duration: z.number().finite().positive().max(3600) }),
});
export const sceneProjectSchema = z.strictObject({
  version: z.literal(1),
  name: z.string().min(1),
  /** The scene module; a Motion animation (`motion`) has none and is reported as `motion.mografy`. */
  scene: localPath.regex(/\.[cm]?[jt]s$/, 'Scene entry must be a .ts or .js module').optional(),
  /** A Mografy Motion animation: layers and keyframes drawn by @mografy/motion. */
  motion: motionDocSchema.optional(),
  /** Composition canvas; absent uses the scene module's native dimensions. */
  aspectRatio: aspectRatioSchema.optional(),
  seed: z.number().int().min(0).max(0xffffffff).default(1),
  params: z.record(z.string(), scalar).default({}),
  fonts: z.array(z.strictObject({ family: z.string().min(1), path: localPath, weight: z.number().int().min(1).max(1000).default(400) })).default([]),
  audio: audioSchema.optional(),
  colors: colorSwapsSchema.optional(),
  render: renderSettingsSchema.default(renderSettingsSchema.parse({})),
  review: reviewSchema.default(reviewSchema.parse({})),
  /** Settings of the former Present mode. Kept when an older project has them, never read. */
  slides: z.unknown().optional(),
});
export type SceneProject = Omit<z.infer<typeof sceneProjectSchema>, 'scene'> & { scene: string };
export type SceneProjectInput = z.input<typeof sceneProjectSchema>;
/** A project's animation: a scene module, or a Motion document (whose `scene` reads `motion.mografy`). */
export const isMotionProject = (p: { motion?: unknown }) => p.motion !== undefined;
export const validateSceneProject = (input: unknown): SceneProject => {
  // A project validated before (scene reads `motion.mografy`) validates again unchanged.
  const raw = input as { motion?: unknown; scene?: unknown } | null;
  const p = sceneProjectSchema.parse(raw && typeof raw === 'object' && raw.motion !== undefined && raw.scene === MOTION_SCENE ? { ...raw, scene: undefined } : input);
  if (p.motion && p.scene) throw new Error('mografy.json has both `scene` and `motion`; keep one');
  if (!p.motion && !p.scene) throw new Error('mografy.json needs `scene` (a scene module) or `motion` (a Mografy Motion animation)');
  return { ...p, scene: p.scene ?? MOTION_SCENE };
};
/** The object to write back to mografy.json: a Motion project keeps no `scene`. */
export const manifestOf = (project: SceneProject): Record<string, unknown> => {
  if (!project.motion) return project;
  const { scene: _scene, ...rest } = project;
  return rest;
};
