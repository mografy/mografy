import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import type { ParameterValue, ParameterValues, Snapshot } from '@mografy/core';
import { CaretLeftIcon } from '@phosphor-icons/react/dist/csr/CaretLeft';
import { CaretRightIcon } from '@phosphor-icons/react/dist/csr/CaretRight';
import type { Session } from './session.js';
import { Parameters } from './Parameters.js';
import { EffectsPanel } from './EffectsPanel.js';
import type { Effects } from './EffectsPanel.js';
import { AudioPanel } from './AudioPanel.js';
import { FrameReview } from './FrameReview.js';
import { LayerPanel } from './LayerPanel.js';
import { Subtitles } from './Subtitles.js';
import { DesignPanel, useColourCount } from './DesignSystem.js';
import { basename, transitionName } from './format.js';
import { useT } from './i18n.js';
import { captionsOf, deleteCaption, setCaption, styleCaptions } from './captions.js';
import { captionStyleOf } from '@mografy/core/browser';
import type { CaptionStyle } from '@mografy/core';
import type { TimelineEditor } from './useTimeline.js';
import { SCENE_CAPTION } from './useTimeline.js';
import type { ScenePlayer } from './player.js';

/** The film's own pages, opened from its panel: one row each, a back button returns. */
type Page = 'design' | 'effects' | 'audio';

/**
 * The right panel has no tabs: it shows what is picked. A transition, a segment or a layer picked on the timeline
 * shows that thing; with nothing picked it is the whole film (its subtitles and controls, then rows that open
 * design, effects and audio). A small kind label sits over the name, so it always says what you are looking at.
 */
export function Inspector({ snapshot, session, values, onParam, onReset, effects, previewEffects, playing, sound, savingEffects, effectsError, onEffects, onEffectsPreview, editor, player, onSeek, designRequest }: {
  snapshot: Snapshot | null; session: Session; values: ParameterValues;
  onParam(id: string, value: ParameterValue): void; onReset(id: string): void;
  effects: Effects; previewEffects: boolean; playing: boolean; sound: string;
  savingEffects: boolean; effectsError: string; onEffects(next: Effects): void; onEffectsPreview(enabled: boolean): void;
  editor: TimelineEditor; player: ScenePlayer | null; onSeek(t: number): void; designRequest: number;
}) {
  const t = useT();
  const [page, setPage] = useState<Page | null>(null);
  // The 設計 row's summary, "配色 6": the colours the film draws with, counted once the project has settled.
  const [colourCount, scanBox] = useColourCount(snapshot, editor, values);
  const clear = () => { editor.select(null); editor.selectSegment(null); editor.selectTransition(null); editor.selectCaption(null); editor.selectShot(null); };
  // ⌘K "design system" opens the design page.
  useEffect(() => { if (designRequest) { clear(); setPage('design'); } }, [designRequest]); // eslint-disable-line react-hooks/exhaustive-deps
  // Picking something on the timeline shows it; the film's page is left.
  const picked = editor.shots.length > 1 ? `shots:${editor.shots.join(',')}` : editor.shot !== null ? `shot:${editor.shot}` : editor.caption ? `cap:${editor.caption}` : editor.transition !== null ? `tr:${editor.transition}` : editor.segment ? `seg:${editor.segment}` : editor.selected ? `layer:${editor.selected}` : null;
  const [lastPicked, setLastPicked] = useState(picked);
  if (lastPicked !== picked) { setLastPicked(picked); if (picked) setPage(null); }
  useEffect(() => { setPage(null); }, [snapshot?.projectDir]);

  if (!snapshot) return <aside className="inspector" />;
  const shots = snapshot.scene?.meta.shots ?? [];
  const film = snapshot.project?.name ?? basename(snapshot.projectDir);
  const trs = snapshot.project?.review.transitions ?? [];
  const tr = editor.transition !== null ? trs[editor.transition] : undefined;
  const state = editor.state;
  const layer = state?.layers.find(x => x.id === editor.selected);
  const segment = editor.segment ? state?.edits.segments?.find(x => x.id === editor.segment) : undefined;
  const pageLabel: Record<Page, string> = { design: t.tabDesign, effects: t.effects, audio: t.audio };

  const caps = captionsOf(state), capIndex = caps.findIndex(c => c.id === editor.caption), cap = caps[capIndex];

  let kind: string, title: string, body: ReactNode, back: (() => void) | null = null;
  const shotPick = editor.shot !== null ? shots[editor.shot] : undefined;
  // The transition on the cut at `end` (a shot's end), if any.
  const trAt = (end: number) => trs.find(x => end >= x.start - 1e-6 && end <= x.end + 1e-6);
  const trLabel = (x: (typeof trs)[number] | undefined) => x ? `${transitionName(x.name?.replace(/^S\d+\s*[-–→]\s*S\d+\s*/, '') || x.name || t.transitions, t.trNames)} ${(x.end - x.start).toFixed(2)}s` : t.inspTrNone;
  if (editor.shots.length > 1) {
    // Several shots picked on the shot row: how many, and the one thing to do with them.
    const list = [...editor.shots].sort((a, b) => a - b), a = list[0]!, b = list.at(-1)!, from = a ? shots[a - 1]?.end ?? 0 : 0, to = shots[b]?.end ?? from;
    kind = t.inspShot; title = t.shotsCount(list.length);
    body = <div className="insp-props">
      <dl className="insp-rows">
        <div><dt>{t.shotMarkers}</dt><dd>{list.map(i => shotId(shots, i)).join(' ')}</dd></div>
        <div><dt>{t.length}</dt><dd>{(to - from).toFixed(2)}s</dd></div>
      </dl>
      <button className="insp-primary" onClick={() => editor.request('group')}>{t.shotsMerge} <kbd>⌘G</kbd></button>
      <p className="insp-note">{t.shotsPickedHint}</p>
    </div>;
  } else if (shotPick && editor.shot !== null) {
    const i = editor.shot, start = i ? shots[i - 1]!.end : 0, mine = caps.filter(c => c.in >= start - 1e-6 && c.in < shotPick.end - 1e-6);
    kind = t.inspShot; title = [shotId(shots, i), shotPick.title?.replace(/^S\d+\s*/, '')].filter(Boolean).join(' ');
    body = <div className="insp-props">
      <dl className="insp-rows">
        <div><dt>{t.inspStart}</dt><dd>{start.toFixed(2)}s</dd></div>
        <div><dt>{t.length}</dt><dd>{(shotPick.end - start).toFixed(2)}s</dd></div>
      </dl>
      <div className="insp-group"><h3>{t.inspTransitions}</h3>
        <dl className="insp-rows">
          <div><dt>{t.inspTrIn}</dt><dd>{i ? trLabel(trAt(start)) : '—'}</dd></div>
          <div><dt>{t.inspTrOut}</dt><dd>{i < shots.length - 1 ? trLabel(trAt(shotPick.end)) : '—'}</dd></div>
        </dl>
      </div>
      {state ? <div className="insp-group"><h3>{t.captionStyleTitle}</h3>
        {mine.length ? <ul className="insp-list">{mine.map(c => <li key={c.id}><button className="insp-quiet insp-cap" onClick={() => { editor.selectCaption(c.id); onSeek(c.in); }}>{c.text}</button><span>{c.in.toFixed(2)}s</span></li>)}</ul> : null}
        <button className="insp-quiet" onClick={() => editor.request('caption', start)}>＋ {t.captionAdd}</button>
      </div> : null}
    </div>;
  } else if (editor.caption?.startsWith(SCENE_CAPTION) && snapshot?.scene?.params[editor.caption.slice(SCENE_CAPTION.length)]) {
    // One of the scene's own subtitles (a subtitle parameter): its text is the parameter's value, its time its layer's.
    const id = editor.caption.slice(SCENE_CAPTION.length), def = snapshot.scene.params[id]!;
    kind = t.captionKind; title = t.captionSceneTitle;
    body = <div className="insp-props">
      <div className="insp-group"><h3>{t.captionTextLabel}</h3>
        <CaptionText key={id} text={String(values[id] ?? def.default ?? '')} label={t.captionText} onSave={text => onParam(id, text)} />
      </div>
      {values[id] !== undefined && values[id] !== def.default ? <button className="insp-quiet" onClick={() => onReset(id)}>{t.revert}</button> : null}
    </div>;
  } else if (cap && state) {
    kind = t.captionKind; title = t.captionNth(capIndex + 1);
    body = <div className="insp-props">
      <div className="insp-group"><h3>{t.captionTextLabel}</h3>
        <CaptionText key={cap.id} text={cap.text} label={t.captionText} onSave={text => {
          if (!text.trim()) return;
          const r = setCaption(state, cap.id, { text }); if (!r.error) editor.commit(() => r.state);
        }} />
      </div>
      <dl className="insp-rows">
        <div><dt>{t.inspStart}</dt><dd>{cap.in.toFixed(2)}s</dd></div>
        <div><dt>{t.length}</dt><dd>{(cap.out - cap.in).toFixed(2)}s</dd></div>
      </dl>
      <button className="insp-quiet" onClick={() => { const r = deleteCaption(state, cap.id); if (r.error) return; editor.commit(() => r.state); editor.selectCaption(null); editor.flash(t.captionDeleted, false, true); }}>{t.captionDelete}</button>
    </div>;
  } else if (tr && editor.transition !== null) {
    const cut = shots.findIndex((s, i) => i < shots.length - 1 && s.end >= tr.start - 1e-6 && s.end <= tr.end + 1e-6);
    kind = cut >= 0 ? `${t.transitions} · ${shotId(shots, cut)} → ${shotId(shots, cut + 1)}` : t.transitions;
    // "S04-S05 curtain" → "curtain": the label above already names the cut.
    title = transitionName(tr.name?.replace(/^S\d+\s*[-–→]\s*S\d+\s*/, '') || tr.name || `${t.transitions} ${editor.transition + 1}`, t.trNames);
    body = <div className="insp-props">
      <dl className="insp-rows">
        <div><dt>{t.inspStart}</dt><dd>{tr.start.toFixed(2)}s</dd></div>
        <div><dt>{t.length}</dt><dd>{(tr.end - tr.start).toFixed(2)}s</dd></div>
      </dl>
      <button className="insp-quiet" onClick={() => { onSeek(tr.start); player?.play(); }}>{t.jumpPlay}</button>
    </div>;
  } else if (segment || layer) {
    kind = segment ? t.segment : t.layer;
    title = (segment ?? layer)!.name;
    body = <LayerPanel editor={editor} duration={snapshot.scene?.meta.duration ?? 1} onSeek={onSeek} shots={shots} flat />;
  } else if (page) {
    kind = film; title = pageLabel[page]; back = () => setPage(null);
    // The scene's own controls and subtitle parameters live on the design page, with the colours, not on the film's panel.
    const subtitles = <Subtitles snapshot={snapshot} values={values} onChange={onParam} onReset={onReset} layers={state?.layers ?? []} selected={editor.selected} player={player} onSelect={editor.select} onSeek={onSeek} />;
    body = page === 'design' ? <>
      <Parameters snapshot={snapshot} values={values} onChange={onParam} onReset={onReset} subtitles={subtitles} />
      {snapshot.scene && snapshot.project ? <DesignPanel snapshot={snapshot} session={session} editor={editor} player={player} values={values} onSeek={onSeek} /> : null}
    </>
      : page === 'effects' ? <EffectsPanel effects={effects} preview={previewEffects} playing={playing} saving={savingEffects} error={effectsError} onChange={onEffects} onPreview={onEffectsPreview} />
      : <AudioPanel key={snapshot.projectDir} snapshot={snapshot} session={session} sound={sound} />;
  } else {
    kind = t.inspFilm; title = film;
    const on = [effects.glow ? t.xpGlow : '', effects.grain ? t.xpGrain : ''].filter(Boolean).join('、');
    const summary: Record<Page, string> = {
      design: colourCount !== null ? t.inspColours(colourCount) : '',
      effects: on || t.inspOff,
      audio: snapshot.project?.audio ? basename(snapshot.project.audio.path) : t.inspNone,
    };
    const meta = snapshot.scene?.meta, d = meta?.duration ?? 0;
    const g = (a: number, b: number): number => b ? g(b, a % b) : a, k = meta ? g(meta.width, meta.height) || 1 : 1;
    body = <>
      {meta ? <dl className="insp-rows">
        <div><dt>{t.length}</dt><dd>{Math.floor(d / 60)}:{String(Math.round(d % 60)).padStart(2, '0')}</dd></div>
        <div><dt>{t.inspRatio}</dt><dd>{meta.width / k}:{meta.height / k}</dd></div>
      </dl> : null}
      {state ? <CaptionStyleRows style={captionStyleOf(state.edits.captionStyle)} onChange={change => { const r = styleCaptions(state, change); if (!r.error) editor.commit(() => r.state); }} /> : null}
      <nav className="insp-pages" aria-label={film}>
        {(['design', 'effects', 'audio'] as Page[]).map(p => <button key={p} className="insp-page" onClick={() => setPage(p)}>
          <span>{pageLabel[p]}</span><small>{summary[p]}</small><CaretRightIcon size={13} aria-hidden="true" />
        </button>)}
      </nav>
    </>;
  }
  const picking = !!(shotPick || cap || tr || segment || layer || editor.caption);
  return (
      <aside className="inspector">
        <header className="insp-head">
          {back ? <button className="insp-back" onClick={back} aria-label={t.inspBack(film)}><CaretLeftIcon size={13} aria-hidden="true" />{film}</button>
            : <span className="insp-kind">{kind}{picking ? <button className="insp-clear" onClick={clear}>{t.inspShowFilm}</button> : null}</span>}
          <h2 className="insp-title">{title}</h2>
        </header>
        <section className="inspector-content" aria-label={title}>{body}</section>
        {scanBox}
        <FrameReview key={snapshot.projectDir} snapshot={snapshot} session={session} />
      </aside>
  );
}

/** A shot's ID from its title ("S05 後台" → S05), else its place. */
function shotId(shots: readonly { title?: string | undefined }[], i: number) {
  return /^S\d+/.exec(shots[i]?.title ?? '')?.[0] ?? `S${String(i + 1).padStart(2, '0')}`;
}

/** A subtitle's text: saved when the field is left or ⌘Enter is pressed. */
function CaptionText({ text, label, onSave }: { text: string; label: string; onSave(text: string): void }) {
  const [value, setValue] = useState(text);
  useEffect(() => { setValue(text); }, [text]);
  return <textarea className="insp-text" rows={2} maxLength={500} aria-label={label} value={value}
    onChange={e => setValue(e.currentTarget.value)}
    onBlur={() => { if (value.trim() && value.trim() !== text) onSave(value.trim()); else setValue(text); }}
    onKeyDown={e => { e.stopPropagation(); if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); e.currentTarget.blur(); } if (e.key === 'Escape') { setValue(text); e.currentTarget.blur(); } }} />;
}

/** The film's one subtitle style: where, how big, on a band or outlined, how many lines. */
function CaptionStyleRows({ style, onChange }: { style: CaptionStyle; onChange(change: Partial<CaptionStyle>): void }) {
  const t = useT();
  const row = <K extends keyof CaptionStyle>(key: K, label: string, options: [CaptionStyle[K], string][]) =>
    <div key={key}><dt>{label}</dt><dd>
      <select className="insp-select" aria-label={`${t.captionStyleTitle} ${label}`} value={String(style[key])}
        onChange={e => { const hit = options.find(([v]) => String(v) === e.currentTarget.value); if (hit) onChange({ [key]: hit[0] } as Partial<CaptionStyle>); }}>
        {options.map(([v, name]) => <option key={String(v)} value={String(v)}>{name}</option>)}
      </select>
    </dd></div>;
  return <div className="insp-group"><h3>{t.captionStyleTitle}</h3>
    <dl className="insp-rows">
      {row('position', t.captionPosition, [['bottom', t.captionPositions.bottom], ['top', t.captionPositions.top]])}
      {row('size', t.captionSize, [['s', t.captionSizes.s], ['m', t.captionSizes.m], ['l', t.captionSizes.l]])}
      {row('background', t.captionBackground, [[true, t.captionOn], [false, t.captionOffLabel]])}
      {row('lines', t.captionLines, [[1, t.captionLineCount(1)], [2, t.captionLineCount(2)]])}
    </dl>
  </div>;
}
