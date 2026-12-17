import { useEffect, useRef } from 'react';
import { WarningCircleIcon } from '@phosphor-icons/react/dist/csr/WarningCircle';
import type { GateFailure } from '@mografy/core';
import { useT } from './i18n.js';

const clock = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;
/** Why this launch film is not exported: what is wrong, where, and by how much. Only the person may go on anyway. */
export function ExportGates({ failures, busy, onAnyway }: { failures: readonly GateFailure[]; busy: boolean; onAnyway(): void }) {
  const t = useT(), panel = useRef<HTMLElement>(null);
  useEffect(() => { panel.current?.scrollIntoView({ block: 'nearest' }); }, [failures]);
  return <section ref={panel} className="export-gates" role="alert" data-testid="export-gates">
    <h4><WarningCircleIcon size={18} aria-hidden="true" />{t.xgTitle(failures.length)}</h4>
    <ul>{failures.map((f, i) => <li key={i}>
      <strong>{t.xgName[f.gate] ?? f.gate}</strong>{f.shot || f.time !== undefined ? <span>{[f.shot, f.time !== undefined ? clock(f.time) : ''].filter(Boolean).join(' · ')}</span> : null}
      <small>{f.value} ({t.xgLimit}: {f.limit})</small>
    </li>)}</ul>
    <p>{t.xgNote}</p>
    <button type="button" className="text-button" disabled={busy} onClick={onAnyway}>{t.xgAnyway}</button>
  </section>;
}
