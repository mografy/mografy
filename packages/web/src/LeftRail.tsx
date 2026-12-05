// The left icon rail (L2): a 64px column of five tabs — media, segments, music, components, projects — whose panel
// opens beside it; the same icon or ⌘B closes it. Behind settings.rail; off, the left side is the projects panel.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { ProjectList, Segment, Snapshot } from '@mografy/core';
import { FilmStripIcon } from '@phosphor-icons/react/dist/csr/FilmStrip';
import { StackIcon } from '@phosphor-icons/react/dist/csr/Stack';
import { MusicNotesIcon } from '@phosphor-icons/react/dist/csr/MusicNotes';
import { ShapesIcon } from '@phosphor-icons/react/dist/csr/Shapes';
import { FolderSimpleIcon } from '@phosphor-icons/react/dist/csr/FolderSimple';
import { PlayIcon } from '@phosphor-icons/react/dist/csr/Play';
import { PauseIcon } from '@phosphor-icons/react/dist/csr/Pause';
import { useT } from './i18n.js';
import { apiPath, callApi, projectHeaders, readApiResponse } from './api.js';
import { basename } from './format.js';
import { SidebarSimpleIcon } from '@phosphor-icons/react/dist/csr/SidebarSimple';
import { ignoreKey, useKeydown } from './shortcuts.js';
import { RAIL_TABS } from './settings.js';
import type { RailTab, Settings } from './settings.js';
import type { Session } from './session.js';
import type { TimelineEditor } from './useTimeline.js';
import { Projects } from './Projects.js';
import { AudioPanel } from './AudioPanel.js';
import { segmentsOf } from './segments.js';
import { VIDEO_DRAG } from './VideoTrack.js';
import { COMPONENT_DRAG, placeComponent } from './parts.js';

export interface AssetItem { path: string; kind: 'video' | 'image' | 'audio'; size: number; duration?: number; width?: number; height?: number; used: boolean }
/** What the rail asks of the timeline's segments; the timeline listens (see Timeline.tsx). */
export type SegmentRequest = { action: 'pick' | 'enter'; id: string } | { action: 'menu'; id: string; x: number; y: number } | { action: 'create' };
export const SEGMENT_EVENT = 'mografy:segment';
const askTimeline = (detail: SegmentRequest) => window.dispatchEvent(new CustomEvent<SegmentRequest>(SEGMENT_EVENT, { detail }));

const ICONS: Record<RailTab, ReactNode> = {
  media: <FilmStripIcon size={22} />, segments: <StackIcon size={22} />, music: <MusicNotesIcon size={22} />, components: <ShapesIcon size={22} />, projects: <FolderSimpleIcon size={22} />,
};
const seconds = (s?: number) => s === undefined ? '' : s >= 60 ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}` : `${s.toFixed(1)}s`;
const fileUrl = (path: string) => apiPath(`files/${path.split('/').map(encodeURIComponent).join('/')}`);

/** The project's assets, refreshed when the film or its timeline changes. */
function useAssets(dir: string | undefined, key: string) {
  const [assets, setAssets] = useState<AssetItem[]>([]);
  const refresh = useCallback(() => fetch(apiPath('assets/list'), { headers: projectHeaders(dir) }).then(r => readApiResponse<{ assets: AssetItem[] }>(r)).then(v => setAssets(v.assets)).catch(() => {}), [dir]);
  useEffect(() => { void refresh(); }, [refresh, key]);
  return { assets, refresh };
}

export function LeftRail({ settings, onSettings, snapshot, session, editor, onSeek, time, sound, current, welcome, refreshKey }: {
  settings: Settings; onSettings(next: Settings): void; snapshot: Snapshot | null; session: Session; editor: TimelineEditor;
  onSeek(t: number): void; time: () => number; sound: string; current: string | undefined; welcome: boolean; refreshKey: string;
}) {
  const t = useT();
  // The 分段 tab is there only while segments are on (Settings).
  const tabs = RAIL_TABS.filter(k => k !== 'segments' || settings.segmentGroups);
  const open = settings.railOpen, tab = tabs.includes(settings.railTab) ? settings.railTab : 'projects';
  const set = (patch: Partial<Settings>) => onSettings({ ...settings, ...patch });
  const pick = (k: RailTab) => set(open && tab === k ? { railOpen: false } : { railTab: k, railOpen: true });
  useKeydown(e => {
    if (ignoreKey(e) || e.shiftKey) return;
    // ⌥1–⌥5 open a tab, counting the shown ones (plain digits already set a layer's motion, and 1 zooms the player).
    const n = /^Digit[1-5]$/.test(e.code) && e.altKey && !e.metaKey && !e.ctrlKey ? Number(e.code.slice(5)) - 1 : -1;
    if (n >= 0 && tabs[n]) { e.preventDefault(); pick(tabs[n]); return; }
    if (!(e.metaKey || e.ctrlKey) || e.code !== 'KeyB' || e.altKey) return;
    e.preventDefault(); set({ railOpen: !open });
  });
  return <div className={`left-rail ${open ? 'open' : ''}`}>
    <nav className="rail-icons" aria-label={t.railToggle}>
      {tabs.map((k, i) => <button key={k} type="button" className={open && tab === k ? 'on' : ''} aria-pressed={open && tab === k} aria-label={t.railTabs[k]} aria-keyshortcuts={`Alt+${i + 1}`} onClick={() => pick(k)} data-rail={k}>
        {ICONS[k]}<span className="rail-tip" role="tooltip">{t.railTabs[k]}<kbd>⌥{i + 1}</kbd></span>
      </button>)}
      <button type="button" className="rail-fold" aria-label={open ? t.railClose : t.railOpen} aria-keyshortcuts="Meta+B" onClick={() => set({ railOpen: !open })}>
        {open ? <SidebarSimpleIcon size={20} /> : <SidebarSimpleIcon size={20} weight="fill" />}<span className="rail-tip" role="tooltip">{open ? t.railClose : t.railOpen}<kbd>⌘B</kbd></span>
      </button>
    </nav>
    {open ? <section className="rail-panel" aria-label={t.railTabs[tab]} data-tab={tab}>
      {tab === 'projects' ? <ProjectsTab current={current} welcome={welcome} refreshKey={refreshKey} />
        : <><header><h2>{t.railTabs[tab]}</h2></header>
          <div className="rail-body">
            {tab === 'media' ? <MediaTab snapshot={snapshot} />
              : tab === 'segments' ? <SegmentsTab editor={editor} onSeek={onSeek} />
              : tab === 'music' ? <MusicTab snapshot={snapshot} session={session} sound={sound} />
              : <ComponentsTab snapshot={snapshot} editor={editor} time={time} />}
          </div></>}
    </section> : null}
  </div>;
}

function MediaTab({ snapshot }: { snapshot: Snapshot | null }) {
  const t = useT(), dir = snapshot?.projectDir;
  const { assets, refresh } = useAssets(dir, `${snapshot?.scene?.version ?? ''}|${JSON.stringify(snapshot?.project?.audio ?? null)}`);
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<string | null>(null), [error, setError] = useState('');
  const importFiles = async (files: File[]) => {
    setError('');
    for (const file of files) {
      setBusy(t.railImporting(file.name));
      const video = /\.(mp4|m4v|mov|webm|mkv|avi)$/i.test(file.name);
      try { await readApiResponse(await fetch(apiPath(`${video ? 'videos' : 'assets'}?name=${encodeURIComponent(file.name)}`), { method: 'POST', headers: { 'content-type': 'application/octet-stream', ...projectHeaders(dir) }, body: file })); }
      catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    }
    setBusy(null); void refresh();
  };
  const kinds = (['video', 'image', 'audio'] as const).map(kind => ({ kind, items: assets.filter(a => a.kind === kind) })).filter(g => g.items.length);
  return <>
    <div className="rail-actions">
      <button className="text-button rail-primary" onClick={() => input.current?.click()} disabled={!!busy}>{t.railImport}</button>
      <input ref={input} type="file" multiple hidden accept="video/*,audio/*,image/*,.mp4,.mov,.m4v,.webm,.mkv,.avi,.mp3,.wav,.m4a,.ogg,.flac,.png,.jpg,.jpeg,.webp,.gif,.svg"
        onChange={e => { const files = [...e.target.files ?? []]; e.target.value = ''; if (files.length) void importFiles(files); }} />
    </div>
    {busy ? <p className="rail-note">{busy}</p> : null}
    {error ? <p className="error-text">{error}</p> : null}
    {kinds.length ? kinds.map(g => <section key={g.kind} className="rail-group">
      <h3>{t.railKinds[g.kind]}<span>{g.items.length}</span></h3>
      <ul className="rail-assets">{g.items.map(a => <li key={a.path} className={`rail-asset ${a.kind}`} draggable={a.kind === 'video'} title={a.kind === 'video' ? `${a.path} · ${t.railMediaHint}` : a.path}
        onDragStart={e => { if (a.kind !== 'video') return; e.dataTransfer.setData(VIDEO_DRAG, JSON.stringify({ path: a.path, duration: a.duration ?? 5, width: a.width ?? 0, height: a.height ?? 0, audio: true, size: a.size })); e.dataTransfer.effectAllowed = 'copy'; }}>
        <span className="rail-thumb">{a.kind === 'video' ? <img src={apiPath(`video/thumbs?file=${encodeURIComponent(a.path)}&from=0&to=${Math.min(a.duration ?? 1, 1).toFixed(2)}&n=1&h=54`)} alt="" draggable={false} />
          : a.kind === 'image' ? <img src={fileUrl(a.path)} alt="" draggable={false} /> : <MusicNotesIcon size={18} />}</span>
        <span className="rail-text"><b>{basename(a.path)}</b><small>{[seconds(a.duration), a.width ? `${a.width}×${a.height}` : ''].filter(Boolean).join(' · ')}</small></span>
        {a.used ? <em className="rail-used">{t.railUsed}</em> : null}
      </li>)}</ul>
    </section>) : <p className="rail-note">{t.railNoMedia}</p>}
    {assets.some(a => a.kind === 'video') ? <p className="rail-note">{t.railMediaHint}</p> : null}
  </>;
}

function SegmentsTab({ editor, onSeek }: { editor: TimelineEditor; onSeek(t: number): void }) {
  const t = useT();
  const list = editor.state ? segmentsOf(editor.state) : [];
  // The segment last picked here: shown with the rail's selection fill until it leaves the list.
  const [picked, setPicked] = useState<string>();
  const current = picked && list.some(x => x.id === picked) ? picked : undefined;
  const tree = (parent: string | undefined, depth: number): ReactNode[] => list.filter(x => x.parent === parent).sort((a, b) => a.in - b.in).flatMap((x: Segment) => [
    <li key={x.id} style={{ paddingLeft: 8 + depth * 14 }} data-segment={x.id}>
      <button className={`rail-seg ${current === x.id ? 'on' : ''}`} aria-current={current === x.id ? 'true' : undefined} title={`${x.name}: ${x.in.toFixed(2)}–${x.out.toFixed(2)}s · ${t.railSegmentHint}`}
        onClick={() => { setPicked(x.id); askTimeline({ action: 'pick', id: x.id }); onSeek(x.in); }}
        onDoubleClick={() => { setPicked(x.id); askTimeline({ action: 'enter', id: x.id }); }}
        onContextMenu={e => { e.preventDefault(); setPicked(x.id); askTimeline({ action: 'menu', id: x.id, x: e.clientX, y: e.clientY }); }}>
        <b className="tl-seg-icon" aria-hidden="true" /><span>{x.name}</span><small>{x.in.toFixed(1)}–{x.out.toFixed(1)}s · {t.segmentLayerCount(x.layers.length)}</small>
      </button>
    </li>,
    ...tree(x.id, depth + 1),
  ]);
  return <>
    {list.length ? <ul className="rail-segments">{tree(undefined, 0)}</ul> : <p className="rail-note">{t.railNoSegments}</p>}
    {list.length ? <p className="rail-note">{t.railSegmentHint}</p> : null}
    <div className="rail-foot"><button className="text-button rail-primary" onClick={() => askTimeline({ action: 'create' })} disabled={!editor.state}>{t.segmentCreate}</button></div>
  </>;
}

function MusicTab({ snapshot, session, sound }: { snapshot: Snapshot | null; session: Session; sound: string }) {
  const t = useT();
  const { assets } = useAssets(snapshot?.projectDir, `${snapshot?.scene?.version ?? ''}|${JSON.stringify(snapshot?.project?.audio ?? null)}`);
  const audioFiles = assets.filter(a => a.kind === 'audio'), current = snapshot?.project?.audio;
  const player = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState<string | null>(null);
  useEffect(() => () => { player.current?.pause(); }, []);
  const preview = (path: string) => {
    if (playing === path) { player.current?.pause(); setPlaying(null); return; }
    player.current?.pause();
    const a = new Audio(fileUrl(path)); a.volume = current?.path === path ? Math.min(1, current.gain ?? 1) : 1;
    a.onended = () => setPlaying(p => p === path ? null : p);
    void a.play().catch(() => setPlaying(null)); player.current = a; setPlaying(path);
  };
  const use = (path: string) => void session.patchProject({ audio: { path, bpm: current?.bpm ?? 120, offset: current?.offset ?? 0, beatsPerBar: current?.beatsPerBar ?? 4, gain: current?.gain ?? 1 } });
  return <>
    {audioFiles.length ? <ul className="rail-assets">{audioFiles.map(a => <li key={a.path} className={`rail-asset audio ${current?.path === a.path ? 'current' : ''}`}>
      <button className="rail-play" aria-label={playing === a.path ? t.railMusicStop : t.railMusicPreview} title={playing === a.path ? t.railMusicStop : t.railMusicPreview} onClick={() => preview(a.path)}>{playing === a.path ? <PauseIcon size={15} /> : <PlayIcon size={15} />}</button>
      <span className="rail-text"><b>{basename(a.path)}</b><small>{seconds(a.duration)}</small></span>
      {current?.path === a.path ? <em className="rail-used">{t.railMusicCurrent}</em> : <button className="text-button" onClick={() => use(a.path)}>{t.railMusicUse}</button>}
    </li>)}</ul> : <p className="rail-note">{t.railNoAudio}</p>}
    {snapshot?.project ? <div className="rail-audio"><AudioPanel key={snapshot.projectDir} snapshot={snapshot} session={session} sound={sound} /></div> : null}
  </>;
}

function ComponentsTab({ snapshot, editor, time }: { snapshot: Snapshot | null; editor: TimelineEditor; time: () => number }) {
  const t = useT();
  const [list, setList] = useState<ProjectList | null>(null);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  useEffect(() => { void callApi<ProjectList>('projects').then(setList, () => {}); }, []);
  const components = useMemo(() => (list?.projects ?? []).filter(p => p.kind === 'component').map(p => ({ ...p, id: basename(p.dir) })), [list]);
  const duration = snapshot?.scene?.meta.duration ?? 1;
  const add = async (id: string, name: string) => {
    setMessage(null);
    if (!editor.state) { setMessage({ text: t.clipLayersOnly, error: true }); return; }
    try { await placeComponent(editor, snapshot?.projectDir, id, name, time(), duration); setMessage({ text: t.railComponentAdded(name), error: false }); }
    catch (e) { setMessage({ text: t.railComponentFailed(e instanceof Error ? e.message : String(e)), error: true }); }
  };
  return <>
    <p className="rail-note">{t.railComponentHint}</p>
    {message ? <p className={message.error ? 'error-text' : 'rail-note ok'} role="status">{message.text}</p> : null}
    <ul className="rail-components">{components.map(c => <li key={c.id} draggable title={c.name} data-component={c.id}
      onDragStart={e => { e.dataTransfer.setData(COMPONENT_DRAG, JSON.stringify({ id: c.id, name: c.name })); e.dataTransfer.effectAllowed = 'copy'; }}>
      <span className="rail-thumb wide">{c.thumb ? <img src={`/__mografy/projects/thumb?dir=${encodeURIComponent(c.dir)}&v=${c.thumb}`} alt="" draggable={false} /> : <ShapesIcon size={18} />}</span>
      <span className="rail-text"><b>{c.name}</b></span>
      <button className="text-button" onClick={() => void add(c.id, c.name)} disabled={!editor.state}>{t.railAdd}</button>
    </li>)}</ul>
  </>;
}

function ProjectsTab({ current, welcome, refreshKey }: { current: string | undefined; welcome: boolean; refreshKey: string }) {
  const t = useT();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const fromVideo = async (file: File) => {
    setBusy(true); setError('');
    try { await readApiResponse(await fetch(apiPath(`projects/from-video?name=${encodeURIComponent(file.name)}`), { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: file })); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };
  return <div className="rail-projects">
    <Projects current={current} welcome={welcome} refreshKey={refreshKey} newButton actions={<>
      <button className="text-button rail-primary" onClick={() => input.current?.click()} disabled={busy} title={t.railFromVideoHelp}>{busy ? t.railFromVideoBusy : t.railFromVideo}</button>
      <input ref={input} type="file" hidden accept="video/*,.mp4,.mov,.m4v,.webm,.mkv,.avi" onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void fromVideo(f); }} />
      {error ? <p className="error-text">{error}</p> : null}
    </>} />
  </div>;
}
