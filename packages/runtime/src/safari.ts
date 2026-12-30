// Safari's canvas differs from Chrome's in two ways that change how a film looks: it has no `ctx.filter`, and its text
// baselines other than 'alphabetic' sit elsewhere, so text centred with 'middle' lands 6 to 15 % of its size too low.
// `evenCanvas` gives one context both, the way Chrome draws them. Films are made and exported in Chrome, so there it does
// nothing at all. Only the context it is given changes, never the page's own canvases.
import { buffer, drawBlurred } from './film.js';

type Native = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
type Method = (...args: unknown[]) => unknown;
type Offscreen = OffscreenCanvasRenderingContext2D;

const FRAMES = Symbol.for('mografy.frames'), page = globalThis as unknown as Record<symbol, number | undefined>;
/** Frames drawn on this page so far, by every film on it. */
export const frameCount = () => page[FRAMES] ?? 0;
export const countFrame = () => { page[FRAMES] = frameCount() + 1; };

let missing: { filter: boolean; lines: boolean } | undefined;
function gaps() {
  if (missing) return missing;
  if (typeof OffscreenCanvasRenderingContext2D === 'undefined') return missing = { filter: false, lines: false };
  const filter = !('filter' in OffscreenCanvasRenderingContext2D.prototype);
  // The browser's own class: in a delivered film the plain name is one that is made with the answer given here.
  const x = new globalThis.OffscreenCanvas(1, 1).getContext('2d')!;
  x.font = '100px sans-serif';
  // Safari hangs text from the very top of the font; Chrome and Firefox from 80 % of it.
  const m = x.measureText('x');
  return missing = { filter, lines: m.fontBoundingBoxAscent > 0 && m.hangingBaseline === m.fontBoundingBoxAscent };
}
/** The browser has `ctx.filter` of its own. */
export const hasFilter = () => !gaps().filter;

// ---------------------------------------------------------------- text

/** Global key: a delivered film's player and its scene each hold a copy of this file. */
const LINES = Symbol.for('mografy.fontLines');
/**
 * The part of a font's em square above the baseline (0.8 of most), by family. Chrome centres text with this number, which
 * a page cannot read from the font. A font that is not listed uses its line height, which is the same for most.
 */
export function setFontLines(lines: Record<string, number>) {
  const known = (globalThis as unknown as Record<symbol, Map<string, number> | undefined>)[LINES] ??= new Map();
  for (const [family, share] of Object.entries(lines)) known.set(family.toLowerCase(), share);
}
/** How far below Safari's place the text belongs, in units of the current coordinates. */
function lineShift(x: Native, measure: Method) {
  const line = x.textBaseline;
  if (line === 'alphabetic' || line === 'ideographic') return 0;
  const size = Number(/([\d.]+)px/.exec(x.font)?.[1] ?? 0), family = /px(?:\/\S+)?\s+(?:"([^"]+)"|'([^']+)'|([^,]+))/.exec(x.font);
  x.textBaseline = 'alphabetic';
  const m = measure.call(x, 'x') as TextMetrics;
  x.textBaseline = line;
  const up = m.fontBoundingBoxAscent, down = m.fontBoundingBoxDescent;
  if (!size || !(up + down > 0)) return 0;
  const name = (family?.[1] ?? family?.[2] ?? family?.[3] ?? '').trim().toLowerCase();
  const share = (globalThis as unknown as Record<symbol, Map<string, number> | undefined>)[LINES]?.get(name) ?? up / (up + down);
  if (line === 'middle') return (share - .5) * size - (up - down) / 2;
  if (line === 'top') return share * size - up;
  if (line === 'hanging') return -.2 * up;
  return (share - 1) * size + down;
}

let probe: Offscreen | undefined;
const inks = new Map<string, [above: number, below: number] | undefined>();
/**
 * How far the ink of a text reaches above and below its baseline, as parts of the font size. Safari answers 0 where that
 * is negative (a quote mark ends above the baseline), so then the pixels are read, once for every text and font.
 */
function ink(font: string, text: string) {
  const plain = font.replace(/([\d.]+)px/, '100px'), key = `${plain} ${text}`;
  if (inks.has(key)) return inks.get(key);
  if (inks.size > 500) inks.clear();
  const W = 400, H = 300, base = 180;
  probe ??= new globalThis.OffscreenCanvas(W, H).getContext('2d', { willReadFrequently: true })!;
  probe.clearRect(0, 0, W, H);
  probe.font = plain; probe.fillText(text, 40, base, W - 80);
  const { data } = probe.getImageData(0, 0, W, H);
  let top = 3, end = data.length - 1;
  while (top < data.length && data[top]! < 128) top += 4;
  while (end > top && data[end]! < 128) end -= 4;
  const found: [number, number] | undefined = top < data.length ? [(base - Math.floor(top / 4 / W)) / 100, (Math.floor(end / 4 / W) + 1 - base) / 100] : undefined;
  inks.set(key, found);
  return found;
}

// ---------------------------------------------------------------- filters

type Step = { kind: 'blur'; size: number } | { kind: 'shadow'; x: number; y: number; size: number; color: string } | { kind: 'fade'; by: number } | { kind: 'dim'; by: number } | { kind: 'color'; matrix: number[] };
const amount = (text: string) => { const n = text.trim() ? parseFloat(text) : 1; return Number.isFinite(n) ? Math.max(0, text.includes('%') ? n / 100 : n) : 1; };
const turn = (text: string) => (parseFloat(text) || 0) * (text.includes('turn') ? 2 * Math.PI : text.includes('rad') ? 1 : Math.PI / 180);
/** Rows of a colour matrix that mixes each channel with the brightness of the pixel (saturate, grayscale). */
const towardsGray = (s: number) => [.213, .715, .072].flatMap((_, row) => [.213, .715, .072].map((w, col) => w * (1 - s) + (row === col ? s : 0)).concat(0));
function colorStep(name: string, text: string): Step | undefined {
  const k = amount(text), part = Math.min(1, k);
  const each = (scale: number, add: number): Step => ({ kind: 'color', matrix: [scale, 0, 0, add, 0, scale, 0, add, 0, 0, scale, add] });
  if (name === 'opacity') return { kind: 'fade', by: part };
  if (name === 'brightness') return k <= 1 ? { kind: 'dim', by: 1 - k } : each(k, 0);
  if (name === 'contrast') return each(k, (1 - k) / 2);
  if (name === 'invert') return each(1 - 2 * part, part);
  if (name === 'saturate') return { kind: 'color', matrix: towardsGray(k) };
  if (name === 'grayscale') return { kind: 'color', matrix: towardsGray(1 - part) };
  if (name === 'sepia') {
    const full = [.393, .769, .189, 0, .349, .686, .168, 0, .272, .534, .131, 0], plain = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
    return { kind: 'color', matrix: full.map((v, i) => v * part + plain[i]! * (1 - part)) };
  }
  if (name === 'hue-rotate') {
    const c = Math.cos(turn(text)), s = Math.sin(turn(text));
    return { kind: 'color', matrix: [
      .213 + c * .787 - s * .213, .715 - c * .715 - s * .715, .072 - c * .072 + s * .928, 0,
      .213 - c * .213 + s * .143, .715 + c * .285 + s * .14, .072 - c * .072 - s * .283, 0,
      .213 - c * .213 - s * .787, .715 - c * .715 + s * .715, .072 + c * .928 + s * .072, 0] };
  }
  return undefined;
}
/** The steps of a CSS filter, or undefined when it holds something else: such a value leaves the filter as it was. */
export function parseFilter(value: string): Step[] | undefined {
  const steps: Step[] = [];
  const rest = value.replace(/([a-z-]+)\(((?:[^()]|\([^()]*\))*)\)/gi, (_, called: string, text: string) => {
    const name = called.toLowerCase();
    if (name === 'blur') { const size = parseFloat(text) || 0; if (size > 0) steps.push({ kind: 'blur', size }); return ''; }
    if (name === 'drop-shadow') {
      const lengths: number[] = [];
      const color = text.replace(/\([^()]*\)|#[\da-f]+|(?<![\w.])(-?[\d.]+(?:e[-+]?\d+)?)(?:px)?(?![\w.%])/gi, (all, n: string | undefined) => { if (n === undefined) return all; lengths.push(Number(n)); return ''; }).trim();
      steps.push({ kind: 'shadow', x: lengths[0] ?? 0, y: lengths[1] ?? 0, size: lengths[2] ?? 0, color: color || '#000' });
      return '';
    }
    const step = colorStep(name, text);
    if (!step) return 'unknown';
    steps.push(step);
    return '';
  }).trim();
  return !rest || rest === 'none' ? steps : undefined;
}
/** Change the colours of RGBA pixels in place. */
export function recolor(data: Uint8ClampedArray, m: readonly number[]) {
  const [a, b, c, d, e, f, g, h, i, j, k, l] = m as [number, number, number, number, number, number, number, number, number, number, number, number];
  for (let p = 0; p < data.length; p += 4) {
    if (!data[p + 3]) continue;
    const red = data[p]!, green = data[p + 1]!, blue = data[p + 2]!;
    data[p] = a * red + b * green + c * blue + d * 255;
    data[p + 1] = e * red + f * green + g * blue + h * 255;
    data[p + 2] = i * red + j * green + k * blue + l * 255;
  }
}

/** Everything that decides how a shape or a letter is drawn, apart from what happens when it lands on the canvas. */
const LOOK = ['fillStyle', 'strokeStyle', 'lineWidth', 'lineCap', 'lineJoin', 'miterLimit', 'lineDashOffset', 'font', 'textAlign', 'textBaseline', 'direction', 'letterSpacing', 'wordSpacing', 'imageSmoothingEnabled', 'imageSmoothingQuality'] as const;
const PATH = ['closePath', 'moveTo', 'lineTo', 'quadraticCurveTo', 'bezierCurveTo', 'arcTo', 'arc', 'ellipse', 'rect', 'roundRect'] as const;
const MOVES = ['setTransform', 'resetTransform', 'transform', 'translate', 'scale', 'rotate'] as const;
const DRAWS = ['fill', 'stroke', 'fillRect', 'strokeRect', 'fillText', 'strokeText', 'drawImage'] as const;
type Point = [x: number, y: number];
const box = (x: number, y: number, w: number, h: number): Point[] => [[x, y], [x + w, y], [x, y + h], [x + w, y + h]];
/** Points that surround one step of a path. */
function around(name: string, a: number[]): Point[] {
  const [x = 0, y = 0, p = 0, q = 0] = a;
  if (name === 'arc') return box(x - p, y - p, 2 * p, 2 * p);
  if (name === 'ellipse') { const r = Math.max(p, q); return box(x - r, y - r, 2 * r, 2 * r); }
  if (name === 'rect' || name === 'roundRect') return box(x, y, p, q);
  const points: Point[] = [];
  for (let i = 0; i + 1 < (name === 'arcTo' ? 4 : a.length); i += 2) points.push([a[i]!, a[i + 1]!]);
  return points;
}

/** Shared by every copy of this file on the page, like the font lines. */
const STARTED = Symbol.for('mografy.filtersStarted'), EVEN = Symbol.for('mografy.evenCanvas');
/** Goes up whenever a context gets its first filter. A path begun before that was not recorded, so draw that frame again. */
export const filtersStarted = () => page[STARTED] ?? 0;

function addFilter(x: Native, own: (name: string, value: unknown) => void, native: (name: string) => Method) {
  let value = 'none', steps: Step[] = [], active = false;
  let saved: { value: string; steps: Step[] }[] = [];
  let path: { name: string; args: unknown[]; at: DOMMatrix }[] = [], at: DOMMatrix | undefined;

  const paint = (name: string, args: unknown[]) => {
    const now = x.getTransform(), scale = Math.sqrt(Math.abs(now.a * now.d - now.b * now.c)), n = args as number[];
    // How far the filter spreads, and the pixels the drawing can touch.
    const reach = Math.ceil(steps.reduce((sum, s) => sum + (s.kind === 'blur' ? s.size * 3 : s.kind === 'shadow' ? s.size * 3 + Math.max(Math.abs(s.x), Math.abs(s.y)) : 0), 0)) + 2;
    const ownPath = typeof args[0] !== 'object';
    let points: Point[] | undefined, grow = 0;
    const place = (list: Point[], m: DOMMatrix) => list.map(([px, py]): Point => [m.a * px + m.c * py + m.e, m.b * px + m.d * py + m.f]);
    if (name === 'fillRect' || name === 'strokeRect') points = place(box(n[0]!, n[1]!, n[2]!, n[3]!), now);
    else if (name === 'drawImage') {
      const image = args[0] as { width?: number; height?: number }, wide = args.length >= 9 ? 5 : 1;
      const w = n[wide + 2] ?? image.width, h = n[wide + 3] ?? image.height;
      if (typeof w === 'number' && typeof h === 'number') points = place(box(n[wide]!, n[wide + 1]!, w, h), now);
    } else if (name === 'fillText' || name === 'strokeText') {
      const m = native('measureText').call(x, args[0]) as TextMetrics, size = Number(/([\d.]+)px/.exec(x.font)?.[1] ?? 16);
      points = place(box(n[1]! - m.width - size, n[2]! - size * 2, m.width * 2 + size * 2, size * 4), now);
    } else if (ownPath) points = path.flatMap(p => place(around(p.name, p.args as number[]), p.at));
    if (name.startsWith('stroke')) grow = x.lineWidth / 2 * (x.lineJoin === 'miter' ? Math.min(10, x.miterLimit) : 1.5) * scale;
    const { width, height } = x.canvas;
    let left = -reach, top = -reach, right = width + reach, bottom = height + reach;
    if (points) {
      if (!points.length) return;
      left = Math.max(left, Math.floor(Math.min(...points.map(p => p[0])) - grow - reach)); right = Math.min(right, Math.ceil(Math.max(...points.map(p => p[0])) + grow + reach));
      top = Math.max(top, Math.floor(Math.min(...points.map(p => p[1])) - grow - reach)); bottom = Math.min(bottom, Math.ceil(Math.max(...points.map(p => p[1])) + grow + reach));
    }
    if (!(right > left && bottom > top)) return;
    // Sizes in steps, so a word that grows from frame to frame keeps its buffers.
    const w = Math.ceil((right - left) / 64) * 64, h = Math.ceil((bottom - top) / 64) * 64;
    let from = buffer('filter:0', w, h), f = from.getContext('2d')! as Offscreen;
    const copy = f as unknown as Record<string, unknown>, look = x as unknown as Record<string, unknown>;
    for (const key of LOOK) if (key in x) copy[key] = look[key];
    f.setLineDash(x.getLineDash());
    const put = (m: DOMMatrix) => f.setTransform(m.a, m.b, m.c, m.d, m.e - left, m.f - top);
    if ((name === 'fill' || name === 'stroke') && ownPath) for (const p of path) { put(p.at); (f[p.name as 'rect'] as Method)(...p.args); }
    put(now);
    // The copy is an even canvas too, so it puts text in the right place by itself.
    (f as unknown as Record<string, Method>)[name]!(...args);

    let fade = 1, turnOf = 1;
    const next = () => { const b = buffer(`filter:${turnOf}`, w, h); turnOf = 3 - turnOf; return b; };
    for (const step of steps) {
      if (step.kind === 'fade') { fade *= step.by; continue; }
      if (step.kind === 'blur' || step.kind === 'shadow') {
        const b = next(), c = b.getContext('2d')!;
        if (step.kind === 'shadow') {
          if (step.size > .05) drawBlurred(c, from, step.size); else c.drawImage(from, 0, 0);
          c.globalCompositeOperation = 'source-in'; c.fillStyle = step.color; c.fillRect(0, 0, w, h);
          const both = next(), d = both.getContext('2d')!;
          d.drawImage(b, step.x, step.y); d.drawImage(from, 0, 0);
          from = both; f = d;
        } else { drawBlurred(c, from, step.size); from = b; f = c; }
        continue;
      }
      f.setTransform(1, 0, 0, 1, 0, 0); f.globalAlpha = 1;
      if (step.kind === 'dim') { f.globalCompositeOperation = 'source-atop'; f.fillStyle = `rgba(0,0,0,${step.by})`; f.fillRect(0, 0, w, h); f.globalCompositeOperation = 'source-over'; }
      else { const pixels = f.getImageData(0, 0, w, h); recolor(pixels.data, step.matrix); f.putImageData(pixels, 0, 0); }
    }
    native('save').call(x);
    native('setTransform').call(x, 1, 0, 0, 1, 0, 0);
    x.globalAlpha *= fade;
    native('drawImage').call(x, from, left, top);
    native('restore').call(x);
  };

  const start = () => {
    active = true; page[STARTED] = filtersStarted() + 1;
    for (const name of DRAWS) {
      const draw = (x as unknown as Record<string, Method>)[name]!;
      own(name, (...args: unknown[]) => { if (steps.length) paint(name, args); else draw.call(x, ...args); });
    }
    own('beginPath', () => { path = []; native('beginPath').call(x); });
    for (const name of PATH) own(name, (...args: unknown[]) => { path.push({ name, args, at: at ??= x.getTransform() }); native(name).call(x, ...args); });
    for (const name of MOVES) own(name, (...args: unknown[]) => { at = undefined; native(name).call(x, ...args); });
    own('save', () => { saved.push({ value, steps }); native('save').call(x); });
    // A state saved before the first filter had none.
    own('restore', () => { ({ value, steps } = saved.pop() ?? { value: 'none', steps: [] }); at = undefined; native('restore').call(x); });
    own('reset', () => { value = 'none'; steps = []; saved = []; path = []; at = undefined; native('reset').call(x); });
  };
  Object.defineProperty(x, 'filter', {
    configurable: true, enumerable: true,
    get: () => value,
    set(next: unknown) {
      const parsed = parseFilter(String(next));
      if (!parsed) return;
      if (parsed.length && !active) start();
      steps = parsed; value = String(next) || 'none';
    },
  });
}

/** This browser draws films as Chrome does. */
export const isEven = () => !gaps().filter && !gaps().lines;
/** Make this 2D context draw filters and place text as Chrome does. Returns it. */
export function evenCanvas<T extends Native>(x: T): T {
  const { filter, lines } = gaps();
  if (!filter && !lines || EVEN in x) return x;
  Object.defineProperty(x, EVEN, { value: true });
  const proto = Object.getPrototypeOf(x) as Record<string, Method>;
  const native = (name: string) => proto[name]!;
  const own = (name: string, value: unknown) => Object.defineProperty(x, name, { configurable: true, writable: true, value });
  if (lines) {
    const measure = native('measureText');
    for (const name of ['fillText', 'strokeText'] as const) {
      own(name, (text: string, px: number, py: number, ...rest: unknown[]) => { native(name).call(x, text, px, py + lineShift(x, measure), ...rest); });
    }
    own('measureText', (text: string) => {
      const line = x.textBaseline, shift = lineShift(x, measure), font = x.font;
      const m = measure.call(x, text) as TextMetrics;
      x.textBaseline = 'alphabetic';
      const plain = measure.call(x, text) as TextMetrics;
      x.textBaseline = line;
      const flat = plain.actualBoundingBoxDescent === 0 || plain.actualBoundingBoxAscent === 0;
      if (!shift && !flat) return m;
      const out: Record<string, number> = {};
      for (const key in m) out[key] = (m as unknown as Record<string, number>)[key]! + (/Ascent$|Baseline$/.test(key) ? -shift : /Descent$/.test(key) ? shift : 0);
      if (flat && m.width) {
        // Asked for by few scenes, so only then looked up.
        const size = Number(/([\d.]+)px/.exec(font)?.[1] ?? 0), up = out.actualBoundingBoxAscent!, down = out.actualBoundingBoxDescent!;
        Object.defineProperties(out, {
          actualBoundingBoxAscent: { enumerable: true, get: () => plain.actualBoundingBoxAscent === 0 ? up + (ink(font, text)?.[0] ?? 0) * size : up },
          actualBoundingBoxDescent: { enumerable: true, get: () => plain.actualBoundingBoxDescent === 0 ? down + (ink(font, text)?.[1] ?? 0) * size : down },
        });
      }
      return out;
    });
  }
  if (filter) addFilter(x, own, native);
  return x;
}
