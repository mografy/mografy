// The cards under the picture: the picked layer's values at the playhead. The diamond on a card says whether the value
// moves (outlined) and has a keyframe here (filled), and adds or takes away the keyframe.
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { parseKeyRef, sameTime, sampleLayer, trackOf } from '@mografy/motion/model/timeline.ts';
import { formatColor, isSolidPaint, paintColor, paintCss, paintIsEmpty, rgbaOf } from '@mografy/motion/model/paint.ts';
import type { Ease, MotionDoc, PropKey, TextSpec } from '@mografy/motion/model/types.ts';
import { TrashIcon } from '@phosphor-icons/react/dist/csr/Trash';
import { isModel, keyState, layerLabel, setEase, setValue, toggleKey, TURN } from './keyframe-doc.js';
import type { ScenePlayer } from './player.js';
import { useSettings } from './settings.js';
import { useT } from './i18n.js';
import type { Keyframes } from './useKeyframes.js';
import { usePlayerView } from './usePlayerView.js';

const round = (v: number, digits = 1) => String(Number(v.toFixed(digits)));

/** A number typed in place; the arrow keys step it. */
function NumberField({ label, name, value, onChange, step = 1, unit = '' }: { label: string; name: string; value: number; onChange(v: number): void; step?: number; unit?: string }) {
  const [text, setText] = useState(round(value)), typing = useRef(false);
  useEffect(() => { if (!typing.current) setText(round(value)); }, [value]);
  const set = (v: number) => { if (Number.isFinite(v) && round(v, 3) !== round(value, 3)) onChange(v); else setText(round(value)); };
  return <label className="kf-number"><span>{label}</span><input type="text" inputMode="decimal" aria-label={name} value={text}
    onFocus={() => { typing.current = true; }} onChange={e => setText(e.currentTarget.value)}
    onBlur={() => { typing.current = false; if (text.trim() !== round(value)) set(Number(text.trim() || NaN)); }}
    onKeyDown={e => {
      e.stopPropagation();
      if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); }
      else if (e.key === 'Escape') { setText(round(value)); typing.current = false; e.currentTarget.blur(); }
      else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); const v = value + (e.key === 'ArrowUp' ? step : -step) * (e.shiftKey ? 10 : 1); setText(round(v)); set(v); }
    }} />{unit ? <small>{unit}</small> : null}</label>;
}

/** A colour; dragging inside the browser's picker counts as one change. */
function ColourField({ label, value, onPreview, onDone }: { label: string; value: string; onPreview(v: string): void; onDone(): void }) {
  const input = useRef<HTMLInputElement>(null), done = useRef(onDone); done.current = onDone;
  useEffect(() => { const el = input.current; if (!el) return; const change = () => done.current(); el.addEventListener('change', change); return () => el.removeEventListener('change', change); }, []);
  const [r, g, b, a] = rgbaOf(paintColor(value)), hex = `#${[r, g, b].map(v => Math.round(v * 255).toString(16).padStart(2, '0')).join('')}`;
  return <label className="kf-colour"><i style={{ background: value }} /><code>{hex.toUpperCase()}</code><input ref={input} type="color" aria-label={label} value={hex}
    onInput={e => { const [x, y, z] = rgbaOf(e.currentTarget.value); onPreview(formatColor([x, y, z, a])); }} onChange={() => {}} /></label>;
}

const EASES = ['linear', 'in', 'out', 'inOut', 'hold', 'springOut', 'springPop', 'springCamera', 'spring'] as const;
/** The picked keyframes: how the value travels to the next one, and taking them away. */
function PickedKeys({ k, doc }: { k: Keyframes; doc: MotionDoc }) {
  const t = useT();
  const eases = [...k.keys].map(ref => { const { layerId, key, t: at } = parseKeyRef(ref); return trackOf(doc, layerId, key)?.find(x => sameTime(x.t, at))?.ease; });
  const names = new Set(eases.map(e => typeof e === 'string' ? e : 'custom')), value = names.size === 1 ? [...names][0]! : '';
  const moments = new Set([...k.keys].map(ref => { const r = parseKeyRef(ref); return `${r.layerId}|${r.t}`; })).size;
  return <div className="kf-picked">
    <span>{t.kfKeysPicked(moments)}</span>
    <label>{t.kfEase}<select aria-label={t.kfEase} value={value} onChange={e => { const ease = e.currentTarget.value as Ease; k.edit(next => setEase(next, k.keys, ease)); }}>
      {value === '' ? <option value="" disabled>—</option> : null}{value === 'custom' ? <option value="custom" disabled>{t.kfEases.custom}</option> : null}
      {EASES.map(e => <option key={e} value={e}>{t.kfEases[e]}</option>)}
    </select></label>
    <button type="button" className="text-button" onClick={k.removeKeys}>{t.kfDelete}</button>
  </div>;
}

export function KeyframeValues({ k, doc, player }: { k: Keyframes; doc: MotionDoc; player: ScenePlayer | null }) {
  const t = useT(), zh = useSettings().lang === 'zh', view = usePlayerView(player, 'frames'), time = k.local(view.t), id = k.layer ?? '';
  const layer = doc.layers.find(l => l.id === id), p = layer ? sampleLayer(doc, id, time) : null;
  const colour = useRef<ReturnType<Keyframes['drag']>>(null);
  const [text, setText] = useState(layer?.text?.content ?? '');
  useEffect(() => { setText(layer?.text?.content ?? ''); }, [layer?.text?.content, id]);
  if (!layer || !p) return <div className="kf-cards none"><p>{t.kfPick}</p></div>;
  const set = (key: PropKey) => (v: number) => k.edit(next => setValue(next, id, key, v, time));
  const card = (label: string, key: PropKey, children: ReactNode) => {
    const state = keyState(doc, id, [key], time), tip = state === 'key' ? t.kfKeyRemove : t.kfKeyAdd;
    return <div className={`kf-value ${state}`} data-prop={key} key={key} title={state === 'none' ? undefined : t.kfAnimated}>
      <span className="kf-label">{label}</span><div className="kf-field">{children}</div>
      <button type="button" className={`kf-diamond ${state}`} aria-label={`${label}: ${tip}`} title={tip} onClick={() => k.edit(next => toggleKey(next, id, [key], time))}><i /></button>
    </div>;
  };
  const number = (label: string, key: PropKey, from: (v: number) => number = v => v, to: (v: number) => number = v => v, unit = '', step = 1) =>
    card(label, key, <NumberField label="" name={label} unit={unit} step={step} value={from(p[key] as number)} onChange={v => set(key)(to(v))} />);
  const above = (v: number) => Math.max(0, v);
  const paint = (label: string, key: 'fill' | 'stroke') => card(label, key, isSolidPaint(p[key])
    ? <ColourField label={label} value={p[key]} onPreview={v => { colour.current ??= k.drag(); colour.current?.move(next => setValue(next, id, key, v, time)); }} onDone={() => { colour.current?.end(); colour.current = null; }} />
    : <span className="kf-gradient"><i style={{ background: paintCss(p[key]) }} />{t.kfGradient}</span>);
  const model = isModel(layer), shape = layer.kind !== 'group' && layer.kind !== 'film' && layer.kind !== 'image', stroked = shape && !layer.text && p.strokeWidth > 0 && !paintIsEmpty(p.stroke);
  const setSpec = (change: Partial<TextSpec>) => k.edit(next => Object.assign(next.layers.find(l => l.id === id)!.text!, change));
  return <div className="kf-cards">
    <header><h3 title={layer.name}>{layerLabel(layer.name, zh)}</h3><small>{model ? t.kfModel : t.kfKinds[layer.kind]}</small>
      <button type="button" className="text-button kf-remove" onClick={() => k.remove(id)}><TrashIcon size={14} />{t.kfRemove}</button></header>
    {k.keys.size ? <PickedKeys k={k} doc={doc} /> : null}
    {layer.kind === 'film' && !model ? <p>{t.kfCode}</p> : null}
    <div className="kf-grid">
      {layer.text ? <div className="kf-value wide"><span className="kf-label">{t.kfText}</span><textarea aria-label={t.kfText} rows={text.includes('\n') ? 2 : 1} value={text} onChange={e => setText(e.currentTarget.value)} onKeyDown={e => e.stopPropagation()}
        onBlur={() => { if (text !== layer.text!.content) k.edit(next => { const l = next.layers.find(x => x.id === id)!; if (l.name === l.text!.content) l.name = text; l.text!.content = text; }); }} /></div> : null}
      {number('X', 'x')}{number('Y', 'y')}
      {shape && !layer.text || model ? <>{number(t.kfWidth, 'w', undefined, above)}{number(t.kfHeight, 'h', undefined, above)}</> : null}
      {model ? number(t.kfTurn, 'filmTime', TURN.degrees, TURN.time, '°') : null}
      {number(t.kfScale, 'scale', v => v * 100, v => above(v) / 100, '%')}
      {number(t.kfRotation, 'rotation', undefined, undefined, '°')}
      {number(t.kfOpacity, 'opacity', v => v * 100, v => Math.min(1, above(v) / 100), '%')}
      {layer.text ? <div className="kf-value"><span className="kf-label">{t.kfTextSize}</span><div className="kf-field"><NumberField label="" name={t.kfTextSize} value={layer.text.size} onChange={v => setSpec({ size: Math.max(1, v) })} /></div></div> : null}
      {layer.kind === 'rect' ? number(t.kfProps.radius!, 'radius', undefined, above) : null}
      {layer.kind === 'star' || layer.kind === 'polygon' ? number(t.kfProps.points!, 'sides', undefined, v => Math.min(60, Math.max(3, Math.round(v)))) : null}
      {shape && !paintIsEmpty(p.fill) ? paint(t.kfFill, 'fill') : null}
      {stroked ? paint(t.kfStroke, 'stroke') : null}
      {stroked ? number(t.kfStrokeWidth, 'strokeWidth', undefined, above, 'px') : null}
    </div>
  </div>;
}
