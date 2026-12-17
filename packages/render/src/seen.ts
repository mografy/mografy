// Runs inside headless Chromium. Which words and pictures can be seen on each frame, and how strongly: for the things that
// are gone for a few frames and come back (`blinks` in @mografy/core). A tiny grey frame cannot tell a row that vanishes
// from a list that scrolls; the drawing calls can, through every layer, cached canvas and WebGL texture on the way.

type C2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
interface Thing { what: string; alpha: number }

/** Words shorter than this say nothing about which thing they are (digits that roll, letters that arrive one by one). */
const LETTERS = 3;

/** What lies on every canvas and texture. Kept from one call to the next: a film is followed a few hundred frames at a time, and its textures live longer. */
const on = new WeakMap<object, Thing[]>(), bound = new WeakMap<object, object>(), pictures = new WeakMap<object, string>();
let named = 0;

/** Follow what is drawn until `stop`, which returns one digit a frame (0–9: how visible) for everything that was seen. */
export function watchSeen(film: HTMLCanvasElement) {
  const undo: (() => void)[] = [], found = new Map<string, number[]>(); let frames = 0;
  const list = (o: object) => { let l = on.get(o); if (!l) on.set(o, l = []); return l; };
  const wipe = (o: object) => { on.delete(o); };
  const add = (to: object, from: readonly Thing[], alpha: number) => { if (alpha > .01) { const l = list(to); for (const t of from) { const a = t.alpha * alpha; if (a > .01) l.push({ what: t.what, alpha: a }); } } };
  /** The things on an image source: what was drawn on a canvas, or the picture itself. */
  const things = (source: unknown): readonly Thing[] => {
    if (source instanceof HTMLCanvasElement || source instanceof OffscreenCanvas) return on.get(source) ?? [];
    if (!(source instanceof HTMLImageElement || source instanceof ImageBitmap)) return [];
    let name = pictures.get(source); if (!name) pictures.set(source, name = `picture ${++named}`);
    return [{ what: name, alpha: 1 }];
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const hook = (proto: any, name: string, before: (self: any, args: any[]) => void) => {
    const own = proto[name]; if (typeof own !== 'function') return;
    proto[name] = function (...args: unknown[]) { before(this, args); return own.apply(this, args); };
    undo.push(() => { proto[name] = own; });
  };
  for (const proto of [CanvasRenderingContext2D.prototype, OffscreenCanvasRenderingContext2D.prototype]) {
    hook(proto, 'fillText', (c: C2D, [text]) => { const what = String(text).trim(); if ([...what].length >= LETTERS && /\p{L}/u.test(what)) add(c.canvas, [{ what, alpha: 1 }], c.globalAlpha); });
    hook(proto, 'drawImage', (c: C2D, [source]) => { if (source !== c.canvas) add(c.canvas, things(source), c.globalAlpha); });
    hook(proto, 'reset', (c: C2D) => wipe(c.canvas));
    hook(proto, 'clearRect', (c: C2D, [, , w, h]) => { const t = c.getTransform(); if (Math.abs(w * h * (t.a * t.d - t.b * t.c)) >= c.canvas.width * c.canvas.height * .95) wipe(c.canvas); });
  }
  for (const proto of [WebGL2RenderingContext.prototype, WebGLRenderingContext.prototype]) {
    hook(proto, 'bindTexture', (gl: WebGL2RenderingContext, [, texture]) => { if (texture) bound.set(gl, texture); else bound.delete(gl); });
    hook(proto, 'texImage2D', (gl: WebGL2RenderingContext, args) => { const t = bound.get(gl); if (t) { wipe(t); add(t, things(args.at(-1)), 1); } });
    hook(proto, 'clear', (gl: WebGL2RenderingContext) => wipe(gl.canvas));
    for (const draw of ['drawArrays', 'drawElements']) hook(proto, draw, (gl: WebGL2RenderingContext) => { const t = bound.get(gl); if (t) add(gl.canvas, on.get(t) ?? [], 1); });
  }
  const close = () => {
    const shown = new Map<string, number>(); for (const t of on.get(film) ?? []) shown.set(t.what, 1 - (1 - (shown.get(t.what) ?? 0)) * (1 - Math.min(1, t.alpha)));
    for (const [what, a] of shown) { let l = found.get(what); if (!l) found.set(what, l = []); while (l.length < frames - 1) l.push(0); l.push(Math.round(a * 9)); }
  };
  return {
    /** Before each frame is drawn. */
    frame() { if (frames) close(); frames++; wipe(film); },
    stop(): { what: string; levels: string }[] {
      if (frames) close(); for (const u of undo.reverse()) u();
      return [...found].map(([what, l]) => ({ what, levels: l.join('').padEnd(frames, '0') }));
    },
  };
}
