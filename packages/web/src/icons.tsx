// The two panel toggles: a window with a bar on the side it opens. The left one sits in the top bar and the right one in
// the right panel, mirrored, so each says which side it folds.
export function PanelIcon({ side, size = 18 }: { side: 'left' | 'right'; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
    <rect x="3.5" y="4.5" width="17" height="15" rx="2.5" /><path d={side === 'left' ? 'M9.5 4.5v15' : 'M14.5 4.5v15'} />
  </svg>;
}
