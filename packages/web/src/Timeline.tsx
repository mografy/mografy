import { useEffect, useMemo, useRef, useState } from 'react';
import type React from 'react';
import type { CSSProperties, MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from 'react';
import { beatAt, beatTimes } from '@mografy/core/browser';
import { FILM_COLOUR, shotColour } from '@mografy/runtime';
import type { Snapshot } from '@mografy/core';
import type { AudioTrack } from './audio.js';
import type { PlayerView } from './player.js';
import { useT } from './i18n.js';
import { useSettings } from './settings.js';
import { ignoreKey, useKeydown } from './shortcuts.js';
import type { T } from './i18n.js';
import type { TimelineEditor } from './useTimeline.js';
import type { Keyframes } from './useKeyframes.js';
import { keyframeRows } from './KeyframeRows.js';
import { snap, snapTargets } from './timeline-edit.js';
import type { SnapTarget, TimelineState } from './timeline-edit.js';
import { PanelHandle, usePanelWidth } from './PanelResize.js';
import { basename, transitionName } from './format.js';
import { apiPath, projectHeaders } from './api.js';
import type { Clip } from '@mografy/core';
import { setShotEnd } from './shots.js';
import { clipsOf, deleteClip } from './video-edit.js';
import { captionsOf, sceneSubtitles, shotIndexAt } from './captions.js';
import { audioOf, removeSound } from './audio-edit.js';
import { COMPONENT_DRAG, placeComponent } from './parts.js';
import { placeMotionFile } from './motion-clips.js';
import { VideoIcon } from '@phosphor-icons/react/dist/csr/Video';
import { FilmStripIcon } from '@phosphor-icons/react/dist/csr/FilmStrip';
import { WaveformIcon } from '@phosphor-icons/react/dist/csr/Waveform';
import { readLocal, writeLocal } from './storage.js';
import { MIN_CLIP } from './video-edit';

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
interface Solid { name: string; start: number; end: number }

/** The review transitions, as the solids the shots band draws on its cuts. */
function transitionSolids(snapshot: Snapshot, duration: number, t: T, list?: Transition[] | null): Solid[] {
  return (list ?? snapshot.project?.review.transitions ?? []).map((tr, i) => ({ name: tr.name ?? `${t.transitions} ${i + 1}`, start: tr.start, end: Math.min(tr.end, duration) }));
}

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

/**
 * The timeline: shots (with their transitions), subtitles, the AI's video and sound clips and the music. A film's
 * animation layers are not listed: the AI adjusts them (timeline_edit), the editor does not.
 */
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

export function Timeline({ view, snapshot, audio, onSeek, editor, keyframes, onTransitions, rows }: { rows: number; keyframes: Keyframes; view: PlayerView; snapshot: Snapshot; audio: AudioTrack | undefined; onSeek(t: number): void; editor: TimelineEditor; onTransitions(list: Transition[]): Promise<void> }) {
  const t = useT(), settings = useSettings();
  const project = snapshot.project!, duration = view.duration || snapshot.scene?.meta.duration || 1;
  const [zoom, setZoom] = useState(1);
  const [guide, setGuide] = useState<SnapTarget | null>(null);
  const [keysOpen, setKeysOpen] = useState(false);
  // The row-name column, as wide as the viewer drags it.
  const namesPanel = usePanelWidth(NAMES_KEY, 200, 140, 560);
  const scroller = useRef<HTMLDivElement>(null), area = useRef<HTMLDivElement>(null);
  // The track area's width in pixels, for labels that show only when they fit.
  const [areaWidth, setAreaWidth] = useState(0);
  useEffect(() => {
    const el = area.current; if (!el) return;
    const observer = new ResizeObserver(() => setAreaWidth(el.clientWidth)); observer.observe(el); setAreaWidth(el.clientWidth);
    return () => observer.disconnect();
  }, []);
  const state = editor.state, layered = !!state;
  // ---------------------------------------------------------------- shots as markers above the ruler
  const sceneShots = snapshot.scene?.meta.shots ?? [];
  const [shotEdit, setShotEdit] = useState<number[] | null>(null);
  const shotDrag = useRef<{ index: number; x0: number; ends: number[] } | null>(null);
  useEffect(() => { if (!shotDrag.current) setShotEdit(null); }, [snapshot.scene?.version]);
  const shotEndList = shotEdit ?? sceneShots.map(x => x.end);
  // The short label is the title's own shot ID ("S05 後台" → S05), so a film whose shot list was trimmed keeps its IDs.
  const markers = sceneShots.map((x, i) => ({ i, id: /^S\d+/.exec(x.title ?? '')?.[0] ?? `S${String(i + 1).padStart(2, '0')}`, title: x.title || `S${String(i + 1).padStart(2, '0')}`, start: i ? shotEndList[i - 1]! : 0, end: shotEndList[i]!, colour: shotColour(i + 1) }));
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
  useEffect(() => { if (!span.current) setTrs(null); }, [snapshot.scene?.version, snapshot.project?.review]);
  // Transitions sit on the shots band, on their cuts.
  const cutList = useMemo(() => transitionSolids(snapshot, duration, t, trs), [snapshot, duration, t, trs]);
  // The transition picked on the shots band: a fill here, and the right panel's subject.
  const trPick = editor.transition;
  const grid = project.audio ?? snapshot.scene?.meta.tempo;
  const beats = useMemo(() => {
    if (!grid) return [];
    const g = { bpm: grid.bpm, offset: grid.offset ?? 0, beatsPerBar: grid.beatsPerBar };
    return beatTimes(duration, g).map(x => ({ t: x, bar: beatAt(x, g).beatInBar === 0 }));
  }, [grid, duration]);
  const frame = 1 / (snapshot.scene?.meta.fps ?? 30);
  const pct = (x: number) => `${(x / duration) * 100}%`;
  const secondsPerPx = () => duration / Math.max(1, area.current?.getBoundingClientRect().width ?? 1);
  const at = (clientX: number) => { const r = area.current!.getBoundingClientRect(); return Math.min(1, Math.max(0, (clientX - r.left) / r.width)) * duration; };
  const frames = Math.round(duration * view.fps);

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

  const mediaAct = {
    remove: (kind: 'video' | 'audio', id: string) => {
      editor.commit(s => kind === 'video' ? deleteClip(s, id) : removeSound(s, id)); editor.selectMedia(null);
      editor.flash(kind === 'video' ? t.videoDeleted : t.soundDeleted, false, true);
    },
  };

  // Timeline shortcuts; playback keys stay with usePlayerShortcuts.
  useKeydown(e => {
    // The shortcuts sheet is a modal of its own: Esc or ? closes it, everything else waits.
    if (keysOpen && (e.key === 'Escape' || e.key === '?')) { e.preventDefault(); setKeysOpen(false); return; }
    if (ignoreKey(e)) return;
    const mod = e.metaKey || e.ctrlKey;
    if (!layered && !(mod && e.code === 'KeyZ')) return;
    if (mod && e.code === 'KeyZ') { e.preventDefault(); const done = e.shiftKey ? editor.redo() : editor.undo(); editor.flash(done ? (e.shiftKey ? t.toastRedo : t.toastUndo) : t.toastNothing); return; }
    if (e.key === '?' || (e.shiftKey && e.code === 'Slash')) { e.preventDefault(); setKeysOpen(v => !v); return; }
    // Esc closes a menu first, then lets go of the selection.
    if (e.key === 'Escape') {
      if (addMenu) setAddMenu(null);
      else { editor.selectMedia(null); editor.selectTransition(null); editor.selectShot(null); }
      return;
    }
    if (editor.media && !mod && !e.altKey && (e.code === 'Delete' || e.code === 'Backspace')) { e.preventDefault(); mediaAct.remove(editor.media.kind, editor.media.id); return; }
    // T: type a subtitle into the shot at the playhead, in the right panel.
    if (!mod && !e.altKey && e.code === 'KeyT') { e.preventDefault(); editor.request('caption', view.t); return; }
  }, { enabled: layered || keyframes.active });
  const startSpan = (e: ReactPointerEvent<HTMLElement>, index: number, mode: 'move' | 'in' | 'out') => {
    if (e.button !== 0) return;
    e.stopPropagation(); editor.selectTransition(index);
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
  // ---------------------------------------------------------------- subtitles: shown and edited on each shot's panel
  // A shot's marker says how many subtitles start in it (the timeline file's, and the scene's own).
  const capCounts = new Map<number, number>();
  for (const time of [...captionsOf(state).map(c => c.in), ...sceneSubtitles(snapshot, state?.layers ?? [], snapshot.project?.params ?? {}).map(x => x.in)]) {
    const i = shotIndexAt(markers.map(m => m.end), time); capCounts.set(i, (capCounts.get(i) ?? 0) + 1);
  }
  // ⌘K finds the names column's menu items too.
  useEffect(() => {
    const what = editor.ask?.what;
    if (what === 'keys') setKeysOpen(true);
  }, [editor.ask]); // eslint-disable-line react-hooks/exhaustive-deps
  const scrub = {
    onPointerDown: (e: ReactPointerEvent<HTMLDivElement>) => {
      if (e.button !== 0) return;
      // A click on empty track space seeks and lets go of the selection.
      if (!(e.target as HTMLElement).closest('.solid')) { editor.selectMedia(null); editor.selectTransition(null); editor.selectShot(null); }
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
  // A built-in component dragged from the left rail becomes one part of the film (an unlisted layer), from where it was dropped.
  // A .mografy file (dropped here, or picked from the names column's menu) becomes a clip.
  const filePicker = useRef<HTMLInputElement>(null);
  const latest = useRef(editor); latest.current = editor;
  const placeFiles = async (files: File[], time: number) => {
    const meta = snapshot.scene?.meta; if (!state || !meta) { editor.flash(t.clipLayersOnly, true); return; }
    const names: string[] = [], fonts = new Set<string>(), late: string[] = [];
    // At the film's last moment means after it.
    let start = time >= duration - Math.max(1.5 / meta.fps, 8 / (area.current?.clientWidth || Infinity) * duration) ? duration : time, length = duration;
    try {
      for (const file of files) {
        const placed = await placeMotionFile(() => latest.current, snapshot.projectDir, file, { width: meta.width, height: meta.height, duration: length, fps: meta.fps }, start);
        names.push(placed.name); late.push(...placed.late); for (const font of placed.fonts) fonts.add(font);
        length = placed.length; start = Math.min(placed.end, length);
      }
    } catch (error) { editor.flash(t.railComponentFailed((error as Error).message), true); return; }
    const notes = [...(fonts.size ? [t.clipNoFont([...fonts].join(', '))] : []), ...(late.length ? [t.clipLate(late.join(', '))] : [])];
    editor.flash([t.railComponentAdded(names.join(', ')), ...notes].join(' '), notes.length > 0);
  };
  const dropProps = {
    onDragOver: (e: React.DragEvent) => { const types = [...e.dataTransfer.types]; if (!types.includes(COMPONENT_DRAG) && !types.includes('Files')) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; },
    onDrop: (e: React.DragEvent) => {
      const files = [...e.dataTransfer.files];
      if (files.length) {
        e.preventDefault();
        const motion = files.filter(f => /\.mografy$/i.test(f.name));
        if (motion.length) void placeFiles(motion, area.current ? at(e.clientX) : view.t); else editor.flash(t.clipFilesOnly, true);
        return;
      }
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


  // ---------------------------------------------------------------- rows: each has its name on the left and its lane on the right
  type Row = { name: React.ReactNode; lane: React.ReactNode };
  // One row a clip, the front one first: clips may play at the same time.
  const motionClipRow = (): Row[] => [...clips].reverse().map(c => {
    const length = clipLengths[c.file] ?? 2, end = c.loop ? duration : Math.min(duration, c.start + length), name = c.name ?? basename(c.file);
    return {
      name: <li key={`clip-${c.id}`} className="clips" title={`${t.clipsTrack}: ${name}`}><span><i />{name}</span></li>,
      lane: <div key={`clip-${c.id}`} className="tl-row clip-lane">
        <div className={`solid clip ${c.hidden ? 'is-hidden' : ''}`} data-clip={c.id} style={{ left: pct(c.start), width: pct(Math.max(frame, end - c.start)), '--c': '#e8823a' } as CSSProperties}
          title={`${name}: ${c.start.toFixed(2)}s · ${basename(c.file)} · ${t.clipDrag}`} {...clipProps(c)}>
          <span>{name}</span>
        </div>
      </div>,
    };
  });
  const musicLane = () => <>
    {audio ? <Waveform audio={audio} duration={duration} zoom={zoom} ready={view.sound !== 'loading' && view.sound !== 'none' && view.sound !== 'error'} /> : null}
    {view.sound === 'loading' || view.sound === 'error' ? <span className="music-label">{view.sound === 'loading' ? t.loadingMusic : (audio?.error || t.musicFailed)}</span> : null}
  </>;
  /** The shot a time falls in, by index (the last shot past the end); -1 without shots. */
  const shotAt = (time: number) => { if (!markers.length) return -1; const i = markers.findIndex(m => time < m.end - 1e-6); return i < 0 ? markers.length - 1 : i; };
  /** A clip the AI placed: a row, in the colour of the shot it starts in; click to pick, Delete removes. */
  const mediaRow = (kind: 'video' | 'audio', c: { id: string; file: string; start: number; from: number; to: number; volume: number }): Row => {
    const length = Math.max(frame, c.to - c.from), current = (kind === 'video' ? selClip : selSound) === c.id;
    const i = shotAt(c.start), colour = i >= 0 ? markers[i]!.colour : FILM_COLOUR, name = basename(c.file);
    const pick = () => { editor.selectMedia(current ? null : { kind, id: c.id }); };
    const title = `${name}: ${c.start.toFixed(2)}–${(c.start + length).toFixed(2)}s · ${t.videoVolume} ${Math.round(c.volume * 100)}%`;
    return {
      name: <li key={`m-${c.id}`} className={`media-row ${kind} ${current ? 'current' : ''}`} style={{ '--lc': colour } as CSSProperties}>
        <button className="tl-name" onClick={pick} title={title}><i style={{ background: colour }} />{kind === 'video' ? <VideoIcon size={14} className="media-kind" aria-hidden="true" /> : <WaveformIcon size={14} className="media-kind" aria-hidden="true" />}<span>{name}</span></button>
      </li>,
      lane: <div key={`m-${c.id}`} className={`tl-row media-lane ${current ? 'current' : ''}`}>
        <div className={`solid media-clip ${current ? 'current' : ''}`} {...(kind === 'video' ? { 'data-video-clip': c.id } : { 'data-sound': c.id })}
          style={{ left: pct(c.start), width: pct(length), '--c': colour } as CSSProperties} title={title}
          onPointerDown={e => { if (e.button !== 0) return; e.stopPropagation(); pick(); }}>
          <span>{name}</span>
        </div>
      </div>,
    };
  };
  // Kept between frames: hundreds of keyframes must not be laid out again for every frame that plays.
  const seekNow = useRef(onSeek); seekNow.current = onSeek;
  const keyRows = useMemo<Row[]>(() => keyframes.active ? keyframeRows({ keyframes, t, zh: settings.lang === 'zh', pct, secondsPerPx, onSeek: time => seekNow.current(time) }) : [],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [keyframes.active, keyframes.doc, keyframes.span, keyframes.layer, keyframes.keys, keyframes.open, duration, t, settings.lang]);
  const rowList: Row[] = [];
  // The Keyframes panel is open: the shot's animated layers and their keyframes come first.
  rowList.push(...keyRows);
  rowList.push(...motionClipRow());
  rowList.push(...videoClips.map(c => mediaRow('video', c)), ...sounds.map(c => mediaRow('audio', c)));
  if (project.audio) rowList.push({ name: <li key="music" className="music" title={project.audio.path}><span><i />{basename(project.audio.path)}</span></li>, lane: <div key="music" className="tl-row music-lane">{musicLane()}</div> });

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
      const targets = e.metaKey || e.ctrlKey || !settings.snapping ? [] : snapTargets(duration, view.t, beats);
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

  return <div className={`timeline ${settings.density}`} style={{ '--tl-rows': rows, '--names': `${namesPanel.width}px` } as CSSProperties} {...dropProps}>
    {/* How many shots, and the zoom slider (⌘ + scroll zooms too). */}
    <div className="tl-tools">
      <span className="tl-count">{markers.length ? t.shots(markers.length) : null}{editor.saving ? <span className="tl-saving" title={t.saving} aria-label={t.saving} /> : null}</span>
      <div className="tl-zoom" role="group" aria-label={t.tlZoom} title={`${t.zoom} (⌘ + scroll)`}>
        <button aria-label={t.tlZoomOut} title={t.tlZoomOut} disabled={zoom <= ZOOM_MIN} onClick={() => zoomTo(zoom / 1.5)}>−</button>
        <input type="range" aria-label={t.tlZoom} min={0} max={1000} value={Math.round(Math.log(zoom / ZOOM_MIN) / Math.log(ZOOM_MAX / ZOOM_MIN) * 1000)} onChange={e => zoomTo(ZOOM_MIN * Math.pow(ZOOM_MAX / ZOOM_MIN, Number(e.currentTarget.value) / 1000))} />
        <button aria-label={t.tlZoomIn} title={t.tlZoomIn} disabled={zoom >= ZOOM_MAX} onClick={() => zoomTo(zoom * 1.5)}>＋</button>
      </div>
    </div>
    <div className="tl-frame">
    <PanelHandle side="left" panel={namesPanel} label={t.resizeNames} />
    <div className="tl-body">
      <ul className="tl-names" aria-label={t.timeline} title={t.namesMenuHint} onContextMenu={e => { if (e.defaultPrevented || (e.target as HTMLElement).closest('li.media-row, li.clips')) return; e.preventDefault(); setAddMenu({ x: e.clientX, y: e.clientY }); }}>
        <li className="tl-ruler-gap" />
        {/* The shots are the first row of the list, as in the design. */}
        {markers.length || cutList.length ? <li className="tl-marker-gap"><span><FilmStripIcon size={15} className="row-kind" aria-hidden="true" />{t.shotMarkers}</span></li> : null}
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
              onPointerDown={e => { if (e.button !== 0) return; e.stopPropagation(); editor.selectShot(m.i); onSeek(m.start); }}>
              <span>{fitLabel(m.title, m.id, (span / duration) * areaWidth - 10 - (capCounts.get(m.i) ? 26 : 0))}</span>
              {capCounts.get(m.i) ? <small className="shot-caps" title={t.xShotCaptionCount(capCounts.get(m.i)!)}>{capCounts.get(m.i)}</small> : null}
              {m.i < markers.length - 1 && state ? <b className="shot-edge" aria-label={t.shotMarkerDrag(m.title)} {...markerProps(m.i)} /> : null}
            </div>; })}
            {/* Transitions sit on the cuts, as in an editor: as wide as they last, drag to move, ends to stretch; a click picks one. */}
            {cutList.map((s, i) => <div key={`tr-${i}`} className={`shot-tr ${trPick === i ? 'on' : ''}`} data-transition={i} style={{ left: pct(s.start), width: pct(Math.max(frame, s.end - s.start)) }}
              title={`${t.transitions} ${transitionName(s.name, t.trNames)}: ${s.start.toFixed(2)}–${s.end.toFixed(2)}s · ${t.dragTransition}`} {...spanProps(i, 'move')}>
              <b className="handle in" {...spanProps(i, 'in')} /><b className="handle out" {...spanProps(i, 'out')} />
            </div>)}
          </div> : null}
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
    {layered ? null : <div className="timeline-foot"><span>{t.noLayersHint}</span></div>}
    <input ref={filePicker} type="file" accept=".mografy" hidden aria-label={t.clipAdd} onChange={e => { const file = e.currentTarget.files?.[0]; e.currentTarget.value = ''; if (file) void placeFiles([file], view.t); }} />
    {/* The names column's own menu (right-click its empty space): what the toolbar row used to hold. */}
    {addMenu ? <div ref={fitMenu} className="layer-menu add-track-menu" role="menu" aria-label={t.timeline} style={{ left: Math.min(addMenu.x, innerWidth - 276), top: Math.min(addMenu.y, innerHeight - 320) }}>
      <button role="menuitem" disabled={!layered} onClick={() => { filePicker.current?.click(); setAddMenu(null); }}>{t.clipAdd}</button>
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
