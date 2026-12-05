// Segment, video-clip, audio-clip and track edits as pure functions over the timeline file (scenes/timeline.json). The MCP's
// timeline_edit and the editor share them: a list of ops is checked and applied in order, and either every op applies
// or none does. Zod-free, like timeline-schema.ts, so the player can import it from @mografy/core/browser.
import type { TimelineEdits } from './scene-meta.js';
import {
  CAPTION_POSITIONS, CAPTION_SIZES, CAPTION_TEXT_MAX, captionStyleOf, DEFAULT_AUDIO_TRACK, DEFAULT_VIDEO_TRACK, SEGMENT_MAX_DEPTH, TIMELINE_LIMITS, TRACK_KINDS, canHaveLayout, isHexColour, TRACK_LAYOUTS, layersByShot, normalizeTimeline, segmentDepths, sortTracks, timelineIssues,
  type AudioClip, type Caption, type CaptionStyle, type Part, type Segment, type Track, type TrackKind, type TrackLayout, type VideoClip,
} from './timeline-schema.js';

type ClipKind = 'video' | 'audio';
const DEFAULT_TRACK: Record<ClipKind, string> = { video: DEFAULT_VIDEO_TRACK, audio: DEFAULT_AUDIO_TRACK };
const trackOf = (clip: Pick<VideoClip, 'track'>, kind: ClipKind = 'video') => clip.track || DEFAULT_TRACK[kind];
/** When a clip ends on the film's timeline. */
export const clipEnd = (clip: Pick<VideoClip, 'start' | 'from' | 'to'>) => clip.start + clip.to - clip.from;

/** What the ops need to know besides the file: the scene's layers as they play now, the media in assets/, the shots. */
export interface TimelineContext {
  /** Every layer with its current times (meta.layers.layers: declarations with the edits applied). */
  layers: readonly { id: string; name?: string; in: number; out: number; locked?: boolean }[];
  /** Files in assets/ (`assets/<name>`), with their length in seconds when it is known. */
  media: readonly { file: string; kind: MediaKind; duration?: number | undefined }[];
  /** The scene's shots (meta.shots), for segment_create by_shots. */
  shots?: readonly { end: number; title?: string | undefined }[] | undefined;
  /**
   * The layers are the scene's shots in order (meta.layers.sequence: a film without its own layers). shot_set then
   * moves the boundary between the two shot layers, as the editor does, instead of writing `shots`.
   */
  sequence?: boolean | undefined;
}
export type MediaKind = 'video' | 'audio' | 'image' | 'other';

/** One edit; `op` names it. */
export type TimelineOp =
  | { op: 'segment_create'; name?: string; layers?: string[]; by_shots?: true; fill?: true; in?: number; out?: number; fixed?: true }
  | { op: 'segment_rename'; id: string; name: string }
  | { op: 'segment_colour'; id: string; colour: string }
  | { op: 'shy_set'; ids: string[]; shy: boolean }
  | { op: 'shot_set'; index: number; end: number }
  | { op: 'segment_dissolve'; id: string }
  | { op: 'segment_delete'; id: string; confirm?: boolean }
  | { op: 'part_delete'; id: string; confirm?: boolean }
  | { op: 'video_add'; file: string; start: number; from?: number; to?: number; volume?: number; track?: string }
  | { op: 'video_split'; id: string; at: number }
  | { op: 'video_move'; id: string; start: number }
  | { op: 'video_trim'; id: string; edge: 'in' | 'out'; to: number }
  | { op: 'video_delete'; id: string; ripple?: boolean }
  | { op: 'video_volume'; id: string; volume: number }
  | { op: 'audio_add'; file: string; start: number; from?: number; to?: number; volume?: number; track?: string }
  | { op: 'audio_split'; id: string; at: number }
  | { op: 'audio_move'; id: string; start: number; track?: string }
  | { op: 'audio_trim'; id: string; edge: 'in' | 'out'; to: number }
  | { op: 'audio_delete'; id: string; ripple?: boolean }
  | { op: 'audio_volume'; id: string; volume: number }
  | { op: 'track_add'; kind: TrackKind; name?: string }
  | { op: 'track_delete'; id: string; confirm?: boolean }
  | { op: 'track_reorder'; id: string; index: number }
  | { op: 'caption_add'; text: string; in: number; out: number }
  | { op: 'caption_set'; id: string; text?: string; in?: number; out?: number }
  | { op: 'caption_split'; id: string; at: number; text?: string }
  | { op: 'caption_delete'; id: string }
  | { op: 'caption_style'; position?: CaptionStyle['position']; size?: CaptionStyle['size']; background?: boolean; lines?: 1 | 2 }
  | { op: 'track_set'; id: string; hidden?: boolean; muted?: boolean; locked?: boolean; layout?: TrackLayout; under?: string[] };
export type TimelineOpName = TimelineOp['op'];

type Field = 'id' | 'ids' | 'idList' | 'name' | 'text' | 'position' | 'size' | 'lines' | 'time' | 'volume' | 'index' | 'shot' | 'bool' | 'true' | 'file' | 'edge' | 'kind' | 'layout' | 'colour';
/** Each op's fields: type, and whether it is required. */
const OPS: Record<TimelineOpName, Record<string, [Field, boolean]>> = {
  segment_create: { name: ['name', false], layers: ['ids', false], by_shots: ['true', false], fill: ['true', false], in: ['time', false], out: ['time', false], fixed: ['true', false] },
  segment_rename: { id: ['id', true], name: ['name', true] },
  segment_colour: { id: ['id', true], colour: ['colour', true] },
  shy_set: { ids: ['ids', true], shy: ['bool', true] },
  shot_set: { index: ['shot', true], end: ['time', true] },
  segment_dissolve: { id: ['id', true] },
  segment_delete: { id: ['id', true], confirm: ['bool', false] },
  part_delete: { id: ['id', true], confirm: ['bool', false] },
  video_add: { file: ['file', true], start: ['time', true], from: ['time', false], to: ['time', false], volume: ['volume', false], track: ['id', false] },
  video_split: { id: ['id', true], at: ['time', true] },
  video_move: { id: ['id', true], start: ['time', true] },
  video_trim: { id: ['id', true], edge: ['edge', true], to: ['time', true] },
  video_delete: { id: ['id', true], ripple: ['bool', false] },
  video_volume: { id: ['id', true], volume: ['volume', true] },
  audio_add: { file: ['file', true], start: ['time', true], from: ['time', false], to: ['time', false], volume: ['volume', false], track: ['id', false] },
  audio_split: { id: ['id', true], at: ['time', true] },
  audio_move: { id: ['id', true], start: ['time', true], track: ['id', false] },
  audio_trim: { id: ['id', true], edge: ['edge', true], to: ['time', true] },
  audio_delete: { id: ['id', true], ripple: ['bool', false] },
  audio_volume: { id: ['id', true], volume: ['volume', true] },
  track_add: { kind: ['kind', true], name: ['name', false] },
  track_delete: { id: ['id', true], confirm: ['bool', false] },
  track_reorder: { id: ['id', true], index: ['index', true] },
  caption_add: { text: ['text', true], in: ['time', true], out: ['time', true] },
  caption_set: { id: ['id', true], text: ['text', false], in: ['time', false], out: ['time', false] },
  caption_split: { id: ['id', true], at: ['time', true], text: ['text', false] },
  caption_delete: { id: ['id', true] },
  caption_style: { position: ['position', false], size: ['size', false], background: ['bool', false], lines: ['lines', false] },
  track_set: { id: ['id', true], hidden: ['bool', false], muted: ['bool', false], locked: ['bool', false], layout: ['layout', false], under: ['idList', false] },
};
export const TIMELINE_OPS = Object.keys(OPS) as TimelineOpName[];
const ID = /^[\w-]{1,64}$/;
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const FIELD_CHECKS: Record<Field, [(v: unknown) => boolean, string]> = {
  id: [v => typeof v === 'string' && ID.test(v), 'an id (letters, digits, - and _)'],
  idList: [v => Array.isArray(v) && v.length <= 400 && v.every(x => typeof x === 'string' && ID.test(x)), 'a list of ids (may be empty)'],
  ids: [v => Array.isArray(v) && v.length > 0 && v.length <= 400 && v.every(x => typeof x === 'string' && ID.test(x)), 'a non-empty list of ids'],
  name: [v => typeof v === 'string' && v.trim().length > 0 && v.trim().length <= 120, 'a name of 1–120 characters'],
  text: [v => typeof v === 'string' && v.trim().length > 0 && v.trim().length <= CAPTION_TEXT_MAX, `text of 1–${CAPTION_TEXT_MAX} characters`],
  position: [v => (CAPTION_POSITIONS as readonly unknown[]).includes(v), CAPTION_POSITIONS.map(k => `"${k}"`).join(', ')],
  size: [v => (CAPTION_SIZES as readonly unknown[]).includes(v), CAPTION_SIZES.map(k => `"${k}"`).join(', ')],
  lines: [v => v === 1 || v === 2, '1 or 2'],
  time: [v => finite(v) && v >= 0 && v <= 3600, 'seconds from 0 to 3600'],
  volume: [v => finite(v) && v >= 0 && v <= 1, 'a number from 0 to 1'],
  index: [v => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 100, 'a whole number from 0'],
  shot: [v => Number.isInteger(v) && (v as number) >= 0 && (v as number) < 200, 'a shot index from 0 (S01 is 0)'],
  colour: [isHexColour, 'a colour like #5b9bd5'],
  bool: [v => typeof v === 'boolean', 'true or false'],
  true: [v => v === true, 'true'],
  file: [v => typeof v === 'string' && v.length > 0 && v.length <= 260, 'a file name in assets/'],
  edge: [v => v === 'in' || v === 'out', '"in" or "out"'],
  kind: [v => (TRACK_KINDS as readonly unknown[]).includes(v), TRACK_KINDS.map(k => `"${k}"`).join(', ')],
  layout: [v => (TRACK_LAYOUTS as readonly unknown[]).includes(v), TRACK_LAYOUTS.map(k => `"${k}"`).join(', ')],
};

/** Check one op's shape; returns it typed, or a message naming what is wrong. */
export function parseTimelineOp(raw: unknown): TimelineOp | string {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return 'an op is an object with an "op" field';
  const value = raw as Record<string, unknown>;
  const spec = typeof value.op === 'string' ? OPS[value.op as TimelineOpName] : undefined;
  if (!spec || !Object.hasOwn(OPS, value.op as string)) return `op must be one of ${TIMELINE_OPS.join(', ')}`;
  for (const key of Object.keys(value)) if (key !== 'op' && !spec[key]) return `${value.op} has no field ${key}; its fields: ${Object.keys(spec).join(', ')}`;
  for (const [key, [field, required]] of Object.entries(spec)) {
    if (value[key] === undefined) { if (required) return `${value.op} needs ${key}`; continue; }
    const [check, expected] = FIELD_CHECKS[field];
    if (!check(value[key])) return `${value.op}.${key} must be ${expected}`;
  }
  const op = { ...value } as Record<string, unknown>;
  if (typeof op.name === 'string') op.name = op.name.trim();
  if (typeof op.text === 'string') op.text = op.text.trim();
  return op as TimelineOp;
}

export class TimelineOpError extends Error {
  /** `index` is the op that failed (0-based), or -1 when the combined result is invalid. */
  constructor(readonly index: number, message: string) { super(index < 0 ? message : `Op ${index + 1}: ${message}`); }
}

/** Shortest clip, in seconds (one frame at 30 fps). */
export const MIN_CLIP = 1 / 30;
const EPS = 1e-6;
const r4 = (v: number) => Math.round(v * 1e4) / 1e4;
const fmt = (v: number) => `${r4(v)}s`;

interface Draft {
  segments: Segment[]; video: VideoClip[]; audio: AudioClip[]; tracks: Track[];
  /** Scene layers taken out (`removed`), editor copies (`added`), and every layer deleted by these ops. */
  removed: string[]; added: NonNullable<TimelineEdits['added']>; deleted: Set<string>;
  /** Layer ids of parts (built-in components the editor placed), and the parts themselves: only part_delete changes them. */
  parts: Set<string>; partList: Part[];
  layers: NonNullable<TimelineEdits['layers']>; order: string[] | undefined;
  shy: string[]; shots: number[] | undefined;
  captions: Caption[]; captionStyle: CaptionStyle | undefined }

/**
 * Apply `ops` in order to a timeline file's contents (its parsed JSON; segments, video and tracks are read with
 * normalizeTimeline, so an older file works). Throws TimelineOpError naming the op when any op is invalid; nothing
 * changes then. The result passes timelineIssues; the server's zod schema checks it again when it is written.
 * Returns the new contents and one line per change.
 */
export function applyTimelineOps(file: unknown, ops: readonly unknown[], context: TimelineContext): { edits: TimelineEdits; changes: string[] } {
  const edits = (file && typeof file === 'object' && !Array.isArray(file) ? structuredClone(file) : {}) as TimelineEdits;
  const media = normalizeTimeline(edits);
  const draft: Draft = {
    segments: media.segments ?? [], video: media.video ?? [], audio: media.audio ?? [], tracks: media.tracks ?? [],
    removed: [...edits.removed ?? []], added: structuredClone(edits.added ?? []), deleted: new Set(), parts: new Set((media.parts ?? []).map(p => p.id)), partList: [...media.parts ?? []], layers: structuredClone(edits.layers ?? {}), order: edits.order ? [...edits.order] : undefined,
    shy: [...media.shy ?? []], shots: Array.isArray(edits.shots) ? [...edits.shots] : undefined,
    captions: media.captions ?? [], captionStyle: media.captionStyle,
  };
  const changes: string[] = [];
  ops.forEach((raw, index) => {
    const fail = (message: string): never => { throw new TimelineOpError(index, message); };
    const op = parseTimelineOp(raw);
    if (typeof op === 'string') fail(op);
    changes.push(...applyOne(draft, op as TimelineOp, context, fail));
  });
  normalizeSegments(draft, context);
  const out: TimelineEdits = { ...edits };
  const set = <K extends 'segments' | 'video' | 'audio' | 'tracks' | 'removed' | 'order' | 'added'>(key: K, value: TimelineEdits[K] & unknown[] | undefined) => {
    if (value && value.length) out[key] = value; else delete out[key];
  };
  set('segments', draft.segments); set('video', draft.video); set('audio', draft.audio); set('tracks', draft.tracks); set('removed', draft.removed); set('order', draft.order); set('added', draft.added);
  if (Object.keys(draft.layers).length) out.layers = draft.layers; else delete out.layers;
  if (draft.partList.length) out.parts = draft.partList; else delete out.parts;
  // Shy ids of layers deleted and segments gone with these ops leave the list.
  const segmentIds = new Set(draft.segments.map(x => x.id));
  draft.shy = draft.shy.filter(id => !draft.deleted.has(id) && !(media.segments ?? []).some(x => x.id === id && !segmentIds.has(id)));
  if (draft.shy.length) out.shy = draft.shy; else delete out.shy;
  if (draft.shots?.length) out.shots = draft.shots; else delete out.shots;
  draft.captions.sort((a, b) => a.in - b.in);
  if (draft.captions.length) out.captions = draft.captions; else delete out.captions;
  if (draft.captionStyle) out.captionStyle = draft.captionStyle; else delete out.captionStyle;
  const issues = timelineIssues(out);
  if (issues.length) throw new TimelineOpError(-1, `the result would be invalid: ${issues.join('; ')}`);
  return { edits: out, changes };
}

// ---- Segments ----

const depthOf = (segments: readonly Segment[], s: Segment): number => segmentDepths(segments).get(s.id) ?? 1;
/** How many levels a segment and the segments inside it take (1 for one without children). */
const heightOf = (segments: readonly Segment[], s: Segment): number =>
  1 + Math.max(0, ...segments.filter(x => x.parent === s.id).map(x => heightOf(segments, x)));
/** The innermost segment holding a layer. */
const containerOfLayer = (segments: readonly Segment[], layer: string) =>
  segments.filter(s => s.layers.includes(layer)).sort((a, b) => depthOf(segments, b) - depthOf(segments, a))[0];
const descendants = (segments: readonly Segment[], s: Segment): Segment[] =>
  segments.filter(x => x.parent === s.id).flatMap(x => [x, ...descendants(segments, x)]);
const nextId = (prefix: string, used: Iterable<string>) => {
  const taken = new Set(used);
  let n = 1;
  while (taken.has(`${prefix}${n}`)) n++;
  return `${prefix}${n}`;
};
const span = (context: TimelineContext, layers: readonly string[]) => {
  const found = context.layers.filter(l => layers.includes(l.id));
  return { in: r4(Math.min(...found.map(l => l.in))), out: r4(Math.max(...found.map(l => l.out))) };
};

function createSegment(draft: Draft, context: TimelineContext, items: readonly string[], label: string | undefined, fail: (m: string) => never): Segment {
  const { segments } = draft;
  const layerIds = new Set(context.layers.map(l => l.id));
  if (new Set(items).size !== items.length) fail('a layer is listed twice');
  let container: string | undefined | null = null;
  const members: string[] = [], children: Segment[] = [];
  for (const item of items) {
    const segment = segments.find(s => s.id === item);
    let parent: string | undefined;
    // A segment holds layers only: it is not merged into another segment, and a layer in one is not grouped again.
    if (segment) fail(`${item} is a segment: a segment cannot be merged into another segment (dissolve it first)`);
    if (layerIds.has(item)) { members.push(item); parent = containerOfLayer(segments, item)?.id; }
    else fail(`no layer or segment ${item}`);
    if (parent) fail(`${item} is already in segment ${parent}: a segment cannot be merged again (dissolve it first)`);
    if (container === null) container = parent;
    else if (container !== parent) fail(`${item} is in ${parent ? `segment ${parent}` : 'no segment'} but the others are in ${container ? `segment ${container}` : 'no segment'}: a segment takes layers from one level`);
  }
  const parent = container ?? undefined;
  const parentSegment = parent ? segments.find(s => s.id === parent) : undefined;
  const depth = (parentSegment ? depthOf(segments, parentSegment) : 0) + 1;
  const height = Math.max(1, ...children.map(c => 1 + heightOf(segments, c)));
  if (depth - 1 + height > SEGMENT_MAX_DEPTH) fail(`segments nest at most ${SEGMENT_MAX_DEPTH} deep`);
  if (parentSegment && parentSegment.layers.every(l => members.includes(l)) && !children.length && members.length === parentSegment.layers.length)
    fail(`${parentSegment.id} already holds exactly these layers`);
  const segment: Segment = { id: nextId('seg', segments.map(s => s.id)), name: label ?? `Segment ${segments.length + 1}`, layers: [...new Set(members)], ...span(context, members), ...(parent ? { parent } : {}) };
  for (const child of children) child.parent = segment.id;
  segments.push(segment);
  return segment;
}

/** Segments grow to cover their layers; layers that no longer exist leave, and a segment left empty goes. */
function normalizeSegments(draft: Draft, context: TimelineContext) {
  if (!context.layers.length) return;
  const known = new Set(context.layers.map(l => l.id).filter(l => !draft.removed.includes(l) && !draft.deleted.has(l)));
  for (const s of draft.segments) {
    s.layers = s.layers.filter(l => known.has(l));
    // A segment covers its layers; a wider span it was given (a shot, a trim past its layers) stays. A fixed one (a
    // shot) keeps its own span, even where its layers reach past it.
    if (s.layers.length && !s.fixed) { const sp = span(context, s.layers); s.in = Math.min(s.in, sp.in); s.out = Math.max(s.out, sp.out); }
  }
  for (const s of draft.segments.filter(x => !x.layers.length)) dropSegment(draft, s);
}
/** The first part layer a segment holds, if any. */
const partHeld = (draft: Draft, s: Segment) => s.layers.find(l => draft.parts.has(l));
function dropSegment(draft: Draft, s: Segment) {
  for (const child of draft.segments.filter(x => x.parent === s.id)) { if (s.parent) child.parent = s.parent; else delete child.parent; }
  draft.segments = draft.segments.filter(x => x !== s);
}

// ---- Tracks ----

const KIND_PREFIX: Record<TrackKind, string> = { video: 'v', audio: 'a', anim: 'm' };
const KIND_NAME: Record<TrackKind, string> = { video: 'Video', audio: 'Audio', anim: 'Animation' };
/**
 * Renumber tracks 0… in this order, with audio tracks moved to the bottom and v1 (the base video) moved below every
 * other video track, since those are overlays drawn above it.
 */
function renumber(tracks: Track[], sorted = sortTracks(tracks)) {
  const list = sorted.filter(t => t.kind !== 'audio');
  const base = list.findIndex(t => t.id === DEFAULT_VIDEO_TRACK && t.kind === 'video');
  const lastOverlay = list.reduce((last, t, i) => t.kind === 'video' && t.id !== DEFAULT_VIDEO_TRACK ? i : last, -1);
  if (base >= 0 && lastOverlay > base) list.splice(lastOverlay, 0, ...list.splice(base, 1));
  const all = [...list, ...sorted.filter(t => t.kind === 'audio')];
  all.forEach((t, i) => { t.order = i; });
  tracks.splice(0, tracks.length, ...all);
}
/**
 * Add a track: an overlay video track goes directly above v1, an audio track directly above the bottom audio track
 * (which keeps the music), anything else below the other tracks of its group.
 */
function insertTrack(draft: Draft, track: Track) {
  const sorted = sortTracks(draft.tracks);
  const base = sorted.findIndex(t => t.id === DEFAULT_VIDEO_TRACK && t.kind === 'video');
  const audio = sorted.filter(t => t.kind === 'audio').length;
  const at = track.kind === 'video' && track.id !== DEFAULT_VIDEO_TRACK && base >= 0 ? base
    : track.kind === 'audio' ? sorted.length - (audio ? 1 : 0) : sorted.filter(t => t.kind !== 'audio').length;
  sorted.splice(at, 0, track);
  draft.tracks.push(track);
  renumber(draft.tracks, sorted);
}
function ensureTrack(draft: Draft, trackId: string, kind: TrackKind, changes: string[]): Track {
  let track = draft.tracks.find(t => t.id === trackId);
  if (!track) {
    const n = Number(trackId.slice(KIND_PREFIX[kind].length)) || draft.tracks.filter(t => t.kind === kind).length + 1;
    track = { id: trackId, kind, name: `${KIND_NAME[kind]} ${n}`, order: 0 };
    insertTrack(draft, track);
    changes.push(`+ track ${trackId} (${kind})`);
  }
  return track;
}

// ---- Video clips ----

const clipLabel = (c: VideoClip | AudioClip) => `${c.id} ${c.file.slice('assets/'.length)} @${fmt(c.start)}–${fmt(clipEnd(c))}`;
function checkPlacement(draft: Draft, clip: VideoClip | AudioClip, context: TimelineContext, fail: (m: string) => never, kind: ClipKind = 'video') {
  if (clip.to - clip.from < MIN_CLIP - EPS) fail(`${clip.id} would be shorter than one frame (from ${fmt(clip.from)} to ${fmt(clip.to)})`);
  if (clip.from < -EPS || clip.start < -EPS) fail(`${clip.id}: times cannot be negative`);
  const duration = context.media.find(m => m.file === clip.file)?.duration;
  if (duration !== undefined && clip.to > duration + EPS) fail(`${clip.id}: ${clip.file} is ${fmt(duration)} long; to ${fmt(clip.to)} is past its end`);
  const track = trackOf(clip, kind);
  const other = draft[kind].find(c => c !== clip && c.id !== clip.id && trackOf(c, kind) === track && c.start < clipEnd(clip) - EPS && clip.start < clipEnd(c) - EPS);
  if (other) fail(`${clip.id} would overlap ${clipLabel(other)} on track ${track}`);
}
function unlocked(draft: Draft, trackId: string, fail: (m: string) => never) {
  if (draft.tracks.find(t => t.id === trackId)?.locked) fail(`track ${trackId} is locked; unlock it first (track_set locked: false) if the person agrees`);
}
const mediaFile = (file: string) => file.replaceAll('\\', '/').replace(/^\.\//, '').replace(/^(assets\/)?/, 'assets/');

function applyOne(draft: Draft, op: TimelineOp, context: TimelineContext, fail: (m: string) => never): string[] {
  const clip = (clipId: string) => draft.video.find(c => c.id === clipId) ?? fail(`no video clip ${clipId}`);
  const sound = (clipId: string) => draft.audio.find(c => c.id === clipId) ?? fail(`no audio clip ${clipId}`);
  const segment = (segmentId: string) => draft.segments.find(s => s.id === segmentId) ?? fail(`no segment ${segmentId}`);
  const track = (trackId: string) => draft.tracks.find(t => t.id === trackId) ?? fail(`no track ${trackId}`);
  switch (op.op) {
    case 'segment_create': {
      if (op.by_shots) {
        if (op.layers) fail('give layers or by_shots, not both');
        const shots = context.shots ?? fail('the scene has no shots (meta.shots)');
        const made: string[] = [];
        const free = context.layers.filter(l => !draft.removed.includes(l.id) && !draft.deleted.has(l.id) && !containerOfLayer(draft.segments, l.id));
        const under = draft.tracks.find(t => t.id === DEFAULT_VIDEO_TRACK)?.under ?? [];
        const byShot = layersByShot(free, shots, under);
        shots.forEach((shot, i) => {
          if (!byShot[i]!.length) return;
          const s = createSegment(draft, context, byShot[i]!, shot.title?.trim() || `S${String(i + 1).padStart(2, '0')}`, fail);
          // One segment after another: each spans exactly its shot, however far its layers reach (fill is the default).
          s.in = i ? shots[i - 1]!.end : 0; s.out = shot.end; s.fixed = true;
          made.push(`+ segment ${s.id} "${s.name}" (${s.layers.length} layers, ${fmt(s.in)}–${fmt(s.out)})`);
        });
        if (!made.length) fail('every layer is already in a segment');
        return made;
      }
      if (!op.layers) fail('give layers (layer or segment ids) or by_shots: true');
      if (op.fill) fail('fill goes with by_shots; give in and out for a span of your own');
      if (op.fixed && (op.in === undefined || op.out === undefined || !(op.out > op.in))) fail('fixed needs in and out, with out after in');
      const s = createSegment(draft, context, op.layers!, op.name, fail);
      if (op.fixed) { s.in = r4(op.in!); s.out = r4(op.out!); s.fixed = true; }
      else {
        // in and out widen the segment past its layers (never narrow it).
        if (op.in !== undefined) s.in = r4(Math.min(s.in, op.in));
        if (op.out !== undefined) s.out = r4(Math.max(s.out, op.out));
      }
      return [`+ segment ${s.id} "${s.name}" (${s.layers.length} layers, ${fmt(s.in)}–${fmt(s.out)}${s.parent ? `, inside ${s.parent}` : ''})`];
    }
    case 'segment_rename': {
      const s = segment(op.id), before = s.name;
      s.name = op.name;
      return [`~ segment ${s.id} "${before}" → "${s.name}"`];
    }
    case 'segment_colour': {
      const s = segment(op.id);
      s.colour = op.colour.toLowerCase();
      return [`~ segment ${s.id} "${s.name}" label colour ${s.colour}`];
    }
    case 'shy_set': {
      const known = new Set([...context.layers.map(l => l.id), ...draft.segments.map(x => x.id), ...draft.tracks.map(t => t.id), ...draft.partList.map(p => p.id)]);
      const missing = op.ids.filter(id => context.layers.length && !known.has(id));
      if (missing.length) fail(`no layer, segment or track ${missing.join(', ')}`);
      const set = new Set(draft.shy);
      for (const id of op.ids) { if (op.shy) set.add(id); else set.delete(id); }
      if (set.size > TIMELINE_LIMITS.shy) fail(`at most ${TIMELINE_LIMITS.shy} shy ids`);
      draft.shy = [...set];
      return [`~ ${op.ids.join(', ')} ${op.shy ? 'shy (the editor can hide them from its list; they still draw)' : 'not shy'}`];
    }
    case 'shot_set': {
      const shots = context.shots ?? fail('the scene has no shots (meta.shots)');
      const ends = draft.shots && draft.shots.length === shots.length ? draft.shots : shots.map(x => x.end);
      if (op.index >= ends.length) fail(`the scene has ${ends.length} shots (index 0–${ends.length - 1})`);
      if (op.index === ends.length - 1) fail('the last shot ends with the film; change the film\'s length in the scene instead');
      const lo = op.index ? ends[op.index - 1]! : 0, hi = ends[op.index + 1]!;
      if (!(op.end > lo + MIN_CLIP - EPS && op.end < hi - MIN_CLIP + EPS)) fail(`shot ${op.index + 1} must end between ${fmt(lo)} and ${fmt(hi)} (after the shot before it, before the next shot ends)`);
      const before = ends[op.index]!;
      if (context.sequence) {
        // A film without its own layers: its shots are the shot layers, so the boundary between two of them moves.
        const near = (a: number, b: number) => Math.abs(a - b) < 1e-3;
        const a = context.layers.find(l => near(l.out, before)), b = context.layers.find(l => l !== a && near(l.in, before));
        if (!a || !b) fail(`no two shot layers meet at ${fmt(before)}`);
        draft.layers[a!.id] = { ...draft.layers[a!.id], out: r4(op.end) };
        draft.layers[b!.id] = { ...draft.layers[b!.id], in: r4(op.end) };
        const title = shots[op.index]!.title ?? `S${String(op.index + 1).padStart(2, '0')}`;
        return [`~ shot ${title}: ends ${fmt(before)} → ${fmt(op.end)} (${a!.id} and ${b!.id} meet there; the film keeps its length)`];
      }
      draft.shots = ends.map((e, i) => i === op.index ? r4(op.end) : e);
      const title = shots[op.index]!.title ?? `S${String(op.index + 1).padStart(2, '0')}`;
      return [`~ shot ${title}: ends ${fmt(before)} → ${fmt(op.end)} (the next shot starts there; no layer moves)`];
    }
    case 'segment_dissolve': {
      const s = segment(op.id);
      const part = partHeld(draft, s);
      if (part && containerOfLayer(draft.segments, part) === s) fail(`segment ${s.id} is the component part ${part}'s own segment and cannot be dissolved; delete the part with part_delete (ask first), or leave it`);
      dropSegment(draft, s);
      return [`- segment ${s.id} "${s.name}" dissolved; its ${s.layers.length} layers stay`];
    }
    case 'segment_delete': {
      const s = segment(op.id);
      const part = partHeld(draft, s);
      if (part) fail(`segment ${s.id} holds the component part ${part}; delete the part with part_delete (ask first), or delete a segment without it`);
      if (op.confirm !== true) fail(`segment_delete removes segment ${s.id} and its ${s.layers.length} layers (${s.layers.join(', ')}); ask the person, then send confirm: true`);
      const locked = s.layers.filter(l => draft.layers[l]?.locked ?? context.layers.find(x => x.id === l)?.locked);
      if (locked.length) fail(`layers ${locked.join(', ')} are locked`);
      if (draft.tracks.some(t => t.kind === 'anim' && t.locked)) fail('the animation track is locked');
      for (const gone of [s, ...descendants(draft.segments, s)]) draft.segments = draft.segments.filter(x => x !== gone);
      for (const l of s.layers) {
        delete draft.layers[l];
        // An editor copy only leaves `added`; a layer the scene declares is listed in `removed`.
        if (draft.added.some(a => a.id === l)) draft.added = draft.added.filter(a => a.id !== l);
        else if (!draft.removed.includes(l)) draft.removed.push(l);
        draft.deleted.add(l);
        draft.order = draft.order?.filter(x => x !== l);
      }
      return [`- segment ${s.id} "${s.name}" and its layers ${s.layers.join(', ')}`];
    }
    case 'part_delete': {
      const p = draft.partList.find(x => x.id === op.id) ?? fail(`no part ${op.id}; timeline_read lists the parts`);
      if (op.confirm !== true) fail(`part_delete removes the component ${p.id} ("${p.name}") and its own segment; ask the person, then send confirm: true`);
      if (draft.layers[p.id]?.locked ?? context.layers.find(l => l.id === p.id)?.locked) fail(`the part ${p.id} is locked`);
      if (draft.tracks.some(t => t.kind === 'anim' && t.locked)) fail('the animation track is locked');
      // The part's own segment is left empty and goes in normalizeSegments; segments around it keep their other layers.
      draft.partList = draft.partList.filter(x => x !== p); draft.parts.delete(p.id);
      draft.segments = draft.segments.map(x => x.layers.includes(p.id) ? { ...x, layers: x.layers.filter(l => l !== p.id) } : x);
      delete draft.layers[p.id];
      draft.order = draft.order?.filter(x => x !== p.id);
      draft.deleted.add(p.id);
      return [`- part ${p.id} "${p.name}" (${p.component}) and its segment`];
    }
    case 'video_add': {
      const file = mediaFile(op.file);
      const media = context.media.find(m => m.file === file) ?? fail(`${file} is not in assets/; copy the file there first (timeline_read lists the media)`);
      if (media.kind !== 'video') fail(`${file} is not a video file${media.kind === 'audio' ? '; music goes in mografy.json audio' : ''}`);
      const trackId = op.track ?? DEFAULT_VIDEO_TRACK;
      const existing = draft.tracks.find(t => t.id === trackId);
      if (existing && existing.kind !== 'video') fail(`track ${trackId} is an ${existing.kind} track; video clips go on video tracks`);
      const changes: string[] = [];
      if (draft.tracks.length || op.track) ensureTrack(draft, trackId, 'video', changes);
      unlocked(draft, trackId, fail);
      const from = op.from ?? 0;
      const to = op.to ?? media.duration ?? fail(`the length of ${file} is unknown; give to (seconds into the file)`);
      if (to <= from) fail(`to (${fmt(to)}) must be after from (${fmt(from)})`);
      const c: VideoClip = { id: nextId('c', draft.video.map(x => x.id)), file, from: r4(from), to: r4(to), start: r4(op.start), volume: op.volume ?? 1, track: trackId };
      checkPlacement(draft, c, context, fail);
      draft.video.push(c);
      return [...changes, `+ clip ${clipLabel(c)} (file ${fmt(c.from)}–${fmt(c.to)}, track ${trackId})`];
    }
    case 'video_split': {
      const c = clip(op.id);
      unlocked(draft, trackOf(c), fail);
      if (op.at <= c.start + MIN_CLIP - EPS || op.at >= clipEnd(c) - MIN_CLIP + EPS) fail(`${fmt(op.at)} is not inside ${clipLabel(c)}`);
      const cut = r4(c.from + op.at - c.start);
      const second: VideoClip = { ...c, id: nextId('c', draft.video.map(x => x.id)), from: cut, start: r4(op.at) };
      c.to = cut;
      draft.video.splice(draft.video.indexOf(c) + 1, 0, second);
      return [`✂ ${c.id} split at ${fmt(op.at)}: ${clipLabel(c)} + ${clipLabel(second)}`];
    }
    case 'video_move': {
      const c = clip(op.id), before = clipLabel(c);
      unlocked(draft, trackOf(c), fail);
      c.start = r4(op.start);
      checkPlacement(draft, c, context, fail);
      return [`~ ${before} → ${clipLabel(c)}`];
    }
    case 'video_trim': {
      const c = clip(op.id), before = clipLabel(c);
      unlocked(draft, trackOf(c), fail);
      if (op.edge === 'in') {
        const shift = op.to - c.start;
        if (c.from + shift < -EPS) fail(`${c.id} cannot start before ${fmt(c.start - c.from)}: that is the start of ${c.file}`);
        c.from = r4(c.from + shift); c.start = r4(op.to);
      } else {
        c.to = r4(c.from + op.to - c.start);
      }
      if (c.to - c.from < MIN_CLIP - EPS) fail(`${c.id} would be shorter than one frame`);
      checkPlacement(draft, c, context, fail);
      return [`~ ${before} → ${clipLabel(c)}`];
    }
    case 'video_delete': {
      const c = clip(op.id), trackId = trackOf(c);
      unlocked(draft, trackId, fail);
      draft.video = draft.video.filter(x => x !== c);
      const length = clipEnd(c) - c.start;
      const moved = op.ripple === false ? [] : draft.video.filter(x => trackOf(x) === trackId && x.start >= clipEnd(c) - EPS);
      for (const x of moved) x.start = r4(Math.max(0, x.start - length));
      return [`- clip ${clipLabel(c)}${moved.length ? `; ${moved.map(x => x.id).join(', ')} moved ${fmt(length)} earlier` : ''}`];
    }
    case 'video_volume': {
      const c = clip(op.id), before = c.volume;
      unlocked(draft, trackOf(c), fail);
      c.volume = op.volume;
      return [`~ ${c.id} volume ${before} → ${c.volume}`];
    }
    case 'audio_add': {
      const file = mediaFile(op.file);
      const media = context.media.find(m => m.file === file) ?? fail(`${file} is not in assets/; copy the file there first (timeline_read lists the media)`);
      if (media.kind !== 'audio') fail(`${file} is not a sound file (mp3, wav, m4a, aac, …)${media.kind === 'video' ? '; videos go on video tracks with video_add' : ''}`);
      const trackId = op.track ?? DEFAULT_AUDIO_TRACK;
      const existing = draft.tracks.find(t => t.id === trackId);
      if (existing && existing.kind !== 'audio') fail(`track ${trackId} is a ${existing.kind} track; audio clips go on audio tracks`);
      const changes: string[] = [];
      if (draft.tracks.length || op.track) ensureTrack(draft, trackId, 'audio', changes);
      unlocked(draft, trackId, fail);
      const from = op.from ?? 0;
      const to = op.to ?? media.duration ?? fail(`the length of ${file} is unknown; give to (seconds into the file)`);
      if (to <= from) fail(`to (${fmt(to)}) must be after from (${fmt(from)})`);
      const c: AudioClip = { id: nextId('au', draft.audio.map(x => x.id)), file, from: r4(from), to: r4(to), start: r4(op.start), volume: op.volume ?? 1, track: trackId };
      checkPlacement(draft, c, context, fail, 'audio');
      draft.audio.push(c);
      return [...changes, `+ audio clip ${clipLabel(c)} (file ${fmt(c.from)}–${fmt(c.to)}, track ${trackId})`];
    }
    case 'audio_split': {
      const c = sound(op.id);
      unlocked(draft, trackOf(c, 'audio'), fail);
      if (op.at <= c.start + MIN_CLIP - EPS || op.at >= clipEnd(c) - MIN_CLIP + EPS) fail(`${fmt(op.at)} is not inside ${clipLabel(c)}`);
      const cut = r4(c.from + op.at - c.start);
      const second: AudioClip = { ...c, id: nextId('au', draft.audio.map(x => x.id)), from: cut, start: r4(op.at) };
      c.to = cut;
      draft.audio.splice(draft.audio.indexOf(c) + 1, 0, second);
      return [`✂ ${c.id} split at ${fmt(op.at)}: ${clipLabel(c)} + ${clipLabel(second)}`];
    }
    case 'audio_move': {
      const c = sound(op.id), before = clipLabel(c), from = trackOf(c, 'audio');
      unlocked(draft, from, fail);
      if (op.track !== undefined && op.track !== from) {
        const t = track(op.track);
        if (t.kind !== 'audio') fail(`track ${t.id} is a ${t.kind} track; audio clips go on audio tracks`);
        unlocked(draft, t.id, fail);
        c.track = t.id;
      }
      c.start = r4(op.start);
      checkPlacement(draft, c, context, fail, 'audio');
      return [`~ ${before} → ${clipLabel(c)}${c.track !== from ? ` on track ${c.track}` : ''}`];
    }
    case 'audio_trim': {
      const c = sound(op.id), before = clipLabel(c);
      unlocked(draft, trackOf(c, 'audio'), fail);
      if (op.edge === 'in') {
        const shift = op.to - c.start;
        if (c.from + shift < -EPS) fail(`${c.id} cannot start before ${fmt(c.start - c.from)}: that is the start of ${c.file}`);
        c.from = r4(c.from + shift); c.start = r4(op.to);
      } else {
        c.to = r4(c.from + op.to - c.start);
      }
      if (c.to - c.from < MIN_CLIP - EPS) fail(`${c.id} would be shorter than one frame`);
      checkPlacement(draft, c, context, fail, 'audio');
      return [`~ ${before} → ${clipLabel(c)}`];
    }
    case 'audio_delete': {
      const c = sound(op.id), trackId = trackOf(c, 'audio');
      unlocked(draft, trackId, fail);
      draft.audio = draft.audio.filter(x => x !== c);
      const length = clipEnd(c) - c.start;
      const moved = op.ripple === false ? [] : draft.audio.filter(x => trackOf(x, 'audio') === trackId && x.start >= clipEnd(c) - EPS);
      for (const x of moved) x.start = r4(Math.max(0, x.start - length));
      return [`- audio clip ${clipLabel(c)}${moved.length ? `; ${moved.map(x => x.id).join(', ')} moved ${fmt(length)} earlier` : ''}`];
    }
    case 'audio_volume': {
      const c = sound(op.id), before = c.volume;
      unlocked(draft, trackOf(c, 'audio'), fail);
      c.volume = op.volume;
      return [`~ ${c.id} volume ${before} → ${c.volume}`];
    }
    case 'track_add': {
      const t: Track = { id: nextId(KIND_PREFIX[op.kind], draft.tracks.map(x => x.id)), kind: op.kind, name: '', order: 0 };
      t.name = op.name ?? `${KIND_NAME[op.kind]} ${t.id.slice(1)}`;
      insertTrack(draft, t);
      return [`+ track ${t.id} "${t.name}" (${t.kind}, order ${t.order})`];
    }
    case 'track_delete': {
      const t = track(op.id);
      if (t.locked) fail(`track ${t.id} is locked`);
      const clips = [...draft.video.filter(c => trackOf(c) === t.id), ...draft.audio.filter(c => trackOf(c, 'audio') === t.id)];
      if (clips.length && op.confirm !== true) fail(`track ${t.id} holds ${clips.length} clip(s) (${clips.map(c => c.id).join(', ')}) that would be removed with it; ask the person, then send confirm: true`);
      draft.video = draft.video.filter(c => trackOf(c) !== t.id);
      draft.audio = draft.audio.filter(c => trackOf(c, 'audio') !== t.id);
      draft.tracks = draft.tracks.filter(x => x !== t);
      renumber(draft.tracks);
      return [`- track ${t.id} "${t.name}"${clips.length ? ` and clips ${clips.map(c => c.id).join(', ')}` : ''}`];
    }
    case 'track_reorder': {
      const t = track(op.id);
      const sorted = sortTracks(draft.tracks);
      const group = sorted.filter(x => (x.kind === 'audio') === (t.kind === 'audio'));
      const offset = t.kind === 'audio' ? sorted.length - group.length : 0;
      const target = Math.min(Math.max(0, op.index - offset), group.length - 1);
      group.splice(group.indexOf(t), 1);
      group.splice(target, 0, t);
      const rest = sorted.filter(x => !group.includes(x));
      renumber(draft.tracks, t.kind === 'audio' ? [...rest, ...group] : [...group, ...rest]);
      return [`~ track ${t.id} → position ${t.order}${t.order !== op.index ? ` (audio tracks stay at the bottom, ${DEFAULT_VIDEO_TRACK} below the other video tracks)` : ''}`];
    }
    case 'caption_add': {
      if (op.out <= op.in) fail(`out (${fmt(op.out)}) must be after in (${fmt(op.in)})`);
      const c: Caption = { id: nextId('t', draft.captions.map(x => x.id)), text: op.text, in: r4(op.in), out: r4(op.out) };
      draft.captions.push(c);
      return [`+ subtitle ${c.id} "${short(c.text)}" ${fmt(c.in)}–${fmt(c.out)}`];
    }
    case 'caption_set': {
      const c = caption(draft, op.id, fail), before = `${fmt(c.in)}–${fmt(c.out)}`;
      const start = op.in ?? c.in, end = op.out ?? c.out;
      if (end <= start) fail(`out (${fmt(end)}) must be after in (${fmt(start)})`);
      if (op.text !== undefined) c.text = op.text;
      c.in = r4(start); c.out = r4(end);
      return [`~ subtitle ${c.id} "${short(c.text)}" ${before} → ${fmt(c.in)}–${fmt(c.out)}`];
    }
    case 'caption_split': {
      const c = caption(draft, op.id, fail);
      if (op.at <= c.in + MIN_CLIP - EPS || op.at >= c.out - MIN_CLIP + EPS) fail(`${fmt(op.at)} is not inside subtitle ${c.id} (${fmt(c.in)}–${fmt(c.out)})`);
      const second: Caption = { id: nextId('t', draft.captions.map(x => x.id)), text: op.text ?? c.text, in: r4(op.at), out: c.out };
      c.out = r4(op.at);
      draft.captions.splice(draft.captions.indexOf(c) + 1, 0, second);
      return [`✂ subtitle ${c.id} split at ${fmt(op.at)}: + ${second.id} "${short(second.text)}"`];
    }
    case 'caption_delete': {
      const c = caption(draft, op.id, fail);
      draft.captions = draft.captions.filter(x => x !== c);
      return [`- subtitle ${c.id} "${short(c.text)}"`];
    }
    case 'caption_style': {
      const next = captionStyleOf({ ...draft.captionStyle, ...Object.fromEntries(Object.entries(op).filter(([k, v]) => k !== 'op' && v !== undefined)) });
      draft.captionStyle = next;
      return [`~ subtitle style: ${next.position}, size ${next.size}, ${next.background ? 'on a band' : 'no band'}, at most ${next.lines} line${next.lines > 1 ? 's' : ''}`];
    }
    case 'track_set': {
      const t = track(op.id), said: string[] = [];
      if (op.layout !== undefined) {
        if (!canHaveLayout(t)) fail(`layout is for overlay video tracks (any video track but ${DEFAULT_VIDEO_TRACK}, the base); ${t.id} is ${t.kind === 'video' ? 'the base' : `an ${t.kind} track`}`);
      }
      for (const key of ['hidden', 'muted', 'locked'] as const) {
        if (op[key] === undefined) continue;
        if (op[key]) t[key] = true; else delete t[key];
        said.push(`${key} ${op[key]}`);
      }
      if (op.layout !== undefined) { t.layout = op.layout; said.push(`layout ${op.layout}`); }
      if (op.under !== undefined) {
        if (t.id !== DEFAULT_VIDEO_TRACK || t.kind !== 'video') fail(`under is for ${DEFAULT_VIDEO_TRACK}, the base video track: the scene layers drawn under it (the film's background)`);
        const known = new Set(context.layers.map(l => l.id)), missing = op.under.filter(l => context.layers.length && !known.has(l));
        if (missing.length) fail(`no layer ${missing.join(', ')}`);
        t.under = [...new Set(op.under)];
        said.push(`under ${t.under.length ? t.under.join(', ') : '(nothing: the video sits under every layer)'}`);
      }
      if (!said.length) fail('track_set changes nothing: give hidden, muted, locked, layout or under');
      return [`~ track ${t.id}: ${said.join(', ')}`];
    }
  }
}

/** The media kind of a file in assets/, from its extension. */
const short = (text: string) => text.length > 24 ? `${text.slice(0, 23)}…` : text.replace(/\n/g, ' ');
function caption(draft: Draft, id: string, fail: (m: string) => never): Caption {
  return draft.captions.find(x => x.id === id) ?? fail(`no subtitle ${id}; timeline_read lists them`);
}

export function mediaKind(file: string): MediaKind {
  const ext = file.toLowerCase().split('.').pop() ?? '';
  if (['mp4', 'mov', 'webm', 'm4v', 'mkv', 'avi'].includes(ext)) return 'video';
  if (['mp3', 'wav', 'm4a', 'aac', 'ogg', 'flac', 'opus'].includes(ext)) return 'audio';
  if (['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif', 'svg'].includes(ext)) return 'image';
  return 'other';
}
