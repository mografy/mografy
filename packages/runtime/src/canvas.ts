import { beatAt, parseExportSize, parseParameterDefinitions, resolveParams, sceneMetaForAspect, parseSceneMeta, videoRect, videoUnder } from '@mografy/core/browser';
import type { AspectRatio, TrackLayout } from '@mografy/core';
import type { BeatGrid, BeatPosition, ExportSize, SceneMeta, ParameterDefinitions, ParameterValues } from '@mografy/core';
import { hashNoise, seededRandom } from './math.js';
import { createDrawing } from './draw.js';
import type { DrawingApi } from './draw.js';
import { FILM_FRAME, type FilmFrame } from './film.js';
import { addFont, countFrame, evenCanvas } from './safari.js';
import { SOLO, VIDEO } from './timeline.js';
import { COLOR_PROPS, colorSwap, swappedGradient, type ColorSwaps } from './colors.js';

export interface SetupContext {
  width: number; height: number; seed: number;
  /** Canvas pixels per scene pixel. */
  renderScale: number;
  /** Stateful seeded random. Only for one-time preparation in setup. */
  random(): number;
  /** Resolve a project-relative asset path to a URL. */
  asset(path: string): string;
  loadImage(path: string): Promise<ImageBitmap>;
  /** Prepared data. Frozen after setup returns. */
  assets: Record<string, unknown>;
}
/** Subtitles the player draws in place of a build's own (see SceneRuntime.setCaptions). */
export interface CaptionOverride { captions?: unknown; style?: unknown }
export interface FrameContext {
  /** 2D context in logical coordinates. Effect lengths (shadow*, filter px) are logical too. */
  canvas: CanvasRenderingContext2D;
  /** Convenience drawing API, bound to this canvas and reset for every frame. */
  draw: DrawingApi;
  width: number; height: number; renderScale: number; seed: number;
  assets: Readonly<Record<string, unknown>>;
  /** Order-independent noise in 0..1 from (seed, ...coordinates). */
  noise(...coordinates: number[]): number;
  /** Beat position from the project audio grid, or the scene's `meta.tempo` without audio; undefined when neither is set. */
  beat(time: number): BeatPosition | undefined;
  /** Synchronous scope; restores native styles and drawing flags, even on failure. */
  withCanvas(draw: (canvas: CanvasRenderingContext2D) => void): void;
  /** Clip a synchronous drawing scope to a logical Path2D. */
  clip(path: Path2D, draw: () => void, rule?: CanvasFillRule): void;
  /** The output frame being made; undefined for a frame of its own (a still, the paused editor). */
  output?: OutputMoment | undefined;
  blur(radius: number): void;
  shadow(color: string, blur: number, x?: number, y?: number): void;
  vignette(strength: number, inner?: number): void;
}
/**
 * What a frame is drawn for. In a video: the output frame's own moment and the video's frame rate, the same for each
 * of its samples. `playing`: shown once in the editor, so speed counts more than the last detail.
 */
export interface OutputMoment { time?: number | undefined; fps?: number | undefined; playing?: boolean | undefined }
export interface SceneModule {
  meta: SceneMeta; params: ParameterDefinitions;
  /** Optional: prepare assets and seeded data once. */
  setup?(ctx: SetupContext): void | Promise<void>;
  renderFrame(ctx: FrameContext, time: number, params: Readonly<ParameterValues>): void;
}
export interface SoloLayers { /** Layer ids; also `mografy:pixels` or `mografy:span` (see DRAWS). */ layers: readonly string[]; background?: boolean | undefined }
export interface SceneRuntime {
  meta: SceneMeta; definitions: ParameterDefinitions; renderScale: number;
  /**
   * `only`: draw just these timeline layers (ids from `meta.layers`), on a clear canvas unless `background` asks for
   * the usual background fill. Mografy Motion draws the layers of a packed film this way; the player and exports
   * never pass it.
   */
  render(time: number, values?: ParameterValues, only?: SoloLayers): void;
  /** Replace the project's colour swaps; the next render draws with them. */
  setColors(swaps: ColorSwaps | undefined): void;
  /**
   * Draw these subtitles and style instead of the ones built into the scene (the editor's live state), so a subtitle
   * edit shows without loading a new build; undefined: the build's own.
   */
  setCaptions(captions: CaptionOverride | undefined): void;
  /**
   * The timeline's video tracks for the next renders, bottom first (the player's video elements, or an export's
   * decoded frames); empty or undefined: none (a gap). Each covers its rect (videoRect of its layout). A track under
   * the animation draws over the background fill and the layers under v1 (videoUnder), under every other layer; a
   * track `above` the animation draws over the whole scene. A scene without timeline layers draws over all of them.
   */
  setVideo(frames: readonly TrackVideo[] | undefined): void;
  /** What the next renders are for (FrameContext.output); undefined: frames of their own. */
  setOutput(output: OutputMoment | undefined): void;
  /** Costs counted during the last render, for `mografy check`. */
  stats(): FrameStats;
  dispose(): void;
}
export interface TrackVideo { source: CanvasImageSource; width?: number | undefined; height?: number | undefined; layout?: TrackLayout | undefined; above?: boolean | undefined }
export interface FrameStats {
  /** Filters set on the frame's own context (ctx.canvas.filter, ctx.blur): each one blurs every later draw separately. */
  filters: number;
}
export interface FontSource { family: string; path: string; weight?: number | undefined }
export interface RuntimeOptions {
  seed?: number; renderScale?: number; assetBase?: string; params?: ParameterValues;
  /** Project-relative path → URL, for assets that are not served under assetBase (a standalone presentation file). */
  assetUrls?: Record<string, string> | undefined;
  /** Reads the files of `loadImage` instead of the page's own fetch. */
  fetch?: typeof fetch | undefined;
  fonts?: FontSource[]; audio?: BeatGrid | undefined;
  outputSize?: ExportSize | undefined;
  aspectRatio?: AspectRatio | undefined;
  /** Throw when renderFrame touches Math.random / Date.now / performance.now. Default true. */
  guard?: boolean;
  /**
   * Canvas backing. 'cpu' (default) keeps pixels in memory, so reading every frame back is cheap and the
   * output is identical on every machine. 'gpu' draws with acceleration where the browser has it: faster
   * blurs and shadows, slower readback, and edges may differ slightly from 'cpu'.
   */
  canvas?: 'cpu' | 'gpu' | undefined;
  /** The project's colour swaps (`#rrggbb` → `#rrggbb`), applied to every colour the scene draws with. */
  colors?: ColorSwaps | undefined;
}

/**
 * Drawings without an outline to follow: pictures, pixels, filters, cut-outs, patterns. When a shot becomes layers and
 * keyframes, its code goes on drawing those; `render` with the layer id `mografy:pixels` draws only them, and with
 * `mografy:span` everything from the first to the last of them (beside the real layer ids, if any). The recorder in
 * @mografy/motion (convert/record.ts) names the same drawings.
 */
const DRAWS = new Set(['fill', 'stroke', 'fillRect', 'strokeRect', 'fillText', 'strokeText', 'drawImage', 'putImageData', 'clearRect']);
const hasNoOutline = (c: CanvasRenderingContext2D, key: string) => key === 'drawImage' || key === 'putImageData' || key === 'clearRect' || (!!c.filter && c.filter !== 'none')
  || /^(source-(in|out|atop)|destination-|copy|xor)/.test(c.globalCompositeOperation)
  || (/^fill/.test(key) && typeof c.fillStyle !== 'string' && !('addColorStop' in c.fillStyle)) || (/^stroke/.test(key) && typeof c.strokeStyle !== 'string' && !('addColorStop' in c.strokeStyle));
const PIXELS = 'mografy:pixels', SPAN = 'mografy:span';

const EFFECT_PROPS = new Set(['shadowBlur', 'shadowOffsetX', 'shadowOffsetY']);
/** Every px length in a CSS filter (blur, drop-shadow offsets/radius) is a device length. */
export function scaleFilter(value: string, factor: number) {
  if (value === 'none') return value;
  if (value !== lastFilter.value || factor !== lastFilter.factor) lastFilter = { value, factor, scaled: value.replace(/(-?\d*\.?\d+(?:e[-+]?\d+)?)px/gi, (_, n: string) => `${Number(n) * factor}px`) };
  return lastFilter.scaled;
}
/** Films set the same filter many times in a row: the last answer is kept. */
let lastFilter = { value: '', factor: 0, scaled: '' };

function checkAssetPath(path: string) {
  if (!path || path.startsWith('/') || path.split('/').includes('..') || path.includes(':') || path.includes('\\')) throw new Error(`Asset must be project-relative: ${path}`);
}

export async function createSceneRuntime(element: HTMLCanvasElement, scene: SceneModule, options: RuntimeOptions = {}): Promise<SceneRuntime> {
  // The canvas's own document and window: the player loads each version in its own iframe.
  const doc = element.ownerDocument, win = (doc.defaultView ?? window) as typeof globalThis;
  const meta = sceneMetaForAspect(parseSceneMeta(scene.meta), options.aspectRatio), definitions = parseParameterDefinitions(scene.params);
  if (options.outputSize) {
    const size = parseExportSize(options.outputSize);
    if (size.fit === 'reflow') {
      const factor = Math.min(size.width, size.height) / Math.min(meta.width, meta.height);
      const aspect = size.width * 16 === size.height * 9 ? '9:16' : size.width * 9 === size.height * 16 ? '16:9' : undefined;
      const layout = aspect ? sceneMetaForAspect(meta, aspect) : { ...meta, width: Math.round(size.width / factor), height: Math.round(size.height / factor) };
      return createSceneRuntime(element, { ...scene, meta: layout }, { ...options, aspectRatio: undefined, outputSize: { ...size, fit: 'contain' } });
    }
    const factor = size.fit === 'cover' ? Math.max(size.width / meta.width, size.height / meta.height) : Math.min(size.width / meta.width, size.height / meta.height);
    // The scene at this scale fills the output exactly (same shape, any resolution): draw straight into it. Copying a
    // full frame through a second canvas cost more than drawing most scenes, and its resampling softened every edge.
    const fills = (w: number, out: number) => Math.abs(w * factor - out) < 1e-6;
    if (factor <= 4 && fills(meta.width, size.width) && fills(meta.height, size.height))
      return createSceneRuntime(element, { ...scene, meta }, { ...options, aspectRatio: undefined, outputSize: undefined, renderScale: factor });
    const source = doc.createElement('canvas');
    const runtime = await createSceneRuntime(source, { ...scene, meta }, { ...options, aspectRatio: undefined, outputSize: undefined, renderScale: Math.min(4, factor) });
    element.width = size.width; element.height = size.height;
    const ctx = element.getContext('2d', { willReadFrequently: options.canvas !== 'gpu' });
    if (!ctx) { runtime.dispose(); throw new Error('Canvas 2D unavailable'); }
    const width = meta.width * factor, height = meta.height * factor, swap = colorSwap(options.colors);
    return {
      meta: runtime.meta, definitions: runtime.definitions, renderScale: runtime.renderScale,
      render(time, values, only) {
        runtime.render(time, values, only);
        ctx.reset();
        if (!only || only.background) { ctx.fillStyle = swap.apply(meta.background); ctx.fillRect(0, 0, size.width, size.height); }
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(source, (size.width - width) / 2, (size.height - height) / 2, width, height);
      },
      setColors(swaps) { swap.set(swaps); runtime.setColors(swaps); },
      setCaptions(captions) { runtime.setCaptions(captions); },
      setVideo(frames) { runtime.setVideo(frames); },
      setOutput(output) { runtime.setOutput(output); },
      stats: () => runtime.stats(),
      dispose() { runtime.dispose(); source.width = source.height = 0; },
    };
  }
  if (typeof scene.renderFrame !== 'function') throw new Error('Scene must export renderFrame');
  if (scene.setup !== undefined && typeof scene.setup !== 'function') throw new Error('Scene setup must be a function');
  const scale = options.renderScale ?? 1, seed = (options.seed ?? 1) >>> 0;
  if (!Number.isFinite(scale) || scale <= 0 || scale > 4) throw new Error('Invalid renderScale');
  resolveParams(definitions, options.params ?? {});
  const url = (path: string) => { checkAssetPath(path); return options.assetUrls?.[path] ?? new URL(path, new URL(options.assetBase ?? './', doc.baseURI)).href; };

  // Fonts must be ready before setup measures text and before any frame is drawn.
  // dispose() removes them again, so reloading versions does not pile up faces in the document.
  const faces: FontFace[] = [];
  for (const font of options.fonts ?? []) {
    faces.push(...await addFont(win, font.family, `url(${JSON.stringify(url(font.path))})`, { weight: String(font.weight ?? 400) }));
  }
  await doc.fonts.ready;

  element.width = Math.max(1, Math.round(meta.width * scale)); element.height = Math.max(1, Math.round(meta.height * scale));
  const sx = element.width / meta.width, sy = element.height / meta.height, effect = Math.sqrt(sx * sy);
  const assets: Record<string, unknown> = {};
  await scene.setup?.({
    width: meta.width, height: meta.height, renderScale: scale, seed, random: seededRandom(seed), assets, asset: url,
    async loadImage(path) {
      const response = await (options.fetch ?? win.fetch)(url(path));
      if (!response.ok) throw new Error(`Image failed: ${path} (${response.status})`);
      return win.createImageBitmap(await response.blob());
    },
  });
  Object.freeze(assets);
  const ctx = element.getContext('2d', { willReadFrequently: options.canvas !== 'gpu' });
  if (!ctx) throw new Error('Canvas 2D unavailable');
  evenCanvas(ctx);

  // Public context speaks logical units; the native context receives device pixels.
  const base = new DOMMatrix([sx, 0, 0, sy, 0, 0]), inverse = base.inverse();
  const toNative = (m: DOMMatrix) => base.multiply(m);
  const swap = colorSwap(options.colors);
  const film: FilmFrame = Object.freeze({ base, inverse, width: meta.width, height: meta.height, hidden: true, effects: true, swap });
  let filters = 0;
  const overrides: Record<string, unknown> = {
    setTransform(...args: unknown[]) {
      const m = args.length >= 6 ? new DOMMatrix(args.slice(0, 6) as number[]) : DOMMatrix.fromMatrix((args[0] ?? {}) as DOMMatrixInit);
      ctx.setTransform(toNative(m));
    },
    resetTransform() { ctx.setTransform(base); },
    getTransform() { return inverse.multiply(ctx.getTransform()); },
    reset() { ctx.reset(); ctx.setTransform(base); },
  };
  // Which drawings go through (see DRAWS): all, those without an outline, none while they are counted, or the span.
  const gate = { mode: 'all' as 'all' | 'pixels' | 'count' | 'span', at: 0, first: -1, last: -1 };
  const passes = (key: string) => {
    if (gate.mode === 'all') return true;
    const at = gate.at++;
    if (gate.mode === 'span') return gate.first >= 0 && at >= gate.first && at <= gate.last;
    const pixels = hasNoOutline(ctx, key) && ctx.globalAlpha > 0;
    if (gate.mode === 'pixels') return pixels;
    if (pixels) { if (gate.first < 0) gate.first = at; gate.last = at; }
    return false;
  };
  const logical = new Proxy(ctx, {
    get(target, key) {
      if (key === FILM_FRAME) return film;
      if (gate.mode !== 'all' && DRAWS.has(String(key))) return (...args: unknown[]) => { if (passes(String(key))) (Reflect.get(target, key, target) as (...a: unknown[]) => void).apply(target, args); };
      if (typeof key === 'string' && key in overrides) return overrides[key];
      const gradient = swappedGradient(target, key, swap);
      if (gradient) return gradient;
      const value = Reflect.get(target, key, target);
      if (EFFECT_PROPS.has(String(key))) return Number(value) / effect;
      if (key === 'filter') return scaleFilter(String(value), 1 / effect);
      return typeof value === 'function' ? value.bind(target) : value;
    },
    set(target, key, value) {
      if (key === 'filter' && value !== 'none' && value !== '') filters++;
      const next = EFFECT_PROPS.has(String(key)) ? Number(value) * effect : key === 'filter' ? scaleFilter(String(value), effect) : COLOR_PROPS.has(String(key)) ? swap.apply(value) : value;
      return Reflect.set(target, key, next, target);
    },
  });

  const drawing = createDrawing(logical, meta.width, meta.height);
  const frame: FrameContext = {
    canvas: logical, draw: drawing.draw, width: meta.width, height: meta.height, renderScale: scale, seed, assets,
    noise: (...coordinates) => hashNoise(seed, ...coordinates),
    beat: time => { const grid = options.audio ?? meta.tempo; return grid ? beatAt(time, grid) : undefined; },
    withCanvas(draw) {
      drawing.draw.push();
      try { draw(logical); } finally { drawing.draw.pop(); }
    },
    clip(path, draw, rule = 'nonzero') {
      drawing.draw.push();
      try { logical.clip(path, rule); draw(); } finally { drawing.draw.pop(); }
    },
    blur(radius) { if (radius > 0) filters++; ctx.filter = radius > 0 ? `blur(${radius * effect}px)` : 'none'; },
    shadow(color, radius, x = 0, y = 0) { ctx.shadowColor = swap.apply(color); ctx.shadowBlur = radius * effect; ctx.shadowOffsetX = x * effect; ctx.shadowOffsetY = y * effect; },
    vignette(strength, inner = 0.15) {
      ctx.save(); ctx.setTransform(base); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; ctx.filter = 'none'; ctx.shadowColor = 'transparent';
      const cx = meta.width / 2, cy = meta.height / 2;
      const gradient = ctx.createRadialGradient(cx, cy, Math.min(meta.width, meta.height) * inner, cx, cy, Math.hypot(meta.width, meta.height) / 2);
      gradient.addColorStop(0, 'rgba(0,0,0,0)'); gradient.addColorStop(1, `rgba(0,0,0,${Math.min(1, Math.max(0, strength))})`);
      ctx.fillStyle = gradient; if (passes('fillRect')) ctx.fillRect(0, 0, meta.width, meta.height); ctx.restore();
    },
  };

  // The timeline's video tracks (see setVideo). Layers under v1 are the film's background.
  let videos: { source: CanvasImageSource; width: number; height: number; layout: TrackLayout | undefined; above: boolean }[] = [];
  const under = new Set(meta.layers ? videoUnder(meta.layers.edits.tracks, meta.layers.layers, meta.duration) : []);
  const drawVideo = (v: typeof videos[number]) => {
    if (!v.width || !v.height) return;
    const r = videoRect(v.layout, meta.width, meta.height);
    const k = Math.max(r.w / v.width, r.h / v.height), w = v.width * k, h = v.height * k;
    ctx.save(); ctx.setTransform(base); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; ctx.filter = 'none'; ctx.shadowColor = 'transparent'; ctx.imageSmoothingQuality = 'high';
    if (w > r.w + .5 || h > r.h + .5) { ctx.beginPath(); ctx.rect(r.x, r.y, r.w, r.h); ctx.clip(); }
    try { ctx.drawImage(v.source, r.x + (r.w - w) / 2, r.y + (r.h - h) / 2, w, h); } catch { /* not decoded yet */ }
    ctx.restore();
  };

  const guard = options.guard ?? true;
  const blocked = (name: string) => () => { throw new Error(`${name} is not allowed in renderFrame; use time, ctx.noise or setup data`); };
  let disposed = false;
  return {
    meta, definitions, renderScale: scale,
    render(time, values = options.params ?? {}, only) {
      if (disposed) throw new Error('Runtime disposed');
      if (!Number.isFinite(time) || time < 0 || time > meta.duration) throw new Error(`Time outside scene: ${time}`);
      const resolved = resolveParams(definitions, values);
      // reset() also discards clip regions and unbalanced save stacks from the previous call.
      countFrame();
      ctx.reset(); ctx.setTransform(base);
      if (!only || only.background) { ctx.fillStyle = swap.apply(meta.background); ctx.fillRect(0, 0, meta.width, meta.height); }
      const below = only ? [] : videos.filter(v => !v.above), above = only ? [] : videos.filter(v => v.above);
      // Without timeline layers the video sits under the whole scene; with them, timeline.ts draws it just before
      // the first layer that is not under v1 (or, when none draws, after the scene).
      const hook = { under, pending: below.length > 0 && !!meta.layers, draw() { if (!this.pending) return; this.pending = false; for (const v of below) drawVideo(v); } };
      if (!meta.layers) for (const v of below) drawVideo(v);
      drawing.reset(); filters = 0;
      // The scene's own globals: in an iframe they differ from this module's.
      const { Math: math, Date: date, performance: perf } = win;
      const saved = guard ? { random: math.random, now: date.now, perf: perf.now } : undefined;
      if (saved) { math.random = blocked('Math.random'); date.now = blocked('Date.now'); perf.now = blocked('performance.now'); }
      const solo = win as unknown as Record<symbol, ReadonlySet<string> | undefined>;
      const part = only?.layers.find(id => id === PIXELS || id === SPAN), shown = only?.layers.filter(id => id !== part);
      if (shown && (shown.length || !part)) solo[SOLO] = new Set(shown);
      const clear = () => { ctx.reset(); ctx.setTransform(base); };
      const hooks = win as unknown as Record<symbol, typeof hook | undefined>;
      if (hook.pending) hooks[VIDEO] = hook;
      let result: unknown;
      try {
        if (part === SPAN) { Object.assign(gate, { mode: 'count', at: 0, first: -1, last: -1 }); scene.renderFrame(frame, time, resolved); clear(); }
        if (part) Object.assign(gate, { mode: part === SPAN ? 'span' : 'pixels', at: 0 });
        result = scene.renderFrame(frame, time, resolved);
      }
      finally { gate.mode = 'all'; delete solo[SOLO]; delete hooks[VIDEO]; if (saved) { math.random = saved.random; date.now = saved.now; perf.now = saved.perf; } }
      hook.draw();
      for (const v of above) drawVideo(v);
      if (result instanceof Promise) throw new Error('renderFrame must be synchronous');
    },
    setColors(swaps) { swap.set(swaps); },
    setCaptions(next) { (frame as { captions?: CaptionOverride | undefined }).captions = next; },
    setOutput(output) { frame.output = output; },
    setVideo(frames) {
      videos = (frames ?? []).map(f => {
        const size = f.source as { videoWidth?: number; videoHeight?: number; width?: unknown; height?: unknown };
        return { source: f.source, width: f.width ?? size.videoWidth ?? Number(size.width ?? 0), height: f.height ?? size.videoHeight ?? Number(size.height ?? 0), layout: f.layout, above: !!f.above };
      });
    },
    stats: () => ({ filters }),
    dispose() {
      disposed = true;
      const Bitmap = win.ImageBitmap ?? (typeof ImageBitmap === 'undefined' ? undefined : ImageBitmap);
      for (const value of Object.values(assets)) if (Bitmap && value instanceof Bitmap) value.close();
      for (const face of faces) doc.fonts.delete(face);
    },
  };
}
