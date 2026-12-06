import { useEffect, useMemo, useRef, useState } from 'react';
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
import { apiPath, projectHeaders } from './api.js';
import type { Caption, Clip } from '@mografy/core';
import { setShotEnd, setShy, shyOf } from './shots.js';
import { clipsOf, deleteClip } from './video-edit.js';
import { addCaption, captionsOf, deleteCaption, pasteCaptions, setCaption, splitCaption } from './captions.js';
import { audioOf, removeSound } from './audio-edit.js';
import { COMPONENT_DRAG, deletePart, placeComponent } from './parts.js';
import { VideoIcon } from '@phosphor-icons/react/dist/csr/Video';
import { MusicNoteIcon } from '@phosphor-icons/react/dist/csr/MusicNote';
import { readLocal, writeLocal } from './storage.js';
import { MIN_CLIP } from './video-edit';

const SHY_KEY = 'mografy.timeline.hideShy';
/** Fold out of the list (shy): a row tucking up into a line; filled when the row is folded. */
const Shy = ({ on, size = 14 }: { on: boolean; size?: number }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
  <path d="M4 5h16" /><rect x="5" y="10" width="14" height="9" rx="2" fill={on ? 'currentColor' : 'none'} /><path d="M9 14.5l3-2.5 3 2.5" stroke={on ? 'var(--ui)' : 'currentColor'} /></svg>;

/** Track colours, in the order shots use them; muted so the scene's own colours read true. */
const ZOOM_MIN = 1, ZOOM_MAX = 12, SNAP_PX = 8;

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
  const shown = state?.layers ?? [];
  // ---------------------------------------------------------------- shots as markers above the ruler
  const sceneShots = snapshot.scene?.meta.shots ?? [];
  const [shotEdit, setShotEdit] = useState<number[] | null>(null);
  const shotDrag = useRef<{ index: number; x0: number; ends: number[] } | null>(null);
  useEffect(() => { if (!shotDrag.current) setShotEdit(null); }, [snapshot.scene?.version]);
  const shotEndList = shotEdit ?? sceneShots.map(x => x.end);
  // The short label is the title's own shot ID ("S05 後台" → S05), so a film whose shot list was trimmed keeps its IDs.
  const markers = sceneShots.map((x, i) => ({ i, id: /^S\d+/.exec(x.title ?? '')?.[0] ?? `S${String(i + 1).padStart(2, '0')}`, title: x.title || `S${String(i + 1).padStart(2, '0')}`, start: i ? shotEndList[i - 1]! : 0, end: shotEndList[i]!, colour: shotColour(i + 1) }));
  // ---------------------------------------------------------------- shy (害羞): rows the list may hide; they still draw
  const shy = state ? shyOf(state) : new Set<string>();
  const [hideShy, setHideShyState] = useState(() => readLocal(SHY_KEY) === '1');
  const setHideShy = (v: boolean) => { setHideShyState(v); writeLocal(SHY_KEY, v ? '1' : '0'); };
  const hides = (id: string) => hideShy && shy.has(id);
  const toggleShy = (id: string) => { if (state) editor.commit(s => setShy(s, [id], !shy.has(id))); };
  // ---------------------------------------------------------------- shots are layers (a film without its own layers)
  // Each shot is a shot layer; the shot row stands for them, so they get no rows of their own.
  const shotIds = new Set(editor.meta?.sequence && state ? state.layers.filter(l => /^shot-\d+$/.test(l.base)).map(l => l.id) : []);
  // ---------------------------------------------------------------- video and sound clips the AI placed (timeline_edit)
  // They show as rows like layers', after the layers: click one to pick it, Delete removes it. Nothing else edits them here.
  const videoClips = state ? clipsOf(state) : [];
  const sounds = state ? audioOf(state) : [];
  const selClip = editor.media?.kind === 'video' ? editor.media.id : null, selSound = editor.media?.kind === 'audio' ? editor.media.id : null;
  // The names column's own menu (right-click its empty space).
  const [addMenu, setAddMenu] = useState<{ x: number; y: number } | null>(null);
  useEffect(() => {
    if (!addMenu) return;
    const close = (e: PointerEvent) => { if (!(e.target as HTMLElement).closest('.layer-menu')) setAddMenu(null); };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [addMenu]);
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
    nudge: (l: TimelineLayer, dt: number) => { if (l.locked) { editor.flash(t.toastLocked); return; } editor.commit(s => sequence ? slideSequence(s, l.id, l.in + dt) : moveLayer(s, l.id, l.in + dt, duration, declared(l))); },
    trimTo: (l: TimelineLayer, edge: 'in' | 'out') => { if (l.locked) { editor.flash(t.toastLocked); return; } editor.commit(s => sequence ? trimSequence(s, l.id, edge, view.t) : trimLayer(s, l.id, edge, view.t, duration, declared(l))); },
    motion: (l: TimelineLayer, which: 'enter' | 'exit', motion: TimelineLayer['enter']) => editor.commit(s => setLayer(s, l.id, { [which]: motion }, declared(l))),
  };
  const mediaAct = {
    remove: (kind: 'video' | 'audio', id: string) => {
      editor.commit(s => kind === 'video' ? deleteClip(s, id) : removeSound(s, id)); editor.selectMedia(null);
      editor.flash(kind === 'video' ? t.videoDeleted : t.soundDeleted, false, true);
    },
  };

  /** A click on a layer selects it; a second click lets go. */
  const pickLayer = (id: string) => {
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
    // Esc closes a menu first, then lets go of the selection.
    if (e.key === 'Escape') {
      if (menu || trMenu || addMenu || shotMenu) { setMenu(null); setTrMenu(null); setAddMenu(null); setShotMenu(null); }
      else { editor.select(null); editor.selectMedia(null); editor.selectTransition(null); editor.selectCaption(null); editor.selectShot(null); }
      return;
    }
    if (editor.media && !mod && !e.altKey && (e.code === 'Delete' || e.code === 'Backspace')) { e.preventDefault(); mediaAct.remove(editor.media.kind, editor.media.id); return; }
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
    if (!menu) return;
    const close = (e: PointerEvent) => { if (!(e.target as HTMLElement).closest('.layer-menu')) setMenu(null); };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [menu]);

  // ---------------------------------------------------------------- dragging layers
  const startDrag = (e: ReactPointerEvent<HTMLElement>, l: TimelineLayer, mode: Drag['mode']) => {
    if (e.button !== 0 || !state) return;
    e.stopPropagation();
    editor.select(l.id); setMenu(null);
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

  const rowHeight = () => (names.current?.querySelector('li.layer') as HTMLElement | null)?.getBoundingClientRect().height ?? 40;
  const groupOf = () => shown.map(x => x.id);
  const startReorder = (e: ReactPointerEvent<HTMLElement>, l: TimelineLayer) => {
    if (e.button !== 0 || !state || renaming) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const group = groupOf(), from = group.indexOf(l.id);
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
    if (what === 'shy') setHideShy(!hideShy);
    else if (what === 'keys') setKeysOpen(true);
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
      if (!(e.target as HTMLElement).closest('.solid')) { editor.select(null); editor.selectMedia(null); editor.selectTransition(null); editor.selectCaption(null); editor.selectShot(null); }
      e.currentTarget.setPointerCapture(e.pointerId); onSeek(at(e.clientX));
    },
    onPointerMove: (e: ReactPointerEvent<HTMLDivElement>) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) onSeek(at(e.clientX)); },
  };
  // ---------------------------------------------------------------- motion clips (.mografy placed on the film)
  const clips = state?.edits.clips ?? [];
  const clipLengths = useClipLengths(clips, snapshot.projectDir);
  const [clipMenu, setClipMenu] = useState<{ id: string; x: number; y: number } | null>(null);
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
  // A built-in component dragged from the left rail becomes one layer, starting where it was dropped.
  const dropProps = {
    onDragOver: (e: React.DragEvent) => { if (![...e.dataTransfer.types].includes(COMPONENT_DRAG)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; },
    onDrop: (e: React.DragEvent) => {
      const component = e.dataTransfer.getData(COMPONENT_DRAG); if (!component) return;
      e.preventDefault();
      const { id, name } = JSON.parse(component) as { id: string; name: string };
      void placeComponent(editor, snapshot.projectDir, id, name, area.current ? at(e.clientX) : view.t, duration)
        .then(() => editor.flash(t.railComponentAdded(name)), (error: Error) => editor.flash(t.railComponentFailed(error.message), true));
    },
  };
  useEffect(() => {
    if (!clipMenu) return;
    const close = (e: PointerEvent) => { if (!(e.target as HTMLElement).closest('.layer-menu')) setClipMenu(null); };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [clipMenu]);
  const menuClip = clipMenu ? clips.find(c => c.id === clipMenu.id) : undefined;

  const openMenu = (e: ReactMouseEvent, l: TimelineLayer) => { e.preventDefault(); editor.select(l.id); setMenu({ id: l.id, x: e.clientX, y: e.clientY }); };
  const menuLayer = menu ? state?.layers.find(l => l.id === menu.id) : undefined;

  // ---------------------------------------------------------------- rows: each has its name on the left and its lane on the right
  type Row = { name: React.ReactNode; lane: React.ReactNode };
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
    const ph = phases(l), length = Math.max(1e-6, l.out - l.in), current = editor.selected === l.id, lifting = reorder?.moved && reorder.id === l.id;
    return {
      name: <li key={`l-${l.id}`} className={`layer ${current ? 'current' : ''} ${l.hidden ? 'is-hidden' : 'shown'} ${lifting ? 'lifting' : ''}`} style={{ '--shift': shiftOf(l.id), '--lc': l.colour ?? '#8a8f98' } as CSSProperties} onContextMenu={e => openMenu(e, l)}>
        {renaming === l.id
          ? <input className="tl-rename" type="text" autoFocus defaultValue={l.name} aria-label={t.rename} title={t.renameHint} maxLength={120}
              onKeyDown={e => { e.stopPropagation(); if (e.key === 'Enter') e.currentTarget.blur(); else if (e.key === 'Escape') { e.currentTarget.value = l.name; e.currentTarget.blur(); } }}
              onBlur={e => { act.rename(l, e.currentTarget.value); setRenaming(null); }} />
          : <><button className={`tl-caret ${openProps.has(l.id) ? 'open' : ''}`} aria-expanded={openProps.has(l.id)} aria-label={t.layerProps} title={t.layerProps} onClick={() => toggleProps(l.id)}><svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M3 2l4 3-4 3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg></button><button className="tl-name" {...reorderProps(l)} onClick={() => pickLayer(l.id)} onDoubleClick={() => setRenaming(l.id)} title={`${l.name}: ${l.in.toFixed(2)}–${l.out.toFixed(2)}s · ${t.dragToReorder}`}><b className="tl-grip" aria-hidden="true" /><i style={{ background: l.colour ?? '#8a8f98' }} /><span>{l.name}</span>{badge(l) ? <em className="tl-sub">{badge(l)}</em> : null}</button></>}
        {shyButton(l.id)}
        <button className={`tl-lock ${l.locked ? 'on' : ''}`} aria-label={l.locked ? t.unlock : t.lock} aria-pressed={l.locked} title={l.locked ? t.unlock : t.lock} onClick={() => act.lock(l)}><Lock /></button>
        {sequence ? null : <button className="tl-eye" aria-label={l.hidden ? t.show : t.hide} aria-pressed={l.hidden} title={`${l.hidden ? t.show : t.hide} (H)`} onClick={() => act.hide(l)}><Eye open={!l.hidden} /></button>}
      </li>,
      lane: <div key={`l-${l.id}`} className={`tl-row layer ${current ? 'current' : ''} ${lifting ? 'lifting' : ''}`} style={{ '--shift': shiftOf(l.id) } as CSSProperties} onContextMenu={e => openMenu(e, l)}>
        <div className={`solid ${current ? 'current' : ''} ${l.hidden ? 'is-hidden' : ''} ${l.locked ? 'is-locked' : ''}`} data-layer={l.id}
          style={{ left: pct(l.in), width: pct(length), '--c': l.colour ?? '#8a8f98' } as CSSProperties}
          title={`${l.name}: ${l.in.toFixed(2)}–${l.out.toFixed(2)}s · ${t.enter} ${t.motions[l.enter]} · ${t.exit} ${t.motions[l.exit]}`}
          {...dragProps(l, 'move')}>
          {ph.enter > 0 ? <i className="phase enter" style={{ width: `${(ph.enter / length) * 100}%` }} /> : null}
          {ph.exit > 0 ? <i className="phase exit" style={{ width: `${(ph.exit / length) * 100}%` }} /> : null}
          <span>{l.name}{l.enter !== 'none' || l.exit !== 'none' ? <em className="solid-motion"> · {t.motions[l.enter]} → {t.motions[l.exit]}</em> : null}</span>
          {l.locked ? null : <>{sequence && state?.layers[0]?.id === l.id ? null : <b className="handle in" {...dragProps(l, 'in')} />}<b className="handle out" {...dragProps(l, 'out')} /></>}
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
    name: <li key="clips" className="clips"><span><i />{t.clipsTrack}</span></li>,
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
  /** The shot a time falls in, by index (the last shot past the end); -1 without shots. */
  const shotAt = (time: number) => { if (!markers.length) return -1; const i = markers.findIndex(m => time < m.end - 1e-6); return i < 0 ? markers.length - 1 : i; };
  /** A clip the AI placed: a row like a layer's, in the colour of the shot it starts in; click to pick, Delete removes. */
  const mediaRow = (kind: 'video' | 'audio', c: { id: string; file: string; start: number; from: number; to: number; volume: number }): Row => {
    const length = Math.max(frame, c.to - c.from), current = (kind === 'video' ? selClip : selSound) === c.id;
    const i = shotAt(c.start), colour = i >= 0 ? markers[i]!.colour : FILM_COLOUR, name = basename(c.file);
    const pick = () => { editor.selectMedia(current ? null : { kind, id: c.id }); };
    const title = `${name}: ${c.start.toFixed(2)}–${(c.start + length).toFixed(2)}s · ${t.videoVolume} ${Math.round(c.volume * 100)}%`;
    return {
      name: <li key={`m-${c.id}`} className={`media-row ${kind} ${current ? 'current' : ''}`} style={{ '--lc': colour } as CSSProperties}>
        <button className="tl-name" onClick={pick} title={title}><i style={{ background: colour }} />{kind === 'video' ? <VideoIcon size={14} className="media-kind" aria-hidden="true" /> : <MusicNoteIcon size={14} className="media-kind" aria-hidden="true" />}<span>{name}</span></button>
      </li>,
      lane: <div key={`m-${c.id}`} className={`tl-row layer media-lane ${current ? 'current' : ''}`}>
        <div className={`solid media-clip ${current ? 'current' : ''}`} {...(kind === 'video' ? { 'data-video-clip': c.id } : { 'data-sound': c.id })}
          style={{ left: pct(c.start), width: pct(length), '--c': colour } as CSSProperties} title={title}
          onPointerDown={e => { if (e.button !== 0) return; e.stopPropagation(); pick(); }}>
          <span>{name}</span>
        </div>
      </div>,
    };
  };
  const rowList: Row[] = [];
  rowList.push(...captionRow());
  const listed = shown.filter(l => !shotIds.has(l.id));
  rowList.push(...(state ? listed.flatMap(layerRows) : []), ...shotRows(), ...motionClipRow());
  rowList.push(...videoClips.map(c => mediaRow('video', c)), ...sounds.map(c => mediaRow('audio', c)));
  if (project.audio) rowList.push({ name: <li key="music" className="music" title={project.audio.path}><span><i />{basename(project.audio.path)}</span></li>, lane: <div key="music" className="tl-row music-lane">{musicLane()}</div> });

  // What "hide shy" leaves out of this view, named under the rows.
  const shyHidden = hideShy && state ? [
    ...shown.filter(l => shy.has(l.id)).map(l => l.name),
  ] : [];
  // Double-click a shot to rename it. In a film without its own layers the shots are the shot layers, so the name is
  // that layer's (saved in timeline.json); a film with layers names its shots in the scene's beat table.
  const [renamingShot, setRenamingShot] = useState<number | null>(null);
  // Right-click a shot: only what a shot can already do (rename, jump, add a subtitle there).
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
  return <div className={`timeline ${settings.density}`} style={{ '--tl-rows': rows, '--names': `${namesPanel.width}px` } as CSSProperties} {...dropProps} onPointerMove={zoomZone} onPointerLeave={() => setNearZoom(false)}>
    {/* Zoom, out of sight until the pointer reaches the timeline's top-right corner; ⌘ + scroll works as before. */}
    <div className={`tl-zoom-zone ${nearZoom ? 'near' : ''}`}><div className="tl-zoom" role="group" aria-label={t.tlZoom}>
      <button aria-label={t.tlZoomOut} title={t.tlZoomOut} disabled={zoom <= ZOOM_MIN} onClick={() => zoomTo(zoom / 1.5)}>−</button>
      <input type="range" aria-label={t.tlZoom} min={0} max={1000} value={Math.round(Math.log(zoom / ZOOM_MIN) / Math.log(ZOOM_MAX / ZOOM_MIN) * 1000)} onChange={e => zoomTo(ZOOM_MIN * Math.pow(ZOOM_MAX / ZOOM_MIN, Number(e.currentTarget.value) / 1000))} />
      <button aria-label={t.tlZoomIn} title={t.tlZoomIn} disabled={zoom >= ZOOM_MAX} onClick={() => zoomTo(zoom * 1.5)}>＋</button>
      <button className="tl-zoom-fit" disabled={zoom === 1} onClick={() => zoomTo(1)}>{t.zoomFit}</button>
    </div></div>
    <div className="tl-frame">
    <PanelHandle side="left" panel={namesPanel} label={t.resizeNames} />
    <div className="tl-body">
      <ul className="tl-names" ref={names} aria-label={t.timeline} title={t.namesMenuHint} onContextMenu={e => { if (e.defaultPrevented || (e.target as HTMLElement).closest('li.layer, li.media-row, li.clips')) return; e.preventDefault(); setAddMenu({ x: e.clientX, y: e.clientY }); }}>
        <li className="tl-ruler-gap">
      <div className="tl-tools-end tl-corner">
            {editor.saving ? <span className="tl-saving" title={t.saving} aria-label={t.saving} /> : null}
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
          <div className="ruler">
            {frames <= 600 * zoom ? <div className="frame-ticks" style={{ backgroundSize: `${100 / frames}% 100%` }} /> : null}
            {ticks(duration, zoom).map(x => <span key={x} style={{ left: pct(x) }}>{x}s</span>)}
            {/* Slide stops and review marks belong to Present mode, not the video timeline. */}
          </div>
          {markers.length || cutList.length ? <div className="shot-markers" role="group" aria-label={t.shotMarkers}>
            {markers.map(m => { const span = Math.max(0, Math.min(duration, m.end) - m.start); return <div key={m.i} className={`shot-marker ${view.t >= m.start && view.t < m.end ? 'current' : ''} ${editor.shot === m.i ? 'on' : ''}`} data-shot={m.i} style={{ left: pct(m.start), width: `calc(${pct(span)} - 1px)`, '--c': m.colour } as CSSProperties}
              title={`${m.title}: ${m.start.toFixed(2)}–${m.end.toFixed(2)}s · ${t.shotMarkerHint}`}
              onPointerDown={e => { if (e.button !== 0 || renamingShot === m.i) return; e.stopPropagation(); editor.selectShot(m.i); onSeek(m.start); }}
              onDoubleClick={e => { e.stopPropagation(); renameShot.start(m.i); }}
              onContextMenu={e => { e.preventDefault(); e.stopPropagation(); editor.selectShot(m.i); setShotMenu({ i: m.i, x: e.clientX, y: e.clientY }); }}>
              {renamingShot === m.i ? <input className="shot-rename" autoFocus defaultValue={m.title} maxLength={120} aria-label={t.shotRename}
                onPointerDown={e => e.stopPropagation()} onDoubleClick={e => e.stopPropagation()}
                onBlur={e => renameShot.save(m.i, e.currentTarget.value)}
                onKeyDown={e => { e.stopPropagation(); if (e.key === 'Enter') e.currentTarget.blur(); else if (e.key === 'Escape') { e.currentTarget.value = m.title; e.currentTarget.blur(); } }} />
                : <span>{fitLabel(m.title, m.id, (span / duration) * areaWidth - 10)}</span>}
              {m.i < markers.length - 1 && state ? <b className="shot-edge" aria-label={t.shotMarkerDrag(m.title)} {...markerProps(m.i)} /> : null}
            </div>; })}
            {/* Transitions sit on the cuts, as in an editor: as wide as they last, drag to move, ends to stretch, right-click for more. */}
            {cutList.map((s, i) => <div key={`tr-${i}`} className={`shot-tr ${trPick === i ? 'on' : ''}`} data-transition={i} style={{ left: pct(s.start), width: pct(Math.max(frame, s.end - s.start)) }}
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
      {state?.edits.parts?.some(p => p.id === menuLayer.id) ? <><hr /><button role="menuitem" className="danger" onClick={() => { const name = menuLayer.name; editor.commit(s => deletePart(s, menuLayer.id)); editor.select(null); setMenu(null); editor.flash(t.partDeleted(name), false, true); }}>{t.partDeleteNow}</button></> : null}
    </div> : null}
    {/* The names column's own menu (right-click its empty space): what the toolbar row used to hold. */}
    {shotMenu && markers[shotMenu.i] ? <div ref={fitMenu} className="layer-menu shot-menu" role="menu" aria-label={markers[shotMenu.i]!.title} style={{ left: Math.min(shotMenu.x, innerWidth - 276), top: shotMenu.y }}>
      <button role="menuitem" onClick={() => { const i = shotMenu.i; setShotMenu(null); renameShot.start(i); }}>{t.rename}<kbd>↵</kbd></button>
      <button role="menuitem" onClick={() => { onSeek(markers[shotMenu.i]!.start); setShotMenu(null); }}>{t.shotJump}</button>
      <button role="menuitem" onClick={() => { const at = markers[shotMenu.i]!.start; setShotMenu(null); editor.request('caption', at); }}>{t.shotAddCaption}<kbd>T</kbd></button>
    </div> : null}
    {addMenu ? <div ref={fitMenu} className="layer-menu add-track-menu" role="menu" aria-label={t.timeline} style={{ left: Math.min(addMenu.x, innerWidth - 276), top: Math.min(addMenu.y, innerHeight - 320) }}>
      {layered ? <button role="menuitemcheckbox" aria-checked={hideShy} onClick={() => { setHideShy(!hideShy); setAddMenu(null); }}>{t.shyHide}</button> : null}
      <button role="menuitem" onClick={() => { setKeysOpen(true); setAddMenu(null); }}>{t.shortcuts}<kbd>?</kbd></button>
      <hr />
      <button role="menuitem" disabled={zoom === 1} onClick={() => { zoomTo(1); setAddMenu(null); }}>{t.fit}</button>
      <button role="menuitem" disabled={zoom <= ZOOM_MIN} onClick={() => { zoomTo(zoom / 1.5); setAddMenu(null); }}>{t.zoomOut}<kbd>⌘ scroll</kbd></button>
      <button role="menuitem" disabled={zoom >= ZOOM_MAX} onClick={() => { zoomTo(zoom * 1.5); setAddMenu(null); }}>{t.zoomIn}</button>
    </div> : null}
    {menuClip && clipMenu ? <div ref={fitMenu} className="layer-menu" role="menu" aria-label={menuClip.name ?? menuClip.id} style={{ left: Math.min(clipMenu.x, innerWidth - 276), top: Math.min(clipMenu.y, innerHeight - 160) }}>
      <div className="menu-title">{menuClip.name ?? menuClip.id}</div>
      <button role="menuitem" onClick={() => { onSeek(menuClip.start); setClipMenu(null); }}>{t.jump}</button>
      <button role="menuitem" onClick={() => { editor.commit(s => withClips(s, list => list.map(x => x.id === menuClip.id ? { ...x, hidden: !x.hidden } : x))); setClipMenu(null); }}>{menuClip.hidden ? t.clipShow : t.clipHide}</button>
      <button role="menuitem" onClick={() => { editor.commit(s => withClips(s, list => list.filter(x => x.id !== menuClip.id))); setClipMenu(null); }}>{t.clipRemove}</button>
    </div> : null}
    {trMenu ? <div ref={fitMenu} className="layer-menu" role="menu" aria-label={t.transitions} style={{ left: Math.min(trMenu.x, innerWidth - 276), top: Math.min(trMenu.y, innerHeight - 120) }}>
      <div className="menu-title">{snapshot.project?.review.transitions[trMenu.index]?.name ?? t.transitions}</div>
      <button role="menuitem" onClick={() => { onSeek(snapshot.project?.review.transitions[trMenu.index]?.start ?? 0); setTrMenu(null); }}>{t.jump}</button>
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
