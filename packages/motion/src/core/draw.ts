// Draws a .mografy file with Mografy Motion's own core (Rust, compiled to WebAssembly), the one its video export is
// compared with, so an animation placed in a film looks as it does in Motion: effects, blur, camera and film layers too.
import { Clip as ClipModule, load, setThree } from './glue.ts';
import { CORE_WASM } from './wasm.ts';
import { parseColor } from '../model/color.ts';
import { paintColor } from '../model/paint.ts';
import type { FilmRequest } from '../render/films.ts';

interface FontNeed { family: string; weight: number; name: string; text: string }
interface Clip {
  readonly doc: Record<string, unknown>; readonly width: number; readonly height: number; readonly duration: number;
  readonly needs: { fonts: FontNeed[]; images: { key: string; src: string; w: number; h: number }[]; films: boolean };
  time(clock: number): number;
  font(family: string, weight: number, bytes: Uint8Array): boolean; covers(family: string, text: string): boolean;
  image(key: string, name: string, w: number, h: number, rgba: Uint8Array): boolean;
  letters(draw?: boolean): string;
  films(t: number, scale?: number): { layer: string; request: FilmRequest | null }[]; film(layer: string, w: number, h: number, rgba: Uint8Array): boolean;
  draw(t: number, w: number, h: number, how?: { fps?: number; blur?: boolean }): Uint8ClampedArray<ArrayBuffer>;
}
/** Three.js and the models (core/three.ts), brought along only by a film that has a 3D layer. */
export interface ThreeModule { threePainter: unknown; threeReady(doc: object): Promise<void>; /** Whose layers are drawn next. */ threeFor(doc: object): boolean }
interface Embed { fonts?: { family: string; weight: number; src: string }[]; assets?: Record<string, string> }
type Picture = CanvasImageSource & { width: number; height: number };
export interface CoreHooks {
  image(src: string): Promise<Picture>;
  /** Loads a font into the page, for letters the file brings no font for. */
  font?(family: string | undefined, weight: number, text: string): Promise<unknown>;
  /** Gets the films of the document ready to draw; `width` is how wide each will be asked for at most. */
  openFilms?(doc: Record<string, unknown>, width: Map<string, number>): Promise<void>;
  /** Draws a film layer's picture. */
  film?(request: FilmRequest): Picture | null;
}
/** `fps`: of the video being made (motion blur depends on it). `playing`: without motion blur, as Motion plays. */
export interface CoreHow { fps?: number | undefined; playing?: boolean | undefined }
export interface CoreDrawing { width: number; height: number; /** `clock`: seconds since the clip began. */ draw(clock: number, w: number, h: number, how?: CoreHow): OffscreenCanvas; /** The picture drawn last. */ readonly last: OffscreenCanvas }

const bytesOf = (base64: string) => Uint8Array.from(atob(base64), c => c.charCodeAt(0));
let ready: Promise<unknown> | undefined;
const start = () => ready ??= new Response(new Blob([bytesOf(CORE_WASM)]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer().then(load);

/** `asset:` addresses (a picture used more than once is kept once) written out. */
function writeOut(value: unknown, assets: Record<string, string>): unknown {
  if (typeof value === 'string') return value.startsWith('asset:') ? assets[value.slice(6)] ?? '' : value;
  if (Array.isArray(value)) return value.map(v => writeOut(v, assets));
  return value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, writeOut(v, assets)])) : value;
}
let scratch: OffscreenCanvasRenderingContext2D | undefined;
const pixels = (from: CanvasImageSource, w: number, h: number) => {
  const c = scratch ??= new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true })!;
  if (c.canvas.width !== w || c.canvas.height !== h) { c.canvas.width = w; c.canvas.height = h; } else c.clearRect(0, 0, w, h);
  c.drawImage(from, 0, 0, w, h);
  return new Uint8Array(c.getImageData(0, 0, w, h).data.buffer);
};

/** `size`: how wide the clip will be drawn, for the films in it. */
export async function openCore(raw: unknown, hooks: CoreHooks, size?: number, three?: ThreeModule): Promise<CoreDrawing> {
  await start();
  const { embed, ...file } = raw as { embed?: Embed };
  const clip = new ClipModule(embed?.assets ? writeOut(file, embed.assets) as object : file) as unknown as Clip;
  for (const f of embed?.fonts ?? []) if (f.src.startsWith('data:')) clip.font(f.family, f.weight, bytesOf(f.src.slice(f.src.indexOf(',') + 1)));
  const { fonts, images, films } = clip.needs;
  await Promise.all(images.map(async p => {
    // A picture that cannot be read is left out, as in Motion; the rest still plays.
    const image = await hooks.image(p.src).catch(() => null);
    if (!image) return;
    const w = image.width || p.w, h = image.height || p.h;
    clip.image(p.key, p.src, w, h, pixels(image, w, h));
  }));
  // Letters no font in the file has (emoji, or a file without fonts): the browser draws them, as it does in Motion.
  if (clip.letters(false)) {
    for (const f of fonts) if (!clip.covers(f.family, f.text)) await hooks.font?.(f.name, f.weight, f.text);
    clip.letters();
  }
  if (three) {
    // The words on a model are drawn as its picture is made: their font has to be here by then.
    for (const l of clip.doc.layers as { three?: { font?: unknown; values?: { words?: unknown } } }[]) if (typeof l.three?.font === 'string') await hooks.font?.(l.three.font, 900, String(l.three.values?.words ?? ''));
    await three.threeReady(clip.doc);
    setThree(three.threePainter);
  }
  if (films && hooks.openFilms) {
    const wide = new Map<string, number>(), scale = (size ?? clip.width) / clip.width;
    for (let i = 0; i <= 16; i++) for (const { request: r } of clip.films(clip.duration * i / 16, scale)) if (r) wide.set(r.film, Math.max(wide.get(r.film) ?? 0, r.width));
    await hooks.openFilms(clip.doc, wide);
  }

  let canvas: OffscreenCanvas | undefined, c: OffscreenCanvasRenderingContext2D, last = '';
  const shown = new Map<string, string>(), solid = parseColor(paintColor(String(clip.doc.background)) || 'transparent')[3] === 1;
  return {
    width: clip.width, height: clip.height, get last() { return canvas!; },
    draw(clock, w, h, how = {}) {
      if (!canvas || canvas.width !== w || canvas.height !== h) { canvas = new OffscreenCanvas(w, h); c = canvas.getContext('2d')!; last = ''; }
      const t = clip.time(clock), key = `${t}|${how.fps ?? ''}|${how.playing ? 1 : 0}`;
      if (key === last) return canvas;
      if (films) for (const { layer, request: r } of clip.films(t, w / clip.width)) {
        const want = r ? `${r.film}|${r.layers?.join() ?? '*'}|${r.background}|${r.time}|${r.width}` : '';
        if (shown.get(layer) === want) continue;
        const picture = r && hooks.film?.(r);
        if (picture) clip.film(layer, picture.width, picture.height, pixels(picture, picture.width, picture.height));
        else clip.film(layer, 0, 0, new Uint8Array());
        shown.set(layer, want);
      }
      three?.threeFor(clip.doc);
      c.putImageData(new ImageData(clip.draw(t, w, h, { ...(how.fps ? { fps: how.fps } : {}), blur: !how.playing }), w, h), 0, 0);
      // Whole pixels are seldom exactly the Frame's shape, and the core leaves the rest clear: a hair of the film would
      // show along an edge. The picture itself fills it.
      if (solid && Math.abs(w * clip.height - h * clip.width) > 1e-6 && w > 8 && h > 8) {
        c.globalCompositeOperation = 'destination-over'; c.drawImage(canvas, 2, 2, w - 4, h - 4, 0, 0, w, h); c.globalCompositeOperation = 'source-over';
      }
      last = key;
      return canvas;
    },
  };
}
