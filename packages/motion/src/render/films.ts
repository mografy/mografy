// Film layers: a Mografy film packed into the document, drawn by its own compiled scene. The scene's code never runs
// here: a host (the workspace's sandboxed frame) draws the frames and hands back pictures, and this module decides
// which pictures a document frame needs and keeps drawFrame synchronous.
import type { Item } from '../model/scene.ts';
import type { FilmSource, Layer, MotionDoc, Props } from '../model/types.ts';

/** One picture of a film: these timeline layers (all when null) at this moment, this many pixels wide. */
export interface FilmRequest {
  film: string; source: FilmSource;
  /** null: the whole film with its background. Otherwise these layers on a clear canvas (over the film's background when `background`). */
  layers: string[] | null; background: boolean;
  time: number; width: number;
}
export const filmKey = (r: FilmRequest) => `${r.film}|${r.layers ? r.layers.join(',') : '*'}|${r.background ? 1 : 0}|${r.time.toFixed(4)}|${r.width}`;

export interface FilmHost {
  /** The picture when it is ready; otherwise null, and the host starts drawing it and bumps `filmEpoch` when it arrives. */
  frame(req: FilmRequest): CanvasImageSource | null;
  /** Makes the films' own fonts usable by text layers (layers made from a film frame keep its typeface). */
  fonts?(doc: MotionDoc): Promise<void>;
  /** Resolves when the picture is ready (or cannot be drawn). */
  load(req: FilmRequest): Promise<void>;
}
let host: FilmHost | null = null;
/** Counts pictures that arrived, so a canvas that keeps unchanged layers knows a film layer changed. */
export let filmEpoch = 0;
const waiting = new Set<() => void>();
export function setFilmHost(h: FilmHost | null) { host = h; }
export const filmFonts = (doc: MotionDoc): Promise<void> => (doc.films && host?.fonts ? host.fonts(doc) : Promise.resolve());
export function filmArrived() { filmEpoch++; for (const fn of waiting) fn(); }
/** Calls `fn` whenever a film picture arrives (the editor repaints). Returns the way to stop. */
export function onFilmArrived(fn: () => void) { waiting.add(fn); return () => { waiting.delete(fn); }; }

export const hasFilms = (doc: MotionDoc) => !!doc.films && doc.layers.some(l => l.kind === 'film' && !l.hidden);
export const filmOf = (doc: MotionDoc, l: Layer): FilmSource | undefined => (l.kind === 'film' && l.film ? doc.films?.[l.film.id] : undefined);

/** A film layer that still sits as the film has it: full frame, nothing changed. Such neighbours are drawn in one pass. */
function atRest(it: Item, f: FilmSource) {
  const { layer: l, p } = it;
  return !l.parent && !it.clips.length && !it.inGlass && !l.glass && !l.mask && (!l.blend || l.blend === 'normal') && !l.elevation
    && p.x === 0 && p.y === 0 && p.w === f.width && p.h === f.height && p.rotation === 0 && p.scale === 1 && p.opacity === 1
    && p.blur <= 0.05 && p.radius === 0 && (p.shadow === 'transparent' || !p.shadow) && l.corners !== 'each';
}
const pow2 = (w: number, max: number) => { let s = 64; while (s < w && s < max) s *= 2; return Math.min(max, s); };

export interface FilmDraw { req: FilmRequest; /** Canvas blend for a layer drawn by itself (the film's own, unless the layer sets one). */ blend?: string | undefined }
/**
 * What every film item of a frame draws. Neighbouring film layers at rest share one picture (drawn by the first; the
 * others get null), so an untouched film is drawn in one pass exactly as Mografy draws it.
 * `scale`: output pixels per document pixel.
 */
export function planFilms(doc: MotionDoc, items: Item[], scale: number): Map<Item, FilmDraw | null> {
  const out = new Map<Item, FilmDraw | null>();
  if (!doc.films) return out;
  let run: { lead: FilmDraw; film: string; time: number } | null = null;
  items.forEach((it, i) => {
    const l = it.layer, f = filmOf(doc, l);
    if (!f || !l.film) { run = null; return; }
    const time = Math.min(f.duration, Math.max(0, (it.p as Props).filmTime < 0 ? 0 : it.p.filmTime));
    // Pictures come in a few sizes (powers of two up to twice the film), so zooming does not ask for a new one each step.
    const width = pow2(Math.abs(it.p.w * it.p.scale) * scale, f.width * 2);
    const whole = !l.film.layers || !f.layers?.length;
    if (whole) { out.set(it, { req: { film: l.film.id, source: f, layers: null, background: true, time, width }, blend: l.film.blend }); run = null; return; }
    const rest = atRest(it, f);
    if (rest && run && run.film === l.film.id && run.time === time) { run.lead.req.layers!.push(...l.film.layers!); out.set(it, null); return; }
    // The film's own background goes under its bottom layer when nothing else has been drawn yet.
    const background = rest && i === 0 && l.film.layers![0] === f.layers![0]!.id;
    const draw: FilmDraw = { req: { film: l.film.id, source: f, layers: [...l.film.layers!], background, time, width }, blend: l.film.blend };
    out.set(it, draw);
    run = rest ? { lead: draw, film: l.film.id, time } : null;
  });
  return out;
}

/** The picture for a request, or null while the host is still drawing it. */
export const filmFrame = (req: FilmRequest) => host?.frame(req) ?? null;
/** Waits until every film picture these frames need is ready. Call before drawFrame in exports and previews. */
export async function filmsReady(doc: MotionDoc, plans: Iterable<FilmDraw | null>) {
  if (!host) return;
  const jobs: Promise<void>[] = [];
  for (const d of plans) if (d) jobs.push(host.load(d.req));
  await Promise.all(jobs);
}
