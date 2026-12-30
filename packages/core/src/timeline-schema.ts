// The editor's grouping and media additions to `scenes/timeline.json`: segments (分段), video clips and tracks.
// Every field is optional, so a timeline file written before they existed loads unchanged. Zod-free, so the runtime,
// the player and scene bundles can share it; the zod schemas in scene-meta.ts and the browser validator in
// scene-validate.ts accept exactly what `timelineIssues` reports no problem with.
//
// - A segment only groups layers for editing (select, move, trim, enter). It never changes a frame: the runtime does
//   not read segments. Dissolving a segment removes its entry and leaves its layers as they are.
// - A video clip plays `from`–`to` of a source video in `assets/`, placed at `start` on the film's timeline.
// - An audio clip plays `from`–`to` of a sound file in `assets/` at `start`, on an audio track, mixed with the music.
// - Tracks order the video, audio and animation rows: a smaller `order` is drawn on top; audio tracks sit below the
//   others, and the music (mografy.json `audio`) plays on the bottom audio track. Track heights are an editor preference and are not stored here.

/** Segments nest at most this deep (a top-level segment is depth 1). */
export const SEGMENT_MAX_DEPTH = 3;
export const TRACK_KINDS = ['video', 'audio', 'anim'] as const;
export type TrackKind = typeof TRACK_KINDS[number];
/** Where an overlay video track (any video track but v1) sits over v1: the full frame or a picture-in-picture corner. */
export const TRACK_LAYOUTS = ['full', 'tl', 'tr', 'bl', 'br'] as const;
export type TrackLayout = typeof TRACK_LAYOUTS[number];
export const DEFAULT_VIDEO_TRACK = 'v1';
export const DEFAULT_AUDIO_TRACK = 'a1';

export interface Segment {
  id: string;
  name: string;
  /** Ids of the layers it groups (declared layers or editor copies). */
  layers: string[];
  /** Seconds on the film's timeline; they cover the grouped layers when the editor makes the segment. */
  in: number;
  out: number;
  /** The segment this one sits inside. */
  parent?: string | undefined;
  /** Its in and out were set on purpose (a shot's start and end): they stay as they are when its layers reach past them. */
  fixed?: boolean | undefined;
  /** Its label colour in the editor (#rrggbb). Unset: the colour of the shot it starts in. */
  colour?: string | undefined;
}
export interface VideoClip {
  id: string;
  /** A video in the project's assets: `assets/<name>`. */
  file: string;
  /** Seconds into the source video where the clip starts and ends. */
  from: number;
  to: number;
  /** Seconds on the film's timeline where the clip starts. */
  start: number;
  /** 0–1. */
  volume: number;
  track: string;
}
/** A sound file placed on an audio track: `from`–`to` of `file` plays from `start`, mixed with the music. */
export interface AudioClip {
  id: string;
  /** A sound in the project's assets: `assets/<name>` (mp3, wav, m4a, aac, …). */
  file: string;
  /** Seconds into the sound file where the clip starts and ends. */
  from: number;
  to: number;
  /** Seconds on the film's timeline where the clip starts. */
  start: number;
  /** 0–1. */
  volume: number;
  track: string;
}
export interface Track {
  id: string;
  kind: TrackKind;
  name: string;
  /** Smaller is drawn on top. */
  order: number;
  hidden?: boolean | undefined;
  muted?: boolean | undefined;
  locked?: boolean | undefined;
  /** Only for a video track other than v1 (the base, always the lowest video track): where it sits over v1. */
  layout?: TrackLayout | undefined;
  /**
   * Only for v1: the scene's layers drawn under the video (its background), bottom of the layer stack. Unset: the
   * bottom layer when it lasts the whole film (see videoUnder).
   */
  under?: string[] | undefined;
}
/**
 * A built-in component (元件) placed on the film: its scene module, copied to scenes/parts/<component>.ts, draws
 * over the film as one layer `id` from `in` to `out` (the layer's own edits move and trim it). See render's build.
 */
export interface Part {
  id: string;
  component: string;
  name: string;
  in: number;
  out: number;
}
export const PART_DIR = 'scenes/parts';
/**
 * A subtitle placed on the editor's subtitle row: `text` shows from `in` to `out`, drawn over the whole film (the
 * scene, components and clips) in the film-wide caption style. A line break in `text` starts a new line.
 */
export interface Caption {
  id: string;
  text: string;
  in: number;
  out: number;
}
export const CAPTION_POSITIONS = ['bottom', 'top'] as const;
export const CAPTION_SIZES = ['s', 'm', 'l'] as const;
/** One look for every subtitle of the film: where it sits, how big, on a dark band or not, and how many lines at most. */
export interface CaptionStyle {
  position: typeof CAPTION_POSITIONS[number];
  size: typeof CAPTION_SIZES[number];
  background: boolean;
  lines: 1 | 2;
}
export const DEFAULT_CAPTION_STYLE: CaptionStyle = { position: 'bottom', size: 'm', background: true, lines: 2 };
export const CAPTION_TEXT_MAX = 500;
const COMPONENT_ID = /^[a-z0-9][a-z0-9-]{0,63}$/;
export const isComponentId = (v: unknown): v is string => typeof v === 'string' && COMPONENT_ID.test(v);
/** The segment, video, track and part part of the timeline file. */
export interface TimelineMedia {
  parts?: Part[] | undefined;
  /** Subtitles on the editor's subtitle row, and their one film-wide style. */
  captions?: Caption[] | undefined;
  captionStyle?: CaptionStyle | undefined;
  /**
   * Shy (害羞) layers, segments and tracks, by id: the editor can leave them out of its list to keep it short. They
   * still draw and play exactly as before; nothing reads this list but the editor.
   */
  shy?: string[] | undefined;
  segments?: Segment[] | undefined;
  video?: VideoClip[] | undefined;
  /** Sound files on audio tracks, mixed with the music and the video clips' sound. */
  audio?: AudioClip[] | undefined;
  tracks?: Track[] | undefined;
}

const ID = /^[\w-]{1,64}$/;
const MAX_SECONDS = 3600;
export const TIMELINE_LIMITS = { segments: 200, video: 200, audio: 200, tracks: 32, segmentLayers: 400, parts: 64, shy: 640, captions: 2000 } as const;
const HEX = /^#[\da-f]{6}$/i;
export const isHexColour = (v: unknown): v is string => typeof v === 'string' && HEX.test(v);
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v) ? v : undefined;
const secs = (v: unknown) => { const n = num(v); return n === undefined ? undefined : Math.min(MAX_SECONDS, Math.max(0, n)); };
const name = (v: unknown) => typeof v === 'string' && v.trim() ? v.trim().slice(0, 120) : undefined;
/** `assets/<name>` with no way out of the folder. */
export const isAssetPath = (v: unknown): v is string => typeof v === 'string' && /^assets\/[^\\:]+$/.test(v) && !v.split('/').includes('..') && !v.split('/').includes('');

/** How deep each segment sits (1 = top level); Infinity for a segment in a parent loop, NaN when its parent is missing. */
export function segmentDepths(segments: readonly Pick<Segment, 'id' | 'parent'>[]) {
  const byId = new Map(segments.map(s => [s.id, s])), depth = new Map<string, number>();
  const walk = (id: string, seen: Set<string>): number => {
    if (depth.has(id)) return depth.get(id)!;
    const s = byId.get(id);
    if (!s) return NaN;
    if (seen.has(id)) return Infinity;
    seen.add(id);
    const d = s.parent === undefined ? 1 : 1 + walk(s.parent, seen);
    depth.set(id, d);
    return d;
  };
  for (const s of segments) walk(s.id, new Set());
  return depth;
}

/**
 * Problems with a timeline file's segments, video and tracks, as messages; empty when it is valid. The zod schema
 * and the browser validator both reject a file this reports on: segments nested deeper than SEGMENT_MAX_DEPTH, a
 * parent that does not exist or loops, repeated ids, an out before its in, a video `to` before its `from`, a clip on
 * a track that is not a video track, or a layout on v1 or on a track that is not a video track.
 */
export function timelineIssues(media: TimelineMedia): string[] {
  const issues: string[] = [];
  const unique = (list: readonly { id: string }[] | undefined, what: string) => {
    const seen = new Set<string>();
    for (const x of list ?? []) { if (seen.has(x.id)) issues.push(`two ${what} are called "${x.id}"`); seen.add(x.id); }
  };
  unique(media.captions, 'subtitles');
  for (const c of media.captions ?? []) if (!(c.out > c.in)) issues.push(`subtitle "${c.id}" ends at ${c.out}, before it starts (${c.in})`);
  unique(media.segments, 'segments'); unique(media.video, 'video clips'); unique(media.audio, 'audio clips'); unique(media.tracks, 'tracks'); unique(media.parts, 'parts');
  for (const p of media.parts ?? []) {
    if (!(p.out > p.in)) issues.push(`part "${p.id}" ends at ${p.out}, before it starts (${p.in})`);
    if (!isComponentId(p.component)) issues.push(`part "${p.id}" names no component`);
  }
  const segments = media.segments ?? [], depths = segmentDepths(segments);
  for (const s of segments) {
    if (!(s.out > s.in)) issues.push(`segment "${s.id}" ends at ${s.out}, before it starts (${s.in})`);
    const d = depths.get(s.id)!;
    if (s.parent === s.id || d === Infinity) issues.push(`segment "${s.id}" is inside itself`);
    else if (Number.isNaN(d)) issues.push(`segment "${s.id}" sits in "${s.parent}", which does not exist`);
    else if (d > SEGMENT_MAX_DEPTH) issues.push(`segment "${s.id}" is nested ${d} deep; segments nest at most ${SEGMENT_MAX_DEPTH} deep`);
  }
  for (const v of media.video ?? []) if (!(v.to > v.from)) issues.push(`video clip "${v.id}" ends at ${v.to}, before it starts (${v.from})`);
  for (const v of media.audio ?? []) if (!(v.to > v.from)) issues.push(`audio clip "${v.id}" ends at ${v.to}, before it starts (${v.from})`);
  const tracks = media.tracks ?? [];
  if (tracks.length) {
    const kind = new Map(tracks.map(t => [t.id, t.kind]));
    for (const v of media.video ?? []) {
      const k = kind.get(v.track);
      if (k !== undefined && k !== 'video') issues.push(`video clip "${v.id}" is on "${v.track}", which is not a video track`);
    }
    for (const v of media.audio ?? []) {
      const k = kind.get(v.track);
      if (k !== undefined && k !== 'audio') issues.push(`audio clip "${v.id}" is on "${v.track}", which is not an audio track`);
    }
    for (const t of tracks) if (t.under !== undefined && !(t.kind === 'video' && t.id === DEFAULT_VIDEO_TRACK)) issues.push(`track "${t.id}" lists layers under it; only ${DEFAULT_VIDEO_TRACK} can`);
    for (const t of tracks) if (t.layout !== undefined && !canHaveLayout(t)) issues.push(`track "${t.id}" has a layout; only a video track other than ${DEFAULT_VIDEO_TRACK} (an overlay) can have one`);
  }
  return issues;
}

/** v1 is the base video; every other video track is an overlay drawn above it and may have a layout. */
export const canHaveLayout = (track: Pick<Track, 'id' | 'kind'>) => track.kind === 'video' && track.id !== DEFAULT_VIDEO_TRACK;

/** Tracks top to bottom: by `order`, then id; audio tracks always last (the music sits at the bottom). */
export function sortTracks<T extends Pick<Track, 'id' | 'kind' | 'order'>>(tracks: readonly T[]): T[] {
  return [...tracks].sort((a, b) => (+(a.kind === 'audio') - +(b.kind === 'audio')) || a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/**
 * Read the segment, video and track fields of a timeline file, leniently: fill defaults (a video clip's volume 1
 * and track "v1", a track's name and order), drop entries that cannot be repaired, and return nothing for fields
 * the file does not have, so an older file loads exactly as before. Repairs: an out before its in drops the entry,
 * segments whose parent is missing become top level, segments nested past SEGMENT_MAX_DEPTH are dropped (their
 * layers are left alone), a layout on v1 or on a track that is not a video track is removed. The result passes `timelineIssues`.
 */
export function normalizeTimeline(input: unknown): TimelineMedia {
  const raw = isRecord(input) ? input : {}, out: TimelineMedia = {};
  if (Array.isArray(raw.shy)) {
    const shy = [...new Set(raw.shy.filter((v): v is string => typeof v === 'string' && ID.test(v)))].slice(0, TIMELINE_LIMITS.shy);
    if (shy.length) out.shy = shy;
  }
  if (Array.isArray(raw.parts)) {
    const seen = new Set<string>();
    const parts = raw.parts.flatMap(value => {
      if (!isRecord(value) || typeof value.id !== 'string' || !ID.test(value.id) || seen.has(value.id) || !isComponentId(value.component)) return [];
      const start = secs(value.in), end = secs(value.out);
      if (start === undefined || end === undefined || !(end > start)) return [];
      seen.add(value.id);
      return [{ id: value.id, component: value.component, name: name(value.name) ?? value.component, in: start, out: end }];
    }).slice(0, TIMELINE_LIMITS.parts);
    if (parts.length) out.parts = parts;
  }
  if (Array.isArray(raw.captions)) {
    const seen = new Set<string>();
    const captions = raw.captions.flatMap(value => {
      if (!isRecord(value) || typeof value.id !== 'string' || !ID.test(value.id) || seen.has(value.id) || typeof value.text !== 'string') return [];
      const text = value.text.trim().slice(0, CAPTION_TEXT_MAX), start = secs(value.in), end = secs(value.out);
      if (!text || start === undefined || end === undefined || !(end > start)) return [];
      seen.add(value.id);
      return [{ id: value.id, text, in: start, out: end }];
    }).slice(0, TIMELINE_LIMITS.captions).sort((a, b) => a.in - b.in);
    if (captions.length) out.captions = captions;
  }
  if (isRecord(raw.captionStyle)) out.captionStyle = captionStyleOf(raw.captionStyle);
  if (Array.isArray(raw.segments)) {
    const seen = new Set<string>();
    let list: Segment[] = raw.segments.flatMap(value => {
      if (!isRecord(value) || typeof value.id !== 'string' || !ID.test(value.id) || seen.has(value.id)) return [];
      const start = secs(value.in), end = secs(value.out);
      if (start === undefined || end === undefined || !(end > start)) return [];
      seen.add(value.id);
      const layers = Array.isArray(value.layers) ? [...new Set(value.layers.filter((l): l is string => typeof l === 'string' && ID.test(l)))].slice(0, TIMELINE_LIMITS.segmentLayers) : [];
      const s: Segment = { id: value.id, name: name(value.name) ?? value.id, layers, in: start, out: end };
      if (typeof value.parent === 'string' && ID.test(value.parent) && value.parent !== value.id) s.parent = value.parent;
      if (value.fixed === true) s.fixed = true;
      if (isHexColour(value.colour)) s.colour = value.colour;
      return [s];
    }).slice(0, TIMELINE_LIMITS.segments);
    const ids = new Set(list.map(s => s.id));
    for (const s of list) if (s.parent !== undefined && !ids.has(s.parent)) delete s.parent;
    // Break parent loops at the first segment found in one, then drop what is still too deep.
    let depths = segmentDepths(list);
    for (const s of list) if (depths.get(s.id) === Infinity) { delete s.parent; depths = segmentDepths(list); }
    list = list.filter(s => depths.get(s.id)! <= SEGMENT_MAX_DEPTH);
    out.segments = list;
  }
  if (Array.isArray(raw.video)) {
    const seen = new Set<string>();
    out.video = raw.video.flatMap(value => {
      if (!isRecord(value) || typeof value.id !== 'string' || !ID.test(value.id) || seen.has(value.id) || !isAssetPath(value.file)) return [];
      const from = secs(value.from) ?? 0, to = secs(value.to);
      if (to === undefined || !(to > from)) return [];
      seen.add(value.id);
      const volume = num(value.volume);
      return [{
        id: value.id, file: value.file, from, to, start: secs(value.start) ?? 0,
        volume: volume === undefined ? 1 : Math.min(1, Math.max(0, volume)),
        track: typeof value.track === 'string' && ID.test(value.track) ? value.track : DEFAULT_VIDEO_TRACK,
      }];
    }).slice(0, TIMELINE_LIMITS.video);
  }
  if (Array.isArray(raw.audio)) {
    const seen = new Set<string>();
    out.audio = raw.audio.flatMap(value => {
      if (!isRecord(value) || typeof value.id !== 'string' || !ID.test(value.id) || seen.has(value.id) || !isAssetPath(value.file)) return [];
      const from = secs(value.from) ?? 0, to = secs(value.to);
      if (to === undefined || !(to > from)) return [];
      seen.add(value.id);
      const volume = num(value.volume);
      return [{
        id: value.id, file: value.file, from, to, start: secs(value.start) ?? 0,
        volume: volume === undefined ? 1 : Math.min(1, Math.max(0, volume)),
        track: typeof value.track === 'string' && ID.test(value.track) ? value.track : DEFAULT_AUDIO_TRACK,
      }];
    }).slice(0, TIMELINE_LIMITS.audio);
  }
  if (Array.isArray(raw.tracks)) {
    const seen = new Set<string>();
    const tracks = raw.tracks.flatMap((value, i) => {
      if (!isRecord(value) || typeof value.id !== 'string' || !ID.test(value.id) || seen.has(value.id)) return [];
      if (!(TRACK_KINDS as readonly unknown[]).includes(value.kind)) return [];
      seen.add(value.id);
      const t: Track = { id: value.id, kind: value.kind as TrackKind, name: name(value.name) ?? value.id, order: num(value.order) ?? i };
      for (const key of ['hidden', 'muted', 'locked'] as const) if (typeof value[key] === 'boolean') t[key] = value[key] as boolean;
      if ((TRACK_LAYOUTS as readonly unknown[]).includes(value.layout)) t.layout = value.layout as TrackLayout;
      if (Array.isArray(value.under) && t.id === DEFAULT_VIDEO_TRACK && t.kind === 'video') t.under = [...new Set(value.under.filter((x): x is string => typeof x === 'string' && ID.test(x)))].slice(0, TIMELINE_LIMITS.segmentLayers);
      return [t];
    }).slice(0, TIMELINE_LIMITS.tracks);
    for (const t of tracks) if (t.layout !== undefined && !canHaveLayout(t)) delete t.layout;
    out.tracks = tracks;
    // A clip on an animation or audio track moves back to the first video track.
    const kind = new Map(tracks.map(t => [t.id, t.kind]));
    const firstVideo = sortTracks(tracks).find(t => t.kind === 'video')?.id ?? DEFAULT_VIDEO_TRACK;
    for (const v of out.video ?? []) { const k = kind.get(v.track); if (k !== undefined && k !== 'video') v.track = firstVideo; }
    if (out.video) out.video = out.video.filter(v => (kind.get(v.track) ?? 'video') === 'video');
    // An audio clip on a track that is not an audio track moves to the music track.
    const music = musicTrack(tracks)?.id ?? DEFAULT_AUDIO_TRACK;
    for (const v of out.audio ?? []) { const k = kind.get(v.track); if (k !== undefined && k !== 'audio') v.track = music; }
    if (out.audio) out.audio = out.audio.filter(v => (kind.get(v.track) ?? 'audio') === 'audio');
  }
  return out;
}

/** A caption style with every field, from a partial or unknown one: what is missing or wrong takes the default. */
export function captionStyleOf(raw: unknown): CaptionStyle {
  const v = isRecord(raw) ? raw : {}, d = DEFAULT_CAPTION_STYLE;
  return {
    position: (CAPTION_POSITIONS as readonly unknown[]).includes(v.position) ? v.position as CaptionStyle['position'] : d.position,
    size: (CAPTION_SIZES as readonly unknown[]).includes(v.size) ? v.size as CaptionStyle['size'] : d.size,
    background: typeof v.background === 'boolean' ? v.background : d.background,
    lines: v.lines === 1 || v.lines === 2 ? v.lines : d.lines,
  };
}

// ---------------------------------------------------------------- video clips on the timeline

/** How long a clip plays on the film's timeline. */
export const clipLength = (clip: Pick<VideoClip, 'from' | 'to'>) => Math.max(0, clip.to - clip.from);
/**
 * The clip on screen at film time `t` on `track` (default: the first video track), and where in its source video
 * that is. Where clips overlap, the one that starts later covers the other. Undefined in a gap.
 */
export function videoAt(clips: readonly VideoClip[] | undefined, t: number, track?: string): { clip: VideoClip; time: number } | undefined {
  let best: VideoClip | undefined;
  for (const clip of clips ?? []) {
    if (track !== undefined && clip.track !== track) continue;
    if (t < clip.start - 1e-9 || t >= clip.start + clipLength(clip) - 1e-9) continue;
    if (!best || clip.start >= best.start) best = clip;
  }
  return best ? { clip: best, time: best.from + (t - best.start) } : undefined;
}
/** The base video track: always v1, the lowest video track. */
export const mainVideoTrack = (_tracks?: readonly Track[] | undefined) => DEFAULT_VIDEO_TRACK;

/**
 * The first track of a kind, top first: the animation track that holds the scene's layers. Further animation tracks
 * are empty rows the editor shows; their switches change nothing. The music sits on the bottom audio track (musicTrack).
 */
export const firstTrack = (tracks: readonly Track[] | undefined, kind: TrackKind) => sortTracks(tracks ?? []).find(t => t.kind === kind);
/** The scene's layers are hidden: the editor's eye on the animation track. */
export const animHidden = (tracks: readonly Track[] | undefined) => !!firstTrack(tracks, 'anim')?.hidden;
/** The track that holds the music (mografy.json `audio`): the bottom audio track. */
export const musicTrack = (tracks: readonly Track[] | undefined) => sortTracks(tracks ?? []).filter(t => t.kind === 'audio').at(-1);
/** The music is muted: the editor's speaker on the music's track. */
export const musicMuted = (tracks: readonly Track[] | undefined) => !!musicTrack(tracks)?.muted;
/**
 * The audio clips that sound: on an audio track that is not muted (a track the file does not list counts), with a
 * volume above 0, starting inside the film.
 */
export function soundingAudio(clips: readonly AudioClip[] | undefined, tracks: readonly Track[] | undefined, duration = Infinity) {
  const muted = new Set((tracks ?? []).filter(t => t.kind === 'audio' && t.muted).map(t => t.id));
  return (clips ?? []).filter(c => !muted.has(c.track) && c.volume > 0 && c.start < duration - 1e-6);
}
export interface DrawnVideoTrack { id: string; layout: TrackLayout | undefined; muted: boolean; above: boolean }
/**
 * The video tracks that draw, bottom first. A track listed above the animation track draws over every layer
 * (`above`); the others draw over the layers under v1 and under the rest. Without an animation track, every video
 * track sits under the animation. v1 draws even when the file lists no tracks. Hidden tracks are left out.
 */
export function videoTracks(tracks: readonly Track[] | undefined): DrawnVideoTrack[] {
  const sorted = sortTracks(tracks ?? []), anim = sorted.findIndex(t => t.kind === 'anim');
  const list = sorted.flatMap((t, i) => t.kind === 'video' ? [{ id: t.id, layout: t.id === DEFAULT_VIDEO_TRACK ? undefined : t.layout, muted: !!t.muted, above: anim >= 0 && i < anim, hidden: !!t.hidden }] : []);
  if (!list.some(t => t.id === DEFAULT_VIDEO_TRACK)) list.push({ id: DEFAULT_VIDEO_TRACK, layout: undefined, muted: false, above: false, hidden: false });
  return list.reverse().filter(t => !t.hidden).map(({ hidden: _, ...t }) => t);
}

/**
 * The scene layers drawn under the base video track (v1): the track's `under` list, or else the bottom layer when it
 * lasts the whole film and others sit on it (a background). `layers` is the stack top first, as meta.layers.layers
 * lists it.
 */
export function videoUnder(tracks: readonly Track[] | undefined, layers: readonly { id: string; in: number; out: number }[], duration: number): string[] {
  const base = tracks?.find(t => t.id === DEFAULT_VIDEO_TRACK && t.kind === 'video');
  if (base?.under) return base.under;
  const bottom = layers.at(-1);
  return layers.length > 1 && bottom && bottom.in <= 1e-3 && bottom.out >= duration - 1e-3 ? [bottom.id] : [];
}

/** Where a video track's picture goes, in film pixels: the full frame, or a corner picture-in-picture a third wide. */
export function videoRect(layout: TrackLayout | undefined, width: number, height: number) {
  if (!layout || layout === 'full') return { x: 0, y: 0, w: width, h: height };
  const w = Math.round(width * PIP_SCALE / 2) * 2, h = Math.round(height * PIP_SCALE / 2) * 2, m = Math.round(Math.min(width, height) * PIP_MARGIN);
  return { x: layout.endsWith('l') ? m : width - m - w, y: layout.startsWith('t') ? m : height - m - h, w, h };
}
/** A corner picture-in-picture is this share of the film's width and height, this share of its short side from the edges. */
export const PIP_SCALE = 1 / 3, PIP_MARGIN = 0.04;

/** The shot ID a title or layer name starts with (`S03 Pricing`, `s03-flash` → `S03`). */
const shotId = (text: string | undefined) => /^s(\d{1,3})(?![\d])/i.exec(text?.trim() ?? '')?.[1]?.padStart(2, '0');
/**
 * Which layers each shot's segment takes, for segments made by shot: index i lists the ids for shots[i]. A layer goes to
 * the shot its name or id names (`S03 …`, `s03-…`), else to the shot it starts in. Layers drawn the whole film (from
 * the start to the last shot's end) and the layers under the main video (`under`) stay out of every segment.
 */
export function layersByShot(layers: readonly { id: string; name?: string | undefined; in: number; out: number }[], shots: readonly { end: number; title?: string | undefined }[], under: readonly string[] = []): string[][] {
  const out: string[][] = shots.map(() => []);
  if (!shots.length) return out;
  const end = shots.at(-1)!.end, eps = 1e-6;
  const ids = shots.map((s, i) => shotId(s.title) ?? String(i + 1).padStart(2, '0'));
  for (const l of layers) {
    if (under.includes(l.id) || (l.in <= eps && l.out >= end - eps)) continue;
    const named = shotId(l.name) ?? shotId(l.id);
    let i = named ? ids.indexOf(named) : -1;
    if (i < 0) { i = shots.findIndex(s => l.in < s.end - eps); if (i < 0) i = shots.length - 1; }
    out[i]!.push(l.id);
  }
  return out;
}

/** The shots as they play now, with the id their keyframe version is kept under (scenes/keyframes.json). */
export interface ShotSpan { id: string; start: number; end: number; title?: string | undefined }
/**
 * A film without its own layers plays its shots as layers (`shot-1`, `shot-2` …), which keep their id when they are
 * moved; elsewhere a shot is known by its place. A film without shots is one shot.
 */
export function shotSpans(meta: { duration: number; shots?: readonly { end: number; title?: string | undefined }[] | undefined; layers?: { sequence?: boolean | undefined; layers: readonly { base: string; name: string; in: number; out: number; hidden: boolean }[] } | undefined }): ShotSpan[] {
  if (meta.layers?.sequence) return meta.layers.layers.filter(l => !l.hidden && /^shot-\d+$/.test(l.base)).sort((a, b) => a.in - b.in).map(l => ({ id: l.base, start: l.in, end: l.out, title: l.name }));
  if (!meta.shots?.length) return [{ id: 'shot-1', start: 0, end: meta.duration }];
  return meta.shots.map((s, i) => ({ id: `shot-${i + 1}`, start: i ? meta.shots![i - 1]!.end : 0, end: s.end, title: s.title }));
}

/** `scenes/keyframes.json`: which shots have a keyframe version (scenes/keyframes/<shot>.mografy), and whether the film plays them. */
export const KEYFRAMES_FILE = 'scenes/keyframes.json';
export const keyframeFile = (shot: string) => `scenes/keyframes/${shot}.mografy`;
export interface Keyframes { on: boolean; shots: string[] }
export function normalizeKeyframes(input: unknown): Keyframes {
  const raw = isRecord(input) ? input : {};
  return { on: raw.on === true, shots: Array.isArray(raw.shots) ? [...new Set(raw.shots.filter((v): v is string => typeof v === 'string' && /^shot-\d{1,3}$/.test(v)))].slice(0, 200) : [] };
}

/** The Three.js models the Keyframes panel can add, and their names as layers (files of extras/three/models). */
export const KEYFRAME_MODELS = { can: 'Can', bottle: 'Bottle', bouquet: 'Bouquet', gift: 'Gift', phone: 'Phone', star: '3D star' } as const;
export type KeyframeModel = keyof typeof KEYFRAME_MODELS;
