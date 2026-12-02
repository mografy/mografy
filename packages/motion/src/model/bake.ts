import { exportSequence, Playback, type Frame } from './engine.ts';
import { sampleTimeline } from './timeline.ts';
import type { Layer, MotionDoc } from './types.ts';

export interface Baked { fps: number; frames: Frame[]; duration: number; loops: boolean; layers: Layer[]; doc: MotionDoc }

export function bake(doc: MotionDoc, fps: number): Baked {
  const layers = doc.layers.filter(l => !l.hidden);
  if (doc.mode === 'keyframes') {
    const tl = doc.timeline, count = Math.max(1, Math.round(tl.duration * fps));
    // Sample frame centres' left edges: frame k shows time k / fps. The last frame of a loop stops one frame short of the start.
    const frames: Frame[] = [];
    const last = tl.loop === 'loop' ? count : count + 1;
    for (let k = 0; k < last; k++) frames.push(sampleTimeline(doc, Math.min(tl.duration, k / fps)));
    if (tl.loop === 'pingpong') for (let k = frames.length - 2; k >= 1; k--) frames.push(frames[k]!);
    return { fps, frames, duration: frames.length / fps, loops: tl.loop !== 'once', layers, doc };
  }
  const seq = exportSequence(doc);
  const pb = new Playback(doc, seq.events);
  const count = Math.max(1, Math.round(seq.duration * fps));
  const frames: Frame[] = [];
  for (let k = 0; k < count; k++) frames.push(pb.sample(k / fps));
  return { fps, frames, duration: count / fps, loops: seq.loops, layers, doc };
}

export { boxMatrix } from './geom.ts';

/**
 * A picture that stands in for a layer the format cannot draw. It covers the layer's box plus `pad`
 * (box units) on every side, so shadows and blur fit in.
 */
export interface RasterAsset { png: Uint8Array; w: number; h: number; pad?: number }
export type RasterMap = Record<string, RasterAsset>;
/** One picture per stretch of frames, placed on the canvas (not in the layer's box): for looks that change over time. */
export interface RasterRun { from: number; to: number; x: number; y: number; w: number; h: number; png: Uint8Array; pw: number; ph: number }
export type RasterRuns = Record<string, RasterRun[]>;

export function formatBytes(n: number): string {
  return n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 / 1024).toFixed(2)} MB`;
}
