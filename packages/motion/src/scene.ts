// A Motion document as a Mografy scene. The Mografy player, `mografy check`, review sheets and every video export
// run it like any scene module, and Motion's own MP4 export runs it through the same runtime, so a .mografy file
// looks the same, with the same motion blur, glow and grain, wherever it plays.
import type { FrameContext, SceneModule, SetupContext } from '@mografy/runtime';
import { parseColor } from './model/color.ts';
import { bake } from './model/bake.ts';
import type { Frame } from './model/engine.ts';
import { paintColor } from './model/paint.ts';
import { loopTime, sampleTimeline } from './model/timeline.ts';
import type { MotionDoc } from './model/types.ts';
import { drawFrame, prepareAssets, type Assets } from './render/canvas.ts';
import { coreCanDraw, openCore, type CoreDrawing } from './core/draw.ts';
import { loadFontFor } from './model/fonts.ts';
import { setFilmHost, type FilmHost, type FilmRequest } from './render/films.ts';
import type { FilmSource } from './model/types.ts';

// ── Film layers ──────────────────────────────────────────────────────────────
// A document exported from a Mografy film carries that film's compiled scene (`films`). In Mografy the scene runs
// right here, next to this one, as any project's scene does: each film draws on a canvas of its own, at exactly the
// time the frame asks for, so motion blur samples, review sheets and exports see the real film.
interface FilmModule { scene: SceneModule; createSceneRuntime(canvas: HTMLCanvasElement | OffscreenCanvas, scene: SceneModule, options: Record<string, unknown>): Promise<{ meta: { duration: number }; renderScale: number; render(time: number, values?: unknown, only?: { layers: string[]; background?: boolean }): void; dispose(): void }> }
interface FilmStage { canvas: HTMLCanvasElement | OffscreenCanvas; rt: Awaited<ReturnType<FilmModule['createSceneRuntime']>>; drawn: string; upgrading?: boolean }
class LocalFilms implements FilmHost {
  private mods = new Map<FilmSource, Promise<FilmModule>>();
  private stages = new Map<FilmSource, FilmStage>();
  private faces = new Map<string, Promise<unknown>>();
  private mod(f: FilmSource) {
    let m = this.mods.get(f);
    if (!m) {
      const url = URL.createObjectURL(new Blob([f.code], { type: 'text/javascript' }));
      m = import(/* @vite-ignore */ url) as Promise<FilmModule>;
      this.mods.set(f, m);
    }
    return m;
  }
  private async stage(f: FilmSource, scale: number): Promise<FilmStage> {
    const mod = await this.mod(f);
    const canvas = typeof OffscreenCanvas !== 'undefined' && typeof document === 'undefined' ? new OffscreenCanvas(1, 1) : document.createElement('canvas');
    const rt = await mod.createSceneRuntime(canvas, mod.scene, {
      seed: f.seed, params: f.params ?? {}, fonts: f.fonts ?? [], assetUrls: f.assets ?? {}, colors: f.colors,
      aspectRatio: f.aspectRatio, audio: f.beat, renderScale: Math.min(4, Math.max(0.25, scale)), guard: false,
    });
    return { canvas, rt, drawn: '' };
  }
  /** Loads every film of a document and gets it ready to draw (setup). */
  async open(doc: MotionDoc) {
    await Promise.all(Object.values(doc.films ?? {}).map(async f => { if (!this.stages.has(f)) this.stages.set(f, await this.stage(f, 1)); }));
  }
  async fonts(doc: MotionDoc) {
    const jobs: Promise<unknown>[] = [];
    for (const f of Object.values(doc.films ?? {})) for (const font of f.fonts ?? []) {
      const url = f.assets?.[font.path];
      if (!url || typeof FontFace === 'undefined') continue;
      const key = `${font.family}|${font.weight ?? 400}|${url.length}|${url.slice(-32)}`;
      let job = this.faces.get(key);
      if (!job) {
        const set = (globalThis as unknown as { fonts?: FontFaceSet; document?: Document }).document?.fonts ?? (globalThis as unknown as { fonts?: FontFaceSet }).fonts;
        job = new FontFace(font.family, `url(${url})`, { weight: String(font.weight ?? 400) }).load().then(face => { set?.add(face); }).catch(() => { /* the system font stands in */ });
        this.faces.set(key, job);
      }
      jobs.push(job);
    }
    await Promise.all(jobs);
  }
  frame(req: FilmRequest) {
    const st = this.stages.get(req.source);
    if (!st) return null;
    // A larger output than the stage was made for (a 4K export): a sharper stage replaces it once it is ready.
    const want = Math.min(4, req.width / req.source.width);
    if (want > st.rt.renderScale * 1.05 && !st.upgrading) {
      st.upgrading = true;
      void this.stage(req.source, want).then(next => { const old = this.stages.get(req.source); this.stages.set(req.source, next); try { old?.rt.dispose(); } catch { /* already gone */ } }).catch(() => { /* keep the smaller one */ });
    }
    const key = `${req.layers ? req.layers.join(',') : '*'}|${req.background ? 1 : 0}|${req.time}`;
    if (st.drawn !== key) {
      st.rt.render(Math.min(st.rt.meta.duration, Math.max(0, req.time)), undefined, req.layers ? { layers: req.layers, background: req.background } : undefined);
      st.drawn = key;
    }
    return st.canvas as CanvasImageSource;
  }
  async load() { /* frames are drawn on demand, in step with the frame that asks */ }
}
let localFilms: LocalFilms | null = null;
/** Makes a document's films ready to draw in this page (Mografy's player, checks and exports). */
async function openFilms(doc: MotionDoc) {
  if (!doc.films || !Object.keys(doc.films).length) return;
  localFilms ??= new LocalFilms();
  setFilmHost(localFilms);
  await localFilms.open(doc);
}

export interface MotionSceneOptions {
  /** Fetch Google / workspace fonts for text layers (Motion's editor). A Mografy film loads its `fonts` itself. */
  fonts?: boolean;
  /** Called with every drawn frame's sampled props, for callers that also need them (the editor's overlays). */
  onFrame?: (frame: Frame, time: number) => void;
}

const hex = (c: string) => {
  const [r, g, b] = parseColor(c);
  return `#${[r, g, b].map(v => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0')).join('')}`;
};

/** Props at time t: keyframe files sample their timeline; files from the states beta play their transitions in order. */
export function motionFrameAt(doc: MotionDoc, t: number, baked?: ReturnType<typeof bake>): Frame {
  if (doc.mode === 'keyframes') return sampleTimeline(doc, loopTime(doc.timeline, t));
  const b = baked ?? bake(doc, doc.timeline.fps || 60);
  return b.frames[Math.max(0, Math.min(b.frames.length - 1, Math.round(t * b.fps)))]!;
}

/** The duration a player shows for this document. */
export function motionDuration(doc: MotionDoc): number {
  if (doc.mode !== 'keyframes') return bake(doc, doc.timeline.fps || 60).duration;
  return doc.timeline.loop === 'pingpong' ? doc.timeline.duration * 2 : doc.timeline.duration;
}

export function motionScene(doc: MotionDoc, o: MotionSceneOptions = {}): SceneModule {
  const baked = doc.mode === 'keyframes' ? undefined : bake(doc, doc.timeline.fps || 60);
  let assets: Assets = new Map();
  return {
    meta: {
      width: Math.round(doc.width), height: Math.round(doc.height),
      duration: Math.max(1 / 60, motionDuration(doc)), fps: Math.round(doc.timeline.fps || 60),
      background: hex(paintColor(doc.background) || '#000000'),
      ...(doc.timeline.loop !== 'once' ? { loop: true } : {}),
    },
    params: {},
    async setup(ctx: SetupContext) {
      await openFilms(doc);
      assets = await prepareAssets(doc, { fonts: o.fonts ?? false, image: path => ctx.loadImage(path) });
    },
    renderFrame(ctx: FrameContext, time: number) {
      // Draw on the native context in device pixels: Motion's renderer places glass and blur itself.
      const native = ctx.canvas.canvas.getContext('2d') as CanvasRenderingContext2D;
      const frame = motionFrameAt(doc, time, baked);
      o.onFrame?.(frame, time);
      drawFrame(native, doc, frame, assets, native.canvas.width / doc.width, doc.background);
    },
  };
}

/** A Motion animation placed inside a film: where it sits (output fractions) and when it starts. */
export interface ClipPlacement { start: number; x: number; y: number; w: number; h: number; loop?: boolean; hidden?: boolean }

/**
 * A .mografy animation drawn over a Mografy film (timeline clips). It renders on its own canvas at the size of its
 * box and is drawn onto the film, so its glass, blur and shadows stay inside it. Motion's own core draws it, from the
 * file as it is; only a file with something the core lacks (coreCanDraw) goes through the older Canvas renderer.
 */
export function motionClip(raw: unknown, place: ClipPlacement) {
  const doc = readMotion(raw);
  const baked = doc.mode === 'keyframes' ? undefined : bake(doc, doc.timeline.fps || 60);
  const length = Math.max(1 / 60, motionDuration(doc));
  let assets: Assets = new Map();
  let surface: { canvas: OffscreenCanvas; ctx: OffscreenCanvasRenderingContext2D } | null = null;
  let core: CoreDrawing | null = null;
  return {
    doc, length,
    async setup(ctx: SetupContext) {
      if (coreCanDraw(raw)) {
        core = await openCore(raw, { image: async src => (/^(data:|blob:)/i.test(src) ? createImageBitmap(await decode(src)) : ctx.loadImage(src)), font: loadFontFor });
        return;
      }
      await openFilms(doc); assets = await prepareAssets(doc, { fonts: true, image: path => ctx.loadImage(path) });
    },
    /** Draws the clip at film time `time` onto the film's native context (device pixels). */
    draw(native: CanvasRenderingContext2D, time: number) {
      if (place.hidden) return;
      const local = time - place.start;
      if (local < 0 || (!place.loop && local > length)) return;
      const W = native.canvas.width, H = native.canvas.height;
      const bw = place.w * W, bh = place.h * H, k = Math.min(bw / doc.width, bh / doc.height);
      const w = Math.max(1, Math.round(doc.width * k)), h = Math.max(1, Math.round(doc.height * k));
      const x = place.x * W + (bw - w) / 2, y = place.y * H + (bh - h) / 2;
      // Played once it stops just before its end: a looping animation is back at its first frame there.
      const t = place.loop ? local % length : Math.min(local, length - 1e-4);
      if (core) { lay(native, core.draw(loopTime(doc.timeline, t), w, h), x, y); return; }
      if (!surface || surface.canvas.width !== w || surface.canvas.height !== h) {
        const canvas = new OffscreenCanvas(w, h);
        surface = { canvas, ctx: canvas.getContext('2d', { willReadFrequently: true })! };
      }
      drawFrame(surface.ctx, doc, motionFrameAt(doc, t, baked), assets, k, doc.background === 'transparent' ? null : doc.background, undefined, { reuse: true });
      lay(native, surface.canvas, x, y);
    },
  };
}
/** Puts a finished picture on the film, in device pixels. */
function lay(native: CanvasRenderingContext2D, picture: OffscreenCanvas, x: number, y: number) {
  native.save();
  native.setTransform(1, 0, 0, 1, 0, 0);
  native.drawImage(picture, x, y);
  native.restore();
}
/** A picture inside the file. An <img> also reads SVG, which createImageBitmap does not read from a blob. */
async function decode(src: string): Promise<HTMLImageElement> { const i = new Image(); i.src = src; await i.decode(); return i; }

import { readMotion } from './model/format.ts';
export { readMotion };
