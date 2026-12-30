// The Keyframes panel's part over the picture: a click picks the layer under it, a drag moves it.
import type { PointerEvent as ReactPointerEvent } from 'react';
import { buildScene } from '@mografy/motion/model/scene.ts';
import { sampleTimeline } from '@mografy/motion/model/timeline.ts';
import type { Layer } from '@mografy/motion/model/types.ts';
import { hitScene } from '@mografy/motion/render/canvas.ts';
import { inBox, layerBox, moveLayer } from './keyframe-doc.js';
import type { PlayerView, ScenePlayer } from './player.js';
import type { Keyframes } from './useKeyframes.js';

export function KeyframeStage({ keyframes: k, view, player }: { keyframes: Keyframes; view: PlayerView; player: ScenePlayer | null }) {
  const doc = k.doc!, t = k.local(view.t), box = k.layer && !view.playing ? layerBox(doc, k.layer, t) : null;
  /** What fills the whole picture is picked from the list: a click on the background lets go instead. */
  const fills = (l: Layer) => { const b = layerBox(doc, l.id, t); return !b || [[0, 0], [doc.width, 0], [doc.width, doc.height], [0, doc.height]].every(([x, y]) => inBox(b, x!, y!)); };
  const down = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    e.stopPropagation(); player?.pause();
    const rect = e.currentTarget.getBoundingClientRect(), scale = doc.width / rect.width;
    const x = (e.clientX - rect.left) * scale, y = (e.clientY - rect.top) * scale, time = k.local(player?.t ?? view.t);
    const hit = hitScene(buildScene(doc, sampleTimeline(doc, time)), x, y, 6 * scale, fills)?.layer.id ?? null;
    // The picked layer keeps the drag when the press is inside its box (a group, or a layer under another).
    const held = k.layer && box && inBox(box, x, y) && !fills(doc.layers.find(l => l.id === k.layer)!) ? k.layer : null;
    const id = held ?? hit;
    if (!held) k.pick(hit);
    const x0 = e.clientX, y0 = e.clientY, change = id ? k.drag() : null; let moved = false;
    const move = (ev: PointerEvent) => {
      if (!change || !id || (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 3)) return;
      moved = true;
      let dx = (ev.clientX - x0) * scale, dy = (ev.clientY - y0) * scale;
      if (ev.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
      change.move(next => moveLayer(next, id, dx, dy, time));
    };
    const up = () => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
      if (moved) change?.end(); else if (held && hit !== held) k.pick(hit);
    };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
  };
  return <svg className="kf-stage" viewBox={`0 0 ${doc.width} ${doc.height}`} aria-hidden="true" onPointerDown={down} onClick={e => e.stopPropagation()} data-testid="kf-stage">
    {box ? <polygon points={box.map(p => p.join(',')).join(' ')} vectorEffect="non-scaling-stroke" /> : null}
  </svg>;
}
