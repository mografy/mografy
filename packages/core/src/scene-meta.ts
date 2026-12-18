// The scene module contract: meta and parameter definitions.
import { z } from 'zod';
import { color, localPath } from './schema-parts.js';
import { aspectSize } from './aspect.js';
import { CAPTION_POSITIONS, CAPTION_SIZES, CAPTION_TEXT_MAX, TIMELINE_LIMITS, TRACK_KINDS, TRACK_LAYOUTS, isAssetPath, isComponentId, timelineIssues } from './timeline-schema.js';
import type { AudioClip, Caption, CaptionStyle, Part, Segment, Track, VideoClip } from './timeline-schema.js';

/** A shot's part in the story; it sets how fast the shot runs (the Skill's story.md). */
export const SHOT_JOBS = ['hook', 'problem', 'pause', 'reveal', 'demo', 'moment', 'end'] as const;
const shotSchema = z.strictObject({
  /** When the shot ends (the next one starts). */
  end: z.number().finite().positive(),
  /** Its stop frame: a settled moment the review sheet shows. Default: one frame before `end`, or `end` for the last shot. */
  stop: z.number().finite().nonnegative().optional(),
  title: z.string().max(120).optional(),
  /** Seconds of handoff into the next shot, centred on `end`: the hold is over when it begins. */
  handoff: z.number().finite().nonnegative().optional(),
  job: z.enum(SHOT_JOBS).optional(),
  /** Film time at which the last part of the shot has arrived, or its typed line ends: its hold starts here. */
  settle: z.number().finite().nonnegative().optional(),
  /** How many parts (rows, fields, cards) there are to read once settled. */
  items: z.number().int().positive().max(200).optional(),
  /** How this shot becomes the next one, in a word: 'rise', 'lift', 'flood', 'through', 'turn', 'tuck', 'swap', 'cut'. */
  via: z.string().trim().min(1).max(24).optional(),
  /** The size of its smallest line of type (not the interface's), in pixels of the frame. A launch film cannot be exported under the minimum. */
  type: z.number().finite().positive().optional(),
  /** A long take: in a launch film one shot may run up to 7 s, provided its picture keeps moving the whole time. */
  long: z.boolean().optional(),
});
export const shotsSchema = z.array(shotSchema).min(1).max(200).refine(shots => shots.every((shot, i) => i === 0 || shot.end > shots[i - 1]!.end), 'Shot ends must be in increasing time order');
/** The scene's musical grid. Build timing constants from it with tempoGrid() from @mografy/runtime. */
export const tempoSchema = z.strictObject({
  bpm: z.number().finite().positive().max(1000),
  beatsPerBar: z.number().int().min(1).max(32).default(4),
  /** Time in seconds of a beat (the grid origin). */
  offset: z.number().finite().default(0),
});
/** Layer motions; the same list as MOTIONS in @mografy/runtime's timeline (a runtime test keeps them equal). */
export const layerMotionSchema = z.enum(['none', 'fade', 'fade-up', 'pop', 'blur-in', 'wipe']);
const layerId = z.string().regex(/^[\w-]{1,64}$/);
const seconds = z.number().finite().nonnegative().max(3600);
export const layerEditSchema = z.strictObject({
  name: z.string().trim().min(1).max(120).optional(), in: seconds.optional(), out: seconds.optional(),
  enter: layerMotionSchema.optional(), exit: layerMotionSchema.optional(), hidden: z.boolean().optional(), colour: color.optional(), locked: z.boolean().optional(),
});
export type LayerEdit = z.infer<typeof layerEditSchema>;
/**
 * A Mografy Motion animation placed over the film (a .mografy file in the project). The box is in output
 * fractions (0–1 of the frame's width and height); the animation fits inside it. It plays from `start`.
 */
export const clipSchema = z.strictObject({
  id: layerId,
  file: localPath.regex(/\.mografy$/, 'A clip is a .mografy file'),
  start: seconds,
  x: z.number().finite().min(-1).max(2), y: z.number().finite().min(-1).max(2),
  w: z.number().finite().positive().max(3), h: z.number().finite().positive().max(3),
  /** Keep playing it over and over until the film ends (otherwise it plays once and holds nothing). */
  loop: z.boolean().optional(),
  hidden: z.boolean().optional(),
  name: z.string().trim().min(1).max(120).optional(),
});
export type Clip = z.infer<typeof clipSchema>;
/** A segment (分段): an editing group of layers; it never changes a frame. See timeline-schema.ts. */
export const segmentSchema = z.strictObject({
  id: layerId, name: z.string().trim().min(1).max(120), layers: z.array(layerId).max(TIMELINE_LIMITS.segmentLayers), in: seconds, out: seconds, parent: layerId.optional(), fixed: z.boolean().optional(), colour: color.optional(),
}) satisfies z.ZodType<Segment>;
/** A source video placed on the timeline: `from`–`to` of `file` plays from `start`. */
export const videoClipSchema = z.strictObject({
  id: layerId, file: z.string().refine(isAssetPath, 'A video is a file in assets/'), from: seconds, to: seconds, start: seconds,
  volume: z.number().finite().min(0).max(1), track: layerId,
}) satisfies z.ZodType<VideoClip>;
/** A sound file placed on an audio track: `from`–`to` of `file` plays from `start`, mixed with the music. */
export const audioClipSchema = z.strictObject({
  id: layerId, file: z.string().refine(isAssetPath, 'A sound is a file in assets/'), from: seconds, to: seconds, start: seconds,
  volume: z.number().finite().min(0).max(1), track: layerId,
}) satisfies z.ZodType<AudioClip>;
/** A built-in component placed on the film as one layer (see timeline-schema.ts). */
export const partSchema = z.strictObject({
  id: layerId, component: z.string().refine(isComponentId, 'A component id'), name: z.string().trim().min(1).max(120), in: seconds, out: seconds,
}) satisfies z.ZodType<Part>;
/** A subtitle on the editor's subtitle row (see timeline-schema.ts). */
export const captionSchema = z.strictObject({
  id: layerId, text: z.string().trim().min(1).max(CAPTION_TEXT_MAX), in: seconds, out: seconds,
}) satisfies z.ZodType<Caption>;
export const captionStyleSchema = z.strictObject({
  position: z.enum(CAPTION_POSITIONS), size: z.enum(CAPTION_SIZES), background: z.boolean(), lines: z.union([z.literal(1), z.literal(2)]),
}) satisfies z.ZodType<CaptionStyle>;
export const trackSchema = z.strictObject({
  id: layerId, kind: z.enum(TRACK_KINDS), name: z.string().trim().min(1).max(120), order: z.number().finite(),
  hidden: z.boolean().optional(), muted: z.boolean().optional(), locked: z.boolean().optional(), layout: z.enum(TRACK_LAYOUTS).optional(),
  under: z.array(layerId).max(TIMELINE_LIMITS.segmentLayers).optional(),
}) satisfies z.ZodType<Track>;
/** What the timeline editor writes to the scene's timeline file. Animation stays in the scene; this holds only changes. */
export const timelineEditsSchema = z.strictObject({
  layers: z.record(layerId, layerEditSchema).optional(),
  added: z.array(z.strictObject({ id: layerId, base: layerId })).max(200).optional(),
  removed: z.array(layerId).max(400).optional(),
  order: z.array(layerId).max(400).optional(),
  /**
   * New shot ends, one per shot of meta.shots, set by dragging the timeline's shot markers. They move the markers,
   * shot stop frames and review only: no layer moves. Ignored when the count does not match the scene's shots.
   */
  shots: z.array(z.number().finite().positive().max(3600)).min(1).max(200).refine(e => e.every((v, i) => i === 0 || v > e[i - 1]!), 'Shot ends must increase').optional(),
  /** Motion animations placed over the film. */
  clips: z.array(clipSchema).max(32).optional(),
  /** Shy layers, segments and tracks (ids): the editor may hide them from its list; they draw as before. */
  shy: z.array(layerId).max(TIMELINE_LIMITS.shy).optional(),
  /** Editing groups of layers (分段), nested at most three deep. */
  segments: z.array(segmentSchema).max(TIMELINE_LIMITS.segments).optional(),
  /** Source videos placed on the timeline. */
  video: z.array(videoClipSchema).max(TIMELINE_LIMITS.video).optional(),
  /** Sound files on audio tracks, mixed with the music. */
  audio: z.array(audioClipSchema).max(TIMELINE_LIMITS.audio).optional(),
  /** Video, audio and animation tracks: order, visibility, mute, lock, and the second video track's layout. */
  tracks: z.array(trackSchema).max(TIMELINE_LIMITS.tracks).optional(),
  /** Built-in components placed on the film, each drawn as one layer. */
  parts: z.array(partSchema).max(TIMELINE_LIMITS.parts).optional(),
  /** Subtitles on the editor's subtitle row, drawn over the whole film, and their one film-wide style. */
  captions: z.array(captionSchema).max(TIMELINE_LIMITS.captions).optional(),
  captionStyle: captionStyleSchema.optional(),
}).superRefine((edits, ctx) => { for (const message of timelineIssues(edits)) ctx.addIssue({ code: 'custom', message }); });
export type TimelineEdits = z.infer<typeof timelineEditsSchema>;
export const timelineLayerSchema = z.strictObject({
  id: layerId, base: layerId, name: z.string().max(120), in: seconds, out: seconds,
  enter: layerMotionSchema, exit: layerMotionSchema, hidden: z.boolean(), locked: z.boolean(),
  colour: color.optional(), source: z.string().max(200).optional(), subtitles: z.array(z.string()).max(32),
  edited: z.array(layerEditSchema.keyof()),
});
export type TimelineLayer = z.infer<typeof timelineLayerSchema>;
/** `meta.layers`: what `timeline(...).meta` from @mografy/runtime returns. */
export const layersMetaSchema = z.strictObject({
  file: localPath.regex(/\.json$/, 'The timeline file must be a .json file'),
  layers: z.array(timelineLayerSchema).max(400),
  edits: timelineEditsSchema,
  /** The layers are the scene's shots in order (shotSequence): they stay contiguous, and cutting one shortens the film. */
  sequence: z.boolean().optional(),
});
export type LayersMeta = z.infer<typeof layersMetaSchema>;
export const sceneMetaSchema = z.strictObject({
  width: z.number().int().min(2).max(7680),
  height: z.number().int().min(2).max(7680),
  duration: z.number().finite().positive().max(3600),
  /** Preview stepping only. Output frame rate lives in mografy.json render settings. */
  fps: z.number().int().min(1).max(240),
  background: color,
  /** The scene's shots, in order: the timeline marks them and review shows each one's stop frame; video ignores them. */
  shots: shotsSchema.optional(),
  /** The tempo the scene is timed to. `ctx.beat` uses it when the project has no audio; `mografy check` compares it with `audio`. */
  tempo: tempoSchema.optional(),
  /** 'launch': a product launch film. `mografy check` then wants many short shots, varied handoffs and a picture that never stands still (the Skill's launch-film.md). */
  pace: z.enum(['launch']).optional(),
  /** The launch blueprint (or mixed sheet) the film was made from: a label for the choice record and the look-alike warning of `check`. */
  blueprint: z.string().trim().min(1).max(40).optional(),
  /** A film made from a rhythm sheet: for each shot the components its line allowed, the one chosen and why. Every export writes it beside the file. */
  choices: z.array(z.strictObject({ shot: z.string().min(1).max(8), options: z.array(z.string().min(1).max(24)).max(30), chose: z.string().min(1).max(24), why: z.string().max(200).optional(), from: z.string().min(1).max(40).optional() })).max(200).optional(),
  /** Why a launch film is what it is, in the agent's words: the blueprints studied, what is sold to whom, the moment, which section came from where. Written into the choice record beside every export. */
  reasoning: z.strictObject({ studied: z.array(z.string().min(1).max(40)).min(1).max(12), sold: z.string().min(1).max(240), to: z.string().min(1).max(240), moment: z.string().min(1).max(240), sections: z.array(z.strictObject({ section: z.string().min(1).max(16), from: z.string().min(1).max(40), why: z.string().min(1).max(240) })).max(30).optional() }).optional(),
  /** The film is a loop: its last frame equals its first. `mografy check --motion` then also checks the seam. */
  loop: z.boolean().optional(),
  /** Editable layers from `timeline(...)` in @mografy/runtime; the editor's timeline shows and edits them. */
  layers: layersMetaSchema.optional(),
});
export type SceneMeta = z.infer<typeof sceneMetaSchema>;
export const aspectRatioSchema = z.enum(['16:9', '9:16']);
export type AspectRatio = z.infer<typeof aspectRatioSchema>;
/** Keep short-edge detail near the native size, with an exact ratio and valid bounds. */
export function sceneMetaForAspect(meta: SceneMeta, aspectRatio?: AspectRatio): SceneMeta {
  return aspectRatio ? sceneMetaSchema.parse(aspectSize(meta, aspectRatio)) : meta;
}

const base = { name: z.string().min(1) };
export const parameterSchema = z.discriminatedUnion('type', [
  z.strictObject({ ...base, type: z.literal('number'), default: z.number().finite(), min: z.number().finite(), max: z.number().finite(), step: z.number().finite().positive().optional() }),
  z.strictObject({ ...base, type: z.literal('color'), default: color }),
  z.strictObject({ ...base, type: z.literal('boolean'), default: z.boolean() }),
  z.strictObject({ ...base, type: z.literal('string'), default: z.string().max(4096), role: z.literal('subtitle').optional() }),
  z.strictObject({ ...base, type: z.literal('enum'), default: z.string(), options: z.array(z.string()).min(1) }),
]);
export type ParameterDefinition = z.infer<typeof parameterSchema>;
export const parameterDefinitionsSchema = z.record(z.string().regex(/^[a-zA-Z]\w*$/), parameterSchema).superRefine((defs, ctx) => {
  for (const [id, d] of Object.entries(defs)) {
    if (d.type === 'number' && (d.min > d.max || d.default < d.min || d.default > d.max)) ctx.addIssue({ code: 'custom', path: [id], message: 'Invalid range or default' });
    if (d.type === 'enum' && !d.options.includes(d.default)) ctx.addIssue({ code: 'custom', path: [id], message: 'Default must be an option' });
  }
});
export type ParameterDefinitions = z.infer<typeof parameterDefinitionsSchema>;
export type ParameterValue = number | string | boolean;
export type ParameterValues = Record<string, ParameterValue>;
