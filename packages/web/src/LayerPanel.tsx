import { useRef } from 'react';
import type { TimelineLayer } from '@mografy/core';
import { useT } from './i18n.js';
import type { TimelineEditor } from './useTimeline.js';
import { declaredOf, duplicateLayer, MOTIONS, moveLayer, revertLayer, setLayer, trimLayer } from './timeline-edit.js';
import type { LayerMotion, TimelineState } from './timeline-edit.js';
import { Block, Choices, Stepper, TimeBar } from './PanelControls.js';

const r4 = (v: number) => Math.round(v * 1e4) / 1e4;

/**
 * The right panel's layer page (the panel above names the layer): its time, dragged on a small bar or set with − and
 * ＋, how it enters and leaves, and its actions. The same edits as the timeline's drags and keys.
 */
export function LayerPanel({ editor, duration = 1 }: { editor: TimelineEditor; duration?: number }) {
  const t = useT();
  const drag = useRef<TimelineState | null>(null);
  const state = editor.state;
  const l = state?.layers.find(x => x.id === editor.selected);
  if (!state || !l) return null;
  const sequence = !!editor.meta?.sequence;
  const declared = declaredOf(l, editor.server?.layers.find(x => x.id === l.id));
  const set = (change: Partial<Pick<TimelineLayer, 'hidden' | 'locked' | 'enter' | 'exit'>>) => editor.commit(s => setLayer(s, l.id, change, declared));
  const len = l.out - l.in;
  const handle = (edge: 'in' | 'out') => ({
    at: edge === 'in' ? l.in : l.out, min: edge === 'in' ? 0 : l.in + 0.1, max: edge === 'in' ? l.out - 0.1 : duration, label: edge === 'in' ? t.in : t.out,
    onStart: () => { drag.current = state; },
    onMove: (time: number) => { const from = drag.current; if (from) editor.preview(trimLayer(from, l.id, edge, time, duration, declared)); },
    onEnd: () => { const from = drag.current; drag.current = null; if (from) editor.endDrag(from); },
  });
  const duplicate = () => {
    const r = duplicateLayer(state, l.id, t.copySuffix); if (!r.id) return;
    editor.commit(() => r.state); editor.select(r.id);
    editor.flash(t.toastDuplicated(r.state.layers.find(x => x.id === r.id)!.name));
  };
  const motions = MOTIONS.map(m => [m, t.motions[m] ?? m] as [LayerMotion, string]);
  return <>
    <Block label={t.xCaptionTime} aside={l.locked ? t.locked : t.xDragEnds}>
      <TimeBar lo={0} hi={Math.max(duration, l.out)} className="x-bar-thin" blocks={[{ from: l.in, to: l.out, on: true }]} handles={l.locked ? [] : [handle('in'), handle('out')]} />
      <div className="x-pair"><span>{t.inspStart}</span><Stepper value={r4(l.in)} label={t.inspStart} unit={t.xSecUnit} min={0} max={r4(Math.max(0, duration - len))} disabled={l.locked} onChange={v => editor.commit(s => moveLayer(s, l.id, v, duration, declared))} /></div>
      <div className="x-pair"><span>{t.length}</span><Stepper value={r4(len)} label={t.length} unit={t.xSecUnit} min={0.1} max={r4(duration - l.in)} disabled={l.locked} onChange={v => editor.commit(s => trimLayer(s, l.id, 'out', r4(l.in + v), duration, declared))} /></div>
    </Block>
    <Block label={`${t.enter}／${t.exit}`}>
      <div className="x-motions">
        <span className="x-faint">{t.enter}</span>
        <Choices label={t.enter} value={l.enter} options={motions} onChange={enter => set({ enter })} />
        <span className="x-faint">{t.exit}</span>
        <Choices label={t.exit} value={l.exit} options={motions} onChange={exit => set({ exit })} />
      </div>
    </Block>
    <div className="x-actions">
      {sequence ? null : <button className="x-pill" aria-pressed={l.hidden} onClick={() => set({ hidden: !l.hidden })}>{l.hidden ? t.show : t.hide} <kbd>H</kbd></button>}
      <button className="x-pill" aria-pressed={l.locked} onClick={() => set({ locked: !l.locked })}>{l.locked ? t.unlock : t.lock}</button>
      <button className="x-pill" onClick={duplicate}>{t.duplicate} <kbd>⌘D</kbd></button>
      {l.edited.length ? <button className="x-pill" onClick={() => { editor.commit(s => ({ ...s, edits: revertLayer(s, l.id) })); editor.flash(t.toastReverted); }}>{t.revert}</button> : null}
    </div>
  </>;
}
