import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import type { ParameterValue, ParameterValues, Snapshot } from '@mografy/core';
import { CaretLeftIcon } from '@phosphor-icons/react/dist/csr/CaretLeft';
import { SidebarSimpleIcon } from '@phosphor-icons/react/dist/csr/SidebarSimple';
import { shotColour } from '@mografy/runtime';
import type { Session } from './session.js';
import { Parameters } from './Parameters.js';
import { EffectsPanel } from './EffectsPanel.js';
import type { Effects } from './EffectsPanel.js';
import { AudioPanel, MusicVolume } from './AudioPanel.js';
import { FrameReview } from './FrameReview.js';
import { LayerPanel } from './LayerPanel.js';
import { Subtitles } from './Subtitles.js';
import { DesignPanel, useColourCount } from './DesignSystem.js';
import { basename, transitionName } from './format.js';
import { useT } from './i18n.js';
import { captionsOf, deleteCaption, setCaption, splitCaption, styleCaptions } from './captions.js';
import { setShotEnd } from './shots.js';
import { deleteClip, setClipVolume } from './video-edit.js';
import { removeSound, setSoundVolume } from './audio-edit.js';
import { captionStyleOf } from '@mografy/core/browser';
import type { CaptionStyle } from '@mografy/core';
import type { TimelineEditor } from './useTimeline.js';
import { SCENE_CAPTION } from './useTimeline.js';
import type { TimelineState } from './timeline-edit.js';
import type { ScenePlayer } from './player.js';
import { Block, Choices, secs, Stepper, TimeBar, Toggle } from './PanelControls.js';

/** The film's own pages, opened from its panel: a back button returns. */
type Page = 'design' | 'effects' | 'audio' | 'controls';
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
  const [page, setPage] = useState<Page | null>(null);
  // A colour picked on the film's panel opens the design page on it.
  const [focusColour, setFocusColour] = useState<string | undefined>(undefined);
  // The film panel's swatches: the colours the film draws with, most used first, counted once the project has settled.
  const [colourCount, scanBox, filmColours] = useColourCount(snapshot, editor, values);
  // In a film whose layers are its shots, a moved cut shows here before the new scene version carries it.
  const [seqEnds, setSeqEnds] = useState<{ version: string; ends: number[] } | null>(null);
  const drag = useRef<TimelineState | null>(null);
  // Where the caret was in the subtitle's text box, for "split at the cursor".
  const [caret, setCaret] = useState<{ id: string; at: number; text: string } | null>(null);
  const clear = () => { editor.select(null); editor.selectTransition(null); editor.selectCaption(null); editor.selectShot(null); editor.selectMedia(null); };
  const open = (p: Page, colour?: string) => { setFocusColour(colour); setPage(p); };
  // ⌘K "design system" opens the design page.
  useEffect(() => { if (designRequest) { clear(); open('design'); } }, [designRequest]); // eslint-disable-line react-hooks/exhaustive-deps
  // Picking something on the timeline shows it; the film's page is left.
  const picked = editor.shot !== null ? `shot:${editor.shot}` : editor.caption ? `cap:${editor.caption}` : editor.transition !== null ? `tr:${editor.transition}` : editor.selected ? `layer:${editor.selected}` : editor.media ? `media:${editor.media.id}` : null;
  const [lastPicked, setLastPicked] = useState(picked);
  if (lastPicked !== picked) { setLastPicked(picked); if (picked) setPage(null); }
  useEffect(() => { setPage(null); }, [snapshot?.projectDir]);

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
  const startOf = (i: number) => i ? shots[i - 1]!.end : 0;
  const film = snapshot.project?.name ?? basename(snapshot.projectDir);
  const trs = snapshot.project?.review.transitions ?? [];
  const tr = editor.transition !== null ? trs[editor.transition] : undefined;
  const layer = state?.layers.find(x => x.id === editor.selected);
  // A video or sound clip the AI placed: its name, its time and its volume.
  const mediaKind = editor.media?.kind;
  const clip = mediaKind ? (mediaKind === 'video' ? state?.edits.video : state?.edits.audio)?.find(c => c.id === editor.media!.id) : undefined;
  const pageLabel: Record<Page, string> = { design: t.tabDesign, effects: t.effects, audio: t.audio, controls: t.xSceneControls };
  const caps = captionsOf(state), cap = caps.find(c => c.id === editor.caption);
  const shotAt = (time: number) => { const i = shots.findIndex(s => time < s.end - 1e-6); return i < 0 ? shots.length - 1 : i; };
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

  let kind: string, titleText: string, body: ReactNode, brief: string, sub = '', foot: ReactNode = null, back: (() => void) | null = null;
  const shotPick = editor.shot !== null ? shots[editor.shot] : undefined;
  if (shotPick && editor.shot !== null && state) {
    const i = editor.shot, n = shots.length, start = startOf(i), end = shotPick.end, len = end - start;
    const prevStart = i ? startOf(i - 1) : start, nextEnd = i < n - 1 ? shots[i + 1]!.end : end;
    const last = i === n - 1, only = n < 2;
    const mine = caps.filter(c => c.in >= start - 1e-6 && c.in < end - 1e-6);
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
      <Block label={t.xShotCaptions} aside={mine.length ? t.xCount(mine.length) : null}>
        {mine.length ? <ul className="x-caps">{mine.map(c => <li key={c.id}>
          <CaptionLine text={c.text} label={t.captionText} onSave={text => { const r = setCaption(state, c.id, { text }); if (!r.error) editor.commit(() => r.state); }} />
          <button className="x-faint x-time" title={t.jump} onClick={() => { editor.selectCaption(c.id); onSeek(c.in); }}>{c.in.toFixed(1)}</button>
        </li>)}</ul> : null}
        <button className="x-add" onClick={() => editor.request('caption', start)}>＋ {t.captionAdd}</button>
      </Block>
    </>;
  } else if (editor.caption?.startsWith(SCENE_CAPTION) && snapshot.scene?.params[editor.caption.slice(SCENE_CAPTION.length)]) {
    // One of the scene's own subtitles (a subtitle parameter): its text is the parameter's value, its time its layer's.
    const id = editor.caption.slice(SCENE_CAPTION.length), def = snapshot.scene.params[id]!;
    kind = t.captionKind; titleText = t.captionSceneTitle; brief = t.captionKind;
    body = <div className="insp-props">
      <div className="insp-group"><h3>{t.captionTextLabel}</h3>
        <CaptionText key={id} text={String(values[id] ?? def.default ?? '')} label={t.captionText} onSave={text => onParam(id, text)} />
      </div>
      {values[id] !== undefined && values[id] !== def.default ? <button className="insp-quiet" onClick={() => onReset(id)}>{t.revert}</button> : null}
    </div>;
  } else if (cap && state) {
    const s = shotAt(cap.in), len = cap.out - cap.in;
    const lo = Math.min(cap.in, shots.length ? startOf(s) : 0), hi = Math.max(cap.out, shots.length ? shots[s]!.end : duration);
    const where = caret?.id === cap.id ? caret : null;
    const canSplit = !!where && where.at > 0 && where.at < where.text.length && !!where.text.slice(0, where.at).trim() && !!where.text.slice(where.at).trim();
    const change = (c: { text?: string; in?: number; out?: number }) => { const r = setCaption(state, cap.id, c); if (r.error) { editor.flash(r.error, true); return; } editor.commit(() => r.state); };
    // The timeline's Enter split: the text before the caret stays, the rest becomes the next subtitle.
    const split = (text: string, at: number) => {
      const r = splitCaption(state, cap.id, text, at);
      if (r.error || !r.id) return;
      editor.commit(() => r.state); editor.selectCaption(r.id); setCaret(null);
    };
    kind = shots.length ? `${t.captionKind} · ${shotName(s)}` : t.captionKind; titleText = cap.text; brief = `${t.captionKind} · ${t.xSecs(secs(len))}`;
    body = <>
      <CaptionText key={cap.id} text={cap.text} label={t.captionText} big
        onCaret={(at, text) => setCaret({ id: cap.id, at, text })} onSplit={split}
        onSave={text => { if (text.trim()) change({ text }); }} />
      <Block label={t.xCaptionTime} aside={t.xDragEnds}>
        <TimeBar lo={lo} hi={hi} className="x-bar-thin" blocks={[{ from: cap.in, to: cap.out, on: true }]} handles={[
          dragHandle(cap.in, 0, cap.out - 0.1, t.xCaptionEdge.in, (from, time) => { const r = setCaption(from, cap.id, { in: time }); return r.error ? null : r.state; }),
          dragHandle(cap.out, cap.in + 0.1, duration, t.xCaptionEdge.out, (from, time) => { const r = setCaption(from, cap.id, { out: time }); return r.error ? null : r.state; }),
        ]} />
        <div className="x-pair"><span>{t.inspStart}</span><Stepper value={r4(cap.in)} label={t.inspStart} unit={t.xSecUnit} min={0} max={r4(duration - len)} onChange={v => change({ in: v, out: r4(v + len) })} /></div>
        <div className="x-pair"><span>{t.xCaptionHold}</span><Stepper value={r4(len)} label={t.xCaptionHold} unit={t.xSecUnit} min={0.1} max={r4(duration - cap.in)} onChange={v => change({ out: r4(cap.in + v) })} /></div>
      </Block>
      <div className="x-actions">
        <button className="x-pill" disabled={!canSplit} title={t.captionTypeHint} onMouseDown={e => e.preventDefault()} onClick={() => where && split(where.text, where.at)}>{t.xSplitAtCaret} <kbd>↵</kbd></button>
        <button className="x-pill" onClick={() => { const r = deleteCaption(state, cap.id); if (r.error) return; editor.commit(() => r.state); editor.selectCaption(null); editor.flash(t.captionDeleted, false, true); }}>{t.captionDelete}</button>
      </div>
    </>;
    foot = <button className="x-foot" onClick={clear}>{t.xStyleWholeFilm} ›</button>;
  } else if (tr && editor.transition !== null) {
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
  } else if (layer) {
    kind = shots.length ? `${t.layer} · ${shotName(shotAt(layer.in))}` : t.layer;
    titleText = layer.name; brief = `${t.layer} · ${t.xSecs(secs(layer.out - layer.in))}`;
    body = <LayerPanel editor={editor} duration={duration || 1} />;
  } else if (clip && mediaKind && state) {
    const len = clip.to - clip.from, s = shotAt(clip.start);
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
  } else if (page) {
    kind = film; titleText = pageLabel[page]; back = () => setPage(null); brief = pageLabel[page];
    // The scene's own controls and subtitle parameters live on their page and on the design page, with the colours.
    const subtitles = <Subtitles snapshot={snapshot} values={values} onChange={onParam} onReset={onReset} layers={state?.layers ?? []} selected={editor.selected} player={player} onSelect={editor.select} onSeek={onSeek} />;
    body = page === 'design' ? <>
      <Parameters snapshot={snapshot} values={values} onChange={onParam} onReset={onReset} subtitles={subtitles} />
      {snapshot.scene && snapshot.project ? <DesignPanel key={focusColour ?? ''} snapshot={snapshot} session={session} editor={editor} player={player} values={values} onSeek={onSeek} focus={focusColour} /> : null}
    </>
      : page === 'controls' ? <Parameters snapshot={snapshot} values={values} onChange={onParam} onReset={onReset} subtitles={subtitles} />
      : page === 'effects' ? <EffectsPanel effects={effects} preview={previewEffects} playing={playing} saving={savingEffects} error={effectsError} onChange={onEffects} onPreview={onEffectsPreview} />
      : <AudioPanel key={snapshot.projectDir} snapshot={snapshot} session={session} sound={sound} />;
  } else {
    // As in the design: the film's size, length and frame rate small above, 整部影片 as the title.
    const length = `${Math.floor(duration / 60)}:${String(Math.round(duration % 60)).padStart(2, '0')}`;
    kind = meta ? `${meta.width} × ${meta.height} · ${length} · ${meta.fps} fps` : film; titleText = t.xFilm;
    brief = `${t.xFilm} · ${length}`;
    const swaps = snapshot.project?.colors ?? {};
    const style = state ? captionStyleOf(state.edits.captionStyle) : null;
    const setStyle = (change: Partial<CaptionStyle>) => { if (!state) return; const r = styleCaptions(state, change); if (!r.error) editor.commit(() => r.state); };
    body = <>
      {snapshot.scene && snapshot.project ? <Block label={t.xColours} aside={<button className="x-link" aria-label={`${t.tabDesign} · ${colourCount ? t.xColoursAll(colourCount) : t.xColoursAllPlain}`} onClick={() => open('design')}>{colourCount ? t.xColoursAll(colourCount) : t.xColoursAllPlain} ›</button>}>
        <div className="x-swatches">
          {filmColours.length ? filmColours.slice(0, 6).map(hex => <button key={hex} className="x-swatch" style={{ background: swaps[hex] ?? hex }} aria-label={t.xColourEdit(swaps[hex] ?? hex)} title={swaps[hex] ?? hex} onClick={() => open('design', hex)} />)
            : colourCount === null ? <span className="x-faint">{t.dsScanning}</span> : null}
        </div>
      </Block> : null}
      {style ? <Block label={t.xCaptionStyle}>
        <div className="x-capstyle">
          <CaptionScreen width={meta?.width ?? 16} height={meta?.height ?? 9} style={style} onPosition={position => setStyle({ position })} />
          <div className="x-capstyle-controls">
            <Choices label={`${t.captionStyleTitle} ${t.captionSize}`} value={style.size} onChange={size => setStyle({ size })} options={[['s', t.captionSizes.s], ['m', t.captionSizes.m], ['l', t.captionSizes.l]]} />
            <div className="x-switchrow"><span>{t.captionBackground}</span><Toggle label={`${t.captionStyleTitle} ${t.captionBackground}`} on={style.background} onChange={background => setStyle({ background })} /></div>
            <Choices label={`${t.captionStyleTitle} ${t.captionLines}`} value={style.lines} onChange={lines => setStyle({ lines })} options={[[1, t.captionLineCount(1)], [2, t.captionLineCount(2)]]} />
          </div>
        </div>
        <p className="insp-note">{t.xCaptionScreenHint}</p>
      </Block> : null}
      {snapshot.project?.audio ? <Block label={t.xMusicVolume}><MusicVolume key={snapshot.projectDir} snapshot={snapshot} session={session} label={t.xMusicVolume} /></Block> : null}
    </>;
    foot = <nav className="insp-pages x-foot-links" aria-label={film}>
      {(['effects', 'controls', 'audio'] as Page[]).map((p, k) => <span key={p}>{k ? <span aria-hidden="true">{t.xListSep}</span> : null}<button className="x-foot" onClick={() => open(p)}>{pageLabel[p]}</button></span>)}<span aria-hidden="true">&nbsp;›</span>
    </nav>;
  }
  const picking = !!(shotPick || cap || tr || layer || editor.caption || clip);
  if (collapsed) return <aside className="inspector collapsed">
    <button className="x-strip" aria-label={t.xExpand} title={`${t.xExpand} ⌘⌥B`} aria-keyshortcuts="Meta+Alt+B" onClick={() => onCollapse?.(false)}>
      <SidebarSimpleIcon size={18} weight="fill" className="x-strip-icon" aria-hidden="true" />
      <span className="x-strip-text"><b>{titleText}</b><small>{brief}</small></span>
    </button>
    {scanBox}
  </aside>;
  return (
      <aside className="inspector">
        <header className="insp-head">
          {back ? <button className="insp-back" onClick={back} aria-label={t.inspBack(film)}><CaretLeftIcon size={13} aria-hidden="true" />{film}</button>
            : <span className="insp-kind">{kind}{picking ? <button className="insp-clear" onClick={clear}>{t.inspShowFilm}</button> : null}</span>}
          <h2 className="insp-title">{titleText}</h2>
          {sub ? <p className="x-meta">{sub}</p> : null}
          {onCollapse ? <button className="x-collapse" aria-label={t.xCollapse} title={`${t.xCollapse} ⌘⌥B`} aria-keyshortcuts="Meta+Alt+B" onClick={() => onCollapse(true)}><SidebarSimpleIcon size={16} aria-hidden="true" /></button> : null}
        </header>
        <section className="inspector-content" aria-label={titleText}>{body}{foot ? <div className="x-bottom">{foot}</div> : null}</section>
        {scanBox}
        <FrameReview key={snapshot.projectDir} snapshot={snapshot} session={session} />
      </aside>
  );
}

/** A shot's ID from its title ("S05 後台" → S05), else its place. */
function shotId(shots: readonly { title?: string | undefined }[], i: number) {
  return /^S\d+/.exec(shots[i]?.title ?? '')?.[0] ?? `S${String(i + 1).padStart(2, '0')}`;
}

/** One subtitle's text in a list: saved when the field is left or Enter is pressed. */
function CaptionLine({ text, label, onSave }: { text: string; label: string; onSave(text: string): void }) {
  const [value, setValue] = useState(text);
  useEffect(() => { setValue(text); }, [text]);
  return <input className="x-cap-input" value={value} maxLength={500} aria-label={label} onChange={e => setValue(e.currentTarget.value)}
    onBlur={() => { if (value.trim() && value.trim() !== text) onSave(value.trim()); else setValue(text); }}
    onKeyDown={e => { e.stopPropagation(); if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.blur(); if (e.key === 'Escape') { setValue(text); e.currentTarget.blur(); } }} />;
}

/**
 * A subtitle's text: saved when the field is left or ⌘Enter is pressed. With `onSplit`, Enter with the caret inside
 * the text splits it there, as on the timeline: the text before stays, the rest becomes the next subtitle.
 */
function CaptionText({ text, label, onSave, onSplit, onCaret, big = false }: { text: string; label: string; onSave(text: string): void; onSplit?(text: string, caret: number): void; onCaret?(at: number, text: string): void; big?: boolean }) {
  const [value, setValue] = useState(text);
  useEffect(() => { setValue(text); }, [text]);
  const report = (el: HTMLTextAreaElement) => onCaret?.(el.selectionStart ?? el.value.length, el.value);
  return <textarea className={`insp-text ${big ? 'x-text' : ''}`} rows={2} maxLength={500} aria-label={label} value={value}
    onChange={e => { setValue(e.currentTarget.value); report(e.currentTarget); }}
    onSelect={e => report(e.currentTarget)}
    onBlur={() => { if (value.trim() && value.trim() !== text) onSave(value.trim()); else setValue(text); }}
    onKeyDown={e => {
      e.stopPropagation();
      const el = e.currentTarget;
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); el.blur(); return; }
      if (e.key === 'Enter' && onSplit && !e.shiftKey && !e.nativeEvent.isComposing) {
        e.preventDefault();
        const at = el.selectionStart ?? el.value.length;
        if (at > 0 && at < el.value.length && el.value.slice(0, at).trim() && el.value.slice(at).trim()) onSplit(el.value, at); else el.blur();
        return;
      }
      if (e.key === 'Escape') { setValue(text); el.blur(); }
    }} />;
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
    {style.position === position ? <span className={`x-sample ${style.size} ${style.background ? 'band' : ''}`}>{t.xCaptionSample}</span> : <i />}
  </button>;
  return <div className="x-screen" role="radiogroup" aria-label={`${t.captionStyleTitle} ${t.captionPosition}`} style={{ width: w, height: h }}>
    {zone('top')}<div className="x-zone-mid" aria-hidden="true" />{zone('bottom')}
  </div>;
}
