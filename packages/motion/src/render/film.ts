// The Mografy film look for Motion exports: every output frame mixes several samples across the shutter (motion
// blur), then gets glow and grain. It runs the very functions the Mografy player and video export use
// (@mografy/runtime post.ts), so the same document comes out the same in both.
import { autoGlow, FILM_LOOK, type FilmLook } from '../model/look.ts';
import type { MotionDoc } from '../model/types.ts';
import { FrameAccumulator, finishFrame, frameSamples, outputSampleTimes } from '@mografy/runtime';

export { autoGlow, FILM_LOOK, PLAIN_LOOK, type FilmLook } from '../model/look.ts';

export const isPlain = (look: FilmLook) => look.samples <= 1 && look.glow <= 0 && look.grain <= 0 && !look.dither;

/**
 * Renders output frames with the film look. `draw(t)` draws the picture at time t (seconds) onto the canvas the
 * given context belongs to; the result is an opaque RGBA frame of the canvas size.
 */
export class FilmRenderer {
  private acc: FrameAccumulator;
  constructor(readonly ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, readonly fps: number, readonly look: FilmLook, readonly draw: (t: number) => void) {
    this.acc = new FrameAccumulator(ctx.canvas.width, ctx.canvas.height, look.mixing);
  }
  private read = (t: number) => {
    this.draw(t);
    return this.ctx.getImageData(0, 0, this.ctx.canvas.width, this.ctx.canvas.height).data;
  };
  /** Output frame k: its samples mixed, then glow and grain. */
  frame(k: number): Uint8ClampedArray {
    const { look } = this, w = this.ctx.canvas.width;
    if (this.acc.width !== w || this.acc.height !== this.ctx.canvas.height) this.acc = new FrameAccumulator(w, this.ctx.canvas.height, look.mixing);
    else this.acc.reset();
    const settings = { fps: this.fps, samples: Math.max(1, Math.round(look.samples)), mixing: look.mixing, glow: look.glow, grain: look.grain, shutter: look.shutter, adaptiveSamples: look.adaptive, dither: look.dither };
    for (const run of frameSamples(outputSampleTimes(k, settings), this.read, w, look.adaptive)) for (let r = 0; r < run.repeat; r++) this.acc.add(run.data);
    return finishFrame(this.acc, { glow: look.glow, grain: look.grain, seed: look.seed, frame: k, dither: look.dither });
  }
  /** Output frame k written back onto the canvas, ready for a VideoFrame or a PNG. */
  frameToCanvas(k: number) {
    const data = this.frame(k);
    this.ctx.putImageData(new ImageData(data as unknown as Uint8ClampedArray<ArrayBuffer>, this.ctx.canvas.width, this.ctx.canvas.height), 0, 0);
  }
}

/** The film look of a document: Mografy's defaults, the file's own `render` settings, and no glow on light backgrounds. */
export function filmLookFor(doc: MotionDoc): FilmLook {
  const r = (doc.project?.render ?? {}) as Partial<Record<'samples' | 'shutter' | 'glow' | 'grain', unknown>>;
  const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
  return { ...FILM_LOOK, samples: num(r.samples, FILM_LOOK.samples), shutter: num(r.shutter, FILM_LOOK.shutter), glow: num(r.glow, autoGlow(doc.background)), grain: num(r.grain, FILM_LOOK.grain) };
}
