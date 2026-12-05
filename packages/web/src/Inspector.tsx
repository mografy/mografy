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
import { DesignPanel } from './DesignSystem.js';
import { basename } from './format.js';
import { useT } from './i18n.js';
import type { TimelineEditor } from './useTimeline.js';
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
  const clear = () => { editor.select(null); editor.selectSegment(null); editor.selectTransition(null); };
  // ⌘K "design system" opens the design page.
  useEffect(() => { if (designRequest) { clear(); setPage('design'); } }, [designRequest]); // eslint-disable-line react-hooks/exhaustive-deps
  // Picking something on the timeline shows it; the film's page is left.
  const picked = editor.transition !== null ? `tr:${editor.transition}` : editor.segment ? `seg:${editor.segment}` : editor.selected ? `layer:${editor.selected}` : null;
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

  let kind: string, title: string, body: ReactNode, back: (() => void) | null = null;
  if (tr && editor.transition !== null) {
    const cut = shots.findIndex((s, i) => i < shots.length - 1 && s.end >= tr.start - 1e-6 && s.end <= tr.end + 1e-6);
    kind = cut >= 0 ? `${t.transitions} · ${shotId(shots, cut)} → ${shotId(shots, cut + 1)}` : t.transitions;
    // "S04-S05 curtain" → "curtain": the label above already names the cut.
    title = tr.name?.replace(/^S\d+\s*[-–→]\s*S\d+\s*/, '') || tr.name || `${t.transitions} ${editor.transition + 1}`;
    body = <div className="insp-props">
      <dl className="insp-rows">
        <div><dt>{t.inspStart}</dt><dd>{tr.start.toFixed(2)}s</dd></div>
        <div><dt>{t.length}</dt><dd>{(tr.end - tr.start).toFixed(2)}s</dd></div>
      </dl>
      <button className="insp-quiet" onClick={() => onSeek(tr.start)}>{t.jump}</button>
      <p className="insp-note">{t.inspTransitionNote}</p>
    </div>;
  } else if (segment || layer) {
    kind = segment ? t.segment : t.layer;
    title = (segment ?? layer)!.name;
    body = <LayerPanel editor={editor} duration={snapshot.scene?.meta.duration ?? 1} onSeek={onSeek} shots={shots} flat />;
  } else if (page) {
    kind = film; title = pageLabel[page]; back = () => setPage(null);
    body = page === 'design' ? (snapshot.scene && snapshot.project ? <DesignPanel snapshot={snapshot} session={session} editor={editor} player={player} values={values} onSeek={onSeek} /> : null)
      : page === 'effects' ? <EffectsPanel effects={effects} preview={previewEffects} playing={playing} saving={savingEffects} error={effectsError} onChange={onEffects} onPreview={onEffectsPreview} />
      : <AudioPanel key={snapshot.projectDir} snapshot={snapshot} session={session} sound={sound} />;
  } else {
    kind = t.inspFilm; title = film;
    const subtitles = <Subtitles snapshot={snapshot} values={values} onChange={onParam} onReset={onReset} layers={state?.layers ?? []} selected={editor.selected} player={player} onSelect={editor.select} onSeek={onSeek} />;
    const on = [effects.glow ? t.xpGlow : '', effects.grain ? t.xpGrain : ''].filter(Boolean).join('、');
    const summary: Record<Page, string> = {
      design: '',
      effects: on || t.inspOff,
      audio: snapshot.project?.audio ? basename(snapshot.project.audio.path) : t.inspNone,
    };
    body = <>
      <Parameters snapshot={snapshot} values={values} onChange={onParam} onReset={onReset} subtitles={subtitles} />
      <nav className="insp-pages" aria-label={film}>
        {(['design', 'effects', 'audio'] as Page[]).map(p => <button key={p} className="insp-page" onClick={() => setPage(p)}>
          <span>{pageLabel[p]}</span><small>{summary[p]}</small><CaretRightIcon size={13} aria-hidden="true" />
        </button>)}
      </nav>
    </>;
  }
  const picking = !!(tr || segment || layer);
  return (
      <aside className="inspector">
        <header className="insp-head">
          {back ? <button className="insp-back" onClick={back} aria-label={t.inspBack(film)}><CaretLeftIcon size={13} aria-hidden="true" />{film}</button>
            : <span className="insp-kind">{kind}{picking ? <button className="insp-clear" onClick={clear}>{t.inspShowFilm}</button> : null}</span>}
          <h2 className="insp-title">{title}</h2>
        </header>
        <section className="inspector-content" aria-label={title}>{body}</section>
        <FrameReview key={snapshot.projectDir} snapshot={snapshot} session={session} />
      </aside>
  );
}

/** A shot's ID from its title ("S05 後台" → S05), else its place. */
function shotId(shots: readonly { title?: string | undefined }[], i: number) {
  return /^S\d+/.exec(shots[i]?.title ?? '')?.[0] ?? `S${String(i + 1).padStart(2, '0')}`;
}
