import { cloneElement, isValidElement, useEffect, useMemo, useRef, useState } from 'react';
import type React from 'react';
import type { CSSProperties, MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from 'react';
import { beatAt, beatTimes } from '@mografy/core/browser';
import { FILM_COLOUR, shotColour } from '@mografy/runtime';
import type { Snapshot, TimelineLayer } from '@mografy/core';
import type { AudioTrack } from './audio.js';
import type { PlayerView } from './player.js';
import { useT } from './i18n.js';
import { useSettings } from './settings.js';
import { ignoreKey, useKeydown } from './shortcuts.js';
import type { T } from './i18n.js';
import type { TimelineEditor } from './useTimeline.js';
import { SCENE_CAPTION } from './useTimeline.js';
import { declaredOf, duplicateInSequence, duplicateLayer, MOTIONS, moveLayer, phases, reorderLayer, reorderSequence, setLayer, slideSequence, snap, snapTargets, trimLayer, trimSequence } from './timeline-edit.js';
import { subtitleNumbers } from './Subtitles.js';
import type { SnapTarget, TimelineState } from './timeline-edit.js';
import { PanelHandle, usePanelWidth } from './PanelResize.js';
import { basename, transitionName } from './format.js';
import { apiPath, projectHeaders, readApiResponse } from './api.js';
import type { Caption, Clip, Segment } from '@mografy/core';
import { colourSegment, createSegment, createShotSegments, deleteSegment, dissolveSegment, lockedIn, moveSegment, nextSegmentName, renameSegment, scopeView, segmentPath, segmentsByShot, segmentsOf, segmentColour, setShotEnd, setShy, shyOf, trimSegment } from './segments.js';
import type { SegmentResult, ShotSegment } from './segments.js';
import { addClip, clipsOf, moveClip, rippleDelete, setClipVolume, splitClip, trimClip } from './video-edit.js';
import { setOpMedia } from './timeline-ops.js';
import { addCaption, captionsOf, deleteCaption, pasteCaptions, setCaption, splitCaption } from './captions.js';
import { addSound, audioOf, removeSound, soundFiles, soundLength } from './audio-edit.js';
import { ClipWave, ClipPicture, MediaBin, useAssetVideos, VIDEO_DRAG, videoFiles } from './VideoTrack.js';
import { SEGMENT_EVENT } from './LeftRail.js';
import type { SegmentRequest } from './LeftRail.js';
import { COMPONENT_DRAG, deletePart, partOfSegment, placeComponent } from './parts.js';
import type { AssetVideo } from './VideoTrack.js';
import type { Track as EditTrack, TrackKind, TrackLayout, VideoClip } from '@mografy/core';
import { canHaveLayout, DEFAULT_VIDEO_TRACK, TRACK_LAYOUTS } from '@mografy/core/browser';
import { StackPlusIcon } from '@phosphor-icons/react/dist/csr/StackPlus';
import { FilmStripIcon } from '@phosphor-icons/react/dist/csr/FilmStrip';
import { XIcon } from '@phosphor-icons/react/dist/csr/X';
import { SpeakerHighIcon } from '@phosphor-icons/react/dist/csr/SpeakerHigh';
import { SpeakerSlashIcon } from '@phosphor-icons/react/dist/csr/SpeakerSlash';
import { addTrack, canDeleteTrack, clipsOnTrack, deleteTrack, reorderTrack, setTrack, setUnder, trackLabel, tracksOf, underOf } from './tracks-edit.js';
import type { TrackNames } from './tracks-edit.js';
import { readLocal, writeLocal } from './storage.js';
import { MIN_CLIP } from './video-edit';

const SHY_KEY = 'mografy.timeline.hideShy';
/** Fold out of the list (shy): a row tucking up into a line; filled when the row is folded. */
const Shy = ({ on, size = 14 }: { on: boolean; size?: number }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
  <path d="M4 5h16" /><rect x="5" y="10" width="14" height="9" rx="2" fill={on ? 'currentColor' : 'none'} /><path d="M9 14.5l3-2.5 3 2.5" stroke={on ? 'var(--ui)' : 'currentColor'} /></svg>;

/** Track colours, in the order shots use them; muted so the scene's own colours read true. */
const ZOOM_MIN = 1, ZOOM_MAX = 12, SNAP_PX = 8;
/** Track heights in px (small, medium, large); an animation track's height is its layer rows'. Kept per browser. */
const TRACK_HEIGHT: Record<TrackKind, Record<'s' | 'm' | 'l', number>> = { video: { s: 32, m: 52, l: 84 }, audio: { s: 28, m: 44, l: 72 }, anim: { s: 28, m: 42, l: 56 } };
const HEIGHTS_KEY = 'mografy.trackHeights', HEIGHT_MIN = 22, HEIGHT_MAX = 160;
const readHeights = (): Record<string, number> => { try { const v = JSON.parse(readLocal(HEIGHTS_KEY) ?? '{}') as unknown; return v && typeof v === 'object' ? v as Record<string, number> : {}; } catch { return {}; } };

function ticks(duration: number, zoom: number) {
  const target = duration / (8 * zoom), magnitude = 10 ** Math.floor(Math.log10(target || 1));
  const step = ([1, 2, 5, 10].find(v => v * magnitude >= target) ?? 10) * magnitude;
  return Array.from({ length: Math.floor(duration / step + 1e-9) + 1 }, (_, i) => Number((i * step).toPrecision(10)));
}

/** Music waveform, drawn from the player's decoded audio (no second download). */
function Waveform({ audio, duration, ready, zoom }: { audio: AudioTrack; duration: number; ready: boolean; zoom: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = canvas.current; if (!el || !ready) return;
    const draw = () => {
      const width = el.width = Math.max(1, Math.round(el.clientWidth * devicePixelRatio)), height = el.height = Math.max(1, Math.round(el.clientHeight * devicePixelRatio));
      const peaks = audio.peaks(width, duration); if (!peaks) return;
      const c = el.getContext('2d')!;
      c.clearRect(0, 0, width, height); c.fillStyle = getComputedStyle(el).color;
      peaks.forEach((peak, x) => { const h = Math.max(1, Math.min(1, peak * 1.4) * height); c.fillRect(x, (height - h) / 2, 1, h); });
    };
    draw();
    const observer = new ResizeObserver(draw); observer.observe(el);
    return () => observer.disconnect();
  }, [audio, duration, ready, zoom]);
  return <canvas className="waveform" ref={canvas} aria-hidden="true" />;
}

type Transition = NonNullable<Snapshot['project']>['review']['transitions'][number];
interface Solid { name: string; start: number; end: number; stop?: number | undefined }
interface Track { id: string; name: string; colour: string; kind: 'shot' | 'transition'; solids: Solid[] }

/** Without layers: one track per shot of the scene's beat table, then one track holding every review transition. */
function shotTracks(snapshot: Snapshot, duration: number, t: T, ends?: number[] | null, list?: Transition[] | null): Track[] {
  const declared = snapshot.scene?.meta.shots ?? [], out: Track[] = [];
  const shots = ends && ends.length === declared.length ? declared.map((shot, i) => ({ ...shot, end: ends[i]! })) : declared;
  shots.forEach((shot, i) => {
    const start = i ? shots[i - 1]!.end : 0;
    if (start >= duration) return;
    const name = shot.title || `Shot ${i + 1}`;
    out.push({ id: `shot-${i}`, name, colour: shotColour(i + 1), kind: 'shot', solids: [{ name, start, end: ends ? shot.end : Math.min(shot.end, duration), stop: ends ? undefined : shot.stop }] });
  });
  const transitions = list ?? snapshot.project?.review.transitions ?? [];
  if (transitions.length) out.push({ id: 'transitions', name: t.transitions, colour: FILM_COLOUR, kind: 'transition',
    solids: transitions.map((tr, i) => ({ name: tr.name ?? `${t.transitions} ${i + 1}`, start: tr.start, end: Math.min(tr.end, duration) })) });
  return out;
}

const Eye = ({ open }: { open: boolean }) => <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
  <path d="M2.5 12s3.5-6.5 9.5-6.5S21.5 12 21.5 12s-3.5 6.5-9.5 6.5S2.5 12 2.5 12z" /><circle cx="12" cy="12" r="2.8" />{open ? null : <path d="M4 4l16 16" />}</svg>;
const Lock = () => <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><rect x="5" y="10.5" width="14" height="10" rx="2" /><path d="M8 10.5V8a4 4 0 018 0v2.5" /></svg>;

/** Replace the timeline's motion clips (dropping the key when none are left). */
const withClips = (s: TimelineState, change: (list: Clip[]) => Clip[]): TimelineState => {
  const clips = change(s.edits.clips ?? []), edits = { ...s.edits };
  if (clips.length) edits.clips = clips; else delete edits.clips;
  return { ...s, edits };
};
/** How long each clip's .mografy plays, read from the file (pingpong plays twice). */
function useClipLengths(clips: Clip[], dir: string | undefined) {
  const [lengths, setLengths] = useState<Record<string, number>>({});
  const files = [...new Set(clips.map(c => c.file))].join('\n');
  useEffect(() => {
    let live = true;
    for (const file of files ? files.split('\n') : []) {
      if (lengths[file] !== undefined) continue;
      fetch(apiPath(`files/${file.split('/').map(encodeURIComponent).join('/')}`), { headers: projectHeaders(dir) })
        .then(r => r.ok ? r.json() : Promise.reject(new Error(String(r.status))))
        .then((raw: { motion?: { timeline?: { duration?: number; loop?: string } }; timeline?: { duration?: number; loop?: string } }) => {
          const tl = (raw.motion ?? raw).timeline, d = Number(tl?.duration) || 2;
          if (live) setLengths(m => ({ ...m, [file]: tl?.loop === 'pingpong' ? d * 2 : d }));
        })
        .catch(() => { if (live) setLengths(m => ({ ...m, [file]: 2 })); });
    }
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [files, dir]);
  return lengths;
}

interface Drag { id: string; mode: 'move' | 'in' | 'out'; x0: number; before: TimelineState; layer: TimelineLayer }
interface SegDrag { id: string; mode: 'move' | 'in' | 'out'; x0: number; before: TimelineState; seg: Segment }
/** Dragging a layer's name up or down moves it in the stack. */
interface Reorder { id: string; y0: number; from: number; to: number; moved: boolean; group: string[] }

/** Multi-track timeline: a fixed column of track names beside a zoomable, scrollable lane area. Layers can be edited. */
// Labels that fit: the full name, else the shot ID ("S05"), else nothing. Measured once per string and width.
let measure: CanvasRenderingContext2D | null | undefined;
const widths = new Map<string, number>();
const textWidth = (text: string) => {
  const hit = widths.get(text); if (hit !== undefined) return hit;
  if (measure === undefined) { measure = document.createElement('canvas').getContext('2d'); if (measure) measure.font = `600 11px ${getComputedStyle(document.body).fontFamily}`; }
  const w = measure ? measure.measureText(text).width : text.length * 6.5; widths.set(text, w); return w;
};
export const fitLabel = (full: string, id: string, room: number) => textWidth(full) <= room ? full : id && textWidth(id) <= room ? id : '';

// The names column was 280 px by default before the design's 200; a width the viewer dragged is kept, the old default is not.
const NAMES_KEY = 'mografy.timeline.names2';
if (readLocal(NAMES_KEY) === null) { const old = readLocal('mografy.timeline.names'); if (old !== null && old !== '280') writeLocal(NAMES_KEY, old); }

/** Keeps a context menu inside the window once its real height is known. */
const fitMenu = (el: HTMLDivElement | null) => {
  if (!el) return;
  const r = el.getBoundingClientRect();
  if (r.bottom > innerHeight - 8) el.style.top = `${Math.max(8, innerHeight - 8 - r.height)}px`;
};

export function Timeline({ view, snapshot, audio, onSeek, editor, onTransitions, rows }: { rows: number; view: PlayerView; snapshot: Snapshot; audio: AudioTrack | undefined; onSeek(t: number): void; editor: TimelineEditor; onTransitions(list: Transition[]): Promise<void> }) {
  const t = useT(), settings = useSettings();
  const project = snapshot.project!, duration = view.duration || snapshot.scene?.meta.duration || 1;
  const [zoom, setZoom] = useState(1);
  const [guide, setGuide] = useState<SnapTarget | null>(null);
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [keysOpen, setKeysOpen] = useState(false);
  // The layer-name column, as wide as the viewer drags it.
  const namesPanel = usePanelWidth(NAMES_KEY, 200, 140, 560);
  const [shotsOpen, setShotsOpen] = useState(false);
  const drag = useRef<Drag | null>(null);
  const [reorder, setReorder] = useState<Reorder | null>(null);
  const names = useRef<HTMLUListElement>(null);
  const scroller = useRef<HTMLDivElement>(null), area = useRef<HTMLDivElement>(null);
  // The track area's width in pixels, for labels that show only when they fit.
  const [areaWidth, setAreaWidth] = useState(0);
  useEffect(() => {
    const el = area.current; if (!el) return;
    const observer = new ResizeObserver(() => setAreaWidth(el.clientWidth)); observer.observe(el); setAreaWidth(el.clientWidth);
    return () => observer.disconnect();
  }, []);
  const state = editor.state, layered = !!state;
  // ---------------------------------------------------------------- segments (分段), behind settings.segmentGroups (off by default)
  const seg = settings.segmentGroups && layered;
  const scope = editor.scope, setScope = editor.show;
  const [picked, setPicked] = useState<{ layers: string[]; segments: string[] }>({ layers: [], segments: [] });
  const [segMenu, setSegMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const [renamingSeg, setRenamingSeg] = useState<string | null>(null);
  const [segDialog, setSegDialog] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const segDragged = useRef(false); // a segment drag just ended: its click must not open the segment
  const segDrag = useRef<SegDrag | null>(null);
  const allSegments = seg && state ? segmentsOf(state) : [];
  const liveScope = seg && scope && allSegments.some(x => x.id === scope) ? scope : null;
  useEffect(() => { setPicked({ layers: [], segments: [] }); }, [snapshot.projectDir]);
  const scoped = seg && state ? scopeView(state, liveScope) : { segments: [] as Segment[], layers: state?.layers ?? [] };
  const shown = scoped.layers;
  const crumbs = seg && state && liveScope ? segmentPath(state, liveScope) : [];
  // ---------------------------------------------------------------- shots as markers above the ruler
  const sceneShots = snapshot.scene?.meta.shots ?? [];
  const [shotEdit, setShotEdit] = useState<number[] | null>(null);
  const shotDrag = useRef<{ index: number; x0: number; ends: number[] } | null>(null);
  useEffect(() => { if (!shotDrag.current) setShotEdit(null); }, [snapshot.scene?.version]);
  const shotEndList = shotEdit ?? sceneShots.map(x => x.end);
  // The short label is the title's own shot ID ("S05 後台" → S05), so a film whose shot list was trimmed keeps its IDs.
  const markers = sceneShots.map((x, i) => ({ i, id: /^S\d+/.exec(x.title ?? '')?.[0] ?? `S${String(i + 1).padStart(2, '0')}`, title: x.title || `S${String(i + 1).padStart(2, '0')}`, start: i ? shotEndList[i - 1]! : 0, end: shotEndList[i]!, colour: shotColour(i + 1) }));
  const segColour = (x: Segment) => segmentColour(x, sceneShots);
  // The label colours a segment can take, as in its panel: each shot's colour, and the film's.
  const segChoices = [...sceneShots.map((shot, i) => ({ c: shotColour(i + 1), label: shot.title || `S${String(i + 1).padStart(2, '0')}` })), { c: FILM_COLOUR, label: t.segmentProject }].filter((v, i, all) => all.findIndex(w => w.c === v.c) === i);
  // ---------------------------------------------------------------- shy (害羞): rows the list may hide; they still draw
  const shy = state ? shyOf(state) : new Set<string>();
  const [hideShy, setHideShyState] = useState(() => readLocal(SHY_KEY) === '1');
  const setHideShy = (v: boolean) => { setHideShyState(v); writeLocal(SHY_KEY, v ? '1' : '0'); };
  const hides = (id: string) => hideShy && shy.has(id);
  const toggleShy = (id: string) => { if (state) editor.commit(s => setShy(s, [id], !shy.has(id))); };
  // What ⌘G groups: the layers and segments picked with ⌘/⇧, plus the selected layer.
  const pickedLayers = [...new Set([...picked.layers, ...(editor.selected ? [editor.selected] : [])])].filter(id => shown.some(l => l.id === id));
  const pickedSegments = picked.segments.filter(id => scoped.segments.some(x => x.id === id));
  const selectedSeg = pickedSegments.length === 1 && !pickedLayers.length ? pickedSegments[0]! : null;
  useEffect(() => { editor.selectSegment(selectedSeg); }, [selectedSeg]);
  // ---------------------------------------------------------------- shots are layers (a film without its own layers)
  // Each shot is a shot layer; the shot row stands for them, so they get no rows of their own, and a segment made of
  // shots draws on the shot row as one block where those shots were (no extra row).
  const shotIds = new Set(editor.meta?.sequence && state ? state.layers.filter(l => /^shot-\d+$/.test(l.base)).map(l => l.id) : []);
  const shotSegs = allSegments.filter(x => !x.parent && x.layers.length > 0 && x.layers.every(id => shotIds.has(id)));
  const shotSegIds = new Set(shotSegs.map(x => x.id));
  // ---------------------------------------------------------------- video track (片段), behind settings.video
  const vid = settings.video && layered;
  const media = useAssetVideos(snapshot.projectDir, vid);
  useEffect(() => { setOpMedia(media.videos.map(v => ({ file: v.path, kind: 'video' as const, duration: v.duration }))); }, [media.videos]);
  const [mediaOpen, setMediaOpen] = useState(false);
  // ---------------------------------------------------------------- tracks (軌道), with the video track
  const trackNames = useMemo<TrackNames>(() => ({ anim: t.trackAnim, video: t.trackVideo, audio: t.trackAudio }), [t]);
  const trackList = vid && state ? tracksOf(state, trackNames).map(x => ({ ...x, name: trackLabel(x, trackNames) })) : [];
  // The music plays on the bottom audio track; new audio tracks go above it.
  const mainAnim = trackList.find(x => x.kind === 'anim'), mainAudio = trackList.filter(x => x.kind === 'audio').at(-1);
  const animLocked = !!mainAnim?.locked;
  const [heights, setHeights] = useState(readHeights);
  const heightOf = (tr: EditTrack) => heights[tr.id] ?? TRACK_HEIGHT[tr.kind].m;
  const saveHeight = (id: string, px: number, store = true) => setHeights(h => {
    const next = { ...h, [id]: Math.round(Math.min(HEIGHT_MAX, Math.max(HEIGHT_MIN, px))) };
    if (store) writeLocal(HEIGHTS_KEY, JSON.stringify(next));
    return next;
  });
  const [trackMenu, setTrackMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const [addMenu, setAddMenu] = useState<{ x: number; y: number } | null>(null);
  const [confirmTrack, setConfirmTrack] = useState<string | null>(null);
  const [trackDrag, setTrackDrag] = useState<{ id: string; y0: number; to: number; moved: boolean } | null>(null);
  const resize = useRef<{ id: string; y0: number; h0: number } | null>(null);
  // The layers drawn under v1 (the film's background): the bottom run of the stack that is in its under list.
  const underSet = vid && state ? underOf(state, duration) : new Set<string>();
  const underRun = new Set<string>();
  if (vid && state) for (let i = state.layers.length - 1; i >= 0 && underSet.has(state.layers[i]!.id); i--) underRun.add(state.layers[i]!.id);
  const trackOfId = (id: string) => trackList.find(x => x.id === id);
  const [busy, setBusy] = useState<string | null>(null);
  const [selClip, setSelClip] = useState<string | null>(null);
  // The picked audio clip, and where a file being dragged over the timeline would land.
  const [selSound, setSelSound] = useState<string | null>(null);
  const [dropAt, setDropAt] = useState<number | null>(null);
  const [vMenu, setVMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const [videoDrop, setVideoDrop] = useState<string | null>(null);
  const vDrag = useRef<{ id: string; mode: 'move' | 'in' | 'out'; x0: number; before: TimelineState; clip: VideoClip } | null>(null);
  const videoClips = vid && state ? clipsOf(state) : [];
  const sourceLength = (file: string) => media.videos.find(v => v.path === file)?.duration ?? Infinity;
  // Shot ends and transitions being dragged, shown until the next published version carries them.
  const [trs, setTrs] = useState<Transition[] | null>(null);
  const span = useRef<{ index: number; mode: 'move' | 'in' | 'out'; x0: number; trs: Transition[] } | null>(null);
  const [trMenu, setTrMenu] = useState<{ index: number; x: number; y: number } | null>(null);
  useEffect(() => { if (!span.current) setTrs(null); }, [snapshot.scene?.version, snapshot.project?.review]);
  const allTracks = useMemo(() => shotTracks(snapshot, duration, t, null, trs), [snapshot, duration, t, trs]);
  // Shots of a film without its own layers move like any layer: only the dragged one changes; a gap shows the
  // background and an overlap shows the shot that starts later.
  const sequence = false;
  // Shots are the band above the ruler, not rows; transitions sit on that band, on their cuts.
  const tracks: Track[] = [], cutList = allTracks.find(x => x.kind === 'transition')?.solids ?? [];
  // The transition picked on the shots band: a fill here, and the right panel's subject.
  const trPick = editor.transition;
  const grid = project.audio ?? snapshot.scene?.meta.tempo;
  const beats = useMemo(() => {
    if (!grid) return [];
    const g = { bpm: grid.bpm, offset: grid.offset ?? 0, beatsPerBar: grid.beatsPerBar };
    return beatTimes(duration, g).map(x => ({ t: x, bar: beatAt(x, g).beatInBar === 0 }));
  }, [grid, duration]);
  const beatLength = grid ? 60 / grid.bpm : .5, frame = 1 / (snapshot.scene?.meta.fps ?? 30);
  const pct = (x: number) => `${(x / duration) * 100}%`;
  const secondsPerPx = () => duration / Math.max(1, area.current?.getBoundingClientRect().width ?? 1);
  const at = (clientX: number) => { const r = area.current!.getBoundingClientRect(); return Math.min(1, Math.max(0, (clientX - r.left) / r.width)) * duration; };
  const frames = Math.round(duration * view.fps);
  const currentShot = tracks.find(track => track.kind === 'shot' && track.solids.some(s => view.t >= s.start && view.t < s.end))?.id as string | undefined;
  const declared = (l: TimelineLayer) => declaredOf(l, editor.server?.layers.find(x => x.id === l.id));
  const selected = state?.layers.find(l => l.id === editor.selected) ?? null;
  const numbers = useMemo(() => subtitleNumbers(snapshot, state?.layers ?? []), [snapshot, state?.layers]);
  const badge = (l: TimelineLayer) => l.subtitles.map(id => numbers.get(id)).filter(Boolean).join(' ');

  // Zoom around the pointer (⌘/Ctrl + wheel), keeping the time under it in place.
  const zoomTo = (next: number, anchorX?: number) => {
    const el = scroller.current; next = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, next));
    if (!el) { setZoom(next); return; }
    const r = el.getBoundingClientRect(), x = anchorX ?? r.width / 2, ratio = (el.scrollLeft + x) / (r.width * zoom);
    setZoom(next);
    requestAnimationFrame(() => { el.scrollLeft = ratio * r.width * next - x; });
  };
  useEffect(() => {
    const el = scroller.current; if (!el) return;
    const wheel = (e: WheelEvent) => { if (!e.metaKey && !e.ctrlKey) return; e.preventDefault(); zoomTo(zoom * Math.exp(-e.deltaY / 300), e.clientX - el.getBoundingClientRect().left); };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  });
  // Keep the playhead in view while playing when zoomed in.
  useEffect(() => {
    const el = scroller.current; if (!el || zoom === 1 || !view.playing || !settings.follow) return;
    const x = (view.t / duration) * el.scrollWidth;
    if (x < el.scrollLeft || x > el.scrollLeft + el.clientWidth - 24) el.scrollLeft = x - 24;
  }, [view.t, view.playing, zoom, duration, settings.follow]);

  // ---------------------------------------------------------------- layer actions
  const act = {
    hide: (l: TimelineLayer) => editor.commit(s => setLayer(s, l.id, { hidden: !l.hidden }, declared(l))),
    lock: (l: TimelineLayer) => editor.commit(s => setLayer(s, l.id, { locked: !l.locked }, declared(l))),
    rename: (l: TimelineLayer, name: string) => { const v = name.trim(); if (v && v !== l.name) editor.commit(s => setLayer(s, l.id, { name: v }, declared(l))); },
    duplicate: (l: TimelineLayer) => {
      if (!state) return;
      const result = sequence ? duplicateInSequence(state, l.id, t.copySuffix) : duplicateLayer(state, l.id, t.copySuffix);
      if (!result.id) return;
      editor.commit(() => result.state); editor.select(result.id);
      editor.flash(t.toastDuplicated(result.state.layers.find(x => x.id === result.id)!.name));
    },
    nudge: (l: TimelineLayer, dt: number) => { if (animLocked) { editor.flash(t.trackLocked); return; } if (l.locked) { editor.flash(t.toastLocked); return; } editor.commit(s => sequence ? slideSequence(s, l.id, l.in + dt) : moveLayer(s, l.id, l.in + dt, duration, declared(l))); },
    trimTo: (l: TimelineLayer, edge: 'in' | 'out') => { if (animLocked) { editor.flash(t.trackLocked); return; } if (l.locked) { editor.flash(t.toastLocked); return; } editor.commit(s => sequence ? trimSequence(s, l.id, edge, view.t) : trimLayer(s, l.id, edge, view.t, duration, declared(l))); },
    motion: (l: TimelineLayer, which: 'enter' | 'exit', motion: TimelineLayer['enter']) => editor.commit(s => setLayer(s, l.id, { [which]: motion }, declared(l))),
  };
  // The transport's merge button: like ⌘G with something picked, else the New segment dialog (by shot, or picked).
  useEffect(() => {
    if (editor.ask?.what !== 'group' || !seg) return;
    if (editor.shots.length) { shotAct.merge(); return; }
    if (pickedLayers.length + pickedSegments.length || editor.selected || editor.segment) segAct.group(); else setSegDialog(true);
  }, [editor.ask]); // eslint-disable-line react-hooks/exhaustive-deps
  const segAct = {
    done: (result: SegmentResult, name?: string) => {
      if (result.error) { editor.flash(result.error === 'depth' ? t.segmentTooDeep : result.error === 'nest' ? t.segmentNoNest : result.error === 'empty' ? t.segmentEmpty : result.message ?? t.segmentEmpty, true); return false; }
      editor.commit(() => result.state); editor.select(null);
      setPicked({ layers: [], segments: result.id ? [result.id] : [] });
      if (name) editor.flash(t.segmentCreated(name));
      return true;
    },
    /** Precompose: the picked layers move into a new segment, which takes their place as one row. */
    group: (name?: string, opts: { fit?: boolean; open?: boolean } = {}) => {
      if (!state) return false;
      const label = name ?? nextSegmentName(state, t.segmentPrefix);
      // Not fitted to its layers: as long as the level it is made in (the film, or the open segment).
      const around = liveScope ? allSegments.find(x => x.id === liveScope) : undefined;
      const span = opts.fit === false ? { in: around?.in ?? 0, out: around?.out ?? duration } : undefined;
      const result = createSegment(state, { layers: pickedLayers, segments: pickedSegments }, liveScope, label, span);
      if (!segAct.done(result, label)) return false;
      if (opts.open && result.id) segAct.enter(result.id);
      return true;
    },
    byShot: (list: ShotSegment[], open = false) => {
      if (!state) return false;
      const result = createShotSegments(state, list, liveScope);
      if (!segAct.done(result, list.find(x => x.layers.length)?.name)) return false;
      if (open && result.id) segAct.enter(result.id);
      return true;
    },
    dissolve: (id: string) => {
      const x = allSegments.find(v => v.id === id); if (!x) return;
      if (state && partOfSegment(state, id)) { editor.flash(t.partNoDissolve, true); return; }
      editor.commit(s => dissolveSegment(s, id)); setPicked({ layers: [], segments: [] }); setOpenComps(v => { const n = new Set(v); n.delete(id); return n; });
      editor.flash(t.segmentDissolved(x.name));
    },
    remove: (id: string) => {
      const x = allSegments.find(v => v.id === id); if (!x) return;
      const part = state ? partOfSegment(state, id) : undefined;
      editor.commit(s => deleteSegment(s, id)); setPicked({ layers: [], segments: [] }); editor.select(null);
      editor.flash(part ? t.partDeleted(part.name) : t.segmentDeleted(x.name), false, true);
    },
    rename: (id: string, name: string) => editor.commit(s => renameSegment(s, id, name)),
    /** Double-click does what a click does: the segment opens in place (no tab, no other view). */
    enter: (id: string) => { setOpenComps(v => new Set(v).add(id)); setSegMenu(null); },
    pick: (id: string, add: boolean) => {
      editor.select(add ? editor.selected : null);
      setPicked(p => add ? { ...p, segments: p.segments.includes(id) ? p.segments.filter(x => x !== id) : [...p.segments, id] } : { layers: [], segments: [id] });
    },
  };
  const clipAct = {
    place: (v: AssetVideo, at: number, track = DEFAULT_VIDEO_TRACK) => {
      if (!state) return;
      if (trackOfId(track)?.locked) { editor.flash(t.trackLocked); return; }
      const result = addClip(state, v.path, Math.max(0, at), v.duration, track);
      if (result.error || !result.id) { editor.flash(result.error ?? t.videoNone, true); return; }
      editor.commit(() => result.state); setSelClip(result.id); editor.select(null);
      editor.flash(t.videoAdded(basename(v.path)));
    },
    split: (id: string) => {
      if (!state) return;
      const result = splitClip(state, id, view.t);
      if (!result.id) { editor.flash(t.videoSplitNone); return; }
      editor.commit(() => result.state); setSelClip(result.id); editor.flash(t.videoSplitDone);
    },
    remove: (id: string) => { editor.commit(s => rippleDelete(s, id)); setSelClip(null); editor.flash(t.videoDeleted, false, true); },
    volume: (id: string, v: number) => editor.commit(s => setClipVolume(s, id, v)),
    importFiles: async (files: File[], at?: number, track = DEFAULT_VIDEO_TRACK) => {
      for (const file of files) {
        setBusy(t.videoImporting(file.name));
        try { const v = await media.upload(file); editor.flash(t.videoImported(basename(v.path))); if (at !== undefined) { clipAct.place(v, at, track); at += v.duration; } }
        catch (error) { editor.flash(t.videoImportFailed(error instanceof Error ? error.message : String(error)), true); }
      }
      setBusy(null);
    },
  };
  const soundAct = {
    /** Upload each sound into assets/ and lay it on the timeline from `at`, one after another. */
    importFiles: async (files: File[], at: number, track?: string) => {
      if (!vid) { editor.flash(t.soundNeedsTracks, true); return; }
      if (track && trackOfId(track)?.locked) { editor.flash(t.trackLocked); return; }
      for (const file of files) {
        setBusy(t.videoImporting(file.name));
        try {
          const [length, response] = await Promise.all([soundLength(file), fetch(apiPath(`assets?name=${encodeURIComponent(file.name)}`), { method: 'POST', headers: { 'content-type': 'application/octet-stream', ...projectHeaders(snapshot.projectDir) }, body: file })]);
          const { path } = await readApiResponse<{ path: string }>(response);
          if (!length) throw new Error(t.soundUnreadable(file.name));
          let made: ReturnType<typeof addSound> | undefined;
          editor.commit(s => { made = addSound(s, trackNames, path, at, length, track); return made.state; });
          if (made?.error) throw new Error(made.error);
          setSelSound(made?.id ?? null); setSelClip(null); editor.select(null);
          editor.flash(t.soundAdded(basename(path)), false, true);
          at += length;
        } catch (error) { editor.flash(t.videoImportFailed(error instanceof Error ? error.message : String(error)), true); }
      }
      setBusy(null);
    },
    remove: (id: string) => { editor.commit(s => removeSound(s, id)); setSelSound(null); editor.flash(t.soundDeleted, false, true); },
  };
  const startClipDrag = (e: ReactPointerEvent<HTMLElement>, c: VideoClip, mode: 'move' | 'in' | 'out') => {
    if (e.button !== 0 || !state) return;
    e.stopPropagation(); setVMenu(null); setSelClip(c.id); editor.select(null); setPicked({ layers: [], segments: [] });
    if (trackOfId(c.track || DEFAULT_VIDEO_TRACK)?.locked) { editor.flash(t.trackLocked); return; }
    e.currentTarget.setPointerCapture(e.pointerId);
    vDrag.current = { id: c.id, mode, x0: e.clientX, before: state, clip: c };
  };
  const moveClipDrag = (e: ReactPointerEvent<HTMLElement>) => {
    const d = vDrag.current; if (!d || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
    e.stopPropagation();
    const sp = secondsPerPx(), dt = (e.clientX - d.x0) * sp, c = d.clip, length = c.to - c.from;
    const edges = clipsOf(d.before).filter(x => x.id !== c.id && x.track === c.track).flatMap(x => [x.start, x.start + x.to - x.from]);
    const targets = e.metaKey || e.ctrlKey || !settings.snapping ? [] : [...snapTargets(d.before, '', duration, view.t, beats), ...edges.map(t => ({ t, kind: 'edge' as const }))];
    let hit: ReturnType<typeof snap>, next: TimelineState;
    if (d.mode === 'move') { hit = snap([c.start + dt, c.start + length + dt], targets, SNAP_PX * sp); next = moveClip(d.before, c.id, c.start + dt + (hit?.shift ?? 0)); }
    else { const edge = (d.mode === 'in' ? c.start : c.start + length) + dt; hit = snap([edge], targets, SNAP_PX * sp); next = trimClip(d.before, c.id, d.mode, edge + (hit?.shift ?? 0), sourceLength(c.file)); }
    setGuide(hit?.target ?? null);
    editor.preview(next);
  };
  const endClipDrag = (e: ReactPointerEvent<HTMLElement>) => {
    const d = vDrag.current; if (!d) return;
    e.stopPropagation(); vDrag.current = null; setGuide(null);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    editor.endDrag(d.before);
  };
  const clipDragProps = (c: VideoClip, mode: 'move' | 'in' | 'out') => ({ onPointerDown: (e: ReactPointerEvent<HTMLElement>) => startClipDrag(e, c, mode), onPointerMove: moveClipDrag, onPointerUp: endClipDrag, onPointerCancel: endClipDrag });
  const videoLaneDrop = (track: string) => ({
    onDragOver: (e: React.DragEvent) => {
      const types = [...e.dataTransfer.types];
      if (!types.includes(VIDEO_DRAG) && !types.includes('Files')) return;
      e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = 'copy'; setVideoDrop(track);
    },
    onDragLeave: (e: React.DragEvent) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setVideoDrop(null); },
    onDrop: (e: React.DragEvent) => {
      setVideoDrop(null);
      const raw = e.dataTransfer.getData(VIDEO_DRAG), files = videoFiles(e.dataTransfer.files);
      if (!raw && !files.length) return;
      e.preventDefault(); e.stopPropagation();
      if (trackOfId(track)?.locked) { editor.flash(t.trackLocked); return; }
      const time = at(e.clientX);
      if (raw) clipAct.place(JSON.parse(raw) as AssetVideo, time, track); else void clipAct.importFiles(files, time, track);
    },
  });
  useEffect(() => {
    if (!vMenu) return;
    const close = (e: PointerEvent) => { if (!(e.target as HTMLElement).closest('.layer-menu')) setVMenu(null); };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [vMenu]);
  const volBefore = useRef<TimelineState | null>(null);
  const menuClipV = vMenu ? videoClips.find(c => c.id === vMenu.id) : undefined;

  /** A click on a layer: with ⌘ or ⇧ (segments on) it joins or leaves the picked set; otherwise it is the selection. */
  const pickLayer = (id: string, add: boolean) => {
    setSelClip(null);
    if (seg && add) {
      const current = new Set(pickedLayers);
      if (current.has(id)) current.delete(id); else current.add(id);
      editor.select(current.has(id) ? id : [...current].at(-1) ?? null);
      setPicked(p => ({ ...p, layers: [...current] }));
      return;
    }
    setPicked({ layers: [], segments: [] });
    editor.select(editor.selected === id ? null : id);
  };

  // Layer shortcuts; playback keys stay with usePlayerShortcuts.
  useKeydown(e => {
    // The shortcuts sheet is a modal of its own: Esc or ? closes it, everything else waits.
    if (keysOpen && (e.key === 'Escape' || e.key === '?')) { e.preventDefault(); setKeysOpen(false); return; }
    if (ignoreKey(e)) return;
    const target = e.target as HTMLElement | null;
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.code === 'KeyZ') { e.preventDefault(); const done = e.shiftKey ? editor.redo() : editor.undo(); editor.flash(done ? (e.shiftKey ? t.toastRedo : t.toastUndo) : t.toastNothing); return; }
    if (e.key === '?' || (e.shiftKey && e.code === 'Slash')) { e.preventDefault(); setKeysOpen(v => !v); return; }
    // Esc closes a menu first, then leaves the segment the timeline is in, then lets go of the selected layer.
    if (e.key === 'Escape') {
      if (menu || trMenu || segMenu || vMenu || trackMenu || addMenu || shotMenu) { setMenu(null); setTrMenu(null); setSegMenu(null); setVMenu(null); setTrackMenu(null); setAddMenu(null); setShotMenu(null); }
      else if (crumbs.length) { setScope(crumbs.at(-2)?.id ?? null); setPicked({ layers: [], segments: [] }); editor.select(null); }
      else { editor.select(null); setPicked({ layers: [], segments: [] }); setSelClip(null); setSelSound(null); editor.selectTransition(null); editor.selectCaption(null); editor.selectShot(null); }
      return;
    }
    if (vid && selSound && !mod && !e.altKey && (e.code === 'Delete' || e.code === 'Backspace')) { e.preventDefault(); soundAct.remove(selSound); return; }
    if (vid && selClip && !mod && !e.altKey && (e.code === 'KeyS' || e.code === 'Delete' || e.code === 'Backspace')) {
      e.preventDefault();
      if (e.code === 'KeyS') clipAct.split(selClip); else clipAct.remove(selClip);
      return;
    }
    if (seg && mod && e.code === 'KeyG') {
      e.preventDefault();
      if (!e.shiftKey && editor.shots.length) { shotAct.merge(); return; }
      if (e.shiftKey) { const id = selectedSeg ?? (pickedSegments.length ? pickedSegments.at(-1)! : null); if (id) segAct.dissolve(id); else editor.flash(t.segmentEmpty); }
      else segAct.group();
      return;
    }
    if (!mod && !e.altKey && e.code === 'KeyT') { e.preventDefault(); capAct.add(); return; }
    if (editor.caption && !editor.caption.startsWith(SCENE_CAPTION) && !mod && (e.code === 'Delete' || e.code === 'Backspace')) { e.preventDefault(); capAct.remove(editor.caption); return; }
    if (editor.caption && !editor.caption.startsWith(SCENE_CAPTION) && !mod && e.code === 'Enter') { if (target?.closest('button')) return; e.preventDefault(); setCapEdit({ id: editor.caption, at: 0 }); return; }
    const l = selected; if (!l) return;
    if (mod && e.code === 'KeyD') { e.preventDefault(); act.duplicate(l); return; }
    if (mod || e.altKey) return;
    if (e.code === 'Comma' || e.code === 'Period') { e.preventDefault(); act.nudge(l, (e.code === 'Comma' ? -1 : 1) * (e.shiftKey ? beatLength : frame)); }
    else if (e.code === 'BracketLeft' || e.code === 'BracketRight') { e.preventDefault(); act.trimTo(l, e.code === 'BracketLeft' ? 'in' : 'out'); }
    else if (e.code === 'KeyH' && !sequence) { e.preventDefault(); act.hide(l); }
    else if (e.code === 'Enter') { if (target?.closest('button')) return; e.preventDefault(); setRenaming(l.id); }
    else if (/^Digit[1-6]$/.test(e.code)) { e.preventDefault(); act.motion(l, e.shiftKey ? 'exit' : 'enter', MOTIONS[Number(e.code.slice(5)) - 1]!); }
  }, { enabled: layered });
  useEffect(() => {
    if (!segMenu) return;
    const close = (e: PointerEvent) => { if (!(e.target as HTMLElement).closest('.layer-menu')) setSegMenu(null); };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [segMenu]);
  useEffect(() => {
    if (!menu) return;
    const close = (e: PointerEvent) => { if (!(e.target as HTMLElement).closest('.layer-menu')) setMenu(null); };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [menu]);

  // ---------------------------------------------------------------- dragging layers
  const startDrag = (e: ReactPointerEvent<HTMLElement>, l: TimelineLayer, mode: Drag['mode']) => {
    if (e.button !== 0 || !state) return;
    e.stopPropagation();
    if (seg && mode === 'move' && (e.metaKey || e.ctrlKey || e.shiftKey)) { pickLayer(l.id, true); return; }
    if (!pickedLayers.includes(l.id) || pickedLayers.length < 2) setPicked({ layers: [], segments: [] });
    editor.select(l.id); setMenu(null);
    if (animLocked) { editor.flash(t.trackLocked); return; }
    if (l.locked) { editor.flash(t.toastLocked); return; }
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { id: l.id, mode, x0: e.clientX, before: state, layer: l };
  };
  const moveDrag = (e: ReactPointerEvent<HTMLElement>) => {
    const d = drag.current; if (!d || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
    e.stopPropagation();
    const sp = secondsPerPx(), dt = (e.clientX - d.x0) * sp, l = d.layer;
    const targets = e.metaKey || e.ctrlKey || !settings.snapping ? [] : snapTargets(d.before, l.id, duration, view.t, beats);
    let next: TimelineState, hit: ReturnType<typeof snap>;
    if (sequence && d.mode === 'move') {
      // In a sequence, moving a shot slides it between its neighbours; only those two give or take time.
      hit = snap([l.in + dt, l.out + dt], targets.filter(x => x.kind !== 'edge'), SNAP_PX * sp);
      next = slideSequence(d.before, l.id, l.in + dt + (hit?.shift ?? 0));
    } else if (sequence) {
      // Each end is the boundary with the neighbour on that side.
      const mode = d.mode as 'in' | 'out', edge = (mode === 'in' ? l.in : l.out) + dt;
      hit = snap([edge], targets.filter(x => x.kind !== 'edge'), SNAP_PX * sp);
      next = trimSequence(d.before, l.id, mode, edge + (hit?.shift ?? 0));
    } else if (d.mode === 'move') {
      hit = snap([l.in + dt, l.out + dt], targets, SNAP_PX * sp);
      next = moveLayer(d.before, l.id, l.in + dt + (hit?.shift ?? 0), duration, declared(l));
    } else {
      const edge = (d.mode === 'in' ? l.in : l.out) + dt;
      hit = snap([edge], targets, SNAP_PX * sp);
      next = trimLayer(d.before, l.id, d.mode, edge + (hit?.shift ?? 0), duration, declared(l));
    }
    setGuide(hit?.target ?? null);
    editor.preview(next);
  };
  const endDrag = (e: ReactPointerEvent<HTMLElement>) => {
    const d = drag.current; if (!d) return;
    e.stopPropagation();
    drag.current = null; setGuide(null);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    editor.endDrag(d.before);
  };
  const dragProps = (l: TimelineLayer, mode: Drag['mode']) => ({ onPointerDown: (e: ReactPointerEvent<HTMLElement>) => startDrag(e, l, mode), onPointerMove: moveDrag, onPointerUp: endDrag, onPointerCancel: endDrag });

  const startSegDrag = (e: ReactPointerEvent<HTMLElement>, x: Segment, mode: SegDrag['mode']) => {
    if (e.button !== 0 || !state) return;
    e.stopPropagation(); setSegMenu(null);
    if (mode === 'move' && (e.metaKey || e.ctrlKey || e.shiftKey)) { segAct.pick(x.id, true); return; }
    segAct.pick(x.id, false);
    if (animLocked) { editor.flash(t.trackLocked); return; }
    if (lockedIn(state, x.id).length) { editor.flash(t.segmentLocked); return; }
    e.currentTarget.setPointerCapture(e.pointerId);
    segDrag.current = { id: x.id, mode, x0: e.clientX, before: state, seg: x };
  };
  const moveSegDrag = (e: ReactPointerEvent<HTMLElement>) => {
    const d = segDrag.current; if (!d || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
    e.stopPropagation();
    const sp = secondsPerPx(), dt = (e.clientX - d.x0) * sp, x = d.seg;
    const inside = new Set(x.layers);
    const targets = e.metaKey || e.ctrlKey || !settings.snapping ? [] : snapTargets({ ...d.before, layers: d.before.layers.filter(l => !inside.has(l.id)) }, '', duration, view.t, beats);
    let next: TimelineState, hit: ReturnType<typeof snap>;
    if (d.mode === 'move') {
      hit = snap([x.in + dt, x.out + dt], targets, SNAP_PX * sp);
      next = moveSegment(d.before, x.id, x.in + dt + (hit?.shift ?? 0), duration, declared);
    } else {
      const edge = (d.mode === 'in' ? x.in : x.out) + dt;
      hit = snap([edge], targets, SNAP_PX * sp);
      next = trimSegment(d.before, x.id, d.mode, edge + (hit?.shift ?? 0), duration, declared);
    }
    setGuide(hit?.target ?? null);
    editor.preview(next);
  };
  const endSegDrag = (e: ReactPointerEvent<HTMLElement>) => {
    const d = segDrag.current; if (!d) return;
    e.stopPropagation();
    segDrag.current = null; setGuide(null); segDragged.current = Math.abs(e.clientX - d.x0) > 3;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    editor.endDrag(d.before);
  };
  const segDragProps = (x: Segment, mode: SegDrag['mode']) => ({ onPointerDown: (e: ReactPointerEvent<HTMLElement>) => startSegDrag(e, x, mode), onPointerMove: moveSegDrag, onPointerUp: endSegDrag, onPointerCancel: endSegDrag });
  const openSegMenu = (e: ReactMouseEvent, x: Segment) => { e.preventDefault(); e.stopPropagation(); segAct.pick(x.id, false); setSegMenu({ id: x.id, x: e.clientX, y: e.clientY }); };
  const menuSeg = segMenu ? allSegments.find(x => x.id === segMenu.id) : undefined;
  // A component's own segment is the component: it cannot be dissolved, and deleting it deletes the component.
  const menuPart = menuSeg && state ? partOfSegment(state, menuSeg.id) : undefined;
  const deleting = confirmDelete ? allSegments.find(x => x.id === confirmDelete) : undefined;

  const rowHeight = () => (names.current?.querySelector('li.layer') as HTMLElement | null)?.getBoundingClientRect().height ?? 40;
  // Layers reorder within the rows they are shown in: over the video, or under it (the background) when tracks are on.
  const groupOf = (id: string) => (vid ? shown.filter(x => underRun.has(x.id) === underRun.has(id)) : shown).map(x => x.id);
  const startReorder = (e: ReactPointerEvent<HTMLElement>, l: TimelineLayer) => {
    if (e.button !== 0 || !state || renaming) return;
    if (animLocked) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const group = groupOf(l.id), from = group.indexOf(l.id);
    setReorder({ id: l.id, y0: e.clientY, from, to: from, moved: false, group });
  };
  const moveReorder = (e: ReactPointerEvent<HTMLElement>) => {
    if (!reorder || !state || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
    const dy = e.clientY - reorder.y0;
    if (!reorder.moved && Math.abs(dy) < 4) return;
    const to = Math.min(reorder.group.length - 1, Math.max(0, reorder.from + Math.round(dy / rowHeight())));
    if (to !== reorder.to || !reorder.moved) setReorder({ ...reorder, to, moved: true });
  };
  const endReorder = (e: ReactPointerEvent<HTMLElement>) => {
    const r = reorder; if (!r) return;
    setReorder(null);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    // The rows shown may be a part of the stack (inside a segment): move to where the row it lands on is.
    const to = state ? state.layers.findIndex(x => x.id === r.group[r.to]) : -1;
    if (r.moved && r.to !== r.from && to >= 0) { editor.commit(s => sequence ? reorderSequence(s, r.id, to) : reorderLayer(s, r.id, to)); editor.select(r.id); }
  };
  const reorderProps = (l: TimelineLayer) => ({ onPointerDown: (e: ReactPointerEvent<HTMLElement>) => startReorder(e, l), onPointerMove: moveReorder, onPointerUp: endReorder, onPointerCancel: endReorder });
  const shiftOf = (id: string) => {
    if (!reorder?.moved) return 0;
    const { from, to } = reorder, index = reorder.group.indexOf(id);
    if (index < 0) return 0;
    if (index === from) return to - from;
    if (from < to && index > from && index <= to) return -1;
    if (from > to && index < from && index >= to) return 1;
    return 0;
  };

  const startSpan = (e: ReactPointerEvent<HTMLElement>, index: number, mode: 'move' | 'in' | 'out') => {
    if (e.button !== 0) return;
    e.stopPropagation(); setTrMenu(null); editor.selectTransition(index);
    e.currentTarget.setPointerCapture(e.pointerId);
    span.current = { index, mode, x0: e.clientX, trs: structuredClone(snapshot.project?.review.transitions ?? []) };
  };
  const moveSpan = (e: ReactPointerEvent<HTMLElement>) => {
    const d = span.current; if (!d || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
    e.stopPropagation();
    const sp = secondsPerPx(), dt = (e.clientX - d.x0) * sp, r = (v: number) => Math.round(v * 1000) / 1000;
    const targets = e.metaKey || e.ctrlKey || !settings.snapping ? [] : [{ t: view.t, kind: 'playhead' as const }, ...beats.map(b => ({ t: b.t, kind: b.bar ? 'bar' as const : 'beat' as const }))];
    const tr = d.trs[d.index]!, length = tr.end - tr.start;
    const edge = d.mode === 'in' ? tr.start + dt : d.mode === 'out' ? tr.end + dt : tr.start + dt;
    const hit = snap(d.mode === 'move' ? [edge, edge + length] : [edge], targets, SNAP_PX * sp);
    const v = edge + (hit?.shift ?? 0);
    const next = d.mode === 'move' ? { ...tr, start: r(Math.min(Math.max(0, v), duration - length)), end: r(Math.min(Math.max(0, v), duration - length) + length) }
      : d.mode === 'in' ? { ...tr, start: r(Math.min(Math.max(0, v), tr.end - .1)) } : { ...tr, end: r(Math.max(Math.min(duration, v), tr.start + .1)) };
    setGuide(hit?.target ?? null);
    setTrs(d.trs.map((x, i) => i === d.index ? next : x));
  };
  const endSpan = (e: ReactPointerEvent<HTMLElement>) => {
    const d = span.current; if (!d) return;
    e.stopPropagation(); span.current = null; setGuide(null);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    if (trs && JSON.stringify(trs) !== JSON.stringify(d.trs)) {
      // Transitions are saved in mografy.json, not timeline.json: ⌘Z still undoes the change, in turn with the rest.
      const before = d.trs, after = trs, put = (list: Transition[]) => { setTrs(list); void onTransitions(list).catch((error: Error) => { setTrs(null); editor.flash(error.message, true); }); };
      put(after);
      editor.record({ undo: () => put(before), redo: () => put(after) });
    }
  };
  const spanProps = (index: number, mode: 'move' | 'in' | 'out') => ({ onPointerDown: (e: ReactPointerEvent<HTMLElement>) => startSpan(e, index, mode), onPointerMove: moveSpan, onPointerUp: endSpan, onPointerCancel: endSpan });
  useEffect(() => {
    if (!trMenu) return;
    const close = (e: PointerEvent) => { if (!(e.target as HTMLElement).closest('.layer-menu')) setTrMenu(null); };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [trMenu]);

  // ---------------------------------------------------------------- the subtitle row (captions in the timeline file)
  const captions = captionsOf(state);
  // The subtitle being typed in: an existing one, or a new one at `at` that is saved once it has text.
  const [capEdit, setCapEdit] = useState<{ id: string | null; at: number; caret?: number } | null>(null);
  useEffect(() => { setCapEdit(null); }, [snapshot.projectDir]);
  const capDrag = useRef<{ id: string; mode: 'move' | 'in' | 'out'; x0: number; c: Caption; before: TimelineState; moved: boolean } | null>(null);
  // The scene's own subtitles (parameters with the subtitle role), shown as hollow boxes where their layers play.
  const sceneSubs = useMemo(() => Object.entries(snapshot.scene?.params ?? {}).filter(([, d]) => d.type === 'string' && d.role === 'subtitle').flatMap(([id, d]) => {
    const l = state?.layers.find(x => x.base === x.id && x.subtitles.includes(id)) ?? state?.layers.find(x => x.subtitles.includes(id));
    return l ? [{ id, layer: l.id, in: l.in, out: l.out, text: String(snapshot.project?.params?.[id] ?? d.default) }] : [];
  }), [snapshot.scene?.params, snapshot.project?.params, state?.layers]);
  /** The shot a time falls in, for a pasted list of lines. */
  const shotSpan = (time: number) => { const m = markers.find(x => time >= x.start - 1e-6 && time < x.end - 1e-6) ?? markers.at(-1); return m ? { in: m.start, out: m.end } : { in: 0, out: duration }; };
  const capAct = {
    /** T or the transport's button: a new subtitle at the playhead, typed in at once. */
    add: (where?: number) => {
      if (!state) { editor.flash(t.clipLayersOnly, true); return; }
      const at = Math.round((where ?? view.t) * 1e4) / 1e4, inside = captions.find(c => at >= c.in && at < c.out);
      if (inside) { editor.selectCaption(inside.id); setCapEdit({ id: inside.id, at: inside.in }); return; }
      if (captions.some(c => c.in > at && c.in - at < frame) || duration - at < frame) { editor.flash(t.captionNoRoom, true); return; }
      editor.selectCaption(null); setCapEdit({ id: null, at });
    },
    remove: (id: string) => { const r = state ? deleteCaption(state, id) : null; if (!r || r.error) return; editor.commit(() => r.state); editor.selectCaption(null); editor.flash(t.captionDeleted, false, true); },
    /** Save what was typed: a new subtitle is added, an emptied one removed. */
    save: (text: string) => {
      const e = capEdit; setCapEdit(null); if (!e || !state) return;
      const v = text.trim();
      if (e.id === null) { if (!v) return; const r = addCaption(state, e.at, duration, v); if (r.error) { editor.flash(r.error, true); return; } editor.commit(() => r.state); if (r.id) editor.selectCaption(r.id); return; }
      const c = captions.find(x => x.id === e.id); if (!c || c.text === v) return;
      if (!v) { capAct.remove(c.id); return; }
      const r = setCaption(state, c.id, { text: v }); if (!r.error) editor.commit(() => r.state);
    },
    /** Enter: the text after the caret becomes the next subtitle, which is typed in next. */
    split: (text: string, caret: number) => {
      const e = capEdit; if (!e || !state) return;
      let s = state, id = e.id;
      if (id === null) { const r = addCaption(s, e.at, duration, text); if (r.error || !r.id) { capAct.save(text); return; } s = r.state; id = r.id; }
      const r = splitCaption(s, id, text, caret);
      if (r.error || !r.id) { capAct.save(text); return; }
      editor.commit(() => r.state); editor.selectCaption(r.id); setCapEdit({ id: r.id, at: 0, caret: 0 });
    },
    /** Several lines pasted: one subtitle per line across the shot being typed in. */
    paste: (lines: string[]) => {
      const e = capEdit; if (!e || !state) return;
      const r = pasteCaptions(state, lines, shotSpan(e.id === null ? e.at : captions.find(c => c.id === e.id)?.in ?? e.at));
      setCapEdit(null);
      if (r.error) { editor.flash(r.error, true); return; }
      editor.commit(() => r.state); editor.flash(t.captionPasted(lines.filter(x => x.trim()).length));
    },
  };
  // The transport's subtitle button.
  useEffect(() => { if (editor.ask?.what === 'caption') capAct.add(editor.ask.at); }, [editor.ask]); // eslint-disable-line react-hooks/exhaustive-deps
  // ⌘K finds the names column's menu items too.
  useEffect(() => {
    const what = editor.ask?.what;
    if (what === 'expand' && editor.ask?.id) segAct.enter(editor.ask.id);
    else if (what === 'shy') setHideShy(!hideShy);
    else if (what === 'keys') setKeysOpen(true);
    else if (what === 'track-video' || what === 'track-audio' || what === 'track-anim') { if (vid) trackAct.add(what.slice(6) as 'video' | 'audio' | 'anim'); }
  }, [editor.ask]); // eslint-disable-line react-hooks/exhaustive-deps
  const capProps = (c: Caption, mode: 'move' | 'in' | 'out') => ({
    onPointerDown: (e: ReactPointerEvent<HTMLElement>) => {
      if (e.button !== 0 || !state || capEdit?.id === c.id) return;
      e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId);
      capDrag.current = { id: c.id, mode, x0: e.clientX, c, before: state, moved: false };
      editor.selectCaption(c.id); setCapEdit(null);
    },
    onPointerMove: (e: ReactPointerEvent<HTMLElement>) => {
      const d = capDrag.current; if (!d || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
      e.stopPropagation();
      if (!d.moved && Math.abs(e.clientX - d.x0) < 3) return;
      d.moved = true;
      const sp = secondsPerPx(), dt = (e.clientX - d.x0) * sp, r = (v: number) => Math.round(v * 1e4) / 1e4, len = d.c.out - d.c.in;
      const targets = e.metaKey || e.ctrlKey || !settings.snapping ? [] : [{ t: view.t, kind: 'playhead' as const }, ...markers.map(m => ({ t: m.start, kind: 'edge' as const })), ...captions.filter(x => x.id !== d.id).flatMap(x => [{ t: x.in, kind: 'edge' as const }, { t: x.out, kind: 'edge' as const }])];
      const edge = d.mode === 'out' ? d.c.out + dt : d.c.in + dt;
      const hit = snap(d.mode === 'move' ? [edge, edge + len] : [edge], targets, SNAP_PX * sp), v = edge + (hit?.shift ?? 0);
      const change = d.mode === 'move' ? { in: r(Math.min(Math.max(0, v), duration - len)), out: r(Math.min(Math.max(0, v), duration - len) + len) }
        : d.mode === 'in' ? { in: r(Math.min(Math.max(0, v), d.c.out - frame)) } : { out: r(Math.max(Math.min(duration, v), d.c.in + frame)) };
      setGuide(hit?.target ?? null);
      const next = setCaption(d.before, d.id, change); if (!next.error) editor.preview(next.state);
    },
    onPointerUp: (e: ReactPointerEvent<HTMLElement>) => {
      const d = capDrag.current; capDrag.current = null; setGuide(null); if (!d) return;
      if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
      if (d.moved) editor.endDrag(d.before);
      else if (view.t < c.in || view.t >= c.out) onSeek(c.in);
    },
    onPointerCancel: () => { const d = capDrag.current; capDrag.current = null; setGuide(null); if (d?.moved) editor.endDrag(d.before); },
  });
  const capInput = (initial: string, caret?: number) => <input className="cap-input" autoFocus defaultValue={initial} aria-label={t.captionText} maxLength={500}
    ref={el => { if (el && caret !== undefined && document.activeElement === el && el.dataset.placed !== '1') { el.dataset.placed = '1'; el.setSelectionRange(caret, caret); } }}
    onPointerDown={e => e.stopPropagation()} onDoubleClick={e => e.stopPropagation()}
    onKeyDown={e => {
      e.stopPropagation();
      const el = e.currentTarget;
      if (e.key === 'Escape') { e.preventDefault(); setCapEdit(null); }
      else if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
        e.preventDefault();
        const caret = el.selectionStart ?? el.value.length;
        if (caret > 0 && caret < el.value.length && el.value.slice(0, caret).trim() && el.value.slice(caret).trim()) capAct.split(el.value, caret); else capAct.save(el.value);
      }
    }}
    onPaste={e => { const text = e.clipboardData.getData('text'); if (/\r?\n/.test(text.trim())) { e.preventDefault(); capAct.paste(text.split(/\r?\n/)); } }}
    onBlur={e => { if (capEdit) capAct.save(e.currentTarget.value); }} />;
  const captionRow = (): Row[] => state ? [{
    name: <li key="captions" className="captions" title={`${t.captionRow} · ${t.captionCount(captions.length + sceneSubs.length)} · ${t.captionRowHint}`}><span>{t.captionRow}</span></li>,
    lane: <div key="captions" className="tl-row caption-lane" onDoubleClick={e => { if ((e.target as HTMLElement).closest('.solid')) return; const time = at(e.clientX); onSeek(time); if (!captions.some(c => time >= c.in && time < c.out)) setCapEdit({ id: null, at: Math.round(time * 1e4) / 1e4 }); }}>
      {!captions.length && !sceneSubs.length && !capEdit ? <span className="cap-empty">{t.captionEmptyHint}</span> : null}
      {sceneSubs.map(x => <div key={`s-${x.id}`} className={`solid cap scene ${editor.caption === SCENE_CAPTION + x.id ? 'current' : ''}`} data-param-caption={x.id} style={{ left: pct(x.in), width: pct(x.out - x.in) }} title={`${t.captionScene} · ${x.text}`}
        onPointerDown={e => { if (e.button !== 0) return; e.stopPropagation(); editor.selectCaption(SCENE_CAPTION + x.id); onSeek(x.in); }}><span>{x.text}</span></div>)}
      {captions.map(c => {
        const editing = capEdit?.id === c.id;
        return <div key={c.id} className={`solid cap ${editor.caption === c.id ? 'current' : ''} ${editing ? 'editing' : ''}`} data-caption={c.id} style={{ left: pct(c.in), width: pct(c.out - c.in) }}
          title={`${c.text} · ${c.in.toFixed(2)}–${c.out.toFixed(2)}s · ${t.captionHint}`} {...capProps(c, 'move')}
          onDoubleClick={e => { e.stopPropagation(); editor.selectCaption(c.id); setCapEdit({ id: c.id, at: c.in }); }}
          onContextMenu={e => { e.preventDefault(); capAct.remove(c.id); }}>
          {editing ? capInput(c.text, capEdit.caret) : <span>{c.text}</span>}
          {editing ? null : <><b className="handle in" {...capProps(c, 'in')} /><b className="handle out" {...capProps(c, 'out')} /></>}
        </div>;
      })}
      {capEdit && capEdit.id === null ? <div className="solid cap current editing" style={{ left: pct(capEdit.at), width: pct(Math.max(frame, Math.min(capEdit.at + 2, duration, captions.find(c => c.in > capEdit.at)?.in ?? Infinity) - capEdit.at)) }}>{capInput('')}</div> : null}
    </div>,
  }] : [];

  const scrub = {
    onPointerDown: (e: ReactPointerEvent<HTMLDivElement>) => {
      if (e.button !== 0) return;
      // A click on empty track space seeks and lets go of the selected layer.
      if (!(e.target as HTMLElement).closest('.solid')) { editor.select(null); setPicked({ layers: [], segments: [] }); setSelClip(null); setSelSound(null); editor.selectTransition(null); editor.selectCaption(null); editor.selectShot(null); }
      e.currentTarget.setPointerCapture(e.pointerId); onSeek(at(e.clientX));
    },
    onPointerMove: (e: ReactPointerEvent<HTMLDivElement>) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) onSeek(at(e.clientX)); },
  };
  // ---------------------------------------------------------------- motion clips (.mografy placed on the film)
  const clips = state?.edits.clips ?? [];
  const clipLengths = useClipLengths(clips, snapshot.projectDir);
  const [clipMenu, setClipMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const [dropping, setDropping] = useState(false);
  // A drag that ends anywhere (dropped elsewhere, or Esc) puts the empty video row away again.
  useEffect(() => {
    if (!dropping) return;
    const end = () => { setDropping(false); dragDepth.current = 0; };
    window.addEventListener('dragend', end); window.addEventListener('drop', end);
    return () => { window.removeEventListener('dragend', end); window.removeEventListener('drop', end); };
  }, [dropping]);
  const clipDrag = useRef<{ id: string; x0: number; start0: number; before: TimelineState } | null>(null);
  const clipProps = (c: Clip) => ({
    onPointerDown: (e: ReactPointerEvent<HTMLElement>) => {
      if (e.button !== 0 || !state) return; e.stopPropagation();
      e.currentTarget.setPointerCapture(e.pointerId);
      clipDrag.current = { id: c.id, x0: e.clientX, start0: c.start, before: state };
    },
    onPointerMove: (e: ReactPointerEvent<HTMLElement>) => {
      const d = clipDrag.current; if (!d) return;
      const start = Math.max(0, Math.min(duration - frame, Math.round((d.start0 + (e.clientX - d.x0) * secondsPerPx()) / frame) * frame));
      editor.preview(withClips(d.before, list => list.map(x => x.id === d.id ? { ...x, start: Number(start.toFixed(4)) } : x)));
    },
    onPointerUp: () => { const d = clipDrag.current; clipDrag.current = null; if (d) editor.endDrag(d.before); },
    onPointerCancel: () => { const d = clipDrag.current; clipDrag.current = null; if (d) editor.endDrag(d.before); },
    onContextMenu: (e: ReactMouseEvent) => { e.preventDefault(); setClipMenu({ id: c.id, x: e.clientX, y: e.clientY }); },
  });
  const dropClip = async (file: File) => {
    if (!state) { editor.flash(t.clipLayersOnly, true); return; }
    try {
      const response = await fetch(apiPath(`clips?name=${encodeURIComponent(file.name)}`), { method: 'POST', headers: { 'content-type': 'application/octet-stream', ...projectHeaders(snapshot.projectDir) }, body: file });
      const { path } = await readApiResponse<{ path: string }>(response);
      const name = file.name.replace(/\.mografy$/i, '').slice(0, 120) || 'Clip';
      const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'clip';
      let id = base, n = 2; while (clips.some(c => c.id === id)) id = `${base}-${n++}`;
      editor.commit(s => withClips(s, list => [...list, { id, file: path, start: Number(view.t.toFixed(4)), x: .55, y: .05, w: .4, h: .4, name }]));
      editor.flash(t.clipAdded(name));
    } catch (error) { editor.flash(t.clipFailed(error instanceof Error ? error.message : String(error)), true); }
  };
  const hasFiles = (e: React.DragEvent) => { const types = [...e.dataTransfer.types]; return types.includes('Files') || types.includes(COMPONENT_DRAG) || types.includes(VIDEO_DRAG); };
  const dragDepth = useRef(0);
  const dropProps = {
    onDragOver: (e: React.DragEvent) => { if (!hasFiles(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; setDropping(true); if (area.current) setDropAt(at(e.clientX)); },
    // Enter and leave come in pairs for every element crossed (rows appear while dragging, and Chromium often gives no
    // relatedTarget or position), so the drag has left the timeline when the count is back to zero.
    onDragEnter: (e: React.DragEvent) => { if (!hasFiles(e)) return; dragDepth.current++; setDropping(true); },
    onDragLeave: (e: React.DragEvent) => { if (!hasFiles(e)) return; dragDepth.current = Math.max(0, dragDepth.current - 1); if (!dragDepth.current) { setDropping(false); setDropAt(null); } },
    onDrop: (e: React.DragEvent) => {
      setDropping(false); setDropAt(null); dragDepth.current = 0;
      // A sound file: a new audio track above the music, with the sound starting where it was dropped.
      const sounds = soundFiles(e.dataTransfer.files);
      if (sounds.length) { e.preventDefault(); void soundAct.importFiles(sounds, area.current ? at(e.clientX) : view.t); return; }
      // A built-in component from the left rail: it becomes a segment holding the component's layer, starting where it was dropped.
      const component = e.dataTransfer.getData(COMPONENT_DRAG);
      if (component) {
        e.preventDefault();
        const { id, name } = JSON.parse(component) as { id: string; name: string };
        if (animLocked) { editor.flash(t.trackLocked); return; }
        void placeComponent(editor, snapshot.projectDir, id, name, area.current ? at(e.clientX) : view.t, duration)
          .then(() => editor.flash(t.railComponentAdded(name)), (error: Error) => editor.flash(t.railComponentFailed(error.message), true));
        return;
      }
      const files = [...e.dataTransfer.files].filter(f => /\.mografy$/i.test(f.name)); if (!files.length) return;
      e.preventDefault(); void files.reduce((p, f) => p.then(() => dropClip(f)), Promise.resolve());
    },
  };
  // The left rail's 分段 tab drives the same segment actions as the timeline's own rows.
  const segRef = useRef({ segAct, allSegments }); segRef.current = { segAct, allSegments };
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<SegmentRequest>).detail, { segAct: act, allSegments: all } = segRef.current;
      if (d.action === 'create') { setSegDialog(true); return; }
      const x = all.find(v => v.id === d.id); if (!x) return;
      if (d.action === 'enter') { act.enter(d.id); return; }
      setScope(x.parent ?? null); act.pick(d.id, false);
      if (d.action === 'menu') setSegMenu({ id: d.id, x: d.x, y: d.y });
    };
    window.addEventListener(SEGMENT_EVENT, on);
    return () => window.removeEventListener(SEGMENT_EVENT, on);
  }, []);
  useEffect(() => {
    if (!clipMenu) return;
    const close = (e: PointerEvent) => { if (!(e.target as HTMLElement).closest('.layer-menu')) setClipMenu(null); };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [clipMenu]);
  const menuClip = clipMenu ? clips.find(c => c.id === clipMenu.id) : undefined;

  // ---------------------------------------------------------------- track actions
  const trackAct = {
    done: (r: { state: TimelineState; error?: string | undefined }, message?: string) => {
      if (r.error) { editor.flash(r.error === 'keep' ? t.trackBase : r.error, true); return false; }
      if (r.state !== state) editor.commit(() => r.state);
      if (message) editor.flash(message);
      return true;
    },
    add: (kind: TrackKind) => {
      setAddMenu(null); if (!state) return;
      const r = addTrack(state, trackNames, kind), made = r.state.edits.tracks?.find(x => x.id === r.id);
      trackAct.done(r, made ? t.trackAdded(made.name) : undefined);
    },
    toggle: (tr: EditTrack, key: 'hidden' | 'muted' | 'locked') => { if (state) trackAct.done(setTrack(state, trackNames, tr.id, { [key]: !tr[key] })); },
    layout: (tr: EditTrack, layout: TrackLayout) => { if (state) trackAct.done(setTrack(state, trackNames, tr.id, { layout })); },
    /** Delete a track: at once when it is empty, after asking when it holds clips. */
    remove: (tr: EditTrack) => {
      setTrackMenu(null); if (!state) return;
      if (!canDeleteTrack(trackList, tr.id)) { editor.flash(t.trackBase, true); return; }
      if (tr.locked) { editor.flash(t.trackLocked); return; }
      if (clipsOnTrack(state, tr.id).length) { setConfirmTrack(tr.id); return; }
      trackAct.removeNow(tr.id);
    },
    removeNow: (id: string) => {
      const tr = trackOfId(id); setConfirmTrack(null); if (!state || !tr) return;
      if (trackAct.done(deleteTrack(state, trackNames, id), t.trackDeleted(tr.name))) setSelClip(null);
    },
    under: (l: TimelineLayer, below: boolean) => {
      if (!state) return;
      if (animLocked) { editor.flash(t.trackLocked); return; }
      trackAct.done(setUnder(state, trackNames, l.id, below, duration), below ? t.trackUnderDone(l.name) : t.trackOverDone(l.name));
    },
  };
  // Drag a track's header to reorder: it lands on the track under the pointer.
  const trackDragProps = (tr: EditTrack) => ({
    onPointerDown: (e: ReactPointerEvent<HTMLElement>) => {
      if (e.button !== 0) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      setTrackDrag({ id: tr.id, y0: e.clientY, to: trackList.indexOf(tr), moved: false });
    },
    onPointerMove: (e: ReactPointerEvent<HTMLElement>) => {
      const d = trackDrag; if (!d || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
      if (!d.moved && Math.abs(e.clientY - d.y0) < 4) return;
      // Near the top or bottom of the timeline, scroll it, so a header can travel past a long animation track.
      const body = names.current?.closest<HTMLElement>('.tl-body');
      if (body) { const r = body.getBoundingClientRect(), edge = 36; if (e.clientY < r.top + edge) body.scrollTop -= 14; else if (e.clientY > r.bottom - edge) body.scrollTop += 14; }
      let to = d.to;
      for (const el of names.current?.querySelectorAll<HTMLElement>('[data-track]') ?? []) {
        const r = el.getBoundingClientRect();
        if (e.clientY >= r.top && e.clientY < r.bottom) { const i = trackList.findIndex(x => x.id === el.dataset.track); if (i >= 0) to = i; break; }
      }
      if (to !== d.to || !d.moved) setTrackDrag({ ...d, to, moved: true });
    },
    onPointerUp: (e: ReactPointerEvent<HTMLElement>) => {
      const d = trackDrag; setTrackDrag(null);
      if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
      if (d?.moved && state && d.to !== trackList.findIndex(x => x.id === d.id)) trackAct.done(reorderTrack(state, trackNames, d.id, d.to));
    },
    onPointerCancel: () => setTrackDrag(null),
  });
  // Drag a track's bottom edge to set its height.
  const resizeProps = (tr: EditTrack) => ({
    onPointerDown: (e: ReactPointerEvent<HTMLElement>) => { if (e.button !== 0) return; e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId); resize.current = { id: tr.id, y0: e.clientY, h0: heightOf(tr) }; },
    onPointerMove: (e: ReactPointerEvent<HTMLElement>) => { const r = resize.current; if (r && e.currentTarget.hasPointerCapture(e.pointerId)) saveHeight(r.id, r.h0 + e.clientY - r.y0, false); },
    onPointerUp: (e: ReactPointerEvent<HTMLElement>) => { const r = resize.current; resize.current = null; if (r) saveHeight(r.id, r.h0 + e.clientY - r.y0); },
    onPointerCancel: () => { resize.current = null; },
  });
  useEffect(() => {
    if (!trackMenu && !addMenu) return;
    const close = (e: PointerEvent) => { if (!(e.target as HTMLElement).closest('.layer-menu')) { setTrackMenu(null); setAddMenu(null); } };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [trackMenu, addMenu]);
  const menuTrack = trackMenu ? trackOfId(trackMenu.id) : undefined;
  const deletingTrack = confirmTrack ? trackOfId(confirmTrack) : undefined;

  const openMenu = (e: ReactMouseEvent, l: TimelineLayer) => { e.preventDefault(); editor.select(l.id); setMenu({ id: l.id, x: e.clientX, y: e.clientY }); };
  const menuLayer = menu ? state?.layers.find(l => l.id === menu.id) : undefined;

  // ---------------------------------------------------------------- rows: each has its name on the left and its lane on the right
  type Row = { name: React.ReactNode; lane: React.ReactNode };
  const animOff = vid && !!mainAnim?.hidden;
  // Segments pack like clips on an edit track: ones that do not overlap in time share a row, so by-shot segments take one.
  const segLabel = (x: Segment, px: number) => fitLabel(x.name, x.name.match(/^S\d+/)?.[0] ?? '', px - 12);
  const segmentClip = (x: Segment) => {
    const on = pickedSegments.includes(x.id), px = ((x.out - x.in) / duration) * areaWidth;
    return <div key={x.id} className={`solid segment-clip ${on ? 'current' : ''}`} data-segment={x.id}
      style={{ left: pct(x.in), width: `calc(${pct(Math.max(1e-6, x.out - x.in))} - 2px)`, '--c': segColour(x) } as CSSProperties}
      title={`${x.name}: ${x.in.toFixed(2)}–${x.out.toFixed(2)}s · ${t.segmentLayerCount(x.layers.length)} · ${t.segmentHint}`}
      onContextMenu={e => openSegMenu(e, x)}
      onClick={e => { const moved = segDragged.current; segDragged.current = false; if (moved || e.detail !== 1 || e.shiftKey || e.metaKey || e.ctrlKey || (e.target as HTMLElement).closest('.handle, input')) return; toggleComp(x.id); }}
      onDoubleClick={e => e.stopPropagation()} {...segDragProps(x, 'move')}>
      {renamingSeg === x.id
        ? <input className="tl-rename seg-rename" type="text" autoFocus defaultValue={x.name} aria-label={t.rename} title={t.renameHint} maxLength={120}
            onPointerDown={e => e.stopPropagation()}
            onKeyDown={e => { e.stopPropagation(); if (e.key === 'Enter') e.currentTarget.blur(); else if (e.key === 'Escape') { e.currentTarget.value = x.name; e.currentTarget.blur(); } }}
            onBlur={e => { const v = e.currentTarget.value.trim(); if (v && v !== x.name) segAct.rename(x.id, v); setRenamingSeg(null); }} />
        : <span>{segLabel(x, px)}</span>}
      <b className="handle in" {...segDragProps(x, 'in')} /><b className="handle out" {...segDragProps(x, 'out')} />
    </div>;
  };
  // A segment is one row named after it; a click (or double-click) opens it in place, its layers listed under it.
  const [openComps, setOpenComps] = useState<ReadonlySet<string>>(new Set());
  const toggleComp = (id: string) => setOpenComps(v => { const n = new Set(v); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const segmentRow = (row: Segment[]): Row => {
    const one = row.length === 1 ? row[0]! : undefined, on = row.some(x => pickedSegments.includes(x.id)), key = `s-${row[0]!.id}`;
    const folded = row.every(x => shy.has(x.id)), open = !!one && openComps.has(one.id);
    return {
      name: <li key={key} className={`segment ${on ? 'current' : ''} ${open ? 'open' : ''}`} data-segment={one?.id} data-segments={row.map(x => x.id).join(' ')} data-track={vid ? mainAnim?.id : undefined} onContextMenu={e => { if (one) openSegMenu(e, one); else e.preventDefault(); }}>
        {one ? <button className={`tl-caret ${open ? 'open' : ''}`} aria-expanded={open} aria-label={one.name} onClick={() => toggleComp(one.id)}><svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M3 2l4 3-4 3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg></button> : null}
        <button className="tl-name" onClick={e => { const add = e.metaKey || e.ctrlKey || e.shiftKey, ids = row.map(x => x.id); if (!add) { editor.select(null); if (one && e.detail === 1) toggleComp(one.id); } setPicked(p => add ? { ...p, segments: [...new Set([...p.segments, ...ids])] } : { layers: [], segments: ids }); }}
          title={`${row.map(x => x.name).join(' · ')} · ${t.layerCount(row.reduce((n, x) => n + x.layers.length, 0))} · ${t.segmentHint}`}><b className="tl-seg-icon" aria-hidden="true" /><span>{one ? one.name : t.segmentRow}</span></button>
        <button className={`tl-shy ${folded ? 'on' : ''}`} aria-label={folded ? t.shyOff : t.shyOn} aria-pressed={folded} title={folded ? t.shyOff : t.shyOn}
          onClick={e => { e.stopPropagation(); if (state) editor.commit(s => setShy(s, row.map(x => x.id), !folded)); }}><Shy on={folded} /></button>
      </li>,
      lane: <div key={key} className={`tl-row segment ${on ? 'current' : ''} ${animOff ? 'anim-off' : ''}`}>{row.map(segmentClip)}</div>,
    };
  };
  const shyButton = (id: string) => <button className={`tl-shy ${shy.has(id) ? 'on' : ''}`} aria-label={shy.has(id) ? t.shyOff : t.shyOn} aria-pressed={shy.has(id)} title={shy.has(id) ? t.shyOff : t.shyOn} onClick={e => { e.stopPropagation(); toggleShy(id); }}><Shy on={shy.has(id)} /></button>;
  // A layer's properties (its timing and motions) fold under it, closed until its arrow opens them.
  const [openProps, setOpenProps] = useState<ReadonlySet<string>>(new Set());
  const toggleProps = (id: string) => setOpenProps(v => { const n = new Set(v); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const propRows = (l: TimelineLayer): Row[] => {
    if (!openProps.has(l.id)) return [];
    const ph = phases(l), c = l.colour ?? '#8a8f98';
    const props: [string, string, number, number][] = [
      ['time', `${t.in} ${l.in.toFixed(2)}s · ${t.length} ${(l.out - l.in).toFixed(2)}s`, l.in, l.out],
      ['enter', `${t.enter} · ${t.motions[l.enter]}`, l.in, l.in + ph.enter],
      ['exit', `${t.exit} · ${t.motions[l.exit]}`, l.out - ph.exit, l.out],
    ];
    return props.map(([key, label, a, b]) => ({
      name: <li key={`p-${l.id}-${key}`} className="prop" style={{ '--lc': c } as CSSProperties}><span><i aria-hidden="true" />{label}</span></li>,
      lane: <div key={`p-${l.id}-${key}`} className="tl-row prop">{b - a > 1e-6 ? <div className={`prop-bar ${key}`} style={{ left: pct(a), width: pct(b - a), '--c': c } as CSSProperties} /> : <span className="prop-none" style={{ left: pct(a) }}>{t.motions.none}</span>}</div>,
    }));
  };
  const layerRows = (l: TimelineLayer): Row[] => hides(l.id) ? [] : [layerRow(l), ...propRows(l)];
  const layerRow = (l: TimelineLayer): Row => {
    const ph = phases(l), length = Math.max(1e-6, l.out - l.in), current = editor.selected === l.id || pickedLayers.includes(l.id), lifting = reorder?.moved && reorder.id === l.id;
    const under = underRun.has(l.id);
    return {
      name: <li key={`l-${l.id}`} className={`layer ${current ? 'current' : ''} ${l.hidden ? 'is-hidden' : 'shown'} ${lifting ? 'lifting' : ''} ${under ? 'under' : ''}`} data-track={vid ? mainAnim?.id : undefined} style={{ '--shift': shiftOf(l.id), '--lc': l.colour ?? '#8a8f98' } as CSSProperties} onContextMenu={e => openMenu(e, l)}>
        {renaming === l.id
          ? <input className="tl-rename" type="text" autoFocus defaultValue={l.name} aria-label={t.rename} title={t.renameHint} maxLength={120}
              onKeyDown={e => { e.stopPropagation(); if (e.key === 'Enter') e.currentTarget.blur(); else if (e.key === 'Escape') { e.currentTarget.value = l.name; e.currentTarget.blur(); } }}
              onBlur={e => { act.rename(l, e.currentTarget.value); setRenaming(null); }} />
          : <><button className={`tl-caret ${openProps.has(l.id) ? 'open' : ''}`} aria-expanded={openProps.has(l.id)} aria-label={t.layerProps} title={t.layerProps} onClick={() => toggleProps(l.id)}><svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M3 2l4 3-4 3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg></button><button className="tl-name" {...reorderProps(l)} onClick={e => pickLayer(l.id, e.metaKey || e.ctrlKey || e.shiftKey)} onDoubleClick={() => setRenaming(l.id)} title={`${l.name}: ${l.in.toFixed(2)}–${l.out.toFixed(2)}s${under ? ` · ${t.trackUnder}` : ''} · ${t.dragToReorder}`}><b className="tl-grip" aria-hidden="true" /><i style={{ background: l.colour ?? '#8a8f98' }} /><span>{l.name}</span>{under ? <em className="tl-sub tl-under">{t.trackUnder}</em> : badge(l) ? <em className="tl-sub">{badge(l)}</em> : null}</button></>}
        {shyButton(l.id)}
        <button className={`tl-lock ${l.locked ? 'on' : ''}`} aria-label={l.locked ? t.unlock : t.lock} aria-pressed={l.locked} title={l.locked ? t.unlock : t.lock} onClick={() => act.lock(l)}><Lock /></button>
        {sequence ? null : <button className="tl-eye" aria-label={l.hidden ? t.show : t.hide} aria-pressed={l.hidden} title={`${l.hidden ? t.show : t.hide} (H)`} onClick={() => act.hide(l)}><Eye open={!l.hidden} /></button>}
      </li>,
      lane: <div key={`l-${l.id}`} className={`tl-row layer ${current ? 'current' : ''} ${lifting ? 'lifting' : ''} ${animOff ? 'anim-off' : ''}`} style={{ '--shift': shiftOf(l.id) } as CSSProperties} onContextMenu={e => openMenu(e, l)}>
        <div className={`solid ${current ? 'current' : ''} ${l.hidden ? 'is-hidden' : ''} ${l.locked || animLocked ? 'is-locked' : ''}`} data-layer={l.id}
          style={{ left: pct(l.in), width: pct(length), '--c': l.colour ?? '#8a8f98' } as CSSProperties}
          title={`${l.name}: ${l.in.toFixed(2)}–${l.out.toFixed(2)}s · ${t.enter} ${t.motions[l.enter]} · ${t.exit} ${t.motions[l.exit]}`}
          {...dragProps(l, 'move')}>
          {ph.enter > 0 ? <i className="phase enter" style={{ width: `${(ph.enter / length) * 100}%` }} /> : null}
          {ph.exit > 0 ? <i className="phase exit" style={{ width: `${(ph.exit / length) * 100}%` }} /> : null}
          <span>{l.name}{l.enter !== 'none' || l.exit !== 'none' ? <em className="solid-motion"> · {t.motions[l.enter]} → {t.motions[l.exit]}</em> : null}</span>
          {l.locked || animLocked ? null : <>{sequence && state?.layers[0]?.id === l.id ? null : <b className="handle in" {...dragProps(l, 'in')} />}<b className="handle out" {...dragProps(l, 'out')} /></>}
        </div>
      </div>,
    };
  };
  const shotRows = (): Row[] => [
    ...tracks.map(track => ({ track, name: <li key={`t-${track.id}`} className={`${track.kind} ${currentShot === track.id ? 'current' : ''}`}>
      <button onClick={() => onSeek(track.solids[0]!.start)} title={track.name}><i style={{ background: track.colour }} /><span>{track.name}</span></button>
    </li> })),
  ].map(({ track, name }) => ({ name, lane: <div key={`t-${track.id}`} className={`tl-row ${track.kind}`}>
    {track.solids.map((solid, i) => {
      const editable = track.kind === 'transition';
      return <div key={i} className={`solid ${currentShot === track.id ? 'current' : ''} ${editable ? 'editable' : ''}`} style={{ left: pct(solid.start), width: pct(solid.end - solid.start), '--c': track.colour } as CSSProperties}
        title={`${solid.name}: ${solid.start.toFixed(2)}–${solid.end.toFixed(2)}s${editable ? ` · ${t.dragTransition}` : ''}`}
        {...(editable ? spanProps(i, 'move') : { onPointerDown: (e: ReactPointerEvent<HTMLElement>) => { e.stopPropagation(); onSeek(solid.start); } })}
        onContextMenu={editable ? e => { e.preventDefault(); setTrMenu({ index: i, x: e.clientX, y: e.clientY }); } : undefined}>
        <span>{solid.name}</span>
        {solid.stop !== undefined ? <i className="stop" style={{ left: `${((solid.stop - solid.start) / Math.max(1e-6, solid.end - solid.start)) * 100}%` }} /> : null}
        {editable ? <><b className="handle in" {...spanProps(i, 'in')} /><b className="handle out" {...spanProps(i, 'out')} /></> : null}
      </div>;
    })}
  </div> }));
  const motionClipRow = (): Row[] => clips.length ? [{
    name: <li key="clips" className="clips" title={t.clipDrop} data-track={vid ? mainAnim?.id : undefined}><span><i />{t.clipsTrack}</span></li>,
    lane: <div key="clips" className="tl-row clip-lane">
      {clips.map(c => {
        const length = clipLengths[c.file] ?? 2, end = c.loop ? duration : Math.min(duration, c.start + length);
        return <div key={c.id} className={`solid clip ${c.hidden ? 'is-hidden' : ''}`} data-clip={c.id} style={{ left: pct(c.start), width: pct(Math.max(frame, end - c.start)), '--c': '#e8823a' } as CSSProperties}
          title={`${c.name ?? c.id}: ${c.start.toFixed(2)}s · ${basename(c.file)} · ${t.clipDrag}`} {...clipProps(c)}>
          <span>{c.name ?? basename(c.file)}</span>
        </div>;
      })}
    </div>,
  }] : [];
  const musicLane = () => <>
    {audio ? <Waveform audio={audio} duration={duration} zoom={zoom} ready={view.sound !== 'loading' && view.sound !== 'none' && view.sound !== 'error'} /> : null}
    {view.sound === 'loading' || view.sound === 'error' ? <span className="music-label">{view.sound === 'loading' ? t.loadingMusic : (audio?.error || t.musicFailed)}</span> : null}
  </>;
  /** A track's header: drag to reorder, its switches, a bottom edge to resize, right-click for more. */
  const trackHead = (tr: EditTrack, extra?: React.ReactNode, hint?: string) => {
    const index = trackList.indexOf(tr), dragging = trackDrag?.moved;
    // A lone audio track reads "Audio", as in the design; a second one brings the numbers back.
    const shown = tr.kind === 'audio' && tr.name === trackNames.audio(1) && trackList.filter(x => x.kind === 'audio').length === 1 ? t.trackAudioOnly : tr.name;
    return <li key={`h-${tr.id}`} data-track={tr.id} className={`track-head ${tr.kind} ${tr.hidden ? 'is-hidden' : ''} ${tr.locked ? 'is-locked' : ''} ${dragging && trackDrag.id === tr.id ? 'lifting' : ''} ${dragging && trackDrag.to === index && trackDrag.id !== tr.id ? 'track-drop' : ''} ${videoDrop === tr.id ? 'drop' : ''}`}
      style={tr.kind === 'anim' && tr === mainAnim ? undefined : { height: heightOf(tr) }} onContextMenu={e => { e.preventDefault(); setTrackMenu({ id: tr.id, x: e.clientX, y: e.clientY }); }}>
      <button className="track-name" title={`${tr.name}${hint ? ` · ${hint}` : ''} · ${t.trackDragHint}`} {...trackDragProps(tr)}><i className={`track-kind ${tr.kind}`} aria-hidden="true" /><span>{shown}</span>{extra}</button>
      {tr.kind !== 'anim' ? shyButton(tr.id) : null}
      {tr.kind !== 'audio' ? <button className={`tl-eye ${tr.hidden ? 'on' : ''}`} aria-label={tr.hidden ? t.trackShow : t.trackHide} aria-pressed={!!tr.hidden} title={tr.hidden ? t.trackShow : t.trackHide} onClick={() => trackAct.toggle(tr, 'hidden')}><Eye open={!tr.hidden} /></button> : null}
      {tr.kind !== 'anim' ? <button className={`tl-mute ${tr.muted ? 'on' : ''}`} aria-label={tr.muted ? t.trackUnmute : t.trackMute} aria-pressed={!!tr.muted} title={tr.muted ? t.trackUnmute : t.trackMute} onClick={() => trackAct.toggle(tr, 'muted')}>{tr.muted ? <SpeakerSlashIcon size={14} /> : <SpeakerHighIcon size={14} />}</button> : null}
      <button className={`tl-lock ${tr.locked ? 'on' : ''}`} aria-label={tr.locked ? t.trackUnlock : t.trackLock} aria-pressed={!!tr.locked} title={tr.locked ? t.trackUnlock : t.trackLock} onClick={() => trackAct.toggle(tr, 'locked')}><Lock /></button>
      <b className="track-resize" aria-hidden="true" {...resizeProps(tr)} />
    </li>;
  };
  const laneClass = (tr: EditTrack, kind: string) => `tl-row ${kind} ${tr.hidden ? 'is-hidden' : ''} ${tr.locked ? 'is-locked' : ''} ${videoDrop === tr.id ? 'drop' : ''}`;
  const emptyLane = <span className="track-empty">{t.trackEmpty}</span>;
  const videoRow = (tr: EditTrack): Row => {
    const list = videoClips.filter(c => (c.track || DEFAULT_VIDEO_TRACK) === tr.id);
    return {
      name: trackHead(tr, tr.layout && tr.layout !== 'full' ? <em className="tl-sub">{t.trackLayouts[tr.layout]}</em> : null),
      lane: <div key={`h-${tr.id}`} data-lane={tr.id} className={laneClass(tr, 'video-lane')} style={{ height: heightOf(tr) }} {...videoLaneDrop(tr.id)}>
        {list.map(c => {
          const length = Math.max(frame, c.to - c.from), widthPx = (length / duration) * (area.current?.getBoundingClientRect().width ?? 800);
          return <div key={c.id} className={`solid video-clip ${selClip === c.id ? 'current' : ''}`} data-clip={c.id}
            style={{ left: pct(c.start), width: pct(length), '--c': '#3f7fbf' } as CSSProperties}
            title={`${basename(c.file)}: ${c.start.toFixed(2)}–${(c.start + length).toFixed(2)}s · ${t.videoVolume} ${Math.round(c.volume * 100)}% · ${t.videoClipHint}`}
            onContextMenu={e => { e.preventDefault(); e.stopPropagation(); setSelClip(c.id); setVMenu({ id: c.id, x: e.clientX, y: e.clientY }); }}
            {...clipDragProps(c, 'move')}>
            <ClipPicture clip={c} widthPx={widthPx} dir={snapshot.projectDir} />
            <span>{basename(c.file)}{c.volume < 1 ? <em className="solid-motion"> · {Math.round(c.volume * 100)}%</em> : null}</span>
            {tr.locked ? null : <><b className="handle in" {...clipDragProps(c, 'in')} /><b className="handle out" {...clipDragProps(c, 'out')} /></>}
          </div>;
        })}
        {videoDrop === tr.id ? <span className="video-drop-hint">{t.videoDrop}</span> : null}
      </div>,
    };
  };
  const sounds = vid && state ? audioOf(state) : [];
  const audioRow = (tr: EditTrack): Row => {
    const music = tr === mainAudio && project.audio;
    return {
      // The file's name is in the tooltip; the switches show on hover (or while on), so the row reads as the design's: a name and a waveform.
      name: trackHead(tr, null, music ? basename(project.audio!.path) : undefined),
      lane: <div key={`h-${tr.id}`} data-lane={tr.id} className={laneClass(tr, music ? 'music-lane' : 'track-lane')} style={{ height: heightOf(tr) }}
        onDragOver={music ? undefined : e => { if ([...e.dataTransfer.types].includes('Files')) e.preventDefault(); }}
        onDrop={music ? undefined : e => { const files = soundFiles(e.dataTransfer.files); if (!files.length) return; e.preventDefault(); e.stopPropagation(); setDropping(false); setDropAt(null); dragDepth.current = 0; void soundAct.importFiles(files, at(e.clientX), tr.id); }}>
        {music ? musicLane() : null}
        {sounds.filter(c => c.track === tr.id).map(c => <div key={c.id} className={`solid audio-clip ${selSound === c.id ? 'current' : ''}`} data-sound={c.id}
          style={{ left: pct(c.start), width: pct(Math.max(frame, c.to - c.from)), '--c': '#3f9f7f' } as CSSProperties}
          title={`${basename(c.file)}: ${c.start.toFixed(2)}–${(c.start + c.to - c.from).toFixed(2)}s · ${t.soundHint}`}
          onPointerDown={e => { if (e.button !== 0) return; e.stopPropagation(); setSelSound(c.id); setSelClip(null); editor.select(null); setPicked({ layers: [], segments: [] }); }}>
          <ClipWave clip={c} dir={snapshot.projectDir} /><span>{basename(c.file)}</span>
        </div>)}
        {!music && !sounds.some(c => c.track === tr.id) ? emptyLane : null}
      </div>,
    };
  };
  const rowList: Row[] = [];
  // Each segment is its own row (a precomp); an open one lists its layers under it.
  const nest = (r: Row, depth: number): Row => depth && isValidElement<{ className?: string; style?: CSSProperties }>(r.name)
    ? { ...r, name: cloneElement(r.name, { className: `${r.name.props.className ?? ''} in-comp`, style: { ...r.name.props.style, '--depth': depth } as CSSProperties }) } : r;
  const compRows = (x: Segment, depth = 0): Row[] => {
    if (!openComps.has(x.id) || !state) return [nest(segmentRow([x]), depth)];
    // Open: the segments nested in it (each its own row, openable), then its layers that are in none of them.
    const kids = allSegments.filter(c => c.parent === x.id && !hides(c.id)).sort((a, b) => a.in - b.in || a.out - b.out);
    const inKids = new Set(kids.flatMap(c => c.layers));
    return [nest(segmentRow([x]), depth), ...kids.flatMap(c => compRows(c, depth + 1)), ...state.layers.filter(l => x.layers.includes(l.id) && !inKids.has(l.id)).flatMap(layerRows).map(r => nest(r, depth + 1))];
  };
  const segRows = [...scoped.segments].filter(x => !hides(x.id) && !shotSegIds.has(x.id)).sort((a, b) => a.in - b.in || a.out - b.out).flatMap(x => compRows(x));
  if (!liveScope) rowList.push(...captionRow());
  const listed = liveScope ? shown : shown.filter(l => !shotIds.has(l.id));
  if (liveScope) rowList.push(...segRows, ...listed.flatMap(layerRows));
  else if (vid && state) {
    const over = listed.filter(l => !underRun.has(l.id)), under = listed.filter(l => underRun.has(l.id));
    for (const tr of trackList) {
      if (tr === mainAnim) {
        rowList.push(...segRows, ...over.flatMap(layerRows), ...shotRows(), ...motionClipRow());
      } else if (hides(tr.id)) continue;
      else if (tr.kind === 'anim') rowList.push({ name: trackHead(tr), lane: <div key={`h-${tr.id}`} data-lane={tr.id} className={laneClass(tr, 'track-lane')} style={{ height: heightOf(tr) }}>{emptyLane}</div> });
      else if (tr.kind === 'video') { if (dropping || videoClips.some(c => (c.track || DEFAULT_VIDEO_TRACK) === tr.id) || trackList.filter(x => x.kind === 'video').length > 1) rowList.push(videoRow(tr)); if (tr.id === DEFAULT_VIDEO_TRACK) rowList.push(...under.flatMap(layerRows)); }
      else rowList.push(audioRow(tr));
    }
  } else {
    rowList.push(...segRows, ...(state ? listed.flatMap(layerRows) : []), ...shotRows(), ...motionClipRow());
    if (project.audio) rowList.push({ name: <li key="music" className="music" title={project.audio.path}><span><i />{basename(project.audio.path)}</span></li>, lane: <div key="music" className="tl-row music-lane">{musicLane()}</div> });
  }

  // What "hide shy" leaves out of this view, named under the rows.
  const shyHidden = hideShy && state ? [
    ...scoped.segments.filter(x => shy.has(x.id)).map(x => x.name),
    ...shown.filter(l => shy.has(l.id)).map(l => l.name),
    ...(liveScope ? [] : trackList.filter(x => shy.has(x.id)).map(x => x === mainAudio && project.audio ? basename(project.audio.path) : x.name)),
  ] : [];
  const scopeSeg = liveScope ? allSegments.find(x => x.id === liveScope) : undefined;
  // Double-click a shot to rename it. In a film without its own layers the shots are the shot layers, so the name is
  // that layer's (saved in timeline.json); a film with layers names its shots in the scene's beat table.
  const [renamingShot, setRenamingShot] = useState<number | null>(null);
  // Right-click a shot: only what a shot can already do (rename, jump, merge the picked shots, add a subtitle there).
  const [shotMenu, setShotMenu] = useState<{ i: number; x: number; y: number } | null>(null);
  useEffect(() => {
    if (!shotMenu) return;
    const close = (e: PointerEvent) => { if (!(e.target as HTMLElement).closest('.layer-menu')) setShotMenu(null); };
    addEventListener('pointerdown', close); return () => removeEventListener('pointerdown', close);
  }, [shotMenu]);
  const shotLayer = (i: number) => {
    const m = markers[i]; if (!m || !state) return undefined;
    // By its end: a shot's start is the previous shot's end, but its layer may start later (the user trimmed it).
    return state.layers.find(l => /^shot-\d+$/.test(l.base) && Math.abs(l.out - m.end) < 1e-3);
  };
  // Picking shots: a click picks one, ⇧ adds the range from the last one clicked, ⌘ adds or takes one away.
  // A collapsed block hides the shots and the cuts inside it; the transitions there go with it.
  const cutInBlock = (c: { start: number; end: number }) => shotSegs.some(x => { if (openComps.has(x.id)) return false; const ins = shotsOf(x); if (!ins.length) return false; const a = markers[ins[0]!]!.start, b = markers[ins.at(-1)!]!.end; return (c.start + c.end) / 2 > a + 1e-3 && (c.start + c.end) / 2 < b - 1e-3; });
  const inBlock = (i: number) => shotSegs.some(x => !openComps.has(x.id) && shotsOf(x).includes(i));
  const shotsOf = (x: Segment) => markers.filter(m => { const l = shotLayer(m.i); return !!l && x.layers.includes(l.id); }).map(m => m.i);
  const shotAct = {
    click: (e: ReactPointerEvent | ReactMouseEvent, i: number, group?: number[]) => {
      const add = e.metaKey || e.ctrlKey, range = e.shiftKey && editor.shot !== null, own = group ?? [i];
      setPicked({ layers: [], segments: [] });
      if (range) { const a = Math.min(editor.shot!, ...own), b = Math.max(editor.shot!, ...own); editor.pickShots(markers.filter(m => m.i >= a && m.i <= b).map(m => m.i), editor.shot); return false; }
      if (add) { const has = own.every(v => editor.shots.includes(v)); editor.pickShots(has ? editor.shots.filter(v => !own.includes(v)) : [...new Set([...editor.shots, ...own])].sort((a, b) => a - b), i); return false; }
      editor.selectShot(i); return true;
    },
    /** ⌘G on picked shots: side by side, none in a segment yet → one segment, drawn as one block on the shot row. */
    merge: () => {
      if (!state) return;
      const list = [...editor.shots].sort((a, b) => a - b);
      const layers = list.map(i => shotLayer(i)?.id);
      if (!editor.meta?.sequence || layers.some(id => !id)) { editor.flash(t.shotsMergeInScene, true); return; }
      if (list.some((v, k) => k > 0 && v !== list[k - 1]! + 1)) { editor.flash(t.shotsNotAdjacent, true); return; }
      if (layers.some(id => allSegments.some(x => x.layers.includes(id!)))) { editor.flash(t.segmentNoNest, true); return; }
      const label = list.length === markers.length && markers.length > 1 ? t.segmentWholeFilm : nextSegmentName(state, t.segmentPrefix);
      const result = createSegment(state, { layers: layers as string[], segments: [] }, null, label);
      if (segAct.done(result, label)) { editor.pickShots([], null); if (result.id) { const id = result.id; setOpenComps(v => { const n = new Set(v); n.delete(id); return n; }); } }
    },
  };
  const renameShot = {
    start: (i: number) => { if (editor.meta?.sequence && shotLayer(i)) setRenamingShot(i); else editor.flash(t.shotRenameInScene); },
    save: (i: number, value: string) => {
      setRenamingShot(null);
      const l = shotLayer(i), name = value.trim().slice(0, 120);
      if (!l || !name || name === markers[i]?.title) return;
      editor.commit(s => setLayer(s, l.id, { name }, declared(l)));
    },
  };
  const markerProps = (i: number) => ({
    onPointerDown: (e: ReactPointerEvent<HTMLElement>) => {
      if (e.button !== 0 || !state) return;
      e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId);
      shotDrag.current = { index: i, x0: e.clientX, ends: sceneShots.map(x => x.end) };
    },
    onPointerMove: (e: ReactPointerEvent<HTMLElement>) => {
      const d = shotDrag.current; if (!d || !state || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
      e.stopPropagation();
      const sp = secondsPerPx(), gap = Math.max(frame, MIN_CLIP) + 1e-4, lo = (i ? d.ends[i - 1]! : 0) + gap, hi = d.ends[i + 1]! - gap;
      const targets = e.metaKey || e.ctrlKey || !settings.snapping ? [] : snapTargets(state, '', duration, view.t, beats);
      const raw = d.ends[i]! + (e.clientX - d.x0) * sp, hit = snap([raw], targets, SNAP_PX * sp);
      const end = Math.round(Math.min(hi, Math.max(lo, raw + (hit?.shift ?? 0))) * 1e4) / 1e4;
      setGuide(hit?.target ?? null);
      setShotEdit(d.ends.map((x, k) => k === i ? end : x));
    },
    onPointerUp: (e: ReactPointerEvent<HTMLElement>) => {
      const d = shotDrag.current; shotDrag.current = null; setGuide(null);
      if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
      const end = shotEdit?.[i];
      if (!d || !state || end === undefined || Math.abs(end - d.ends[i]!) < 1e-4) { setShotEdit(null); return; }
      // Core's shot_set, as the MCP: shot ends in a layered film, the two shot layers' boundary in one without layers.
      const r = setShotEnd(state, sceneShots, i, end, !!editor.meta?.sequence);
      if (r.error) { editor.flash(r.error, true); setShotEdit(null); return; }
      editor.commit(() => r.state);
      editor.flash(t.shotMoved(markers[i]!.title, end));
    },
    onPointerCancel: () => { shotDrag.current = null; setShotEdit(null); setGuide(null); },
  });

  // The zoom pill shows while the pointer is near the timeline's top-right corner (it blocks nothing otherwise).
  const [nearZoom, setNearZoom] = useState(false);
  const zoomZone = (e: ReactPointerEvent<HTMLElement>) => { const r = e.currentTarget.getBoundingClientRect(), near = e.clientX > r.right - 320 && e.clientY < r.top + 34; if (near !== nearZoom) setNearZoom(near); };
  return <div className={`timeline ${settings.density} ${dropping ? 'clip-dropping' : ''}`} style={{ '--tl-rows': rows, '--names': `${namesPanel.width}px`, ...(vid && mainAnim ? { '--layer-row': `${heightOf(mainAnim)}px` } : {}) } as CSSProperties} {...dropProps} onPointerMove={zoomZone} onPointerLeave={() => setNearZoom(false)}>
    {/* The tabs row shows only while a segment is open; the tools sit in the corner above the names. */}
    {/* Zoom, out of sight until the pointer reaches the timeline's top-right corner; ⌘ + scroll works as before. */}
    <div className={`tl-zoom-zone ${nearZoom ? 'near' : ''}`}><div className="tl-zoom" role="group" aria-label={t.tlZoom}>
      <button aria-label={t.tlZoomOut} title={t.tlZoomOut} disabled={zoom <= ZOOM_MIN} onClick={() => zoomTo(zoom / 1.5)}>−</button>
      <input type="range" aria-label={t.tlZoom} min={0} max={1000} value={Math.round(Math.log(zoom / ZOOM_MIN) / Math.log(ZOOM_MAX / ZOOM_MIN) * 1000)} onChange={e => zoomTo(ZOOM_MIN * Math.pow(ZOOM_MAX / ZOOM_MIN, Number(e.currentTarget.value) / 1000))} />
      <button aria-label={t.tlZoomIn} title={t.tlZoomIn} disabled={zoom >= ZOOM_MAX} onClick={() => zoomTo(zoom * 1.5)}>＋</button>
      <button className="tl-zoom-fit" disabled={zoom === 1} onClick={() => zoomTo(1)}>{t.zoomFit}</button>
    </div></div>
    {seg && crumbs.length ? <div className="tl-tools">
      {crumbs.length ? <nav className="tl-crumbs" aria-label={t.segment}>
        <button onClick={() => { setScope(null); setPicked({ layers: [], segments: [] }); }}>{t.segmentProject}</button>
        {crumbs.map((x, i) => <span key={x.id}><i aria-hidden="true">›</i>{i === crumbs.length - 1 ? <b aria-current="location">{x.name}</b> : <button onClick={() => { setScope(x.id); setPicked({ layers: [], segments: [] }); }}>{x.name}</button>}</span>)}
        <kbd>{t.segmentEscUp}</kbd>
      </nav> : null}
    </div> : null}
    <div className="tl-frame">
    <PanelHandle side="left" panel={namesPanel} label={t.resizeNames} />
    <div className="tl-body">
      <ul className="tl-names" ref={names} aria-label={t.timeline} title={t.namesMenuHint} onContextMenu={e => { if (e.defaultPrevented || (e.target as HTMLElement).closest('li.layer, li.segment, li.track-head, li.clips')) return; e.preventDefault(); setAddMenu({ x: e.clientX, y: e.clientY }); }}>
        {scopeSeg ? <li className="tl-pos-gap"><span>{t.segmentWhere}</span></li> : null}
        <li className="tl-ruler-gap">
      <div className="tl-tools-end tl-corner">
            {editor.saving ? <span className="tl-saving" title={t.saving} aria-label={t.saving} /> : null}
            {/* Only the saving dot, and the media bin when the left rail is off; everything else is in the right-click menu. */}
            {vid && !liveScope && !settings.rail ? <span className="tl-media-wrap"><button className={`tl-icon tl-media ${mediaOpen ? 'on' : ''}`} onClick={() => setMediaOpen(v => !v)} aria-expanded={mediaOpen} aria-label={t.videoMedia} title={t.videoMedia}><FilmStripIcon size={17} /></button>
              {mediaOpen ? <MediaBin videos={media.videos} busy={busy} onClose={() => setMediaOpen(false)} onImport={files => void clipAct.importFiles(files)} onPlace={v => { clipAct.place(v, view.t); setMediaOpen(false); }} /> : null}</span> : null}
          </div>
        </li>
        {/* The shots are the first row of the list, as in the design; open it for one row per shot. */}
        {markers.length || cutList.length ? <li className="tl-marker-gap"><span>{markers.length ? <button className={`tl-caret ${shotsOpen ? 'open' : ''}`} aria-expanded={shotsOpen} aria-label={t.shotRowsToggle} title={t.shotRowsToggle} onClick={() => setShotsOpen(v => !v)}><svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M3 2l4 3-4 3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg></button> : null}{t.shotMarkers}</span></li> : null}
        {shotsOpen ? markers.map(m => <li key={`sr-${m.i}`} className={`tl-shot-row ${editor.shot === m.i ? 'on' : ''}`}><span title={m.title}>{m.title}</span></li>) : null}
        {rowList.map(r => r.name)}
        {!layered && !markers.length ? <li className="tl-empty">{t.noShots}</li> : null}
      </ul>
      <div className="tl-scroll" ref={scroller}>
        <div className="track-area" ref={area} style={{ width: `${zoom * 100}%` }} role="slider" tabIndex={0} aria-label={t.timeline} aria-valuemin={0} aria-valuemax={duration} aria-valuenow={Number(view.t.toFixed(3))} aria-valuetext={`${view.t.toFixed(2)} s`} {...scrub}>
          {scopeSeg ? <div className="tl-pos" aria-label={t.segmentWhere}><b style={{ left: pct(scopeSeg.in), width: pct(Math.max(frame, scopeSeg.out - scopeSeg.in)), '--c': segColour(scopeSeg) } as CSSProperties} /></div> : null}
          <div className="ruler">
            {frames <= 600 * zoom ? <div className="frame-ticks" style={{ backgroundSize: `${100 / frames}% 100%` }} /> : null}
            {ticks(duration, zoom).map(x => <span key={x} style={{ left: pct(x) }}>{x}s</span>)}
            {/* Slide stops and review marks belong to Present mode, not the video timeline. */}
          </div>
          {markers.length || cutList.length ? <div className="shot-markers" role="group" aria-label={t.shotMarkers}>
            {markers.map(m => { const span = Math.max(0, Math.min(duration, m.end) - m.start); return <div key={m.i} className={`shot-marker ${view.t >= m.start && view.t < m.end ? 'current' : ''} ${editor.shots.includes(m.i) ? 'on' : ''} ${inBlock(m.i) ? 'in-block' : ''}`} data-shot={m.i} style={{ left: pct(m.start), width: `calc(${pct(span)} - 1px)`, '--c': m.colour } as CSSProperties}
              title={`${m.title}: ${m.start.toFixed(2)}–${m.end.toFixed(2)}s · ${t.shotMarkerHint}`}
              onPointerDown={e => { if (e.button !== 0 || renamingShot === m.i) return; e.stopPropagation(); if (shotAct.click(e, m.i)) onSeek(m.start); }}
              onDoubleClick={e => { e.stopPropagation(); renameShot.start(m.i); }}
              onContextMenu={e => { e.preventDefault(); e.stopPropagation(); if (!editor.shots.includes(m.i)) editor.selectShot(m.i); setShotMenu({ i: m.i, x: e.clientX, y: e.clientY }); }}>
              {renamingShot === m.i ? <input className="shot-rename" autoFocus defaultValue={m.title} maxLength={120} aria-label={t.shotRename}
                onPointerDown={e => e.stopPropagation()} onDoubleClick={e => e.stopPropagation()}
                onBlur={e => renameShot.save(m.i, e.currentTarget.value)}
                onKeyDown={e => { e.stopPropagation(); if (e.key === 'Enter') e.currentTarget.blur(); else if (e.key === 'Escape') { e.currentTarget.value = m.title; e.currentTarget.blur(); } }} />
                : <span>{fitLabel(m.title, m.id, (span / duration) * areaWidth - 10)}</span>}
              {m.i < markers.length - 1 && state ? <b className="shot-edge" aria-label={t.shotMarkerDrag(m.title)} {...markerProps(m.i)} /> : null}
            </div>; })}
            {shotSegs.map(x => {
              const inside = shotsOf(x).map(i => markers[i]!); if (!inside.length) return null;
              const a = inside[0]!.start, b = inside.at(-1)!.end, open = openComps.has(x.id), on = pickedSegments.includes(x.id);
              const strip = `linear-gradient(90deg, ${inside.map(m => `${m.colour} ${((m.start - a) / (b - a)) * 100}% ${((m.end - a) / (b - a)) * 100}%`).join(', ')})`;
              return open
                ? <button key={`sl-${x.id}`} className={`shot-seg-line ${on ? 'on' : ''}`} data-shot-segment={x.id} style={{ left: pct(a), width: pct(b - a) }} aria-label={`${x.name} · ${t.segmentCollapse}`} title={`${x.name} · ${t.segmentCollapse}`}
                  onPointerDown={e => e.stopPropagation()} onClick={() => toggleComp(x.id)} onContextMenu={e => openSegMenu(e, x)} />
                : <div key={`sb-${x.id}`} className={`shot-seg ${on ? 'on' : ''}`} data-shot-segment={x.id} style={{ left: pct(a), width: `calc(${pct(b - a)} - 1px)`, '--strip': strip } as CSSProperties}
                  title={`${x.name} · ${t.shotsCount(inside.length)} · ${t.shotSegHint}`}
                  onPointerDown={e => { if (e.button !== 0) return; e.stopPropagation(); if (e.shiftKey || e.metaKey || e.ctrlKey) { shotAct.click(e, inside[0]!.i, inside.map(m => m.i)); return; } editor.pickShots([], null); segAct.pick(x.id, false); onSeek(a); }}
                  onClick={e => { if (e.detail === 1 && !(e.shiftKey || e.metaKey || e.ctrlKey)) toggleComp(x.id); }}
                  onContextMenu={e => openSegMenu(e, x)}>
                  <span>{x.name} · {t.shotsCount(inside.length)}</span>
                </div>;
            })}
            {/* Transitions sit on the cuts, as in an editor: as wide as they last, drag to move, ends to stretch, right-click for more. */}
            {cutList.map((s, i) => cutInBlock(s) ? null : <div key={`tr-${i}`} className={`shot-tr ${trPick === i ? 'on' : ''}`} data-transition={i} style={{ left: pct(s.start), width: pct(Math.max(frame, s.end - s.start)) }}
              title={`${t.transitions} ${transitionName(s.name, t.trNames)}: ${s.start.toFixed(2)}–${s.end.toFixed(2)}s · ${t.dragTransition}`} {...spanProps(i, 'move')}
              onContextMenu={e => { e.preventDefault(); setTrMenu({ index: i, x: e.clientX, y: e.clientY }); }}>
              <b className="handle in" {...spanProps(i, 'in')} /><b className="handle out" {...spanProps(i, 'out')} />
            </div>)}
          </div> : null}
          {shotsOpen ? <div className="shot-rows">{markers.map(m => <div key={m.i} className="shot-row"><b className={editor.shot === m.i ? 'on' : ''} style={{ left: pct(m.start), width: pct(Math.max(0, Math.min(duration, m.end) - m.start)), '--c': m.colour } as CSSProperties}
            onPointerDown={e => { if (e.button !== 0) return; e.stopPropagation(); editor.selectShot(m.i); onSeek(m.start); }} /></div>)}</div> : null}
          <div className="tl-rows">
            {settings.beats ? beats.map(b => <i key={b.t} className={b.bar ? 'beat bar' : 'beat'} style={{ left: pct(b.t) }} />) : null}
            {rowList.map(r => r.lane)}
          </div>
          {dropping && dropAt !== null ? <div className="drop-guide" style={{ left: pct(dropAt) }}><span>{dropAt.toFixed(2)}s</span></div> : null}
          {guide ? <div className="snap-guide" style={{ left: pct(guide.t) }}><span>{t.snap[guide.kind]} {guide.t.toFixed(2)}s</span></div> : null}
          <div className="playhead" style={{ left: pct(view.t) }}><b>{view.t.toFixed(2)}</b></div>
        </div>
      </div>
    </div>
    </div>
    {shyHidden.length ? <div className="tl-shy-note" role="status"><Shy on />{t.shyNote(shyHidden.length, shyHidden.join('、'))}</div> : null}
    {layered ? null : <div className="timeline-foot"><span>{t.noLayersHint}</span></div>}
    {menu && menuLayer ? <div ref={fitMenu} className="layer-menu" role="menu" aria-label={menuLayer.name} style={{ left: Math.min(menu.x, innerWidth - 276), top: Math.min(menu.y, innerHeight - 400) }}>
      <div className="menu-title">{menuLayer.name}</div>
      <button role="menuitem" onClick={() => { setRenaming(menuLayer.id); setMenu(null); }}>{t.rename}<kbd>↵</kbd></button>
      <button role="menuitem" onClick={() => { act.duplicate(menuLayer); setMenu(null); }}>{t.duplicate}<kbd>⌘D</kbd></button>
      {sequence ? null : <button role="menuitem" onClick={() => { act.hide(menuLayer); setMenu(null); }}>{menuLayer.hidden ? t.show : t.hide}<kbd>H</kbd></button>}
      <button role="menuitem" onClick={() => { act.lock(menuLayer); setMenu(null); }}>{menuLayer.locked ? t.unlock : t.lock}</button>
      {vid ? <><hr /><button role="menuitem" onClick={() => { trackAct.under(menuLayer, !underSet.has(menuLayer.id)); setMenu(null); }}>{underSet.has(menuLayer.id) ? t.trackMoveOver : t.trackMoveUnder}</button></> : null}
      {state?.edits.parts?.some(p => p.id === menuLayer.id) ? <><hr /><button role="menuitem" className="danger" onClick={() => { const name = menuLayer.name; editor.commit(s => deletePart(s, menuLayer.id)); editor.select(null); setMenu(null); editor.flash(t.partDeleted(name), false, true); }}>{t.partDeleteNow}</button></> : null}
    </div> : null}
    {/* The names column's own menu (right-click its empty space): what the toolbar row used to hold. */}
    {shotMenu && markers[shotMenu.i] ? <div ref={fitMenu} className="layer-menu shot-menu" role="menu" aria-label={markers[shotMenu.i]!.title} style={{ left: Math.min(shotMenu.x, innerWidth - 276), top: shotMenu.y }}>
      <button role="menuitem" onClick={() => { const i = shotMenu.i; setShotMenu(null); renameShot.start(i); }}>{t.rename}<kbd>↵</kbd></button>
      <button role="menuitem" onClick={() => { onSeek(markers[shotMenu.i]!.start); setShotMenu(null); }}>{t.shotJump}</button>
      <hr />
      <button role="menuitem" disabled={editor.shots.length < 2} title={editor.shots.length < 2 ? t.shotsPickedHint : undefined} onClick={() => { setShotMenu(null); shotAct.merge(); }}>{t.shotsMerge}<kbd>⌘G</kbd></button>
      <button role="menuitem" onClick={() => { const at = markers[shotMenu.i]!.start; setShotMenu(null); editor.request('caption', at); }}>{t.shotAddCaption}<kbd>T</kbd></button>
    </div> : null}
    {addMenu ? <div ref={fitMenu} className="layer-menu add-track-menu" role="menu" aria-label={t.timeline} style={{ left: Math.min(addMenu.x, innerWidth - 276), top: Math.min(addMenu.y, innerHeight - 320) }}>
      {vid && !liveScope ? <>
        <button role="menuitem" onClick={() => { trackAct.add('video'); setAddMenu(null); }}><span><i className="track-kind video" aria-hidden="true" />{t.trackAddVideo}</span></button>
        <button role="menuitem" onClick={() => { trackAct.add('audio'); setAddMenu(null); }}><span><i className="track-kind audio" aria-hidden="true" />{t.trackAddAudio}</span></button>
        <button role="menuitem" onClick={() => { trackAct.add('anim'); setAddMenu(null); }}><span><i className="track-kind anim" aria-hidden="true" />{t.trackAddAnim}</span></button>
        <hr />
      </> : null}
      {layered ? <button role="menuitemcheckbox" aria-checked={hideShy} onClick={() => { setHideShy(!hideShy); setAddMenu(null); }}>{t.shyHide}</button> : null}
      <button role="menuitem" onClick={() => { setKeysOpen(true); setAddMenu(null); }}>{t.shortcuts}<kbd>?</kbd></button>
      <hr />
      <button role="menuitem" disabled={zoom === 1} onClick={() => { zoomTo(1); setAddMenu(null); }}>{t.fit}</button>
      <button role="menuitem" disabled={zoom <= ZOOM_MIN} onClick={() => { zoomTo(zoom / 1.5); setAddMenu(null); }}>{t.zoomOut}<kbd>⌘ scroll</kbd></button>
      <button role="menuitem" disabled={zoom >= ZOOM_MAX} onClick={() => { zoomTo(zoom * 1.5); setAddMenu(null); }}>{t.zoomIn}</button>
    </div> : null}
    {menuTrack && trackMenu ? <div ref={fitMenu} className="layer-menu track-menu" role="menu" aria-label={menuTrack.name} style={{ left: Math.min(trackMenu.x, innerWidth - 276), top: Math.min(trackMenu.y, innerHeight - 260) }}>
      <div className="menu-title">{menuTrack.name}</div>
      <div className="menu-choice"><span>{t.trackHeight}</span><div className="segmented" role="group" aria-label={t.trackHeight}>{(['s', 'm', 'l'] as const).map(k =>
        <button key={k} role="menuitemradio" aria-checked={heightOf(menuTrack) === TRACK_HEIGHT[menuTrack.kind][k]} className={heightOf(menuTrack) === TRACK_HEIGHT[menuTrack.kind][k] ? 'on' : ''} onClick={() => saveHeight(menuTrack.id, TRACK_HEIGHT[menuTrack.kind][k])}>{t.trackHeights[k]}</button>)}</div></div>
      {canHaveLayout(menuTrack) ? <div className="menu-choice"><span>{t.trackLayout}</span><div className="segmented layouts" role="group" aria-label={t.trackLayout}>{TRACK_LAYOUTS.map(k =>
        <button key={k} role="menuitemradio" aria-checked={(menuTrack.layout ?? 'full') === k} className={(menuTrack.layout ?? 'full') === k ? 'on' : ''} title={t.trackLayouts[k]} aria-label={t.trackLayouts[k]} onClick={() => trackAct.layout(menuTrack, k)}><i className={`pip ${k}`} aria-hidden="true" /></button>)}</div></div> : null}
      <hr />
      <button role="menuitem" onClick={() => trackAct.toggle(menuTrack, 'locked')}>{menuTrack.locked ? t.trackUnlock : t.trackLock}</button>
      <button role="menuitem" className="danger" disabled={!canDeleteTrack(trackList, menuTrack.id)} title={canDeleteTrack(trackList, menuTrack.id) ? undefined : t.trackBase} onClick={() => trackAct.remove(menuTrack)}>{t.trackDelete}</button>
    </div> : null}
    {deletingTrack ? <div className="keys-dialog seg-dialog" role="dialog" aria-modal="true" aria-label={t.trackDeleteTitle(deletingTrack.name)} onPointerDown={e => { if (e.target === e.currentTarget) setConfirmTrack(null); }}
      onKeyDown={e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setConfirmTrack(null); } }}>
      <div className="keys-card seg-card">
        <header><h2>{t.trackDeleteTitle(deletingTrack.name)}</h2></header>
        <p>{t.trackDeleteBody(state ? clipsOnTrack(state, deletingTrack.id).length : 0)}</p>
        <footer><button className="text-button" autoFocus onClick={() => setConfirmTrack(null)}>{t.segmentCancel}</button><button className="seg-danger" onClick={() => trackAct.removeNow(deletingTrack.id)}>{t.segmentDeleteButton}</button></footer>
      </div>
    </div> : null}
    {menuClip && clipMenu ? <div ref={fitMenu} className="layer-menu" role="menu" aria-label={menuClip.name ?? menuClip.id} style={{ left: Math.min(clipMenu.x, innerWidth - 276), top: Math.min(clipMenu.y, innerHeight - 160) }}>
      <div className="menu-title">{menuClip.name ?? menuClip.id}</div>
      <button role="menuitem" onClick={() => { onSeek(menuClip.start); setClipMenu(null); }}>{t.jump}</button>
      <button role="menuitem" onClick={() => { editor.commit(s => withClips(s, list => list.map(x => x.id === menuClip.id ? { ...x, hidden: !x.hidden } : x))); setClipMenu(null); }}>{menuClip.hidden ? t.clipShow : t.clipHide}</button>
      <button role="menuitem" onClick={() => { editor.commit(s => withClips(s, list => list.filter(x => x.id !== menuClip.id))); setClipMenu(null); }}>{t.clipRemove}</button>
    </div> : null}
    {dropping ? <div className="clip-drop-hint" aria-hidden="true">{state ? t.clipDrop : t.clipLayersOnly}</div> : null}
    {trMenu ? <div ref={fitMenu} className="layer-menu" role="menu" aria-label={t.transitions} style={{ left: Math.min(trMenu.x, innerWidth - 276), top: Math.min(trMenu.y, innerHeight - 120) }}>
      <div className="menu-title">{snapshot.project?.review.transitions[trMenu.index]?.name ?? t.transitions}</div>
      <button role="menuitem" onClick={() => { onSeek(snapshot.project?.review.transitions[trMenu.index]?.start ?? 0); setTrMenu(null); }}>{t.jump}</button>
    </div> : null}
    {menuSeg && segMenu ? <div ref={fitMenu} className="layer-menu" role="menu" aria-label={menuSeg.name} style={{ left: Math.min(segMenu.x, innerWidth - 276), top: Math.min(segMenu.y, innerHeight - 200) }}>
      <div className="menu-title">{menuSeg.name}</div>
      <button role="menuitem" onClick={() => { toggleComp(menuSeg.id); setSegMenu(null); }}>{openComps.has(menuSeg.id) ? t.segmentCollapse : t.segmentExpand}</button>
      <button role="menuitem" onClick={() => { setRenamingSeg(menuSeg.id); setSegMenu(null); }}>{t.rename}</button>
      <div className="menu-choice"><span>{t.labelColour}</span><div className="menu-swatches" role="group" aria-label={t.labelColour}>{segChoices.map(v =>
        <button key={v.c} role="menuitemradio" aria-checked={segColour(menuSeg) === v.c} aria-label={`${v.label} ${v.c}`} title={v.label} className={`swatch ${segColour(menuSeg) === v.c ? 'on' : ''}`} style={{ background: v.c }} onClick={() => { editor.commit(st => colourSegment(st, menuSeg.id, v.c)); setSegMenu(null); }} />)}</div></div>
      <button role="menuitem" disabled={!!menuPart} title={menuPart ? t.partNoDissolve : undefined} onClick={() => { segAct.dissolve(menuSeg.id); setSegMenu(null); }}>{t.segmentDissolve}<kbd>⇧⌘G</kbd></button>
      {menuPart ? <p className="menu-note">{t.partNoDissolve}</p> : null}
      <hr />
      <button role="menuitem" className="danger" onClick={() => { setConfirmDelete(menuSeg.id); setSegMenu(null); }}>{menuPart ? t.partDelete : t.segmentDelete}</button>
    </div> : null}
    {menuClipV && vMenu ? <div ref={fitMenu} className="layer-menu" role="menu" aria-label={basename(menuClipV.file)} style={{ left: Math.min(vMenu.x, innerWidth - 276), top: Math.min(vMenu.y, innerHeight - 220) }}>
      <div className="menu-title">{basename(menuClipV.file)}</div>
      <button role="menuitem" onClick={() => { clipAct.split(menuClipV.id); setVMenu(null); }}>{t.videoSplit}<kbd>S</kbd></button>
      <button role="menuitem" onClick={() => { onSeek(menuClipV.start); setVMenu(null); }}>{t.videoJump}</button>
      <label className="menu-volume"><span>{t.videoVolume}</span><input type="range" min={0} max={100} step={1} value={Math.round(menuClipV.volume * 100)} aria-label={t.videoVolume}
        onChange={e => { const v = Number(e.target.value) / 100; if (volBefore.current) editor.preview(setClipVolume(state!, menuClipV.id, v)); else clipAct.volume(menuClipV.id, v); }}
        onPointerDown={() => { volBefore.current = state; }}
        onPointerUp={() => { if (volBefore.current) editor.endDrag(volBefore.current); volBefore.current = null; }}
        onKeyDown={e => e.stopPropagation()} /><output>{Math.round(menuClipV.volume * 100)}%</output></label>
      <hr />
      <button role="menuitem" className="danger" onClick={() => { clipAct.remove(menuClipV.id); setVMenu(null); }}>{t.videoDelete}<kbd>Delete</kbd></button>
    </div> : null}
    {segDialog && state ? <SegmentDialog state={state} scope={liveScope} picked={pickedLayers.length + pickedSegments.length} shots={snapshot.scene?.meta.shots ?? []}
      onClose={() => setSegDialog(false)} onPicked={(name, opts) => { if (segAct.group(name, opts)) setSegDialog(false); }} onByShot={(list, open) => { if (segAct.byShot(list, open)) setSegDialog(false); }} /> : null}
    {deleting ? <div className="keys-dialog seg-dialog" role="dialog" aria-modal="true" aria-label={t.segmentDeleteTitle(deleting.name)} onPointerDown={e => { if (e.target === e.currentTarget) setConfirmDelete(null); }}
      onKeyDown={e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setConfirmDelete(null); } }}>
      <div className="keys-card seg-card">
        <header><h2>{t.segmentDeleteTitle(deleting.name)}</h2></header>
        <p>{state && partOfSegment(state, deleting.id) ? t.partDeleteBody : t.segmentDeleteBody(deleting.layers.length)}</p>
        <footer><button className="text-button" autoFocus onClick={() => setConfirmDelete(null)}>{t.segmentCancel}</button><button className="seg-danger" onClick={() => { segAct.remove(deleting.id); setConfirmDelete(null); }}>{t.segmentDeleteButton}</button></footer>
      </div>
    </div> : null}
    {editor.toast ? <div className={`tl-toast ${editor.toast.error ? 'error' : ''}`} role="status">
      <span>{editor.toast.save ? t.toastSaveFailed(editor.toast.text) : editor.toast.text}</span>
      {editor.toast.undo ? <button className="text-button" onClick={() => { editor.undo(); editor.flash(t.toastUndo); }}>{t.undo}</button> : null}
    </div> : null}
    {keysOpen ? <div className="keys-dialog" role="dialog" aria-modal="true" aria-label={t.shortcuts} onPointerDown={e => { if (e.target === e.currentTarget) setKeysOpen(false); }}>
      <div className="keys-card">
        <header><h2>{t.shortcuts}</h2><button className="text-button" onClick={() => setKeysOpen(false)}>{t.close}</button></header>
        <div className="keys-groups">{t.keys.map(([group, rows]) => <section key={group}><h3>{group}</h3><dl>{rows.map(([k, v]) => <div key={k}><dt><kbd>{k}</kbd></dt><dd>{v}</dd></div>)}</dl></section>)}</div>
      </div>
    </div> : null}
  </div>;
}

/** "New segment…", like After Effects' Pre-compose: move the picked layers into a new segment, or make one per shot marker. */
function SegmentDialog({ state, scope, picked, shots, onClose, onPicked, onByShot }: { state: TimelineState; scope: string | null; picked: number; shots: readonly { end: number; title?: string | undefined }[]; onClose(): void; onPicked(name: string, opts: { fit: boolean; open: boolean }): void; onByShot(list: ShotSegment[], open: boolean): void }) {
  const t = useT();
  const [mode, setMode] = useState<'picked' | 'shots'>(picked ? 'picked' : shots.length ? 'shots' : 'picked');
  const [name, setName] = useState(() => nextSegmentName(state, t.segmentPrefix));
  const [fit, setFit] = useState(true), [open, setOpen] = useState(false);
  const initial = useMemo(() => segmentsByShot(scopeView(state, scope).layers, shots, t.segmentShotName, state.edits.tracks?.find(x => x.id === DEFAULT_VIDEO_TRACK)?.under), [state, scope, shots, t]);
  const made = initial.filter(x => x.layers.length).length;
  const close = (e: React.KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(); } };
  // Take focus when opened (also from the left rail's 分段 tab), so Escape closes it.
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { if (!box.current?.contains(document.activeElement)) box.current?.focus(); }, []);
  const option = (key: 'picked' | 'shots', title: string, help: string, disabled: boolean) => <button type="button" role="radio" aria-checked={mode === key} disabled={disabled} className={`seg-option ${mode === key ? 'on' : ''}`} onClick={() => setMode(key)}>
    <i className="seg-radio" aria-hidden="true" /><span><b>{title}</b><small>{help}</small></span></button>;
  return <div ref={box} tabIndex={-1} className="keys-dialog seg-dialog" role="dialog" aria-modal="true" aria-label={t.segmentCreateTitle} onPointerDown={e => { if (e.target === e.currentTarget) onClose(); }} onKeyDown={close}>
    <form className="keys-card seg-card seg-precomp" onSubmit={e => { e.preventDefault(); if (mode === 'picked') onPicked(name.trim() || nextSegmentName(state, t.segmentPrefix), { fit, open }); else onByShot(initial, open); }}>
      <header><h2>{t.segmentCreateTitle}</h2></header>
      <label className="seg-field"><span>{t.segmentName}</span><input type="text" value={name} maxLength={120} autoFocus disabled={mode === 'shots'} onChange={e => setName(e.target.value)} /></label>
      <div className="seg-options" role="radiogroup" aria-label={t.segmentCreateTitle}>
        {option('picked', t.segmentMovePicked(picked), picked ? t.segmentMovePickedHelp(name.trim() || nextSegmentName(state, t.segmentPrefix)) : t.segmentPickFirst, !picked)}
        {option('shots', t.segmentByShot, shots.length ? t.segmentByShotHelpN(made) : t.segmentNoShots, !shots.length)}
      </div>
      <label className="seg-check"><input type="checkbox" checked={fit} disabled={mode === 'shots'} onChange={e => setFit(e.target.checked)} /><span>{t.segmentFit}</span></label>
      <label className="seg-check"><input type="checkbox" checked={open} onChange={e => setOpen(e.target.checked)} /><span>{t.segmentOpenAfter}</span></label>
      <footer><button type="button" className="seg-cancel" onClick={onClose}>{t.segmentCancel}</button>
        <button type="submit" className="seg-primary" disabled={mode === 'picked' ? !picked : !made}>{t.segmentCreateButton}</button></footer>
    </form>
  </div>;
}
