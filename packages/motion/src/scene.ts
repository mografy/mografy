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
import { openCore, type CoreDrawing } from './core/draw.ts';
import { loadFontFor } from './model/fonts.ts';
import { setFilmHost, type FilmHost, type FilmRequest } from './render/films.ts';
import type { FilmSource } from './model/types.ts';

// ── Film layers ──────────────────────────────────────────────────────────────
// A document exported from a Mografy film carries that film's compiled scene (`films`). In Mografy the scene runs
// right here, next to this one, as any project's scene does: each film draws on a canvas of its own, at exactly the
// time the frame asks for, so motion blur samples, review sheets and exports see the real film.
interface FilmModule { scene: SceneModule & { /** The film the shot is from, and a moment of its shot `i` in it (see buildScene). */ wholeFilm?: SceneModule; shotTime?: (i: number, time: number) => number }; createSceneRuntime(canvas: HTMLCanvasElement | OffscreenCanvas, scene: SceneModule, options: Record<string, unknown>): Promise<{ meta: { duration: number }; renderScale: number; render(time: number, values?: unknown, only?: { layers: string[]; background?: boolean }): void; dispose(): void }> }
interface FilmStage { mod: FilmModule; canvas: HTMLCanvasElement | OffscreenCanvas; rt: Awaited<ReturnType<FilmModule['createSceneRuntime']>>; drawn: string; upgrading?: boolean }
class LocalFilms implements FilmHost {
  private mods = new Map<string, Promise<FilmModule>>();
  private stages = new Map<string, FilmStage>();
  /**
   * The shots of one film carry the same code after the line with their number: they share one stage, because a page may
   * only hold about 16 3D contexts and the browser throws away the oldest.
   */
  private keys = new Map<FilmSource, { key: string; code: string; shot: number }>();
  private keyOf(f: FilmSource) {
    let k = this.keys.get(f);
    if (!k) {
      const shot = /^const MOGRAFY_SHOT = (\d+);\n/.exec(f.code), code = shot ? f.code.slice(shot[0].length) : f.code;
      const { name: _n, duration: _d, layers: _l, code: _c, assets, ...look } = f;
      const parts = [code, JSON.stringify(look), ...Object.entries(assets ?? {}).flat()];
      this.keys.set(f, k = { key: parts.join('\0'), code: f.code, shot: shot ? Number(shot[1]) : -1 });
    }
    return k;
  }
  private faces = new Map<string, Promise<unknown>>();
  private mod(f: FilmSource) {
    const { key } = this.keyOf(f);
    let m = this.mods.get(key);
    if (!m) {
      const url = URL.createObjectURL(new Blob([f.code], { type: 'text/javascript' }));
      m = import(/* @vite-ignore */ url) as Promise<FilmModule>;
      this.mods.set(key, m);
    }
    return m;
  }
  private scripts = new Map<string, string>();
  private script(url: string) {
    let made = this.scripts.get(url);
    if (!made) { made = URL.createObjectURL(new Blob([Uint8Array.from(atob(url.slice(url.indexOf(',') + 1)), c => c.charCodeAt(0))], { type: 'text/javascript' })); this.scripts.set(url, made); }
    return made;
  }
  private async stage(f: FilmSource, scale: number): Promise<FilmStage> {
    const mod = await this.mod(f);
    // The editor's page lets a film import a script (Three.js) from its own memory, not from a data: address.
    const assetUrls = Object.fromEntries(Object.entries(f.assets ?? {}).map(([path, url]) => [path, /^data:text\/javascript;base64,/.test(url) ? this.script(url) : url]));
    const canvas = typeof OffscreenCanvas !== 'undefined' && typeof document === 'undefined' ? new OffscreenCanvas(1, 1) : document.createElement('canvas');
    const rt = await mod.createSceneRuntime(canvas, mod.scene.wholeFilm ?? mod.scene, {
      seed: f.seed, params: f.params ?? {}, fonts: f.fonts ?? [], assetUrls, colors: f.colors,
      aspectRatio: f.aspectRatio, audio: f.beat, renderScale: Math.min(4, Math.max(0.25, scale)), guard: false,
    });
    return { mod, canvas, rt, drawn: '' };
  }
  private opening = new Map<string, Promise<void>>();
  /** Loads every film of a document and gets it ready to draw (setup). */
  async open(doc: MotionDoc, wide?: Map<string, number>) {
    await Promise.all(Object.entries(doc.films ?? {}).map(([id, f]) => {
      const { key } = this.keyOf(f);
      let job = this.opening.get(key);
      if (!job) { job = this.stage(f, (wide?.get(id) ?? f.width) / f.width).then(st => { this.stages.set(key, st); }); this.opening.set(key, job); job.catch(() => this.opening.delete(key)); }
      return job;
    }));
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
    const { key: film, shot } = this.keyOf(req.source), st = this.stages.get(film);
    if (!st) return null;
    // A larger output than the stage was made for (a 4K export): a sharper stage replaces it once it is ready.
    const want = Math.min(4, req.width / req.source.width);
    if (want > st.rt.renderScale * 1.05 && !st.upgrading) {
      st.upgrading = true;
      void this.stage(req.source, want).then(next => { const old = this.stages.get(film); this.stages.set(film, next); try { old?.rt.dispose(); } catch { /* already gone */ } }).catch(() => { /* keep the smaller one */ });
    }
    const inShot = st.mod.scene.shotTime, time = inShot && shot >= 0 ? inShot(shot, Math.min(req.source.duration, Math.max(0, req.time))) : req.time;
    const key = `${req.layers ? req.layers.join(',') : '*'}|${req.background ? 1 : 0}|${time}`;
    if (st.drawn !== key) {
      st.rt.render(Math.min(st.rt.meta.duration, Math.max(0, time)), undefined, req.layers ? { layers: req.layers, background: req.background } : undefined);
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

/** The part of the runtime's frame a clip reads: the output frame being made, or that the film is playing. */
type Output = FrameContext['output'];
/** How large a clip is drawn while it plays, when its full size takes too long. */
const PLAY_SIZES = [1, .75, .5, .35, .25];
// Taken before a frame may not read the clock: only how large a playing clip is drawn hangs on it, never an export.
const clock = performance.now.bind(performance);

/** Draws an animation while it plays: smaller when its full size takes too long. */
function player(core: CoreDrawing) {
  let size = -1, slow = 0, quick = 0;
  return (t: number, w: number, h: number) => {
    const paint = (s: number) => { const began = clock(); core.draw(t, Math.max(1, Math.round(w * s)), Math.max(1, Math.round(h * s)), { playing: true }); return clock() - began; };
    /** The largest size that is quick enough, when a frame at `s` took `ms`. */
    const fits = (ms: number, s: number) => { const i = PLAY_SIZES.findIndex(k => ms * (k / s) ** 2 <= 20); return i < 0 ? PLAY_SIZES.length - 1 : i; };
    // Nothing known yet: a small frame first tells how long a full one would take.
    if (size < 0) size = fits(paint(PLAY_SIZES.at(-1)!), PLAY_SIZES.at(-1)!);
    const s = PLAY_SIZES[size]!, ms = paint(s);
    // Smaller after two slow frames in a row, or at once after a very slow one. Larger again only after a while, or
    // the picture would flicker between two sizes.
    slow = ms > 60 ? 2 : ms > 20 ? slow + 1 : 0;
    quick = size && ms * (PLAY_SIZES[size - 1]! / s) ** 2 < 8 ? quick + 1 : 0;
    if (slow > 1) { size = Math.max(size, fits(ms, s)); slow = 0; }
    else if (quick > 45) { size--; quick = 0; }
    return core.last;
  };
}

/**
 * A .mografy animation drawn over a Mografy film (timeline clips). It renders on its own canvas at the size of its
 * box and is drawn onto the film, so its glass, blur and shadows stay inside it. Motion's own core draws it, from the
 * file as it is. In a video it is drawn once per output frame, with the motion blur set in Motion: the film's own
 * samples would blur it a second time.
 */
export function motionClip(raw: unknown, place: ClipPlacement) {
  const doc = readMotion(raw), length = Math.max(1 / 60, motionDuration(doc));
  let core: CoreDrawing | null = null, play: ReturnType<typeof player>;
  const box = (W: number, H: number) => {
    const bw = place.w * W, bh = place.h * H, k = Math.min(bw / doc.width, bh / doc.height);
    // Whole pixels, on whole pixels: anything between them would soften the picture. A box that differs from the Frame's
    // shape by a hair is filled.
    const side = (own: number, all: number) => Math.max(1, Math.round(all - own < 1.5 ? all : own));
    const w = side(doc.width * k, bw), h = side(doc.height * k, bh);
    return { w, h, x: Math.round(place.x * W + (bw - w) / 2), y: Math.round(place.y * H + (bh - h) / 2) };
  };
  return {
    doc, length,
    async setup(ctx: SetupContext) {
      const films = localFilms ??= new LocalFilms(), k = ctx.renderScale ?? 1;
      core = await openCore(raw, {
        image: async src => (/^(data:|blob:)/i.test(src) ? decode(src) : ctx.loadImage(src)), font: loadFontFor,
        openFilms: (d, wide) => films.open(d as unknown as MotionDoc, wide), film: r => films.frame(r) as ReturnType<NonNullable<Parameters<typeof openCore>[1]['film']>>,
      }, box(ctx.width * k, ctx.height * k).w);
      play = player(core);
    },
    /** Draws the clip at film time `time` onto the film's native context (device pixels). */
    draw(native: CanvasRenderingContext2D, time: number, output?: Output) {
      if (place.hidden || !core) return;
      const local = (output?.time ?? time) - place.start;
      if (local < 0 || (!place.loop && local > length)) return;
      const { w, h, x, y } = box(native.canvas.width, native.canvas.height);
      // Played once it stops just before its end: a looping animation is back at its first frame there.
      const t = place.loop ? local % length : Math.min(local, length - 1e-4);
      lay(native, output?.playing ? play(t, w, h) : core.draw(t, w, h, { fps: output?.fps }), x, y, w, h);
    },
  };
}

/** A font of the film, for the core: a project file. */
export interface FilmFont { family: string; path: string; weight?: number | undefined }

/** A shot's .mografy animation as pictures the size of the film; an edit shows without a new build. */
function shotPicture(first: unknown, fonts: readonly FilmFont[]) {
  let raw = first, doc = readMotion(raw), core: CoreDrawing | undefined, play: ReturnType<typeof player>, scale = 1;
  /** A family the page has already (the film's own fonts) is not asked for again. */
  const font = (family: string | undefined, weight: number, text: string) =>
    [...document.fonts].some(f => f.family.replace(/["']/g, '') === family) ? Promise.resolve() : loadFontFor(family, weight, text);
  /** A film is drawn at the output's own scale, as in its shot: pixel filters would look different at another. */
  const widest = (film: string, width: number) => Math.min(width, Math.round((doc.films?.[film]?.width ?? width) * Math.max(1, scale)));
  return {
    get raw() { return raw; }, get length() { return Math.max(1 / 60, motionDuration(doc)); },
    async setup(page: SetupContext) {
      const films = localFilms ??= new LocalFilms(); scale = page.renderScale ?? 1;
      const bytes = await Promise.all(fonts.map(async f => ({ family: f.family, weight: f.weight ?? 400, bytes: new Uint8Array(await (await fetch(page.asset(f.path))).arrayBuffer()) })));
      core = await openCore(raw, {
        image: async src => (/^(data:|blob:)/i.test(src) ? decode(src) : page.loadImage(src)), font, fonts: bytes,
        openFilms: (_, wide) => films.open(doc, new Map([...wide].map(([film, width]) => [film, widest(film, width)]))),
        film: r => { const source = doc.films?.[r.film]; return source ? films.frame({ ...r, source, width: widest(r.film, r.width) }) as OffscreenCanvas | null : null; },
      }, page.width * scale);
      play = player(core);
    },
    async update(next: unknown) {
      const films = doc.films;
      raw = next; doc = readMotion(next);
      // The same compiled film stays open: an edit of a layer must not set it up again.
      for (const id in doc.films) if (films?.[id]?.code === doc.films[id]!.code) doc.films[id] = films[id]!;
      await core!.update(raw);
    },
    // Never with the core's own motion blur: in a video the film's samples blur the shot, as they blur its code.
    at: (t: number, w: number, h: number, playing: boolean) => playing ? play(t, w, h) : core!.draw(t, w, h, { playing: true }),
  };
}

/** Which shots of a film have a keyframe version, by shot id, and whether the film plays them. */
export interface KeyframeState { on: boolean; docs: Record<string, unknown> }

/**
 * The keyframe version of a film's shots (scenes/keyframes.json): each a .mografy animation as long as its shot, drawn
 * in place of the shot while `on`. The film's own code stays as it is and draws every other shot.
 */
export function keyframeShots(state: KeyframeState, fonts: readonly FilmFont[] = []) {
  const shots = new Map<string, ReturnType<typeof shotPicture>>();
  let on = state.on, ctx: SetupContext | undefined, last: Promise<unknown> = Promise.resolve();
  const put = async (id: string, raw: unknown) => {
    const known = shots.get(id);
    if (known) { if (known.raw !== raw) await known.update(raw); return; }
    const picture = shotPicture(raw, fonts);
    await picture.setup(ctx!); shots.set(id, picture);
  };
  return {
    async setup(page: SetupContext) { ctx = page; for (const [id, raw] of Object.entries(state.docs)) await put(id, raw); },
    /** The editor's live state: shows an edit without a new build. Resolves when the next frame draws it. */
    set(next: Partial<KeyframeState>) {
      if (next.on !== undefined) on = next.on;
      const job = last.then(async () => { for (const [id, raw] of Object.entries(next.docs ?? {})) await put(id, raw); });
      last = job.catch(() => {});
      return job;
    },
    /** Draws shot `id` at `progress` (0–1 of its length) and says so; false when the film's code draws it. */
    draw(film: FrameContext, id: string | undefined, progress: number) {
      const picture = on && id ? shots.get(id) : undefined;
      if (!picture) return false;
      const native = film.canvas.canvas.getContext('2d') as CanvasRenderingContext2D;
      // Through the current transform, so a shot's enter and exit motion (drawShot) apply to it too.
      native.drawImage(picture.at(Math.min(Math.max(0, progress) * picture.length, picture.length - 1e-4), native.canvas.width, native.canvas.height, !!film.output?.playing), 0, 0, film.width, film.height);
      return true;
    },
  };
}
/** Puts a finished picture on the film, in device pixels. */
function lay(native: CanvasRenderingContext2D, picture: OffscreenCanvas, x: number, y: number, w: number, h: number) {
  native.save();
  native.setTransform(1, 0, 0, 1, 0, 0);
  if (picture.width === w && picture.height === h) native.drawImage(picture, x, y); else native.drawImage(picture, x, y, w, h);
  native.restore();
}
/** A picture inside the file. An <img> also reads SVG, which createImageBitmap does not read from a blob. */
async function decode(src: string): Promise<HTMLImageElement> { const i = new Image(); i.src = src; await i.decode(); return i; }

import { readMotion } from './model/format.ts';
export { readMotion };
