import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import type { ParameterValue, ParameterValues, Snapshot } from '@mografy/core';
import { shotColour } from '@mografy/runtime';
import type { Session } from './session.js';
import { Parameters } from './Parameters.js';
import { EffectsPanel } from './EffectsPanel.js';
import type { Effects } from './EffectsPanel.js';
import { AudioPanel, MusicVolume } from './AudioPanel.js';
import { FrameReview } from './FrameReview.js';
import { Subtitles } from './Subtitles.js';
import { DesignPanel, useColourCount } from './DesignSystem.js';
import { basename, transitionName } from './format.js';
import { useT } from './i18n.js';
import { addCaption, captionsInShot, captionsOf, deleteCaption, freeTimeIn, pasteCaptions, sceneSubtitles, setCaption, shotIndexAt, styleCaptions } from './captions.js';
import { setShotEnd } from './shots.js';
import { deleteClip, setClipVolume } from './video-edit.js';
import { removeSound, setSoundVolume } from './audio-edit.js';
import { captionStyleOf } from '@mografy/core/browser';
import type { Caption, CaptionStyle } from '@mografy/core';
import type { TimelineEditor } from './useTimeline.js';
import type { TimelineState } from './timeline-edit.js';
import type { ScenePlayer } from './player.js';
import { Block, Choices, secs, Stepper, TimeBar, Toggle } from './PanelControls.js';

/** The film's own pages, opened from its panel: a back button returns. */
type Page = 'design';
/** The panel's three tabs: the whole film, the shot (picked or under the playhead), and the rarer tools. */
type Tab = 'film' | 'shot' | 'more';
/** Two shots meet no closer than this (core's shot_set keeps each at least a clip long). */
const GAP = 0.04;
const r4 = (v: number) => Math.round(v * 1e4) / 1e4;

/**
 * The right panel has no tabs: it shows what is picked. Every setting is a direct control (a swatch, a small screen,
 * a time bar with handles, − and ＋), at most three sections per panel, and what is rarely used sits in one faint line
 * at the bottom. A small kind label sits over the name, so it always says what you are looking at. Collapsed, the
 * panel is a narrow strip that names the selection; a click opens it again.
 */
export function Inspector({ snapshot, session, values, onParam, onReset, effects, previewEffects, playing, sound, savingEffects, effectsError, onEffects, onEffectsPreview, editor, player, onSeek, designRequest, collapsed = false, onCollapse }: {
  snapshot: Snapshot | null; session: Session; values: ParameterValues;
  onParam(id: string, value: ParameterValue): void; onReset(id: string): void;
  effects: Effects; previewEffects: boolean; playing: boolean; sound: string;
  savingEffects: boolean; effectsError: string; onEffects(next: Effects): void; onEffectsPreview(enabled: boolean): void;
  editor: TimelineEditor; player: ScenePlayer | null; onSeek(t: number): void; designRequest: number;
  collapsed?: boolean; onCollapse?(collapsed: boolean): void;
}) {
  const t = useT();
  const [tab, setTab] = useState<Tab>('film');
  const [page, setPage] = useState<Page | null>(null);
  // A colour picked on the film's panel opens the design page on it.
  const [focusColour, setFocusColour] = useState<string | undefined>(undefined);
  // The film panel's swatches: the colours the film draws with, most used first, counted once the project has settled.
  const [colourCount, scanBox, filmColours] = useColourCount(snapshot, editor, values);
  // In a film whose layers are its shots, a moved cut shows here before the new scene version carries it.
  const [seqEnds, setSeqEnds] = useState<{ version: string; ends: number[] } | null>(null);
  const drag = useRef<TimelineState | null>(null);
  // A subtitle being typed into the picked shot (or the film, without shots): where it starts.
  const [typing, setTyping] = useState<{ shot: number; at: number; n: number } | null>(null);
  useEffect(() => { setTyping(null); }, [snapshot?.projectDir]);
  const clear = () => { editor.selectTransition(null); editor.selectShot(null); editor.selectMedia(null); };
  const open = (p: Page, colour?: string) => { setFocusColour(colour); setPage(p); };
  // ⌘K "design system" opens the design page.
  useEffect(() => { if (designRequest) { clear(); setTab('film'); open('design'); } }, [designRequest]); // eslint-disable-line react-hooks/exhaustive-deps
  // Picking something on the timeline shows it on the shot tab.
  const picked = editor.shot !== null ? `shot:${editor.shot}` : editor.transition !== null ? `tr:${editor.transition}` : editor.media ? `media:${editor.media.id}` : null;
  const [lastPicked, setLastPicked] = useState(picked);
  if (lastPicked !== picked) { setLastPicked(picked); if (picked) { setPage(null); setTab('shot'); } }
  useEffect(() => { setPage(null); }, [snapshot?.projectDir]);

  // T or the transport's button asks for a subtitle; the handler is set below, once the shots are known.
  const onAsk = useRef<(() => void) | null>(null);
  useEffect(() => { onAsk.current?.(); }, [editor.ask]);
  // The shot under the playhead, for the shot tab when none is picked (kept as an index so playing re-renders rarely).
  const endsNow = useRef<readonly number[]>([]);
  const [playShot, setPlayShot] = useState(0);
  useEffect(() => player?.subscribe(view => { const i = Math.max(0, shotIndexAt(endsNow.current, view.t)); setPlayShot(x => x === i ? x : i); }), [player]);
  if (!snapshot) return <aside className="inspector" />;
  const meta = snapshot.scene?.meta, version = snapshot.scene?.version ?? '';
  const duration = meta?.duration ?? 0;
  const sequence = !!editor.meta?.sequence;
  const state = editor.state;
  // The shots as they are now: a moved cut is in the timeline file (`shots`) or, in a film whose layers are its
  // shots, in the moved layers until the scene is rebuilt.
  const declaredShots = meta?.shots ?? [];
  const savedEnds = (state?.edits as { shots?: readonly number[] } | undefined)?.shots;
  const ends = sequence && seqEnds?.version === version && seqEnds.ends.length === declaredShots.length ? seqEnds.ends
    : !sequence && savedEnds?.length === declaredShots.length ? savedEnds : declaredShots.map(x => x.end);
  const shots = declaredShots.map((x, i) => ({ ...x, end: ends[i]! }));
  endsNow.current = ends;
  const startOf = (i: number) => i ? shots[i - 1]!.end : 0;
  const film = snapshot.project?.name ?? basename(snapshot.projectDir);
  const trs = snapshot.project?.review.transitions ?? [];
  const tr = editor.transition !== null ? trs[editor.transition] : undefined;
  // A video or sound clip the AI placed: its name, its time and its volume.
  const mediaKind = editor.media?.kind;
  const clip = mediaKind ? (mediaKind === 'video' ? state?.edits.video : state?.edits.audio)?.find(c => c.id === editor.media!.id) : undefined;
  const pageLabel: Record<Page, string> = { design: t.tabDesign };
  const caps = captionsOf(state);
  const sceneSubs = sceneSubtitles(snapshot, state?.layers ?? [], values);
  // T or the transport's button: type a subtitle into the shot at the playhead (the film, without shots), here.
  onAsk.current = () => {
    if (editor.ask?.what !== 'caption' || !state) return;
    const time = editor.ask.at ?? 0, i = shotIndexAt(ends, time);
    const span = i < 0 ? { in: 0, out: duration } : { in: i ? ends[i - 1]! : 0, out: ends[i]! };
    const at = freeTimeIn(caps, span, time);
    if (at === null) { editor.flash(t.captionNoRoom, true); return; }
    onCollapse?.(false); setPage(null); setTab(i >= 0 ? 'shot' : 'film');
    if (i >= 0) editor.selectShot(i); else clear();
    setTyping(x => ({ shot: i, at, n: (x?.n ?? 0) + 1 }));
  };
  /** One shot's subtitles (or the film's, `index` -1, when it has no shots), edited in place. */
  const captionBlock = (index: number, span: { in: number; out: number }) => state ? <ShotCaptions key={`${index}`}
    lines={captionsInShot(caps, ends, index)} scene={sceneSubs.filter(x => shotIndexAt(ends, x.in) === index)}
    state={state} span={span} duration={duration} editor={editor} onSeek={onSeek} onParam={onParam} empty={index < 0 ? t.xFilmNoCaptions : t.xShotNoCaptions}
    typing={typing?.shot === index ? typing : null} onType={next => setTyping(next && { ...next, shot: index })}
    onAdd={() => { const at = freeTimeIn(caps, span, span.in); if (at === null) editor.flash(t.captionNoRoom, true); else setTyping(x => ({ shot: index, at, n: (x?.n ?? 0) + 1 })); }} /> : null;
  // The subtitle style: one for the whole film, set under a shot's subtitles (the film's page when it has no shots).
  const style = state ? captionStyleOf(state.edits.captionStyle) : null;
  const setStyle = (change: Partial<CaptionStyle>) => { if (!state) return; const r = styleCaptions(state, change); if (!r.error) editor.commit(() => r.state); };
  const styleBlock = style ? <Block label={t.xCaptionStyle} aside={shots.length ? t.xCaptionStyleAll : null}>
        <div className="x-capstyle">
          <CaptionScreen width={meta?.width ?? 16} height={meta?.height ?? 9} style={style} onPosition={position => setStyle({ position })} />
          <div className="x-capstyle-controls">
            <div className="x-switchrow"><span>{t.captionBackground}</span><Toggle label={`${t.captionStyleTitle} ${t.captionBackground}`} on={style.background} onChange={background => setStyle({ background })} /></div>
            <Choices label={`${t.captionStyleTitle} ${t.captionLines}`} value={style.lines} onChange={lines => setStyle({ lines })} options={[[1, t.captionLineCount(1)], [2, t.captionLineCount(2)]]} />
          </div>
        </div>
        <p className="insp-note">{t.xCaptionAskClaude}<br />{t.xCaptionScreenHint}</p>
  </Block> : null;
  const shotName = (i: number) => [shotId(shots, i), shots[i]?.title?.replace(/^S\d+\s*/, '')].filter(Boolean).join(' ');

  /** Move the cut at the end of shot `index` (core's shot_set: the next shot takes up the difference). */
  const moveCut = (from: TimelineState, index: number, end: number) => {
    const r = setShotEnd(from, shots, index, end, sequence);
    if (r.error) return null;
    if (sequence) setSeqEnds({ version, ends: ends.map((e, k) => k === index ? r4(end) : e) });
    return r.state;
  };
  const commitCut = (index: number, end: number) => {
    if (!state) return;
    const r = setShotEnd(state, shots, index, end, sequence);
    if (r.error) { editor.flash(r.error, true); return; }
    if (sequence) setSeqEnds({ version, ends: ends.map((e, k) => k === index ? r4(end) : e) });
    editor.commit(() => r.state);
  };
  /** A handle on a time bar that previews while dragged and saves once on release, as the timeline's drags do. */
  const dragHandle = (at: number, min: number, max: number, label: string, change: (from: TimelineState, t: number) => TimelineState | null) => ({
    at, min, max, label,
    onStart: () => { drag.current = state; },
    onMove: (time: number) => { const from = drag.current; if (!from) return; const next = change(from, time); if (next) editor.preview(next); },
    onEnd: () => { const from = drag.current; drag.current = null; if (from) editor.endDrag(from); },
  });
  const trAt = (end: number) => trs.find(x => end >= x.start - 1e-6 && end <= x.end + 1e-6);
  const trName = (x: (typeof trs)[number]) => transitionName(x.name?.replace(/^S\d+\s*[-–→]\s*S\d+\s*/, '') || x.name || t.transitions, t.trNames);
  const trLabel = (x: (typeof trs)[number] | undefined) => x ? `${trName(x)} ${secs(x.end - x.start)}s` : t.inspTrNone;

  let kind: string, titleText: string, body: ReactNode, brief: string, sub = '', back: (() => void) | null = null;
  const shotIndex = editor.shot ?? Math.min(playShot, shots.length - 1);
  const shotPick = tab === 'shot' && !tr && !clip ? shots[shotIndex] : undefined;
  if (tab === 'shot' && !shots.length && !tr && !clip) {
    kind = film; titleText = t.xTabShot; brief = t.xTabShot;
    body = <p className="x-caps-empty">{t.xNoShots}</p>;
  } else if (shotPick && state) {
    const i = shotIndex, n = shots.length, start = startOf(i), end = shotPick.end, len = end - start;
    const prevStart = i ? startOf(i - 1) : start, nextEnd = i < n - 1 ? shots[i + 1]!.end : end;
    const last = i === n - 1, only = n < 2;
    kind = `${t.inspShot} · ${t.xShotNth(Number(shotId(shots, i).match(/\d+/)?.[0] ?? i + 1))}`; titleText = shotName(i); brief = `${t.inspShot} · ${t.xSecs(secs(len))}`;
    // The length moves one cut: this shot's end, or for the last shot (which ends with the film) its start.
    const setLength = (v: number) => last ? commitCut(i - 1, r4(end - v)) : commitCut(i, r4(start + v));
    const maxLen = last ? end - prevStart - GAP : nextEnd - start - GAP;
    body = <>
      <Block label={t.length} aside={only ? null : t.xDragEnds}>
        <TimeBar lo={prevStart} hi={nextEnd} className="x-bar-shot"
          blocks={[...(i ? [{ from: prevStart, to: start, colour: shotColour(i) }] : []), { from: start, to: end, on: true, label: shotName(i) }, ...(!last ? [{ from: end, to: nextEnd, colour: shotColour(i + 2) }] : [])]}
          handles={only ? [] : [
            ...(i ? [dragHandle(start, prevStart + GAP, end - GAP, t.xShotEdge.in, (from, time) => moveCut(from, i - 1, time))] : []),
            ...(!last ? [dragHandle(end, start + GAP, nextEnd - GAP, t.xShotEdge.out, (from, time) => moveCut(from, i, time))] : []),
          ]} />
        <div className="x-bar-ends"><span>{i ? `← ${trLabel(trAt(start))}` : ''}</span><span>{!last ? `${trLabel(trAt(end))} →` : ''}</span></div>
        <div className="x-row">
          <Stepper value={r4(len)} label={t.length} unit={t.xSecUnit} min={0.1} max={r4(maxLen)} disabled={only} onChange={setLength} />
          <span className="x-faint">{t.xStartAt(secs(start))}</span>
        </div>
      </Block>
      {captionBlock(i, { in: start, out: end })}
      {styleBlock}
    </>;
  } else if (tab === 'shot' && tr && editor.transition !== null) {
    const cut = shots.findIndex((s, i) => i < shots.length - 1 && s.end >= tr.start - 1e-6 && s.end <= tr.end + 1e-6);
    kind = cut >= 0 ? `${t.inspTransition} · ${shotId(shots, cut)} → ${shotId(shots, cut + 1)}` : t.inspTransition;
    // "S04-S05 curtain" → "curtain": the label above already names the cut.
    titleText = transitionName(tr.name?.replace(/^S\d+\s*[-–→]\s*S\d+\s*/, '') || tr.name || `${t.transitions} ${editor.transition + 1}`, t.trNames);
    brief = `${t.inspTransition} · ${t.xSecs(secs(tr.end - tr.start))}`;
    const lo = cut >= 0 ? Math.min(startOf(cut), tr.start) : tr.start, hi = cut >= 0 ? Math.max(shots[cut + 1]!.end, tr.end) : tr.end;
    body = <>
      <Block label={t.length} aside={t.xSecs(secs(tr.end - tr.start))}>
        <TimeBar lo={lo} hi={hi} className="x-bar-shot" blocks={[
          ...(cut >= 0 ? [{ from: lo, to: tr.start, colour: shotColour(cut + 1), label: shotId(shots, cut) }, { from: tr.end, to: hi, colour: shotColour(cut + 2), label: shotId(shots, cut + 1) }] : []),
          { from: tr.start, to: tr.end, on: true }]} />
        <div className="x-bar-ends"><span>{t.xStartAt(secs(tr.start))}</span><span>{t.xEndAt(secs(tr.end))}</span></div>
      </Block>
      <div className="x-actions"><button className="x-pill" onClick={() => { onSeek(tr.start); player?.play(); }}>{t.jumpPlay}</button></div>
    </>;
  } else if (tab === 'shot' && clip && mediaKind && state) {
    const len = clip.to - clip.from, s = Math.max(0, shotIndexAt(ends, clip.start));
    const setVolume = (from: TimelineState, v: number) => mediaKind === 'video' ? setClipVolume(from, clip.id, v) : setSoundVolume(from, clip.id, v);
    kind = shots.length ? `${t.railKinds[mediaKind]} · ${shotName(s)}` : t.railKinds[mediaKind];
    titleText = basename(clip.file); brief = `${t.railKinds[mediaKind]} · ${t.xSecs(secs(len))}`;
    body = <>
      <Block label={t.xCaptionTime} aside={`${secs(clip.start)}–${secs(clip.start + len)}s`}>
        <TimeBar lo={0} hi={Math.max(duration, clip.start + len)} className="x-bar-thin" blocks={[{ from: clip.start, to: clip.start + len, on: true }]} />
        <dl className="insp-rows">
          <div><dt>{t.inspStart}</dt><dd>{secs(clip.start)}s</dd></div>
          <div><dt>{t.length}</dt><dd>{secs(len)}s</dd></div>
        </dl>
      </Block>
      <Block label={t.videoVolume}>
        <div className="x-volume">
          <input type="range" min={0} max={1} step={0.01} value={clip.volume} aria-label={t.videoVolume} style={{ '--fill': `${clip.volume * 100}%` } as CSSProperties}
            onPointerDown={() => { drag.current = state; }}
            onChange={e => { const v = e.currentTarget.valueAsNumber; if (drag.current) editor.preview(setVolume(drag.current, v)); else editor.commit(from => setVolume(from, v)); }}
            onPointerUp={() => { const from = drag.current; drag.current = null; if (from) editor.endDrag(from); }}
            onKeyDown={e => e.stopPropagation()} />
          <output>{Math.round(clip.volume * 100)}%</output>
        </div>
      </Block>
      <div className="x-actions">
        <button className="x-pill" onClick={() => onSeek(clip.start)}>{t.jump}</button>
        <button className="x-pill" onClick={() => { editor.commit(from => mediaKind === 'video' ? deleteClip(from, clip.id) : removeSound(from, clip.id)); editor.selectMedia(null); editor.flash(mediaKind === 'video' ? t.videoDeleted : t.soundDeleted, false, true); }}>{t.captionDelete} <kbd>Delete</kbd></button>
      </div>
    </>;
  } else if (tab === 'shot') {
    // A pick that is gone (the clip was deleted): the film's shot under the playhead follows on the next render.
    kind = film; titleText = t.xTabShot; brief = t.xTabShot; body = null;
  } else if (tab === 'more') {
    // The rarer tools, once behind links at the bottom of the film's page: effects, the scene's controls, audio, frame review.
    kind = film; titleText = t.xTabMore; brief = t.xTabMore;
    body = <>
      <EffectsPanel effects={effects} preview={previewEffects} playing={playing} saving={savingEffects} error={effectsError} onChange={onEffects} onPreview={onEffectsPreview} />
      <Parameters snapshot={snapshot} values={values} onChange={onParam} onReset={onReset} subtitles={null} />
      <AudioPanel key={snapshot.projectDir} snapshot={snapshot} session={session} sound={sound} />
      <FrameReview key={snapshot.projectDir} snapshot={snapshot} session={session} />
    </>;
  } else if (page) {
    kind = film; titleText = pageLabel[page]; back = () => setPage(null); brief = pageLabel[page];
    body = <>
      <Parameters snapshot={snapshot} values={values} onChange={onParam} onReset={onReset} subtitles={null} />
      {snapshot.scene && snapshot.project ? <DesignPanel key={focusColour ?? ''} snapshot={snapshot} session={session} editor={editor} player={player} values={values} onSeek={onSeek} focus={focusColour} /> : null}
    </>;
  } else {
    // As in the design: the film's size, length and frame rate small above, 整部影片 as the title.
    const length = `${Math.floor(duration / 60)}:${String(Math.round(duration % 60)).padStart(2, '0')}`;
    kind = meta ? `${meta.width} × ${meta.height} · ${length} · ${meta.fps} fps` : film; titleText = t.xFilm;
    brief = `${t.xFilm} · ${length}`;
    const swaps = snapshot.project?.colors ?? {};
    body = <>
      {snapshot.scene && snapshot.project ? <Block label={t.xColours} aside={<button className="x-link" aria-label={`${t.tabDesign} · ${colourCount ? t.xColoursAll(colourCount) : t.xColoursAllPlain}`} onClick={() => open('design')}>{colourCount ? t.xColoursAll(colourCount) : t.xColoursAllPlain} ›</button>}>
        <div className="x-swatches">
          {filmColours.length ? filmColours.slice(0, 6).map(hex => <button key={hex} className="x-swatch" style={{ background: swaps[hex] ?? hex }} aria-label={t.xColourEdit(swaps[hex] ?? hex)} title={swaps[hex] ?? hex} onClick={() => open('design', hex)} />)
            : colourCount === null ? <span className="x-faint">{t.dsScanning}</span> : null}
        </div>
      </Block> : null}
      {!shots.length ? styleBlock : null}
      {!shots.length ? captionBlock(-1, { in: 0, out: duration }) : null}
      <Subtitles snapshot={snapshot} values={values} onChange={onParam} onReset={onReset} layers={state?.layers ?? []} player={player} onSeek={onSeek} unbound />
      {snapshot.project?.audio ? <Block label={t.xMusicVolume}><MusicVolume key={snapshot.projectDir} snapshot={snapshot} session={session} label={t.xMusicVolume} /></Block> : null}
    </>;
  }
  if (collapsed) return <aside className="inspector collapsed">
    <button className="x-strip" aria-label={t.xExpand} title={`${t.xExpand} ⌘⌥B`} aria-keyshortcuts="Meta+Alt+B" onClick={() => onCollapse?.(false)}>
      <span className="x-strip-cue">{t.xExpandShort}</span>
      <span className="x-strip-text"><b>{titleText}</b><small>{brief}</small></span>
    </button>
    {scanBox}
  </aside>;
  return (
      <aside className="inspector">
        <div className="x-tabbar">
          <div className="x-tabs" role="tablist" aria-label={film}>
            {([['film', t.xTabFilm], ['shot', t.xTabShot], ['more', t.xTabMore]] as [Tab, string][]).map(([id, label]) =>
              <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'on' : ''} onClick={() => { if (id !== 'shot') clear(); setTab(id); setPage(null); }}>{label}</button>)}
          </div>
          {onCollapse ? <button className="x-collapse" aria-label={t.xCollapse} title={`${t.xCollapse} ⌘⌥B`} aria-keyshortcuts="Meta+Alt+B" onClick={() => onCollapse(true)}>{t.xCollapseShort}</button> : null}
        </div>
        <header className="insp-head">
          {back ? <button className="insp-back" onClick={back} aria-label={t.inspBack(film)}>{t.inspBack(film)}</button>
            : <span className="insp-kind">{kind}</span>}
          <h2 className="insp-title">{titleText}</h2>
          {sub ? <p className="x-meta">{sub}</p> : null}
        </header>
        <section className="inspector-content" role="tabpanel" aria-label={titleText}>{body}</section>
        {scanBox}
      </aside>
  );
}

/** A shot's ID from its title ("S05 後台" → S05), else its place. */
function shotId(shots: readonly { title?: string | undefined }[], i: number) {
  return /^S\d+/.exec(shots[i]?.title ?? '')?.[0] ?? `S${String(i + 1).padStart(2, '0')}`;
}

type SceneSub = ReturnType<typeof sceneSubtitles>[number];

/**
 * A shot's subtitles: each line's text edited in place (the preview follows as you type; leaving the field saves it as
 * one undo step), its time, and 刪除. Enter in the last line, or ＋, types a new line after it; several pasted lines
 * spread over the shot. The scene's own subtitles (written in its code) are edited the same way, as parameters.
 */
function ShotCaptions({ lines, scene, state, span, duration, editor, onSeek, onParam, empty, typing, onType, onAdd }: {
  lines: Caption[]; scene: SceneSub[]; state: TimelineState; span: { in: number; out: number }; duration: number;
  editor: TimelineEditor; onSeek(t: number): void; onParam(id: string, value: ParameterValue): void; empty: string;
  typing: { at: number; n: number } | null; onType(next: { at: number; n: number } | null): void; onAdd(): void;
}) {
  const t = useT();
  const count = lines.length + scene.length;
  // The state before the line being typed in changed: leaving the field saves from it as one undo step.
  const before = useRef<TimelineState | null>(null);
  const preview = (id: string, text: string) => { before.current ??= state; const r = setCaption(before.current, id, { text }); if (!r.error) editor.preview(r.state); };
  const done = (id: string, text: string) => {
    const from = before.current; before.current = null;
    if (text.trim()) { if (from) editor.endDrag(from); return; }
    const r = deleteCaption(from ?? state, id); if (r.error) return;
    editor.preview(r.state); editor.endDrag(from ?? state); editor.flash(t.captionDeleted, false, true);
  };
  const remove = (id: string) => { const r = deleteCaption(state, id); if (r.error) return; editor.commit(() => r.state); editor.flash(t.captionDeleted, false, true); };
  const add = (text: string) => {
    if (!typing) return;
    const r = addCaption(state, typing.at, duration, text);
    if (r.error) { editor.flash(t.captionNoRoom, true); onType(null); return; }
    editor.commit(() => r.state);
    // Keep typing: the next line goes right after this one, while the shot has room.
    const made = captionsOf(r.state).find(c => c.id === r.id), at = made ? freeTimeIn(captionsOf(r.state), { in: made.out, out: span.out }, made.out) : null;
    onType(at === null ? null : { at, n: typing.n + 1 });
  };
  const paste = (text: string) => {
    const r = pasteCaptions(state, text.split(/\r?\n/), span); onType(null);
    if (r.error) { editor.flash(r.error, true); return; }
    editor.commit(() => r.state); editor.flash(t.captionPasted(text.split(/\r?\n/).filter(x => x.trim()).length));
  };
  return <Block label={t.xShotCaptions} aside={count ? t.xCount(count) : null}>
    {count ? <ul className="x-caps">
      {[...scene.map(x => ({ kind: 'scene' as const, at: x.in, x })), ...lines.map(c => ({ kind: 'line' as const, at: c.in, c }))].sort((a, b) => a.at - b.at).map(row => row.kind === 'line'
        ? <li key={row.c.id} data-caption={row.c.id}>
          <CaptionLine text={row.c.text} label={t.captionText}
            onPreview={text => preview(row.c.id, text)} onDone={text => done(row.c.id, text)} />
          <button className="x-faint x-time" title={t.jump} onClick={() => onSeek(row.c.in)}>{secs(row.c.in)}–{secs(row.c.out)}s</button>
          <button className="text-button x-cap-delete" onClick={() => remove(row.c.id)}>{t.captionDelete}</button>
        </li>
        : <li key={`scene-${row.x.id}`} data-param-caption={row.x.id} title={t.xSceneCaption}>
          <CaptionLine text={row.x.text} label={row.x.name} keep onPreview={text => onParam(row.x.id, text)} />
          <button className="x-faint x-time" title={t.jump} onClick={() => onSeek(row.x.in)}>{secs(row.x.in)}–{secs(row.x.out)}s</button>
          <span className="x-faint x-cap-scene">{t.xSceneCaptionShort}</span>
        </li>)}
    </ul> : typing ? null : <p className="insp-note x-caps-empty">{empty}</p>}
    {typing ? <input key={typing.n} className="x-cap-input x-cap-new" autoFocus maxLength={500} aria-label={t.captionNew} placeholder={t.captionNew}
      onKeyDown={e => {
        e.stopPropagation();
        if (e.key === 'Escape') { e.preventDefault(); onType(null); }
        else if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); const v = e.currentTarget.value.trim(); if (v) add(v); else onType(null); }
      }}
      onPaste={e => { const text = e.clipboardData.getData('text'); if (/\r?\n/.test(text.trim())) { e.preventDefault(); paste(text); } }}
      onBlur={e => { const v = e.currentTarget.value.trim(); if (v) add(v); else onType(null); }} />
      : <button className="text-button x-add" onClick={onAdd}>＋ {t.captionAdd}</button>}
  </Block>;
}

/**
 * One subtitle's text: the preview follows each keystroke; leaving the field or Enter ends the edit. An emptied line
 * is deleted, or with `keep` (a subtitle written in the scene) goes back to its text.
 */
function CaptionLine({ text, label, onPreview, onDone, keep = false }: { text: string; label: string; onPreview(text: string): void; onDone?(text: string): void; keep?: boolean }) {
  const [value, setValue] = useState(text);
  const editing = useRef(false);
  useEffect(() => { if (!editing.current) setValue(text); }, [text]);
  const finish = () => {
    if (!editing.current) return;
    editing.current = false;
    if (!value.trim() && keep) { setValue(text); return; }
    onDone?.(value.trim());
  };
  return <input className="x-cap-input" value={value} maxLength={500} aria-label={label}
    onChange={e => { const v = e.currentTarget.value; editing.current = true; setValue(v); if (v.trim()) onPreview(v.trim()); }}
    onBlur={finish}
    onKeyDown={e => { e.stopPropagation(); if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.blur(); }} />;
}

/**
 * The film-wide subtitle position as a small screen in the film's shape: click its top or bottom to put the subtitles
 * there. A sample subtitle shows where they sit, at their size and with or without their band.
 */
function CaptionScreen({ width, height, style, onPosition }: { width: number; height: number; style: CaptionStyle; onPosition(position: CaptionStyle['position']): void }) {
  const t = useT();
  const aspect = width / height, w = aspect >= 1 ? 120 : Math.round(150 * aspect), h = aspect >= 1 ? Math.round(120 / aspect) : 150;
  const zone = (position: CaptionStyle['position']) => <button type="button" role="radio" aria-checked={style.position === position} aria-label={t.xCaptionZone[position]} title={t.xCaptionZone[position]}
    className={`x-zone ${position} ${style.position === position ? 'on' : ''}`} onClick={() => onPosition(position)}>
    {style.position === position ? <span className={`x-sample ${style.background ? 'band' : ''}`}>{t.xCaptionSample}</span> : <i />}
  </button>;
  return <div className="x-screen" role="radiogroup" aria-label={`${t.captionStyleTitle} ${t.captionPosition}`} style={{ width: w, height: h }}>
    {zone('top')}<div className="x-zone-mid" aria-hidden="true" />{zone('bottom')}
  </div>;
}
