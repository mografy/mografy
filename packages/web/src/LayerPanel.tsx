import { useState } from 'react';
import { createPortal } from 'react-dom';
import type { TimelineLayer } from '@mografy/core';
import { ArrowCounterClockwiseIcon } from '@phosphor-icons/react/dist/csr/ArrowCounterClockwise';
import { CrosshairIcon } from '@phosphor-icons/react/dist/csr/Crosshair';
import { EyeIcon } from '@phosphor-icons/react/dist/csr/Eye';
import { EyeSlashIcon } from '@phosphor-icons/react/dist/csr/EyeSlash';
import { LockSimpleIcon } from '@phosphor-icons/react/dist/csr/LockSimple';
import { CaretLeftIcon } from '@phosphor-icons/react/dist/csr/CaretLeft';
import { Section } from './InspectorSection.js';
import { useT } from './i18n.js';
import type { TimelineEditor } from './useTimeline.js';
import { declaredOf, LAYER_COLOURS, revertLayer, setLayer } from './timeline-edit.js';
import { basename } from './format.js';
import { colourSegment, deleteSegment, dissolveSegment, segmentColour } from './segments.js';
import { Block, secs, TimeBar } from './PanelControls.js';
import { partOfSegment } from './parts.js';
import { FILM_COLOUR, shotColour } from '@mografy/runtime';

/**
 * The scene tab's layer card. With nothing selected it lists every layer (click one to select it and jump there);
 * with a layer selected it shows its name, colour, timing and actions. Timing is dragged on the timeline itself.
 */
export function LayerPanel({ editor, onSeek, shots = [], flat = false, duration = 1 }: { editor: TimelineEditor; duration?: number; onSeek(t: number): void; shots?: readonly { end: number; title?: string | undefined }[]; flat?: boolean }) {
  const t = useT();
  const [palette, setPalette] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const state = editor.state;
  if (!state) return null;
  const l = state.layers.find(x => x.id === editor.selected);
  const x = !l && editor.segment ? state.edits.segments?.find(v => v.id === editor.segment) : undefined;
  if (x) {
    const colour = segmentColour(x, shots), part = partOfSegment(state, x.id);
    const choices = [...shots.map((shot, i) => ({ c: shotColour(i + 1), label: shot.title || `S${String(i + 1).padStart(2, '0')}` })), { c: FILM_COLOUR, label: t.segmentProject }]
      .filter((v, i, all) => all.findIndex(w => w.c === v.c) === i);
    // In the right panel, which already names the segment (its name is typed over there): its colour, its layers
    // (a click jumps to one), open and dissolve, and deleting it in one faint line at the bottom.
    if (flat) return <>
      <Block label={t.xColour}>
        <div className="x-swatches" role="radiogroup" aria-label={t.labelColour}>
          {choices.map(v => <button key={v.c} role="radio" aria-checked={colour === v.c} aria-label={`${v.label} ${v.c}`} title={v.label} className={`x-swatch ${colour === v.c ? 'on' : ''}`} style={{ background: v.c }} onClick={() => editor.commit(st => colourSegment(st, x.id, v.c))} />)}
          <label className="x-swatch x-custom" title={t.customColour}><input type="color" value={colour} aria-label={t.customColour} onChange={e => editor.commit(st => colourSegment(st, x.id, e.currentTarget.value))} /></label>
        </div>
      </Block>
      <Block label={t.xInside} aside={t.xClickToJump}>
        <ul className="x-items">{x.layers.map(id => {
          const item = state.layers.find(v => v.id === id) ?? state.edits.segments?.find(v => v.id === id);
          return <li key={id}><button onClick={() => { if (item) onSeek(item.in); }}><span>{item?.name ?? id}</span>{item ? <small>{secs(item.out - item.in)}s</small> : null}</button></li>;
        })}</ul>
      </Block>
      <div className="x-actions">
        <button className="x-pill" onClick={() => editor.enter(x.id)}>{t.xExpandSegment}</button>
        <button className="x-pill" disabled={!!part} title={part ? t.partNoDissolve : undefined} onClick={() => { editor.commit(st => dissolveSegment(st, x.id)); editor.selectSegment(null); editor.flash(t.segmentDissolved(x.name)); }}>{t.xDissolve} <kbd>⇧⌘G</kbd></button>
      </div>
      <div className="x-bottom"><button className="x-foot" onClick={() => setConfirm(true)}>{part ? t.partDelete : t.segmentDelete}</button></div>
      {confirm ? createPortal(<div className="keys-dialog seg-dialog" role="dialog" aria-modal="true" aria-label={t.segmentDeleteTitle(x.name)} onPointerDown={e => { if (e.target === e.currentTarget) setConfirm(false); }}
        onKeyDown={e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setConfirm(false); } }}>
        <div className="keys-card seg-card">
          <header><h2>{t.segmentDeleteTitle(x.name)}</h2></header>
          <p>{part ? t.partDeleteBody : t.segmentDeleteBody(x.layers.length)}</p>
          <footer><button className="text-button" autoFocus onClick={() => setConfirm(false)}>{t.segmentCancel}</button><button className="seg-danger" onClick={() => {
            editor.commit(st => deleteSegment(st, x.id)); editor.selectSegment(null); setConfirm(false);
            editor.flash(part ? t.partDeleted(part.name) : t.segmentDeleted(x.name), false, true);
          }}>{t.segmentDeleteButton}</button></footer>
        </div>
      </div>, document.body) : null}
    </>;
    return <Section title={t.segment}>
      <div className="layer-panel seg-panel" aria-label={t.segment}>
        <div className="lp-head"><i className="lp-swatch" style={{ background: colour }} aria-hidden="true" /><b className="seg-panel-name">{x.name}</b></div>
        <p className="seg-panel-info">{t.segmentInfo(x.layers.length, x.in, x.out)}</p>
        <div className="lp-actions">
          <button onClick={() => editor.enter(x.id)}>{t.segmentEnterDbl}</button>
          <button disabled={!!part} title={part ? t.partNoDissolve : undefined} onClick={() => { editor.commit(st => dissolveSegment(st, x.id)); editor.selectSegment(null); editor.flash(t.segmentDissolved(x.name)); }}>{t.segmentDissolveShort} <kbd>⇧⌘G</kbd></button>
          <button onClick={() => onSeek(x.in)}><CrosshairIcon size={14} /> {t.jump}</button>
        </div>
        <h4 className="seg-panel-sub">{t.labelColour}</h4>
        <div className="colour-row seg-colours" role="radiogroup" aria-label={t.labelColour}>
          {choices.map(v => <button key={v.c} role="radio" aria-checked={colour === v.c} aria-label={`${v.label} ${v.c}`} title={v.label} className={`swatch ${colour === v.c ? 'on' : ''}`} style={{ background: v.c }} onClick={() => editor.commit(st => colourSegment(st, x.id, v.c))} />)}
          <label className="swatch custom" title={t.customColour}><input type="color" value={colour} aria-label={t.customColour} onChange={e => editor.commit(st => colourSegment(st, x.id, e.currentTarget.value))} /></label>
        </div>
        <p className="sec-foot">{t.labelColourHelp}</p>
      </div>
    </Section>;
  }
  const sequence = !!editor.meta?.sequence;
  if (!l) return <Section title={t.layerList} aside={<span className="hint">{state.layers.length}</span>}>
    <ul className="lp-list">
      {state.layers.map(x => <li key={x.id}>
        <button className={x.hidden ? 'is-hidden' : ''} onClick={() => { editor.select(x.id); onSeek(x.in); }}>
          <i style={{ background: x.colour ?? '#8a8f98' }} />
          <span>{x.name}</span>
          {x.locked ? <LockSimpleIcon size={12} /> : null}
          {x.edited.length ? <em>{t.changed}</em> : null}
          <small>{x.in.toFixed(1)}–{x.out.toFixed(1)}s</small>
        </button>
      </li>)}
    </ul>
    <p className="sec-foot">{t.lpPick}</p>
  </Section>;
  const declared = declaredOf(l, editor.server?.layers.find(x => x.id === l.id));
  const set = (change: Partial<Pick<TimelineLayer, 'hidden' | 'name' | 'colour' | 'locked'>>) => editor.commit(s => setLayer(s, l.id, change, declared));
  const copy = l.base !== l.id;
  const pills = [l.edited.length ? t.changed : '', copy ? t.copyPill : '', l.locked ? t.locked : '', l.hidden ? t.hiddenPill : ''].filter(Boolean);
  // In the right panel, which already names the layer: where it lies in the film, how it enters and leaves, its label
  // colour as swatches, and its actions. Its timing is dragged on the timeline itself.
  if (flat) return <>
    <Block label={t.xCaptionTime} aside={`${secs(l.in)}–${secs(l.out)}s`}>
      <TimeBar lo={0} hi={Math.max(duration, l.out)} className="x-bar-thin" blocks={[{ from: l.in, to: l.out, on: true }]} />
      <dl className="insp-rows">
        <div><dt>{t.length}</dt><dd>{secs(l.out - l.in)}s</dd></div>
        <div><dt>{t.enter}</dt><dd>{t.motions[l.enter] ?? l.enter}</dd></div>
        <div><dt>{t.exit}</dt><dd>{t.motions[l.exit] ?? l.exit}</dd></div>
      </dl>
    </Block>
    <Block label={t.layerColour}>
      <div className="x-swatches" role="radiogroup" aria-label={t.layerColour}>
        {LAYER_COLOURS.map(c => <button key={c} role="radio" aria-checked={l.colour === c} aria-label={c} className={`x-swatch ${l.colour === c ? 'on' : ''}`} style={{ background: c }} onClick={() => set({ colour: c })} />)}
        <label className="x-swatch x-custom" title={t.customColour}><input type="color" value={l.colour ?? '#8a8f98'} aria-label={t.customColour} onChange={e => set({ colour: e.currentTarget.value })} /></label>
      </div>
    </Block>
    {pills.length ? <p className="insp-note">{pills.join(' · ')}</p> : null}
    <div className="x-actions">
      <button className="x-pill" onClick={() => onSeek(l.in)}>{t.jump}</button>
      <button className="x-pill" aria-pressed={l.locked} onClick={() => set({ locked: !l.locked })}>{l.locked ? t.unlock : t.lock}</button>
      {sequence ? null : <button className="x-pill" aria-pressed={l.hidden} title="H" onClick={() => set({ hidden: !l.hidden })}>{l.hidden ? t.show : t.hide}</button>}
      {l.edited.length ? <button className="x-pill" onClick={() => { editor.commit(s => ({ ...s, edits: revertLayer(s, l.id) })); editor.flash(t.toastReverted); }}>{t.revert}</button> : null}
    </div>
  </>;
  return <Section title={t.layer} aside={<button className="sec-link" onClick={() => editor.select(null)}><CaretLeftIcon size={12} /> {t.lpAll(state.layers.length)}</button>}>
    <div className="layer-panel" aria-label={t.layer}>
      <div className="lp-head">
        <button className="lp-swatch" style={{ background: l.colour ?? '#8a8f98' }} aria-label={t.layerColour} aria-expanded={palette} title={t.layerColour} onClick={() => setPalette(v => !v)} />
        <input className="lp-name" type="text" value={l.name} maxLength={120} aria-label={t.rename} title={l.source ? `${t.declaredIn} ${l.source}` : undefined} onChange={e => { if (e.currentTarget.value.trim()) set({ name: e.currentTarget.value }); }} />
      </div>
      {palette ? <div className="colour-row lp-palette" role="radiogroup" aria-label={t.layerColour}>
        {LAYER_COLOURS.map(c => <button key={c} role="radio" aria-checked={l.colour === c} aria-label={c} className="swatch" style={{ background: c }} onClick={() => { set({ colour: c }); setPalette(false); }} />)}
        <label className="swatch custom" title={t.customColour}><input type="color" value={l.colour ?? '#8a8f98'} aria-label={t.customColour} onChange={e => set({ colour: e.currentTarget.value })} /></label>
      </div> : null}
      {pills.length ? <div className="lp-pills">{pills.map(p => <span key={p}>{p}</span>)}</div> : null}
      <dl className="lp-facts">
        <div><dt>{t.in}</dt><dd>{l.in.toFixed(2)}s</dd></div>
        <div><dt>{t.length}</dt><dd>{(l.out - l.in).toFixed(2)}s</dd></div>
        <div><dt>{t.enter}</dt><dd>{t.motions[l.enter] ?? l.enter}</dd></div>
        <div><dt>{t.exit}</dt><dd>{t.motions[l.exit] ?? l.exit}</dd></div>
      </dl>
      <div className="lp-actions">
        <button onClick={() => onSeek(l.in)}><CrosshairIcon size={14} /> {t.jump}</button>
        <button className={l.locked ? 'on' : ''} aria-pressed={l.locked} onClick={() => set({ locked: !l.locked })}><LockSimpleIcon size={14} /> {l.locked ? t.unlock : t.lock}</button>
        {sequence ? null : <button aria-pressed={l.hidden} title="H" onClick={() => set({ hidden: !l.hidden })}>{l.hidden ? <EyeSlashIcon size={14} /> : <EyeIcon size={14} />} {l.hidden ? t.show : t.hide}</button>}
        {l.edited.length ? <button onClick={() => { editor.commit(s => ({ ...s, edits: revertLayer(s, l.id) })); editor.flash(t.toastReverted); }}><ArrowCounterClockwiseIcon size={14} /> {t.revert}</button> : null}
      </div>
      <p className="sec-foot">{sequence ? t.sequenceNote : t.lpHint}</p>
    </div>
  </Section>;
}

/** What the editor has written to the scene's timeline file. */
export function TimelineFile({ editor }: { editor: TimelineEditor }) {
  const t = useT();
  if (!editor.state || !editor.meta) return null;
  const edits = editor.state.edits;
  return <details className="timeline-file">
    <summary>{basename(editor.meta.file)}</summary>
    <pre>{Object.keys(edits).length ? JSON.stringify(edits, null, 2) : t.noChanges}</pre>
  </details>;
}
