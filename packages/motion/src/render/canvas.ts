// Draws one frame on a 2D canvas. The editor, the previews, video and GIF export all use this one
// function, so what you see while editing is what gets exported.
import { parseColor } from '../model/color.ts';
import type { Frame } from '../model/engine.ts';
import { fontStack, loadFontFor } from '../model/fonts.ts';
import { applyM, contoursBounds, invert, type Bounds, type Matrix } from '../model/geom.ts';
import { paintColor, paintIsEmpty, parsePaints, type Gradient, type Paint } from '../model/paint.ts';
import { contoursToD, type Contour } from '../model/path.ts';
import { buildScene, itemBounds, itemMatrix, strokeSource, type Item } from '../model/scene.ts';
import { lineHeightOf, textLines } from '../model/text.ts';
import { springs } from '@mografy/runtime';
import { arrowHeads } from '../model/arrows.ts';
import type { Layer, MotionDoc, Props } from '../model/types.ts';
import { renderGlass, renderMelt } from './glass.ts';
import { filmEpoch, filmFonts, filmFrame, filmKey, filmsReady, hasFilms, planFilms, type FilmDraw } from './films.ts';

export type Assets = Map<string, CanvasImageSource>;
type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
type AnyCanvas = HTMLCanvasElement | OffscreenCanvas;

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((res, rej) => { const img = new Image(); img.onload = () => res(img); img.onerror = () => rej(new Error('An image failed to load')); img.src = src; });
}

export interface PrepareOptions {
  /** Pictures stored as files next to the document (`assets/cat.png`): how to load them. Data and web URLs load directly. */
  image?: (path: string) => Promise<CanvasImageSource>;
  /** Fetch the fonts of text layers (the editor). Off where the host loads fonts itself (a Mografy film's `fonts`). */
  fonts?: boolean;
}
const direct = (src: string) => /^(data:|blob:|https?:|\/)/i.test(src);

/** Loads what drawing needs up front: image layers and the fonts of text layers. */
export async function prepareAssets(doc: MotionDoc, o: PrepareOptions = {}): Promise<Assets> {
  const out: Assets = new Map();
  await filmFonts(doc).catch(() => { /* text falls back to the system font */ });
  const load = (src: string) => (o.image && !direct(src) ? o.image(src) : loadImage(src));
  await Promise.all(doc.layers.map(async l => {
    if (l.kind === 'image' && l.src) out.set(l.id, await load(l.src));
    if (l.fillImage?.src) out.set(`${l.id}:fill`, await load(l.fillImage.src));
    if (l.kind === 'text' && l.text && o.fonts !== false) await loadFontFor(l.text.font, l.text.weight, l.text.content);
  }));
  return out;
}

export function makeCanvas(w: number, h: number): { canvas: AnyCanvas; ctx: Ctx } {
  const canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });
  const ctx = canvas.getContext('2d', { willReadFrequently: true }) as Ctx | null;
  if (!ctx) throw new Error('This browser could not create a drawing canvas');
  return { canvas, ctx };
}

// Scratch canvases, reused between frames. 0: a layer's own paint, 1: the backdrop a glass layer sees, 2: its mask.
const pool: ({ canvas: AnyCanvas; ctx: Ctx } | undefined)[] = [];
function scratch(i: number, w: number, h: number, exact = false): Ctx {
  let s = pool[i];
  if (!s) {
    const canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });
    s = pool[i] = { canvas, ctx: canvas.getContext('2d') as Ctx };
  }
  if (exact ? s.canvas.width !== w || s.canvas.height !== h : s.canvas.width < w || s.canvas.height < h) {
    s.canvas.width = exact ? w : Math.max(s.canvas.width, w); s.canvas.height = exact ? h : Math.max(s.canvas.height, h);
  }
  return s.ctx;
}

// ── Paints ───────────────────────────────────────────────────────────────────
const addStops = (g: CanvasGradient, p: Gradient) => { for (const s of p.stops) g.addColorStop(Math.min(1, Math.max(0, s.at)), s.color); return g; };
/** A canvas style for one paint, in the layer's own box. Used for text and strokes; diamond falls back to radial. */
function styleOf(c: Ctx, p: Paint, w: number, h: number): string | CanvasGradient {
  if (p.type === 'solid') return p.color;
  const ax = p.a[0] * w, ay = p.a[1] * h, bx = p.b[0] * w, by = p.b[1] * h, len = Math.hypot(bx - ax, by - ay);
  if (len < 1e-6) return p.stops[p.stops.length - 1]!.color;
  if (p.type === 'linear') return addStops(c.createLinearGradient(ax, ay, bx, by), p);
  if (p.type === 'angular') return addStops(c.createConicGradient(Math.atan2(by - ay, bx - ax), ax, ay), p);
  return addStops(c.createRadialGradient(ax, ay, 0, ax, ay, len), p);
}

/** Fills `path` with every layer of a paint string, bottom first. */
function fillPaints(c: Ctx, paint: string, path: Path2D, w: number, h: number, area: Bounds) {
  for (const p of parsePaints(paint)) {
    if (p.type === 'solid') { if (parseColor(p.color)[3] > 0) { c.fillStyle = p.color; c.fill(path); } continue; }
    const ax = p.a[0] * w, ay = p.a[1] * h, vx = (p.b[0] - p.a[0]) * w, vy = (p.b[1] - p.a[1]) * h, len2 = vx * vx + vy * vy;
    if (len2 < 1e-9) { c.fillStyle = p.stops[p.stops.length - 1]!.color; c.fill(path); continue; }
    // Draw in "gradient space": the first handle is the origin and the second one sits at (1, 0).
    const g: Matrix = [vx, vy, -vy, vx, ax, ay], gi = invert(g);
    const pts = [[area.x, area.y], [area.x + area.w, area.y], [area.x + area.w, area.y + area.h], [area.x, area.y + area.h]].map(([x, y]) => applyM(gi, x!, y!));
    const x0 = Math.min(...pts.map(q => q[0])) - 0.01, y0 = Math.min(...pts.map(q => q[1])) - 0.01, x1 = Math.max(...pts.map(q => q[0])) + 0.01, y1 = Math.max(...pts.map(q => q[1])) + 0.01;
    c.save();
    c.clip(path);
    c.transform(g[0], g[1], g[2], g[3], g[4], g[5]);
    if (p.type === 'diamond') {
      // |x| + |y| is a straight ramp inside each quadrant.
      for (const [sx, sy] of [[1, 1], [-1, 1], [-1, -1], [1, -1]] as const) {
        c.save();
        c.beginPath();
        c.rect(sx > 0 ? -0.002 : x0, sy > 0 ? -0.002 : y0, sx > 0 ? x1 + 0.002 : -x0 + 0.002, sy > 0 ? y1 + 0.002 : -y0 + 0.002);
        c.clip();
        c.fillStyle = addStops(c.createLinearGradient(0, 0, sx * 0.5, sy * 0.5), p);
        c.fillRect(x0, y0, x1 - x0, y1 - y0);
        c.restore();
      }
    } else {
      c.fillStyle = p.type === 'linear' ? addStops(c.createLinearGradient(0, 0, 1, 0), p) : p.type === 'radial' ? addStops(c.createRadialGradient(0, 0, 0, 0, 0, 1), p) : addStops(c.createConicGradient(0, 0, 0), p);
      c.fillRect(x0, y0, x1 - x0, y1 - y0);
    }
    c.restore();
  }
}

export function drawText(ctx: Ctx, l: Layer, w: number, h: number, fill: string | CanvasGradient, reveal = 100) {
  const t = l.text!;
  ctx.fillStyle = fill;
  ctx.font = `${t.weight} ${t.size}px ${fontStack(t.font)}`;
  ctx.textAlign = t.align;
  ctx.textBaseline = 'middle';
  (ctx as unknown as { letterSpacing: string }).letterSpacing = `${t.spacing ?? 0}px`;
  const x = t.align === 'left' ? 0 : t.align === 'right' ? w : w / 2;
  if (t.reveal && reveal < 99.999) { revealText(ctx, l, w, h, Math.max(0, reveal) / 100); return; }
  for (const ln of textLines(l, h)) ctx.fillText(ln.s, x, ln.y);
}

/** How many words are on their way in at once: each takes this many word slots. */
const REVEAL_SPAN = 3;
/**
 * Word-by-word (or letter-by-letter) entrance, the way Mografy films do it (riseWords / blurWords): `r` 0 … 1 is
 * how far the whole line has come in; the words follow one another with Mografy's `springs.out`.
 */
function revealText(ctx: Ctx, l: Layer, w: number, h: number, r: number) {
  const t = l.text!, lines = textLines(l, h), lh = t.size * lineHeightOf(t);
  const split = (s: string) => (t.revealBy === 'letter' ? [...s] : s.match(/\S+\s*|\s+/g) ?? []);
  const units = lines.map(ln => split(ln.s));
  const n = units.reduce((a, u) => a + u.filter(x => x.trim()).length, 0);
  if (!n) return;
  const pos = r * (n - 1 + REVEAL_SPAN);
  const baseAlpha = ctx.globalAlpha, filter = 'filter' in ctx, m = ctx.getTransform(), px = Math.hypot(m.a, m.b);
  ctx.textAlign = 'left';
  let i = 0;
  lines.forEach((ln, li) => {
    const parts = units[li]!, full = ctx.measureText(ln.s).width;
    let x = t.align === 'left' ? 0 : t.align === 'right' ? w - full : (w - full) / 2;
    if (t.reveal === 'rise') { ctx.save(); ctx.beginPath(); ctx.rect(-w, ln.y - lh / 2, w * 3, lh); ctx.clip(); }
    for (const part of parts) {
      const adv = ctx.measureText(part).width;
      if (part.trim()) {
        const u = springs.out(Math.min(1, Math.max(0, (pos - i) / REVEAL_SPAN)));
        i++;
        if (u > 0.001) {
          let dy = 0;
          ctx.globalAlpha = baseAlpha * (t.reveal === 'rise' ? Math.min(1, u * 1.6) : u);
          if (t.reveal === 'rise') dy = (1 - u) * lh * 0.9;
          else if (t.reveal === 'blur') { dy = (1 - u) * t.size * 0.18; if (filter && u < 0.999) ctx.filter = `blur(${((1 - u) * t.size * 0.22 * px).toFixed(2)}px)`; }
          ctx.fillText(part, x, ln.y + dy);
          if (filter) ctx.filter = 'none';
        }
      }
      x += adv;
    }
    if (t.reveal === 'rise') ctx.restore();
  });
  ctx.globalAlpha = baseAlpha;
  ctx.textAlign = t.align;
}

// ── One layer ────────────────────────────────────────────────────────────────
interface Env { /** Playing in the editor: glass is drawn at a lower resolution to keep up. */ fast?: boolean; /** The editor's view: the camera shows as a frame. */ editor?: boolean; S: number; dx: number; dy: number; W: number; H: number; assets: Assets; /** What each film item draws this frame (see planFilms). */ films?: Map<Item, FilmDraw | null>; skipText?: string | null; /** A fingerprint of everything drawn so far. */ below?: string }
const FAR = 1e5;
const paths = new WeakMap<Contour[], Path2D>();
function path2d(cs: Contour[]): Path2D {
  let p = paths.get(cs);
  if (!p) { p = new Path2D(contoursToD(cs)); paths.set(cs, p); }
  return p;
}
const setLayerTransform = (c: Ctx, m: Matrix, e: Env) => c.setTransform(m[0] * e.S, m[1] * e.S, m[2] * e.S, m[3] * e.S, m[4] * e.S + e.dx, m[5] * e.S + e.dy);
const everything = (path: Path2D) => { const out = new Path2D(); out.rect(-FAR, -FAR, FAR * 2, FAR * 2); out.addPath(path); return out; };

/** The layer's own paint: fills, inner shadow, stroke (or its text, or its picture). */
function drawContent(c: Ctx, it: Item, e: Env, path: Path2D | null, m: Matrix) {
  const { layer: l, p } = it;
  setLayerTransform(c, m, e);
  if (l.kind === 'text') {
    if (!l.text || e.skipText === l.id) return;
    for (const paint of parsePaints(p.fill)) drawText(c, l, p.w, p.h, styleOf(c, paint, p.w, p.h), p.reveal);
    return;
  }
  if (l.kind === 'film') {
    const plan = e.films?.get(it);
    if (!plan) return;
    // Until the frame is ready, the film's still stands in (only for the part that carries the background).
    const pic = filmFrame(plan.req) ?? (plan.req.background || !plan.req.layers ? e.assets.get(`film:${plan.req.film}`) : undefined);
    if (!pic) return;
    const rounded = path && (p.radius > 0 || l.corners === 'each');
    if (rounded) { c.save(); c.clip(path); }
    c.drawImage(pic, 0, 0, p.w, p.h);
    if (rounded) c.restore();
    return;
  }
  if (l.kind === 'image') {
    const img = e.assets.get(l.id);
    if (!img) return;
    const rounded = path && (p.radius > 0 || l.corners === 'each');
    if (rounded) { c.save(); c.clip(path); }
    c.drawImage(img, 0, 0, p.w, p.h);
    if (rounded) c.restore();
    return;
  }
  if (!path || !it.geo) return;
  const area = contoursBounds(it.geo) ?? { x: 0, y: 0, w: p.w, h: p.h };
  if (!paintIsEmpty(p.fill)) fillPaints(c, p.fill, path, p.w, p.h, area);
  const pic = l.fillImage && e.assets.get(`${l.id}:fill`);
  if (pic && l.fillImage) fillImage(c, pic, l.fillImage, path, area);
  const k = e.S * p.scale;
  if (!paintIsEmpty(p.inset)) {
    c.save();
    c.clip(path);
    c.shadowColor = p.inset; c.shadowBlur = p.insetBlur * k; c.shadowOffsetX = p.insetX * k; c.shadowOffsetY = p.insetY * k;
    c.fillStyle = '#000';
    c.fill(everything(path), 'evenodd');
    c.restore();
  }
  if (p.strokeWidth > 0 && !paintIsEmpty(p.stroke)) strokeWith(c, it, path, parsePaints(p.stroke).map(paint => styleOf(c, paint, p.w, p.h)));
}

/** A picture inside the shape: cover, contain, tiles, or stretched to the outline's box. */
function fillImage(c: Ctx, img: CanvasImageSource, f: NonNullable<Layer['fillImage']>, path: Path2D, a: { x: number; y: number; w: number; h: number }) {
  const iw = (img as HTMLImageElement).naturalWidth || (img as { width: number }).width || 1, ih = (img as HTMLImageElement).naturalHeight || (img as { height: number }).height || 1;
  c.save();
  c.clip(path);
  if (f.opacity !== undefined && f.opacity < 1) c.globalAlpha *= Math.max(0, f.opacity);
  if (f.fit === 'tile') {
    const k = (f.scale ?? 100) / 100, pat = c.createPattern(img, 'repeat');
    if (pat) { pat.setTransform(new DOMMatrix([k, 0, 0, k, a.x, a.y])); c.fillStyle = pat; c.fill(path); }
  } else if (f.fit === 'stretch') c.drawImage(img, a.x, a.y, a.w, a.h);
  else {
    const k = f.fit === 'fill' ? Math.max(a.w / iw, a.h / ih) : Math.min(a.w / iw, a.h / ih), w = iw * k, h = ih * k;
    c.drawImage(img, a.x + (a.w - w) / 2, a.y + (a.h - h) / 2, w, h);
  }
  c.restore();
}

function strokeWith(c: Ctx, it: Item, path: Path2D, styles: (string | CanvasGradient)[]) {
  const { layer: l, p } = it, align = l.strokeAlign ?? 'center', src = strokeSource(it.geo!, p);
  if (!src.length) return;
  const sp = src === it.geo ? path : path2d(src);
  c.save();
  if (align === 'inside') c.clip(path); else if (align === 'outside') c.clip(everything(path), 'evenodd');
  c.lineWidth = p.strokeWidth * (align === 'center' ? 1 : 2);
  c.lineCap = l.cap ?? 'round'; c.lineJoin = l.join ?? 'round'; c.miterLimit = 4;
  if (p.dash > 0) { c.setLineDash([p.dash, p.gap > 0 ? p.gap : p.dash]); c.lineDashOffset = p.dashOffset; }
  for (const st of styles) { c.strokeStyle = st; c.stroke(sp); }
  c.restore();
  if (l.arrowStart || l.arrowEnd) {
    const heads = path2d(arrowHeads(src, l.arrowStart, l.arrowEnd, p.strokeWidth));
    for (const st of styles) { c.fillStyle = st; c.fill(heads); }
  }
}

function clipTo(c: Ctx, clips: Contour[][], e: Env) {
  if (!clips.length) return;
  c.setTransform(e.S, 0, 0, e.S, e.dx, e.dy);
  for (const cl of clips) c.clip(path2d(cl));
}

// Finished glass, kept while nothing under it and nothing about it changes: a still backdrop costs one copy.
const glassCache = new Map<string, { key: string; canvas: OffscreenCanvas | HTMLCanvasElement }>();
const hash = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); };
/** What an item contributes to the picture, in a few characters. */
/** A cheap checksum of an outline, so a reshaped path reads as different even with the same number of contours. */
const geoSum = (cs: Contour[] | null | undefined) => { if (!cs) return 0; let a = cs.length; for (const c of cs) { a = a * 31 + c.start[0] * 7 + c.start[1] * 13; for (const s of c.segs) a = a * 31 + s[0] + s[1] * 3 + s[2] * 5 + s[3] * 7 + s[4] * 11 + s[5] * 13; a %= 1e9; } return Math.round(a * 100); };
/** Counts fonts finishing to load in this page: text drawn before and after is not the same picture. */
let fontEpoch = 0;
if (typeof document !== 'undefined' && document.fonts?.addEventListener) document.fonts.addEventListener('loadingdone', () => { fontEpoch++; });
const srcSig = (s: string | undefined) => (s ? `${s.length}:${s.slice(-16)}` : '');
/**
 * Everything that changes how an item looks. Includes whether its pictures have finished loading and how many fonts are in:
 * glass caches what is behind it, and a picture that arrives a moment later must not leave the old backdrop in the glass.
 */
// The parts of a print that only change when the layer is edited, kept per layer object (an edit makes a new one).
const layerPrints = new WeakMap<object, string>();
const layerPrint = (l: Item['layer']) => {
  let s = layerPrints.get(l);
  if (s === undefined) {
    s = `${l.id}|${l.text ? JSON.stringify(l.text) : ''}|${l.glass ? 1 : 0}|${srcSig(l.src)}|${srcSig(l.fillImage?.src)}${l.fillImage ? l.fillImage.fit + (l.fillImage.scale ?? '') + '/' + (l.fillImage.opacity ?? '') : ''}|${l.blend ?? ''}|${l.strokeAlign ?? ''}${l.cap ?? ''}${l.join ?? ''}|${l.corners ?? ''}|${l.hidden ? 1 : 0}|${l.elevation ?? ''}`;
    layerPrints.set(l, s);
  }
  return s;
};
// Outlines are cached by the scene (a still shape hands back the same array), so their checksums are too.
const geoSums = new WeakMap<object, number>();
const geoSumOf = (cs: Contour[] | null | undefined) => { if (!cs) return 0; let v = geoSums.get(cs); if (v === undefined) { v = geoSum(cs); geoSums.set(cs, v); } return v; };
const itemPrint = (it: Item, e?: Env) => { const l = it.layer; let clips = ''; for (const c of it.clips) clips += geoSumOf(c) + ','; return hash(`${layerPrint(l)}|${JSON.stringify(it.p)}${it.pre ? it.pre.join(',') : ''}|${geoSumOf(it.geo)}|${clips}|${it.inGlass ? 1 : 0}|${e?.assets.has(l.id) ? 1 : 0}${e?.assets.has(`${l.id}:fill`) ? 1 : 0}|${l.kind === 'text' ? fontEpoch : l.kind === 'film' ? `${filmEpoch}:${e?.films?.get(it) ? filmKey(e.films.get(it)!.req) : ''}` : 0}`); };
export const glassCacheStats = { hits: 0, misses: 0 };

/** The glass pass: bends, frosts and tints what has been drawn so far, inside the layer's shape (or its letters). */
function drawGlass(ctx: Ctx, it: Item, e: Env, path: Path2D | null, m: Matrix) {
  const { p, layer: l } = it, k = e.S * p.scale;
  const gb = (it.geo && contoursBounds(it.geo)) ?? { x: 0, y: 0, w: p.w, h: p.h };
  const pts = [[gb.x, gb.y], [gb.x + gb.w, gb.y], [gb.x + gb.w, gb.y + gb.h], [gb.x, gb.y + gb.h]].map(([x, y]) => applyM(m, x!, y!));
  const pad = Math.ceil(Math.max(4, p.glassMelt * k * 2 + 2));
  const x0 = Math.max(0, Math.floor(Math.min(...pts.map(q => q[0])) * e.S + e.dx) - pad), y0 = Math.max(0, Math.floor(Math.min(...pts.map(q => q[1])) * e.S + e.dy) - pad);
  const x1 = Math.min(e.W, Math.ceil(Math.max(...pts.map(q => q[0])) * e.S + e.dx) + pad), y1 = Math.min(e.H, Math.ceil(Math.max(...pts.map(q => q[1])) * e.S + e.dy) + pad);
  const rw = x1 - x0, rh = y1 - y0;
  if (rw < 2 || rh < 2) return;
  // Work at a reduced size when the shape covers a lot of pixels: glass is soft, and this keeps editing fluid.
  const q = Math.min(e.fast ? 0.6 : 1, Math.sqrt((e.fast ? 3.5e5 : 2.2e6) / (rw * rh))), tw = Math.max(2, Math.round(rw * q)), th = Math.max(2, Math.round(rh * q));
  const slot = `${l.id}@${e.S.toFixed(4)}`, key = e.below === undefined ? '' : `${e.below}|${itemPrint(it, e)}|${x0},${y0},${rw},${rh},${tw},${th}`;
  const hit = key ? glassCache.get(slot) : undefined;
  if (hit && hit.key === key) { glassCacheStats.hits++; ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(hit.canvas, 0, 0, tw, th, x0, y0, rw, rh); return; }
  glassCacheStats.misses++;
  const back = scratch(1, tw, th, true);
  back.setTransform(1, 0, 0, 1, 0, 0);
  back.clearRect(0, 0, tw, th);
  back.drawImage(ctx.canvas, x0, y0, rw, rh, 0, 0, tw, th);
  const mask = scratch(2, tw, th, true);
  mask.setTransform(1, 0, 0, 1, 0, 0);
  mask.clearRect(0, 0, tw, th);
  mask.setTransform(m[0] * e.S * q, m[1] * e.S * q, m[2] * e.S * q, m[3] * e.S * q, (m[4] * e.S + e.dx - x0) * q, (m[5] * e.S + e.dy - y0) * q);
  mask.fillStyle = '#fff';
  if (path) mask.fill(path);
  else if (l.kind === 'text' && l.text) drawText(mask, l, p.w, p.h, '#fff', p.reveal);
  const kq = k * q;
  const cx = ((x0 + x1) / 2 - x0) / rw, cy = ((y0 + y1) / 2 - y0) / rh;
  const out = renderGlass(back.canvas, mask.canvas, tw, th, {
    blur: (p.glassProg > 0.5 ? Math.max(p.glassBlur, 28) : p.glassBlur) * kq, refract: p.glassRefract * kq, depth: p.glassDepth * kq, melt: p.glassMelt * kq,
    disperse: p.glassDisperse / 100, light: p.glassLight / 100, prog: p.glassProg / 100, angle: p.glassAngle, progAngle: p.glassProgAngle,
    sat: p.glassSat / 100, tint: p.glassTint, box: [cx, cy, Math.max(1e-3, (rw - pad * 2) / rw / 2), Math.max(1e-3, (rh - pad * 2) / rh / 2)],
  });
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  if (out) {
    // Reading pixels back from WebGL is the slow part, so do it once: into the cache canvas when caching, else straight onto the frame.
    // While playing nothing repeats, so skip the cache copy altogether.
    if (key && !e.fast) {
      let c = glassCache.get(slot)?.canvas;
      if (!c || c.width !== tw || c.height !== th) c = makeCanvas(tw, th).canvas;
      const cx2 = c.getContext('2d') as Ctx; cx2.clearRect(0, 0, tw, th); cx2.drawImage(out, 0, 0, tw, th, 0, 0, tw, th);
      if (glassCache.size > 48 && !glassCache.has(slot)) glassCache.delete(glassCache.keys().next().value!);
      glassCache.set(slot, { key, canvas: c });
      ctx.drawImage(c, 0, 0, tw, th, x0, y0, rw, rh);
    } else ctx.drawImage(out, 0, 0, tw, th, x0, y0, rw, rh);
    return;
  }
  // No WebGL2: a plain frosted pane.
  ctx.save();
  setLayerTransform(ctx, m, e);
  if (path) ctx.clip(path);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  if ('filter' in ctx && p.glassBlur > 0) ctx.filter = `blur(${p.glassBlur * k}px)`;
  ctx.drawImage(back.canvas, 0, 0, tw, th, x0, y0, rw, rh);
  ctx.filter = 'none';
  ctx.fillStyle = p.glassTint;
  ctx.fillRect(x0, y0, rw, rh);
  ctx.restore();
}

/** Paints a melting union group into `a` (region x0, y0, bw × bh): its paint over the whole region, kept only inside the melted outline. */
function meltInto(a: Ctx, it: Item, e: Env, path: Path2D, m: Matrix, x0: number, y0: number, bw: number, bh: number): boolean {
  const { p } = it, k = e.S * p.scale;
  const q = Math.min(e.fast ? 0.5 : 1, Math.sqrt((e.fast ? 2.5e5 : 1.5e6) / (bw * bh))), tw = Math.max(2, Math.round(bw * q)), th = Math.max(2, Math.round(bh * q));
  const mask = scratch(2, tw, th, true);
  mask.setTransform(1, 0, 0, 1, 0, 0);
  mask.clearRect(0, 0, tw, th);
  mask.setTransform(m[0] * e.S * q, m[1] * e.S * q, m[2] * e.S * q, m[3] * e.S * q, (m[4] * e.S + e.dx - x0) * q, (m[5] * e.S + e.dy - y0) * q);
  mask.fillStyle = '#fff';
  mask.fill(path);
  const out = renderMelt(mask.canvas, tw, th, p.glassMelt * k * q);
  if (!out) return false;
  // The paint fills the whole region (in the layer's own space), then the melted outline cuts it out.
  const g = p.glassMelt * 2 + 2 / Math.max(0.01, k), box = new Path2D();
  box.rect(-g - p.w, -g - p.h, p.w * 3 + g * 2, p.h * 3 + g * 2);
  drawContent(a, { ...it, p: { ...p, strokeWidth: 0 } }, e, box, m);
  a.setTransform(1, 0, 0, 1, 0, 0);
  a.globalCompositeOperation = 'destination-in';
  a.drawImage(out, 0, 0, tw, th, x0, y0, bw, bh);
  a.globalCompositeOperation = 'source-over';
  return true;
}

/** The camera in the editor: a dashed frame with corner marks, never part of the picture. */
function drawCameraFrame(ctx: Ctx, it: Item, e: Env) {
  const { p } = it;
  if (p.w <= 0 || p.h <= 0 || p.scale <= 0) return;
  ctx.save();
  setLayerTransform(ctx, itemMatrix(it), e);
  const k = e.S * p.scale, lw = 1.5 / k, c = Math.min(p.w, p.h) * 0.08;
  ctx.strokeStyle = '#f5a524'; ctx.lineWidth = lw;
  ctx.setLineDash([6 / k, 5 / k]);
  ctx.strokeRect(0, 0, p.w, p.h);
  ctx.setLineDash([]); ctx.lineWidth = lw * 2.4;
  ctx.beginPath();
  for (const [x, y, sx, sy] of [[0, 0, 1, 1], [p.w, 0, -1, 1], [p.w, p.h, -1, -1], [0, p.h, 1, -1]] as const) { ctx.moveTo(x + sx * c, y); ctx.lineTo(x, y); ctx.lineTo(x, y + sy * c); }
  ctx.stroke();
  ctx.restore();
}

interface Cast { color: string; blur: number; x: number; y: number }
/** Mografy surface() shadow tint, as "r, g, b". */
const ELEVATION_TINT = '20, 24, 22';
/**
 * The shadows a layer casts: its own drop shadow, then the two of its elevation (a wide ambient one and a tight
 * contact one, with the numbers of Mografy's surface()).
 */
export function shadowsOf(l: Layer, p: Props): Cast[] {
  const out: Cast[] = [];
  const z = Math.max(0, Math.min(4, l.elevation ?? 0));
  if (z > 0 && !l.camera) {
    const a = Math.min(0.35, 0.07 * z).toFixed(3);
    out.push({ color: `rgba(${ELEVATION_TINT}, ${a})`, blur: 70 * z, x: 0, y: 30 * z }, { color: `rgba(${ELEVATION_TINT}, ${a})`, blur: 8, x: 0, y: 2 });
  }
  if (!paintIsEmpty(p.shadow)) out.push({ color: p.shadow, blur: p.shadowBlur, x: p.shadowX, y: p.shadowY });
  return out;
}

function drawItem(ctx: Ctx, item: Item, e: Env) {
  if (item.layer.camera) { if (e.editor) drawCameraFrame(ctx, item, e); return; }
  // A plain group (the outline of a glass group) never paints: its own fill and stroke values are not shown.
  const it = item.layer.kind === 'group' && !item.layer.op ? { ...item, p: { ...item.p, fill: 'transparent', stroke: 'transparent', strokeWidth: 0 } } : item;
  const { layer: l, p } = it;
  if (p.opacity <= 0.001 || p.scale <= 0.0001 || p.w <= 0 || p.h <= 0) return;
  const isText = l.kind === 'text', isImage = l.kind === 'image' || l.kind === 'film';
  const path = it.geo && !isText ? path2d(it.geo) : null;
  if (!isText && !isImage && !path) return;
  const m = itemMatrix(it);
  const casts = shadowsOf(l, p), shadow = casts.length > 0, inset = !isText && !isImage && !paintIsEmpty(p.inset), blur = p.blur > 0.05;
  // A glass group is one surface made of every shape inside it; its layers draw their own paint on top.
  const container = l.kind === 'group' && !l.op;
  const glass = !!l.glass && !it.inGlass && (!!path || isText) && !isImage;
  const fill = !container && (isImage || !paintIsEmpty(p.fill) || !!l.fillImage), stroke = !container && !isText && !isImage && p.strokeWidth > 0 && !paintIsEmpty(p.stroke);
  // A film layer drawn by itself keeps the blend the film gives that part, unless the layer has its own.
  const filmBlend = l.kind === 'film' ? e.films?.get(it)?.blend : undefined;
  const blend = l.blend && l.blend !== 'normal' ? l.blend : filmBlend && filmBlend !== 'normal' && !(l.kind === 'film' && (e.films?.get(it)?.req.layers?.length ?? 0) > 1) ? filmBlend : null;
  const passes = (fill ? parsePaints(p.fill).length || 1 : 0) + (stroke ? 1 : 0);
  if (!fill && !stroke && !glass && !shadow) return;
  // Melt (a union group that is not glass): the shapes flow into each other where they come close.
  const melting = l.kind === 'group' && !!l.op && !l.glass && p.glassMelt > 0.5 && !!path && fill;
  ctx.save();
  clipTo(ctx, it.clips, e);
  if (!melting && !shadow && !inset && !blur && !glass && (passes <= 1 || (p.opacity >= 0.999 && !blend))) {
    ctx.globalAlpha = p.opacity;
    if (blend) ctx.globalCompositeOperation = blend as GlobalCompositeOperation;
    drawContent(ctx, it, e, path, m);
    ctx.restore();
    return;
  }
  // Paint the layer on its own first, then lay shadow, glass and the paint itself on the canvas.
  const b = itemBounds(it), k = e.S * p.scale;
  const grow = melting ? Math.ceil(p.glassMelt * k * 2 + 2) : 2;
  const x0 = Math.max(0, Math.floor(b.x * e.S + e.dx) - grow), y0 = Math.max(0, Math.floor(b.y * e.S + e.dy) - grow);
  const x1 = Math.min(e.W, Math.ceil((b.x + b.w) * e.S + e.dx) + grow), y1 = Math.min(e.H, Math.ceil((b.y + b.h) * e.S + e.dy) + grow);
  const bw = x1 - x0, bh = y1 - y0;
  if (bw < 1 || bh < 1) { ctx.restore(); return; }
  const a = scratch(0, e.W, e.H);
  a.setTransform(1, 0, 0, 1, 0, 0);
  a.clearRect(x0, y0, bw, bh);
  a.save();
  a.beginPath(); a.rect(x0, y0, bw, bh); a.clip();
  if (melting && meltInto(a, it, e, path!, m, x0, y0, bw, bh)) { /* painted */ }
  else drawContent(a, it, e, path, m);
  a.restore();
  ctx.globalAlpha = p.opacity;
  if (shadow) {
    // A shape casts its shadow as if it were solid, however clear its fill is; text and pictures cast their own pixels.
    let src = a;
    if (path && !isImage) {
      src = scratch(3, e.W, e.H);
      src.setTransform(1, 0, 0, 1, 0, 0);
      src.clearRect(x0, y0, bw, bh);
      setLayerTransform(src, m, e);
      src.fillStyle = '#000';
      if (fill || glass) src.fill(path);
      if (stroke) strokeWith(src, it, path, ['#000']);
    }
    ctx.save();
    if (path && (fill || glass) && !isImage) {
      // Like light would: no shadow shows through the shape itself.
      setLayerTransform(ctx, m, e);
      ctx.clip(everything(path), 'evenodd');
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    for (const c of casts) {
      ctx.shadowColor = c.color; ctx.shadowBlur = c.blur * k;
      ctx.shadowOffsetX = c.x * k + FAR; ctx.shadowOffsetY = c.y * k;
      ctx.drawImage(src.canvas, x0, y0, bw, bh, x0 - FAR, y0, bw, bh);
    }
    ctx.restore();
  }
  if (glass) { ctx.save(); drawGlass(ctx, it, e, path, m); ctx.restore(); }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  if (blur && 'filter' in ctx) ctx.filter = `blur(${p.blur * k}px)`;
  if (blend) ctx.globalCompositeOperation = blend as GlobalCompositeOperation;
  ctx.drawImage(a.canvas, x0, y0, bw, bh, x0, y0, bw, bh);
  if (blur && 'filter' in ctx) ctx.filter = 'none';
  ctx.restore();
}

export interface DrawOptions {
  /** Keep layers inside the document's box. On by default when `at` is given. */
  clip?: boolean;
  /** The editor's view: only the document's box gets the background (a checkerboard when it is transparent). */
  editor?: boolean;
  /** A text layer that is being typed in right now (the text box on top shows it). */
  skipText?: string | null;
  /** Playing in the editor: trade some glass sharpness for speed. */
  fast?: boolean;
  /** Fill the bars around a fitted document with the background's main colour (on by default). */
  bars?: boolean;
  /** Reuse a scene that was already built for this frame. */
  scene?: Item[];
  /**
   * Keep a picture of the layers at the bottom that did not change since the last frame drawn on this canvas,
   * and start the next frame from it. Pixel-exact; for canvases that redraw every frame (the editor, previews).
   */
  reuse?: boolean;
}

/** Per canvas: the running print after each item of the last frame, and a picture taken after `k` items. */
interface PrefixCache { base: string; prints: string[]; k: number; shot: { canvas: AnyCanvas; ctx: Ctx } | null }
const prefixes = new WeakMap<object, PrefixCache>();
export const reuseStats = { hits: 0, misses: 0 };

function drawBackground(ctx: Ctx, doc: MotionDoc, background: string, x: number, y: number, w: number, h: number) {
  if (paintIsEmpty(background)) return;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, x, y);
  const path = new Path2D();
  path.rect(0, 0, w, h);
  fillPaints(ctx, background, path, w, h, { x: 0, y: 0, w, h });
  ctx.restore();
}

/**
 * `background: null` leaves the canvas transparent. `scale` is output pixels per document pixel.
 * `at` places the document inside a bigger or differently shaped output; layers are then clipped to the document.
 */
const checkers = new Map<number, CanvasPattern | null>();
/** The transparent-background checkerboard as a repeating pattern (one small tile per size, not thousands of rects). */
function checker(ctx: Ctx, sq: number): CanvasPattern | null {
  if (!checkers.has(sq)) {
    const { ctx: t } = makeCanvas(sq * 2, sq * 2);
    t.fillStyle = '#ffffff'; t.fillRect(0, 0, sq * 2, sq * 2);
    t.fillStyle = '#e4e4e7'; t.fillRect(0, 0, sq, sq); t.fillRect(sq, sq, sq, sq);
    checkers.set(sq, ctx.createPattern(t.canvas as CanvasImageSource, 'repeat'));
  }
  return checkers.get(sq) ?? null;
}

export function drawFrame(ctx: Ctx, doc: MotionDoc, frame: Frame, assets: Assets, scale: number, background: string | null, at?: { dx: number; dy: number }, o: DrawOptions = {}) {
  const W = ctx.canvas.width, H = ctx.canvas.height;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  ctx.clearRect(0, 0, W, H);
  const dx = at?.dx ?? 0, dy = at?.dy ?? 0, dw = doc.width * scale, dh = doc.height * scale;
  if (o.editor) {
    if (!background || paintIsEmpty(background)) {
      const sq = 8 * Math.max(1, Math.round(scale));
      ctx.save(); ctx.beginPath(); ctx.rect(dx, dy, dw, dh); ctx.clip();
      ctx.fillStyle = checker(ctx, sq) ?? '#ffffff'; ctx.translate(dx, dy); ctx.fillRect(0, 0, dw, dh); ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.restore();
    } else drawBackground(ctx, doc, background, dx, dy, dw, dh);
  } else if (background && !paintIsEmpty(background)) {
    // Bars around a fitted document take the background's main colour.
    if (at && o.bars !== false && (dx > 0.5 || dy > 0.5)) { ctx.fillStyle = paintColor(background); ctx.fillRect(0, 0, W, H); }
    drawBackground(ctx, doc, background, dx, dy, at ? dw : W, at ? dh : H);
  }
  ctx.save();
  if (o.clip ?? !!at) { ctx.beginPath(); ctx.rect(dx, dy, dw, dh); ctx.clip(); }
  const items = o.scene ?? buildScene(doc, frame);
  // The camera: outside the editor, the document is seen through the camera rectangle (zoom and pan).
  let S = scale, cx = dx, cy = dy;
  const cam = o.editor ? undefined : items.find(it => it.layer.camera && !it.layer.hidden);
  if (cam && cam.p.w > 0 && cam.p.h > 0 && cam.p.scale > 0) {
    const z = Math.min(doc.width / (cam.p.w * cam.p.scale), doc.height / (cam.p.h * cam.p.scale));
    S = scale * z;
    cx = dx + scale * doc.width / 2 - (cam.p.x + cam.p.w / 2) * S;
    cy = dy + scale * doc.height / 2 - (cam.p.y + cam.p.h / 2) * S;
  }
  const films = doc.films ? planFilms(doc, items, S) : undefined;
  const env: Env = { fast: o.fast, editor: o.editor, S, dx: cx, dy: cy, W, H, assets, films, skipText: o.skipText, below: hash(`${W}x${H}|${cx},${cy},${S}|${background}|${o.editor ? 1 : 0}|${doc.width}x${doc.height}`) };
  if (!o.reuse) {
    for (const it of items) { drawItem(ctx, it, env); env.below = hash(env.below + itemPrint(it, env)); }
  } else {
    // prints[i] = everything up to and including item i; equal prints mean equal pixels.
    const base = hash(`${env.below}|${S}|${o.fast ? 1 : 0}|${o.skipText ?? ''}|${o.clip ?? !!at}`), belows: string[] = [], prints: string[] = [];
    let run = env.below ?? "";
    for (const it of items) { belows.push(run); run = hash(run + itemPrint(it, env)); prints.push(run); }
    const key = ctx.canvas as object, last = prefixes.get(key);
    let from = 0;
    if (last && last.base === base && last.shot && last.k > 0 && prints[last.k - 1] === last.prints[last.k - 1]) {
      ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalCompositeOperation = 'copy';
      ctx.drawImage(last.shot.canvas as CanvasImageSource, 0, 0); ctx.restore();
      from = last.k; reuseStats.hits++;
    } else reuseStats.misses++;
    // The still part of this frame: the items at the bottom whose prints match the last frame.
    let still = 0;
    if (last && last.base === base) while (still < prints.length && prints[still] === last.prints[still]) still++;
    const keep = last && last.base === base && last.shot && last.k > 0 && from === last.k && still >= last.k ? last.k : still >= 2 ? still : 0;
    let shot = keep === from && from > 0 ? last!.shot : null;
    for (let i = from; i < items.length; i++) {
      env.below = belows[i]!; drawItem(ctx, items[i]!, env); env.below = prints[i]!;
      if (i + 1 === keep && keep !== from) {
        shot = last?.shot && last.shot.canvas.width === W && last.shot.canvas.height === H ? last.shot : makeCanvas(W, H);
        shot.ctx.setTransform(1, 0, 0, 1, 0, 0); shot.ctx.globalCompositeOperation = 'copy';
        shot.ctx.drawImage(ctx.canvas as CanvasImageSource, 0, 0); shot.ctx.globalCompositeOperation = 'source-over';
      }
    }
    prefixes.set(key, { base, prints, k: shot ? keep : 0, shot });
  }
  ctx.restore();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
}

/**
 * Waits for the film pictures a frame needs (a document without film layers returns at once). Exports and previews
 * call it before drawFrame with the same frame and scale; the editor does not wait, it repaints when pictures arrive.
 */
export async function prepareFilmFrame(doc: MotionDoc, frame: Frame, scale: number, o: { editor?: boolean; scene?: Item[] } = {}) {
  if (!hasFilms(doc)) return;
  const items = o.scene ?? buildScene(doc, frame);
  let S = scale;
  const cam = o.editor ? undefined : items.find(it => it.layer.camera && !it.layer.hidden);
  if (cam && cam.p.w > 0 && cam.p.h > 0 && cam.p.scale > 0) S = scale * Math.min(doc.width / (cam.p.w * cam.p.scale), doc.height / (cam.p.h * cam.p.scale));
  await filmsReady(doc, planFilms(doc, items, S).values());
}

// ── Finding the layer under a point ──────────────────────────────────────────
let probe: Ctx | null = null;
/**
 * The topmost item at a canvas point, or null. Shapes are hit on their paint (a thin line gets a wider
 * target, `slop` canvas units); text and pictures on their box.
 */
export function hitScene(scene: Item[], x: number, y: number, slop = 4, skip?: (l: Layer) => boolean): Item | null {
  probe ??= makeCanvas(1, 1).ctx;
  for (let i = scene.length - 1; i >= 0; i--) {
    const it = scene[i]!, { layer: l, p } = it;
    if (l.locked || skip?.(l) || p.opacity <= 0.001 || p.scale <= 0.0001) continue;
    const [lx, ly] = applyM(invert(itemMatrix(it)), x, y);
    if (l.kind === 'text' || l.kind === 'image' || l.kind === 'film' || !it.geo) { if (lx >= 0 && ly >= 0 && lx <= p.w && ly <= p.h) return it; continue; }
    const path = path2d(it.geo), s = slop / Math.max(0.01, p.scale);
    // Shapes inside a glass group are drawn as the group's glass, not with their own fill, but clicking inside one still picks it.
    const filled = !paintIsEmpty(p.fill) || !!l.glass || !!it.inGlass || !!l.fillImage;
    if (filled && probe.isPointInPath(path, lx, ly)) return it;
    probe.lineWidth = Math.max(p.strokeWidth > 0 && !paintIsEmpty(p.stroke) ? p.strokeWidth * ((l.strokeAlign ?? 'center') === 'center' ? 1 : 2) : 0, s * 2);
    probe.lineCap = 'round'; probe.lineJoin = 'round';
    if ((!filled || p.strokeWidth > 0) && probe.isPointInStroke(path, lx, ly)) return it;
  }
  return null;
}

/** A small picture of one layer for lists: its shape in its main colour. */
export function layerSwatch(p: Props): string { return paintColor(p.fill); }

export interface Progress { (done: number, total: number): void }
export interface Cancel { cancelled: boolean }
/** Lets the page breathe between frames so the progress bar moves and a cancel can land. */
export const breathe = () => new Promise<void>(r => setTimeout(r, 0));
