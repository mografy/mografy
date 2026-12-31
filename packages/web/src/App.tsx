import { useCallback, useEffect, useRef, useState, useReducer } from 'react';
import { useSession } from './session.js';
import { Playback } from './Playback.js';
import { Inspector } from './Inspector.js';
import { usePlayerView } from './usePlayerView.js';
import { useParameters } from './useParameters.js';
import { useEffects } from './useEffects.js';
import { useScenePlayer } from './useScenePlayer.js';
import { usePlayerShortcuts } from './usePlayerShortcuts.js';
import { LeftRail } from './LeftRail.js';
import { Welcome } from './Welcome.js';
import { exportPanelReducer, INITIAL_EXPORT_PANEL } from './export-state.js';
import { ExportDialog } from './ExportDialog.js';
import { DeliverDialog } from './DeliverDialog.js';
import { ExportProgressToast } from './ExportProgressToast.js';
import { DICTS, initialLang, LangContext } from './i18n.js';
import { loadSettings, saveSettings, SettingsContext } from './settings.js';
import type { Settings } from './settings.js';
import { SettingsPanel } from './SettingsPanel.js';
import { PanelHandle, usePanelWidth } from './PanelResize.js';
import { useTimeline } from './useTimeline.js';
import type { CSSProperties } from 'react';
import { Spotlight } from './Spotlight.js';
import { readLocal, writeLocal } from './storage.js';
import { ignoreKey, useKeydown } from './shortcuts.js';
import { TopBar } from './TopBar.js';
import { Notices } from './Notices.js';
import { useSpotlight } from './useSpotlight.js';
import { useViewport } from './useViewport.js';
import { BatchExportDialog } from './BatchExportDialog.js';
import { BatchToast } from './BatchToast.js';

export function App() {
  const [settings, setSettings] = useState<Settings>(() => loadSettings(initialLang()));
  const change = (next: Settings) => { setSettings(next); saveSettings(next); };
  useEffect(() => {
    document.documentElement.lang = settings.lang === 'zh' ? 'zh-Hant' : 'en';
    document.documentElement.style.setProperty('--text-scale', String(settings.textScale));
    document.documentElement.classList.toggle('reduce-motion', settings.reduceMotion);
  }, [settings.lang, settings.textScale, settings.reduceMotion]);
  return <LangContext.Provider value={settings.lang}><SettingsContext.Provider value={settings}><Editor settings={settings} onSettings={change} /></SettingsContext.Provider></LangContext.Provider>;
}

function Editor({ settings, onSettings }: { settings: Settings; onSettings(next: Settings): void }) {
  const t = DICTS[settings.lang];
  const rightPanel = usePanelWidth('mografy.panel.right', 312, 260, 600);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const session = useSession(), { snapshot } = session;
  const projectDir = snapshot?.projectDir;
  // A workspace with no film yet opens on the start screen; the placeholder project behind it stays hidden.
  const welcome = snapshot?.welcome === true;
  const stage = useRef<HTMLDivElement>(null);
  const parameters = useParameters(snapshot, session);
  const scene = useScenePlayer(stage, snapshot, parameters.values, session.seek);
  const effects = useEffects(snapshot, session, scene.player);
  // Each project opens with the viewer's loop preference.
  useEffect(() => { scene.player?.setLoop(settings.loop); }, [scene.player, projectDir, settings.loop]);
  const timeline = useTimeline(snapshot, session);
  // The editor's subtitles draw live in the player: a subtitle or style change shows at once, without a new build.
  const liveCaptions = timeline.state?.edits.captions, liveStyle = timeline.state?.edits.captionStyle, hasTimeline = !!timeline.state;
  useEffect(() => { scene.player?.setCaptions(hasTimeline ? { captions: liveCaptions, style: liveStyle } : undefined); }, [scene.player, hasTimeline, liveCaptions, liveStyle]);
  // Video and sound clips the AI placed (timeline_edit) play in the preview as they will in the export.
  useEffect(() => { scene.player?.setVideoClips(timeline.state?.edits.video, timeline.state?.edits.tracks); scene.player?.setAudioClips(timeline.state?.edits.audio); }, [scene.player, timeline.state]);
  const seekTo = useCallback((time: number) => { scene.player?.pause(); scene.player?.seek(time); }, [scene.player]);
  const view = usePlayerView(scene.player, 'status');
  const [guides, setGuides] = useState(false);
  // The right panel folds to a narrow strip (its header's button, or ⌘⌥B; ⌘B is the left rail's); remembered per browser.
  const [panelFolded, setPanelFolded] = useState(() => readLocal('mografy.panel.right.collapsed') === '1');
  useEffect(() => { writeLocal('mografy.panel.right.collapsed', panelFolded ? '1' : '0'); }, [panelFolded]);
  useKeydown(e => {
    if (ignoreKey(e) || !(e.metaKey || e.ctrlKey) || !e.altKey || e.shiftKey || e.code !== 'KeyB') return;
    e.preventDefault(); setPanelFolded(v => !v);
  }, { enabled: !settingsOpen });
  const toggleGuides = useCallback(() => setGuides(value => !value), []);
  // The left icon rail is always there; the projects toggle (top bar, P) opens and closes its panel.
  const showProjects = settings.railOpen;
  const latest = useRef({ settings, onSettings }); latest.current = { settings, onSettings };
  const toggleProjects = useCallback(() => {
    const { settings: s, onSettings: save } = latest.current;
    save({ ...s, railOpen: !s.railOpen });
  }, []);
  const viewport = useViewport(stage, snapshot?.scene?.meta.width, false, scene.player, view.playing);
  const seekBy = usePlayerShortcuts(scene.player, snapshot?.project?.audio, toggleGuides, toggleProjects, viewport, !settingsOpen);
  const [exportPanel, dispatchExport] = useReducer(exportPanelReducer, INITIAL_EXPORT_PANEL);
  const exportOpen = exportPanel.mode === 'settings' || exportPanel.mode === 'job';
  useEffect(() => { dispatchExport({ type: 'reset' }); }, [projectDir]);
  const showExport = (resume: boolean) => { scene.player?.pause(); dispatchExport({ type: resume ? 'resume' : 'settings' }); };
  const [batchOpen, setBatchOpen] = useState(false);
  const showBatch = () => { scene.player?.pause(); if (exportOpen) dispatchExport({ type: 'close', keepJob: snapshot?.render?.state === 'running' }); setBatchOpen(true); };
  const [deliverOpen, setDeliverOpen] = useState(false);
  const showDeliver = () => { scene.player?.pause(); setDeliverOpen(true); };
  const playerError = view.error;
  const projectsKey = `${projectDir}|${welcome}|${snapshot?.scene?.version ?? ''}|${snapshot?.project?.name ?? ''}|${snapshot?.thumbnail ?? ''}`;
  const spot = useSpotlight({ snapshot, player: scene.player, view, timeline, showProjects, seekTo, showExport, toggleProjects, toggleGuides,
    openSettings: () => setSettingsOpen(true), openBatch: showBatch, openDeliver: showDeliver });

  return <div className="app">
    <TopBar session={session} view={view} showProjects={showProjects} onToggleProjects={toggleProjects} onExport={showExport} onDeliver={showDeliver} onBatch={showBatch} onSettings={() => setSettingsOpen(true)} />
    <Notices snapshot={snapshot} stopped={scene.error || playerError || ''} />

    <main className="workspace with-projects with-rail" style={{ '--left-w': `${settings.railOpen ? 64 + 250 : 64}px`, '--right-w': panelFolded ? '44px' : `${rightPanel.width}px` } as CSSProperties}>
      {panelFolded ? null : <PanelHandle side="right" panel={rightPanel} label={t.resizeInspector} />}
      <LeftRail settings={settings} onSettings={onSettings} snapshot={snapshot} session={session} editor={timeline} onSeek={seekTo} time={() => scene.player?.t ?? 0} sound={view.sound}
        current={projectDir} welcome={welcome} refreshKey={projectsKey} />
      <Playback player={scene.player} snapshot={snapshot} stage={stage} guides={guides} onGuides={toggleGuides} viewport={viewport}
        seekBy={seekBy} toast={parameters.error || scene.message} reportPlayhead={session.reportPlayhead}
        editor={timeline} onTransitions={transitions => session.patchProject({ review: { transitions } })} />

      <Inspector snapshot={snapshot} session={session} values={parameters.values} onParam={parameters.onChange} onReset={parameters.onReset}
        effects={effects.values} previewEffects={effects.preview} playing={view.playing} sound={view.sound}
        savingEffects={effects.saving} effectsError={effects.error}
        onEffects={effects.onChange} onEffectsPreview={effects.onPreview}
        editor={timeline} player={scene.player} onSeek={seekTo}
        collapsed={panelFolded} onCollapse={setPanelFolded} />
      {/* Over the stage and inspector, which stay mounted so the first project opens without a reload. */}
      {welcome ? <Welcome /> : null}
    </main>
    {settingsOpen ? <SettingsPanel settings={settings} onChange={onSettings} onClose={() => setSettingsOpen(false)} projectDir={snapshot?.projectDir} mcp={snapshot?.mcp} /> : null}
    {spot.open ? <Spotlight items={spot.items()} timeItem={spot.timeItem} onClose={spot.close} /> : null}
    {!exportOpen && snapshot?.render?.state === 'running' ? <ExportProgressToast key={snapshot.render.id} job={snapshot.render} session={session} onOpen={() => showExport(true)} /> : null}
    {exportPanel.mode !== 'closed' && snapshot?.scene && snapshot.project ? <ExportDialog key={`${snapshot.projectDir}:${exportPanel.generation}`} snapshot={snapshot} session={session} open={exportOpen} resume={exportPanel.mode === 'job' || exportPanel.mode === 'hidden'} onClose={keepJob => dispatchExport({ type: 'close', keepJob })} onBatch={showBatch} /> : null}
    {!batchOpen ? <BatchToast jobs={session.queue.jobs} onOpen={showBatch} /> : null}
    {deliverOpen && snapshot?.scene ? <DeliverDialog key={projectDir} session={session} version={snapshot.scene.version} projectDir={projectDir} onClose={() => setDeliverOpen(false)} /> : null}
    {batchOpen ? <BatchExportDialog session={session} current={snapshot?.builtIn ? undefined : projectDir} onClose={() => setBatchOpen(false)} /> : null}
  </div>;
}
