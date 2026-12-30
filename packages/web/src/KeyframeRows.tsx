// The shot's layers on the timeline while the Keyframes panel is open: a diamond for every moment with keyframes, joined
// by a line from the first to the last. A layer opens into its properties, a group into its layers.
import type { CSSProperties, PointerEvent as ReactPointerEvent, ReactNode } from 'react';
import type { Layer } from '@mografy/motion/model/types.ts';
import { moveKeys } from '@mografy/motion/model/timeline.ts';
import { CaretRightIcon } from '@phosphor-icons/react/dist/csr/CaretRight';
import { EyeIcon } from '@phosphor-icons/react/dist/csr/Eye';
import { EyeSlashIcon } from '@phosphor-icons/react/dist/csr/EyeSlash';
import { animatedRows, isModel, layerLabel, layerRows, moments } from './keyframe-doc.js';
import type { T } from './i18n.js';
import type { Keyframes } from './useKeyframes.js';

/** The property rows' names (ids of Motion's property groups). */
export const propName = (t: T, id: string) => ({ position: t.kfPosition, scale: t.kfScale, rotation: t.kfRotation, opacity: t.kfOpacity, size: t.kfSize, fill: t.kfFill, stroke: t.kfStroke } as Record<string, string>)[id] ?? (t.kfProps[id] || t.kfOther);

export function keyframeRows({ keyframes: k, t, zh, pct, secondsPerPx, onSeek }: {
  keyframes: Keyframes; t: T; zh: boolean; pct(t: number): string; secondsPerPx(): number; onSeek(t: number): void;
}): { name: ReactNode; lane: ReactNode }[] {
  const { doc, span } = k; if (!doc || !span) return [];
  const length = doc.timeline.duration, perPx = () => secondsPerPx() / Math.max(1e-6, span.end - span.start) * length;
  // A press picks the moment and its layer; moving on drags every picked keyframe (or just this one, when it was not picked).
  const press = (id: string, refs: string[]) => (e: ReactPointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    e.preventDefault(); e.stopPropagation();
    const had = refs.every(r => k.keys.has(r)), add = e.shiftKey || e.metaKey || e.ctrlKey;
    const picked = add ? new Set(had ? [...k.keys].filter(r => !refs.includes(r)) : [...k.keys, ...refs]) : had ? k.keys : new Set(refs);
    if (k.layer !== id) k.pick(id);
    k.setKeys(picked);
    if (!picked.size) return;
    const x0 = e.clientX, change = k.drag(); let moved = false;
    const move = (ev: PointerEvent) => {
      if (!change || (!moved && Math.abs(ev.clientX - x0) < 3)) return;
      moved = true; k.setKeys(change.move((next, before) => moveKeys(next, before, picked, (ev.clientX - x0) * perPx())));
    };
    const up = () => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
      if (moved) change?.end(); else { if (had && !add) k.setKeys(new Set(refs)); onSeek(k.film(Number(refs[0]!.slice(refs[0]!.lastIndexOf('|') + 1)))); }
    };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
  };
  const line = (list: ReturnType<typeof moments>) => list.length > 1 ? <i className="kf-line" style={{ left: pct(k.film(list[0]!.t)), width: `calc(${pct(k.film(list[list.length - 1]!.t))} - ${pct(k.film(list[0]!.t))})` }} /> : null;
  const diamonds = (id: string, list: ReturnType<typeof moments>) => list.map(m => <button key={m.t} type="button" className={`kf-key ${m.refs.some(r => k.keys.has(r)) ? 'on' : ''}`} data-key={m.t}
    style={{ left: pct(k.film(m.t)) }} title={`${m.t.toFixed(2)}s · ${t.kfDragKey}`} aria-label={`${m.t.toFixed(2)}s`} onPointerDown={press(id, m.refs)}><i /></button>);

  const row = ({ layer, depth, group, open }: ReturnType<typeof layerRows>[number]) => {
    const from = layer.in ?? 0, to = Math.min(length, layer.out ?? length), current = k.layer === layer.id, name = layerLabel(layer.name, zh);
    const props = animatedRows(doc, layer.id), opens = group || props.length > 0, all = moments(doc, layer.id), style = { '--depth': depth } as CSSProperties;
    const rows = [{
      name: <li key={`k-${layer.id}`} className={`kf-row ${current ? 'current' : ''} ${layer.hidden ? 'is-hidden' : ''}`} style={style} data-layer={layer.id}>
        {opens ? <button type="button" className={`kf-caret ${open ? 'open' : ''}`} aria-label={`${open ? t.kfClose : t.kfOpen} ${name}`} aria-expanded={open} onClick={() => k.toggleOpen(layer.id)}><CaretRightIcon size={11} weight="bold" /></button> : <i className="kf-caret" />}
        <button type="button" className="kf-layer-name" title={name} onClick={() => k.pick(current ? null : layer.id)}>{name}</button>
        <button type="button" className="kf-eye" aria-label={`${layer.hidden ? t.kfShow : t.kfHide} ${name}`} title={layer.hidden ? t.kfShow : t.kfHide} onClick={() => k.toggleHidden(layer.id)}>{layer.hidden ? <EyeSlashIcon size={14} /> : <EyeIcon size={14} />}</button>
      </li> as ReactNode,
      lane: <div key={`k-${layer.id}`} className={`tl-row kf-lane ${current ? 'current' : ''} ${layer.hidden ? 'is-hidden' : ''}`} data-layer={layer.id}>
        {layer.in !== undefined || layer.out !== undefined ? <div className="kf-bar" style={{ left: pct(k.film(from)), width: `calc(${pct(k.film(to))} - ${pct(k.film(from))})` }} /> : null}
        {line(all)}{diamonds(layer.id, all)}
      </div> as ReactNode,
    }];
    if (open) for (const p of props) {
      const list = moments(doc, layer.id, p.keys);
      rows.push({
        name: <li key={`k-${layer.id}-${p.id}`} className={`kf-prop ${current ? 'current' : ''}`} style={style}><span>{p.id === 'filmTime' && isModel(layer) ? t.kfTurn : propName(t, p.id)}</span></li>,
        lane: <div key={`k-${layer.id}-${p.id}`} className={`tl-row kf-lane kf-prop-lane ${current ? 'current' : ''}`} data-prop={p.id}>{line(list)}{diamonds(layer.id, list)}</div>,
      });
    }
    return rows;
  };
  return layerRows(doc, k.open).flatMap(row);
}
