// Runs inside headless Chromium. Loads one compiled scene build and serves frames to Node.
// Frame bytes go back by POST to the host server, never through JSON or PNG.
import { outputFrameCount } from '@mografy/core/browser';
import { adaptiveLimit, changedBox, createSceneRuntime, frameSamples, outputSampleTimes, renderOutputFrame } from '@mografy/runtime';
import type { SceneModule, SceneRuntime, OutputSettings, TrackVideo } from '@mografy/runtime';
import type { BeatGrid, ExportSize, FrameCost, FrameTrace, ParameterValues, SceneProject, SeenThing, StillText, TrackLayout } from '@mografy/core';
import { watchSeen } from './seen.js';
import { GpuMixer, GpuMixError } from './gpu-mix.js';

export interface LoadSpec {
  sceneUrl: string; assetBase: string; seed: number; renderScale: number;
  params: ParameterValues; fonts: { family: string; path: string; weight: number }[];
  audio?: BeatGrid | undefined;
  outputSize?: ExportSize | undefined;
  aspectRatio?: SceneProject['aspectRatio'];
  colors?: SceneProject['colors'];
  canvas?: 'cpu' | 'gpu' | undefined;
}
export type Cell = { label: string; kind: 'raw'; t: number } | { label: string; kind: 'output'; k: number };
export interface SheetSpec { title: string[]; cells: Cell[]; columns: number; cellWidth: number; settings: OutputSettings }

let canvas: HTMLCanvasElement | undefined;
let runtime: SceneRuntime | undefined;
let spec: LoadSpec | undefined;
let pipeline: OutputPipeline | undefined;
/** The timeline's video tracks, by output frame index (a few around the frame being drawn), bottom first. */
const videoFrames = new Map<number, TrackVideo[]>();
/** The last frame `outputDelta` sent, which the next delta is taken against. */
let previous: { k: number; data: Uint8ClampedArray } | undefined;

async function upload(token: string, data: BlobPart) {
  // A Blob body streams to the host without Chromium exposing it as request post data: about ten times
  // faster for a full frame than posting the typed array, and Playwright no longer holds a copy per request.
  const response = await fetch(`/upload/${token}`, { method: 'POST', body: data instanceof Blob ? data : new Blob([data]) });
  if (!response.ok) throw new Error(`Upload failed: ${response.status}`);
}
async function digest(data: BufferSource) {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', data))].map(b => b.toString(16).padStart(2, '0')).join('');
}
function need() { if (!runtime || !canvas || !spec) throw new Error('Scene not loaded'); return { runtime, canvas, spec }; }
/** Video track frames for single stills (review sheets), by `t<seconds>` or `f<output frame>`. */
const stillVideo = new Map<string, TrackVideo[]>();
const stillKey = (t: number) => `t${t.toFixed(4)}`;
async function fetchFrames(k: number | string, list: readonly { token: string; width: number; height: number; layout: TrackLayout | null; above: boolean }[]) {
  const frames: TrackVideo[] = [];
  for (const v of list) {
    const response = await fetch(`/outgoing/${v.token}`);
    if (!response.ok) throw new Error(`Video frame ${k}: ${response.status}`);
    const frame = new OffscreenCanvas(v.width, v.height);
    frame.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(await response.arrayBuffer()), v.width, v.height), 0, 0);
    frames.push({ source: frame, width: v.width, height: v.height, layout: v.layout ?? undefined, above: v.above });
  }
  return frames;
}
/** Words that stay this many frames unchanged are standing still. */
const STANDING = 8;
let stillWords: StillText[] = [], seenThings: SeenThing[] = [], traced: FrameTrace[] = [];
/**
 * Notes every fillText on a canvas as large as the film (its own, and layers in film coordinates) while the frames are
 * drawn, and keeps the words that stood in one place: the same string, box and transform frame after frame.
 */
function watchWords(canvas: HTMLCanvasElement) {
  const protos = [CanvasRenderingContext2D.prototype, OffscreenCanvasRenderingContext2D.prototype] as CanvasRenderingContext2D[];
  const own = protos.map(p => p.fillText), open = new Map<string, StillText>(), done: StillText[] = [];
  let f = -1, busy = false;
  const end = (key: string, t: StillText) => { open.delete(key); if (t.to - t.from + 1 >= STANDING) done.push(t); };
  const note = (c: CanvasRenderingContext2D, text: string, x: number, y: number) => {
    if (busy || !text.trim() || c.globalAlpha < .6 || c.canvas.width !== canvas.width || c.canvas.height !== canvas.height) return;
    busy = true;
    try {
      const m = c.measureText(text), t = c.getTransform(), l = x - m.actualBoundingBoxLeft, r = x + m.actualBoundingBoxRight, a = y - m.actualBoundingBoxAscent, b = y + m.actualBoundingBoxDescent;
      const p = ([[l, a], [r, a], [l, b], [r, b]] as const).map(([u, v]) => [(t.a * u + t.c * v + t.e) / canvas.width, (t.b * u + t.d * v + t.f) / canvas.height] as const);
      const X = p.map(q => q[0]), Y = p.map(q => q[1]), box = [Math.min(...X), Math.min(...Y), Math.max(...X), Math.max(...Y)] as const;
      if (!(box[2] > 0 && box[3] > 0 && box[0] < 1 && box[1] < 1)) return;
      const key = `${text}|${box.map(v => v.toFixed(3)).join()}`, was = open.get(key);
      if (was && was.to >= f - 1) was.to = f;
      else { if (was) end(key, was); open.set(key, { text, x: box[0], y: box[1], w: box[2] - box[0], h: box[3] - box[1], from: f, to: f }); }
    } finally { busy = false; }
  };
  protos.forEach((p, i) => { p.fillText = function (this: CanvasRenderingContext2D, text: string, x: number, y: number, max?: number) { note(this, String(text), x, y); return max === undefined ? own[i]!.call(this, text, x, y) : own[i]!.call(this, text, x, y, max); }; });
  return {
    frame() { f++; for (const [key, t] of open) if (t.to < f - 1) end(key, t); },
    stop() { protos.forEach((p, i) => { p.fillText = own[i]!; }); for (const [key, t] of open) end(key, t); return done; },
  };
}
function rawPixels(t: number) {
  const { runtime, canvas } = need();
  if (stillVideo.size) runtime.setVideo(stillVideo.get(stillKey(t)));
  runtime.render(t);
  return canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
}
function outputPixels(k: number, settings: OutputSettings) {
  const { runtime, canvas, spec } = need();
  if (stillVideo.size) runtime.setVideo(stillVideo.get(`f${k}`));
  return new ImageData(renderOutputFrame(runtime, canvas, k, settings, spec.seed) as Uint8ClampedArray<ArrayBuffer>, canvas.width, canvas.height);
}

/**
 * Export path for output frames. The main thread only draws samples and reads them back; each frame's
 * buffers move (no copy) to one of two workers that mix and finish it. While a worker finishes frame k,
 * the main thread already draws frame k+1, so mixing, glow and grain no longer add to the frame time.
 * Same FrameAccumulator and finishFrame as renderOutputFrame, so on a CPU canvas the bytes are identical. On a GPU
 * canvas, many samples are summed on the graphics card (GpuMixer) and read back once a frame instead of once a sample.
 */
class OutputPipeline {
  private workers = [0, 1].map(() => new Worker('/post-worker.js', { type: 'module' }));
  private replies = this.workers.map(() => [] as { resolve(data: ArrayBuffer): void; reject(error: Error): void }[]);
  private pending = new Map<string, Promise<ArrayBuffer>>();
  /** Null once it proved unavailable here. */
  private mixer: GpuMixer | null | undefined;
  constructor() {
    this.workers.forEach((worker, i) => {
      const fail = (error: Error) => { for (const reply of this.replies[i]!.splice(0)) reply.reject(error); };
      worker.onmessage = ({ data }: MessageEvent<{ data?: ArrayBuffer; error?: string }>) => {
        const reply = this.replies[i]!.shift();
        if (data.error !== undefined) reply?.reject(new Error(data.error)); else reply?.resolve(data.data!);
      };
      worker.onerror = event => { event.preventDefault(); fail(new Error(`Output worker failed: ${event.message}`)); };
    });
  }
  private start(k: number, settings: OutputSettings) {
    const { runtime, canvas, spec } = need();
    const frames = outputFrameCount(runtime.meta.duration, settings.fps);
    if (!Number.isInteger(k) || k < 0 || k >= frames) throw new Error(`Output frame outside scene: ${k}`);
    const ctx = canvas.getContext('2d')!, i = k % 2, worker = this.workers[i]!;
    const { width, height } = canvas, space = settings.mixing;
    const done = new Promise<ArrayBuffer>((resolve, reject) => this.replies[i]!.push({ resolve, reject }));
    runtime.setVideo(videoFrames.get(k));
    const finish = () => worker.postMessage({ type: 'finish', settings: { glow: settings.glow, grain: settings.grain, seed: spec.seed, frame: k, dither: settings.dither } });
    runtime.setOutput({ time: k / settings.fps, fps: settings.fps });
    try {
      const mixed = spec.canvas === 'gpu' && GpuMixer.fits(settings.samples) ? this.mixed(k, settings) : undefined;
      if (mixed) {
        worker.postMessage({ type: 'mixed', width, height, space, ...mixed }, [mixed.data]);
        finish();
        return done;
      }
      const read = (t: number) => { runtime.render(Math.min(t, runtime.meta.duration)); return ctx.getImageData(0, 0, width, height).data; };
      for (const { data, repeat } of frameSamples(outputSampleTimes(k, settings), read, width, settings.adaptiveSamples)) {
        worker.postMessage({ type: 'add', width, height, space, data: data.buffer, repeat }, [data.buffer]);
      }
    } finally { runtime.setOutput(undefined); }
    finish();
    return done;
  }
  /** Frame k's samples summed on the graphics card; undefined where that is not to be had (or stopped working), so the frame is drawn the other way. */
  private mixed(k: number, settings: OutputSettings) {
    const { runtime, canvas } = need(), { width, height } = canvas;
    if (this.mixer === null) return undefined;
    try {
      const mixer = this.mixer ??= GpuMixer.create(width, height) ?? null;
      if (!mixer) return undefined;
      const times = outputSampleTimes(k, settings), end = times.length - 1;
      const take = (i: number) => { runtime.render(Math.min(times[i]!, runtime.meta.duration)); mixer.take(i, canvas); };
      // The same decisions as frameSamples: a still frame is one picture, an adaptive one its first and last.
      take(0); take(end);
      const [w, h] = mixer.changed(0, end), limit = adaptiveLimit(width, height);
      if (!w) return mixer.mix([0], settings.mixing);
      if (settings.adaptiveSamples && w <= limit && h <= limit) return mixer.mix([0, end], settings.mixing);
      for (let i = 1; i < end; i++) take(i);
      return mixer.mix(times.map((_, i) => i), settings.mixing);
    } catch (error) {
      if (!(error instanceof GpuMixError)) throw error;
      this.mixer?.dispose(); this.mixer = null;
      return undefined;
    }
  }
  /** Frame k's finished RGBA. With `next`, also draws frame `next` before waiting, so its mixing overlaps. */
  async frame(k: number, settings: OutputSettings, next?: number) {
    const key = (n: number) => `${n} ${JSON.stringify(settings)}`;
    let job = this.pending.get(key(k));
    for (const stale of this.pending.keys()) if (stale !== key(next ?? -1)) this.pending.delete(stale);
    job ??= this.start(k, settings);
    if (next !== undefined && !this.pending.has(key(next))) {
      const ahead = this.start(next, settings);
      void ahead.catch(() => {});
      this.pending.set(key(next), ahead);
    }
    return job;
  }
  dispose() { for (const worker of this.workers) worker.terminate(); this.pending.clear(); this.mixer?.dispose(); }
}

const host = {
  /** The scene's exported meta and params, without running setup or drawing: what opening a project needs first. */
  async describe(sceneUrl: string) {
    const scene = await import(/* @vite-ignore */ sceneUrl) as SceneModule;
    return JSON.parse(JSON.stringify({ meta: scene.meta, params: scene.params ?? {} })) as { meta: unknown; params: unknown };
  },
  async load(next: LoadSpec) {
    runtime?.dispose(); canvas?.remove(); pipeline?.dispose(); pipeline = undefined; previous = undefined; videoFrames.clear(); stillVideo.clear();
    spec = next;
    const scene = await import(/* @vite-ignore */ next.sceneUrl) as SceneModule;
    canvas = document.createElement('canvas'); document.body.append(canvas);
    runtime = await createSceneRuntime(canvas, scene, {
      seed: next.seed, renderScale: next.renderScale, params: next.params, assetBase: next.assetBase, fonts: next.fonts, audio: next.audio,
      outputSize: next.outputSize,
      aspectRatio: next.aspectRatio, colors: next.colors,
      canvas: next.canvas,
    });
    return { meta: runtime.meta, params: runtime.definitions, width: canvas.width, height: canvas.height };
  },
  /**
   * Trial render: end, middle, start, then the middle again to catch state carried between calls. The end is drawn
   * before anything is compared: a GPU canvas in a desktop Chrome draws its very first gradients a level off (launch films).
   */
  async trial() {
    const { runtime } = need(), d = runtime.meta.duration;
    rawPixels(d);
    const first = await digest(rawPixels(d / 2).data);
    rawPixels(0);
    const again = await digest(rawPixels(d / 2).data);
    if (first !== again) throw new Error('renderFrame depends on earlier calls: the same time drew two different pictures. Draw only from t, params and data prepared in setup.');
    return first;
  },
  /**
   * Frame cost: draw frames spread over the film and time each one, within `budget` ms. Then draw a few of
   * them again and count canvases created (a warm frame should allocate none).
   */
  cost(budget = 4000) {
    const { runtime, canvas } = need(), d = runtime.meta.duration, ctx = canvas.getContext('2d')!;
    const times = Array.from({ length: 24 }, (_, i) => Math.min(d, Number((d * (i + .5) / 24).toFixed(3))));
    const measured: { time: number; ms: number; filters: number }[] = [];
    // As the player shows them: a Motion clip that is slow to draw is drawn smaller there.
    runtime.setOutput({ playing: true });
    const began = performance.now();
    for (const time of times) {
      const t0 = performance.now();
      runtime.render(time); ctx.getImageData(0, 0, 1, 1);
      measured.push({ time, ms: performance.now() - t0, filters: runtime.stats().filters });
      if (performance.now() - began > budget) break;
    }
    const Native = globalThis.OffscreenCanvas, scope = globalThis as { OffscreenCanvas: typeof OffscreenCanvas };
    let created = 0;
    const repeat = measured.slice(0, 3);
    scope.OffscreenCanvas = class extends Native { constructor(w: number, h: number) { super(w, h); created++; } };
    try { for (const m of repeat) runtime.render(m.time); } finally { scope.OffscreenCanvas = Native; runtime.setOutput(undefined); }
    const ms = measured.map(m => m.ms).sort((a, b) => a - b), round = (n: number) => Math.round(n * 10) / 10;
    const worst = measured.reduce((a, b) => b.filters > a.filters ? b : a, measured[0]!);
    return {
      width: canvas.width, height: canvas.height, canvas: need().spec.canvas ?? 'cpu',
      frames: measured.length, medianMs: round(ms[Math.floor(ms.length / 2)]!),
      slowest: [...measured].sort((a, b) => b.ms - a.ms).slice(0, 3).map(m => ({ time: m.time, ms: round(m.ms) })),
      maxFilters: { time: worst.time, count: worst.filters },
      canvasesPerFrame: repeat.length ? round(created / repeat.length) : 0,
    } satisfies FrameCost;
  },
  /**
   * For packing a film as Mografy Motion layers: can each timeline layer be drawn by itself and laid over the ones
   * below to give the film's own picture? Per layer (bottom first), the blend that comes closest and how far off it
   * is (share of pixels that differ visibly, worst sampled time). `stray`: something is drawn outside every layer.
   */
  layerCheck(times: number[]) {
    const { canvas, runtime } = need();
    const listed = (runtime.meta.layers?.layers ?? []).filter(l => !l.hidden);
    // The order the scene really draws in (a scene that places layers itself with `each` need not follow the list).
    const seen = new Map<string, number>(), before = new Map<string, number>();
    const drawnKey = Symbol.for('mografy.drawn'), globals = window as unknown as Record<symbol, string[] | undefined>;
    for (const t of times) {
      const drawn: string[] = globals[drawnKey] = [];
      try { runtime.render(t); } finally { delete globals[drawnKey]; }
      const order = [...new Set(drawn)];
      order.forEach((a, i) => { seen.set(a, (seen.get(a) ?? 0) + 1); for (const b of order.slice(i + 1)) before.set(`${a}\n${b}`, (before.get(`${a}\n${b}`) ?? 0) + 1); });
    }
    const listOrder = listed.map(l => l.id).reverse(), rank = new Map(listOrder.map((id, i) => [id, i]));
    const ids = [...listOrder].sort((a, b) => {
      const ab = before.get(`${a}\n${b}`) ?? 0, ba = before.get(`${b}\n${a}`) ?? 0;
      return ab !== ba ? ba - ab : rank.get(a)! - rank.get(b)!;
    });
    const w = canvas.width, h = canvas.height, ctx = canvas.getContext('2d')!;
    const make = () => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c.getContext('2d', { willReadFrequently: true })!; };
    const below = make(), solo = make(), trial = make();
    const OPS = ['source-over', 'lighter', 'screen', 'multiply', 'overlay'] as const;
    const result = ids.map(id => ({ id, blend: 'source-over' as typeof OPS[number], off: 0, scores: OPS.map(() => 0) }));
    let stray = false;
    const differing = (a: Uint8ClampedArray, b: Uint8ClampedArray) => { let n = 0; for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i]! - b[i]!) > 10 || Math.abs(a[i + 1]! - b[i + 1]!) > 10 || Math.abs(a[i + 2]! - b[i + 2]!) > 10) n++; return n / (a.length / 4); };
    for (const t of times) {
      runtime.render(t, undefined, { layers: [] });
      const none = ctx.getImageData(0, 0, w, h).data;
      for (let i = 3; i < none.length; i += 4) if (none[i]! > 8) { stray = true; break; }
      runtime.render(t, undefined, { layers: [], background: true });
      below.globalCompositeOperation = 'copy'; below.drawImage(canvas, 0, 0);
      ids.forEach((id, i) => {
        runtime.render(t, undefined, { layers: [id] });
        solo.globalCompositeOperation = 'copy'; solo.drawImage(canvas, 0, 0);
        runtime.render(t, undefined, { layers: ids.slice(0, i + 1), background: true });
        const truth = ctx.getImageData(0, 0, w, h).data;
        OPS.forEach((op, k) => {
          trial.globalCompositeOperation = 'copy'; trial.drawImage(below.canvas, 0, 0);
          trial.globalCompositeOperation = op; trial.drawImage(solo.canvas, 0, 0);
          const d = differing(trial.getImageData(0, 0, w, h).data, truth);
          result[i]!.scores[k] = Math.max(result[i]!.scores[k]!, d);
        });
        below.globalCompositeOperation = 'copy'; below.drawImage(canvas, 0, 0);
      });
    }
    for (const r of result) {
      // Plain layering wins unless another blend is clearly closer.
      let best = 0;
      r.scores.forEach((s, k) => { if (s < r.scores[best]! - 0.002) best = k; });
      r.blend = OPS[best]!; r.off = Math.round(r.scores[best]! * 10000) / 10000;
    }
    return { stray, layers: result.map(({ id, blend, off }) => ({ id, blend, off })) };
  },
  /** The timeline's video tracks for output frame k (each RGBA fetched by its token); frames far from k are let go. */
  async video(k: number, list: readonly { token: string; width: number; height: number; layout: TrackLayout | null; above: boolean }[]) {
    for (const n of [...videoFrames.keys()]) if (n < k - 2 || n > k + 2) videoFrames.delete(n);
    videoFrames.set(k, await fetchFrames(k, list));
  },
  /** Video track frames for the stills of a review sheet: `t` a raw still's time, or `k` an output frame. */
  async stillVideo(at: { t: number } | { k: number }, list: readonly { token: string; width: number; height: number; layout: TrackLayout | null; above: boolean }[]) {
    const key = 't' in at ? stillKey(at.t) : `f${at.k}`;
    stillVideo.set(key, await fetchFrames(key, list));
  },
  async raw(t: number, token: string) { await upload(token, rawPixels(t).data); },
  async rawHash(t: number) { return digest(rawPixels(t).data); },
  async output(k: number, settings: OutputSettings, token: string, next?: number) {
    pipeline ??= new OutputPipeline();
    await upload(token, await pipeline.frame(k, settings, next));
  },
  /**
   * Output frame k as a change from frame `base`, which the caller already holds: a 16-byte header (x, y, width,
   * height of the changed rectangle, all 0 when nothing changed) and that rectangle's RGBA rows. Without a matching
   * base the rectangle is the whole frame. Most frames move in a small part of the picture, so far less is uploaded.
   */
  async outputDelta(k: number, settings: OutputSettings, token: string, next: number | undefined, base: number | null) {
    pipeline ??= new OutputPipeline();
    const frame = new Uint8ClampedArray(await pipeline.frame(k, settings, next)), { width } = need().canvas;
    const rect = base !== null && previous?.k === base ? changedBox(previous.data, frame, width) : [0, 0, width, frame.length / 4 / width] as const;
    const [x, y, w, h] = rect, body = new Uint8Array(16 + w * h * 4);
    new Uint32Array(body.buffer, 0, 4).set(rect);
    for (let row = 0; row < h; row++) body.set(frame.subarray(((y + row) * width + x) * 4, ((y + row) * width + x + w) * 4), 16 + row * w * 4);
    previous = { k, data: frame };
    await upload(token, body);
  },
  async png(cell: Cell, settings: OutputSettings, token: string) {
    const image = cell.kind === 'raw' ? rawPixels(cell.t) : outputPixels(cell.k, settings);
    const out = document.createElement('canvas'); out.width = image.width; out.height = image.height;
    out.getContext('2d')!.putImageData(image, 0, 0);
    await upload(token, await new Promise<Blob>((done, fail) => out.toBlob(b => b ? done(b) : fail(new Error('PNG encode failed')), 'image/png')));
  },
  /** Tiny greyscale raw frames, one after another, for finding where shots change. */
  async motion(times: number[], width: number, token: string, seen = false) {
    const { canvas, runtime } = need();
    const out = document.createElement('canvas'); out.width = width; out.height = Math.max(1, Math.round(width * canvas.height / canvas.width));
    const c = out.getContext('2d', { willReadFrequently: true })!, size = out.width * out.height, grey = new Uint8Array(size * times.length);
    c.imageSmoothingQuality = 'low';
    traced = [];
    const words = watchWords(canvas), things = seen ? watchSeen(canvas) : undefined;
    try { for (const [i, t] of times.entries()) {
      words.frame(); things?.frame(); if (seen) { const now = { pointers: [], spots: [], lines: [], contrast: [] }; traced.push(now); (globalThis as { mografyTrace?: FrameTrace }).mografyTrace = now; }
      runtime.render(t);
      c.fillStyle = '#000'; c.fillRect(0, 0, out.width, out.height); c.drawImage(canvas, 0, 0, out.width, out.height);
      const rgba = c.getImageData(0, 0, out.width, out.height).data;
      for (let p = 0; p < size; p++) grey[i * size + p] = (rgba[p * 4]! * 77 + rgba[p * 4 + 1]! * 150 + rgba[p * 4 + 2]! * 29) >> 8;
    } } finally { delete (globalThis as { mografyTrace?: FrameTrace }).mografyTrace; seenThings = things?.stop() ?? []; stillWords = words.stop(); }
    await upload(token, grey);
  },
  /** The words that stood still in the frames `motion` drew last (frame numbers of that call). */
  words() { return stillWords; },
  /** With `seen`: everything that could be seen in the frames `motion` drew last, one digit a frame. */
  seen() { return seenThings; },
  /** With `seen`: the pointer, the controls and the lines of type, as the launch extra noted them. */
  traces() { return traced; },
  /** Small raw frame as PNG, for project thumbnails. */
  async thumb(t: number, width: number, token: string) {
    const { canvas, runtime } = need();
    runtime.render(t);
    const out = document.createElement('canvas'); out.width = width; out.height = Math.round(width * canvas.height / canvas.width);
    const c = out.getContext('2d')!; c.imageSmoothingQuality = 'high'; c.drawImage(canvas, 0, 0, out.width, out.height);
    await upload(token, await new Promise<Blob>((done, fail) => out.toBlob(b => b ? done(b) : fail(new Error('PNG encode failed')), 'image/png')));
  },
  /** Contact sheet with labels. Each cell is drawn from the exact raw or output pixels. */
  async sheet(sheet: SheetSpec, token: string) {
    const { canvas } = need();
    const cw = sheet.cellWidth, ch = Math.round(cw * canvas.height / canvas.width), pad = 16, labelH = 28, titleLine = 22;
    const columns = Math.min(sheet.columns, sheet.cells.length), rows = Math.ceil(sheet.cells.length / columns);
    const top = pad + sheet.title.length * titleLine + 8;
    const out = document.createElement('canvas');
    out.width = pad + columns * (cw + pad); out.height = top + rows * (ch + labelH + pad);
    const c = out.getContext('2d')!;
    c.fillStyle = '#16181d'; c.fillRect(0, 0, out.width, out.height);
    c.font = '15px ui-monospace, Menlo, monospace'; c.fillStyle = '#e7e9ee'; c.textBaseline = 'top';
    sheet.title.forEach((line, i) => c.fillText(line, pad, pad + i * titleLine, out.width - pad * 2));
    const tile = document.createElement('canvas'); tile.width = canvas.width; tile.height = canvas.height;
    for (const [i, cell] of sheet.cells.entries()) {
      const x = pad + (i % columns) * (cw + pad), y = top + Math.floor(i / columns) * (ch + labelH + pad);
      tile.getContext('2d')!.putImageData(cell.kind === 'raw' ? rawPixels(cell.t) : outputPixels(cell.k, sheet.settings), 0, 0);
      c.imageSmoothingQuality = 'high'; c.drawImage(tile, x, y, cw, ch);
      c.strokeStyle = cell.kind === 'raw' ? '#6aa0ff' : '#12b5a5'; c.lineWidth = 2; c.strokeRect(x - 1, y - 1, cw + 2, ch + 2);
      c.fillStyle = cell.kind === 'raw' ? '#9cc0ff' : '#c4f0a0'; c.fillText(cell.label, x, y + ch + 6, cw);
    }
    await upload(token, await new Promise<Blob>((done, fail) => out.toBlob(b => b ? done(b) : fail(new Error('PNG encode failed')), 'image/png')));
  },
};
export type HostApi = typeof host;
(window as unknown as { mografyHost: HostApi }).mografyHost = host;
