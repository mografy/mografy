// What a delivered film uses in place of the page's own `fetch` and `OffscreenCanvas` (see deliver.ts, which binds these
// names in the film's script only: the page keeps its own).
import { evenCanvas } from '@mografy/runtime';

const files = new Map<string, Blob>();
/** A URL for a file the film carries. */
export function fileUrl(blob: Blob) { const url = URL.createObjectURL(blob); files.set(url, blob); return url; }

const modules = new Map<string, () => Promise<unknown>>();
/** A URL for a library (Three.js, p5.js) that is part of the film's script: `filmImport` starts it from there. */
export function moduleUrl(load: () => Promise<unknown>) { const url = URL.createObjectURL(new Blob([''], { type: 'text/javascript' })); modules.set(url, load); return url; }
/** In place of `import(url)`: a page with a strict security policy may not load scripts from blob: addresses. */
export const filmImport = (url: string): Promise<unknown> => modules.get(url)?.() ?? import(url);

/** The film's own files come from memory: a page with a strict security policy may not fetch blob: addresses. */
const filmFetch: typeof fetch = (input, init) => {
  const file = files.get(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
  return file ? Promise.resolve(new Response(file, { headers: { 'content-type': file.type, 'content-length': String(file.size) } })) : globalThis.fetch(input, init);
};

const Page = globalThis.OffscreenCanvas as typeof OffscreenCanvas | undefined;
/** Canvases a scene makes itself also draw filters and text in Safari as they do in Chrome, with the film's fonts. */
const FilmCanvas = Page ? class extends Page {
  override getContext(...args: unknown[]) {
    const context = (super.getContext as (...a: unknown[]) => unknown)(...args);
    if (args[0] === '2d' && context) evenCanvas(context as OffscreenCanvasRenderingContext2D);
    return context as never;
  }
} : Page;

export { filmFetch as fetch, FilmCanvas as OffscreenCanvas };
