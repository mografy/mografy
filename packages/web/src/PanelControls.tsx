// The right panel's direct controls: a number with − and ＋, a small time bar with handles, a row of choices and a
// switch. Every setting in the panel is one of these, so it reads as what it changes. A picked choice fills; nothing
// is marked with a border.
import { useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent, ReactNode } from 'react';

/** Seconds as short as they read: 5.4, 2.37, 12. */
export const secs = (v: number) => String(Number(v.toFixed(2)));

/** A number of seconds with − and ＋ (one step each) that can also be typed; Enter or leaving the field applies it. */
export function Stepper({ value, onChange, label, unit, step = 0.1, min = 0, max = Infinity, disabled = false }: {
  value: number; onChange(v: number): void; label: string; unit: string; step?: number; min?: number; max?: number; disabled?: boolean;
}) {
  const [text, setText] = useState(secs(value));
  useEffect(() => { setText(secs(value)); }, [value]);
  const set = (v: number) => {
    const next = Math.round(Math.min(max, Math.max(min, v)) * 1e4) / 1e4;
    if (Number.isFinite(next) && Math.abs(next - value) > 1e-6) onChange(next); else setText(secs(value));
  };
  const typed = () => { const v = Number(text.trim()); if (text.trim() && Number.isFinite(v)) set(v); else setText(secs(value)); };
  return <div className={`x-stepper ${disabled ? 'off' : ''}`}>
    <button type="button" aria-label={`${label} −${step}`} disabled={disabled || value - step < min - 1e-6} onClick={() => set(value - step)}>−</button>
    <label><input type="text" inputMode="decimal" aria-label={label} value={text} disabled={disabled}
      onChange={e => setText(e.currentTarget.value)} onBlur={typed}
      onKeyDown={e => {
        e.stopPropagation();
        if (e.key === 'Enter') { e.preventDefault(); typed(); }
        else if (e.key === 'Escape') { setText(secs(value)); e.currentTarget.blur(); }
        else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); set(value + (e.key === 'ArrowUp' ? step : -step)); }
      }} /><small>{unit}</small></label>
    <button type="button" aria-label={`${label} ＋${step}`} disabled={disabled || value + step > max + 1e-6} onClick={() => set(value + step)}>＋</button>
  </div>;
}

export interface BarBlock { from: number; to: number; label?: string | undefined; on?: boolean | undefined; colour?: string | undefined }
export interface BarHandle { at: number; min: number; max: number; label: string; onStart(): void; onMove(t: number): void; onEnd(): void }

/**
 * A small time bar from `lo` to `hi`: blocks (the picked one filled), and white handles that drag a time. A handle also
 * moves with the arrow keys (0.1 s).
 */
export function TimeBar({ lo, hi, blocks, handles = [], className = '' }: { lo: number; hi: number; blocks: BarBlock[]; handles?: BarHandle[]; className?: string }) {
  const box = useRef<HTMLDivElement>(null), span = Math.max(1e-6, hi - lo);
  const pct = (t: number) => `${((Math.min(hi, Math.max(lo, t)) - lo) / span) * 100}%`;
  const down = (h: BarHandle) => (e: ReactPointerEvent<HTMLElement>) => {
    if (e.button !== 0 || !box.current) return;
    e.preventDefault(); e.stopPropagation();
    const rect = box.current.getBoundingClientRect();
    h.onStart();
    const move = (ev: PointerEvent) => { const t = lo + (ev.clientX - rect.left) / rect.width * span; h.onMove(Math.round(Math.min(h.max, Math.max(h.min, t)) * 1e4) / 1e4); };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); document.body.classList.remove('col-resizing'); h.onEnd(); };
    document.body.classList.add('col-resizing');
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
  };
  return <div ref={box} className={`x-bar ${className}`}>
    {blocks.map((b, i) => <div key={i} className={`x-bar-block ${b.on ? 'on' : ''}`} style={{ left: pct(b.from), width: `calc(${pct(b.to)} - ${pct(b.from)})`, ...(b.colour ? { background: b.colour } : {}) }}>{b.label ? <span>{b.label}</span> : null}</div>)}
    {handles.map((h, i) => <b key={i} className="x-bar-handle" role="slider" tabIndex={0} aria-label={h.label} aria-valuemin={h.min} aria-valuemax={h.max} aria-valuenow={h.at}
      style={{ left: pct(h.at) }} onPointerDown={down(h)}
      onKeyDown={e => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        e.preventDefault(); e.stopPropagation();
        h.onStart(); h.onMove(Math.round(Math.min(h.max, Math.max(h.min, h.at + (e.key === 'ArrowRight' ? .1 : -.1))) * 1e4) / 1e4); h.onEnd();
      }} />)}
  </div>;
}

/** A row of choices; the picked one fills. */
export function Choices<T extends string | number>({ value, options, onChange, label }: { value: T; options: [T, ReactNode][]; onChange(v: T): void; label: string }) {
  return <div className="x-choice" role="radiogroup" aria-label={label}>
    {options.map(([v, name]) => <button key={String(v)} type="button" role="radio" aria-checked={v === value} className={v === value ? 'on' : ''} onClick={() => { if (v !== value) onChange(v); }}>{name}</button>)}
  </div>;
}

/** An on/off switch. */
export function Toggle({ on, onChange, label }: { on: boolean; onChange(v: boolean): void; label: string }) {
  return <button type="button" role="switch" aria-checked={on} aria-label={label} className={`x-toggle ${on ? 'on' : ''}`} onClick={() => onChange(!on)}><i /></button>;
}

/** A section: a small label, an optional quiet note on the right, then its controls. */
export function Block({ label, aside, children }: { label: ReactNode; aside?: ReactNode; children: ReactNode }) {
  return <section className="x-block"><header><h3>{label}</h3>{aside ? <span>{aside}</span> : null}</header>{children}</section>;
}
