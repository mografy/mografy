// Safari's canvas differs from Chrome's in three ways that change how a film looks: it has no `ctx.filter`; its text
// baselines other than 'alphabetic' sit elsewhere, so text centred with 'middle' lands up to 15 % of its size off; and
// text with a shadow (all glowing and blurred text) does not fade with `globalAlpha`.
// `evenCanvas` makes one context draw all of it the way Chrome does. Films are made and exported in Chrome, so there it does
// nothing at all. Only the context it is given changes, never the page's own canvases.
import { buffer, drawBlurred } from './film.js';
import { hasStandIns, standIn } from './stand-ins.js';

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
  // Every other browser has `ctx.filter`, so one without it is Safari. Should it get one, older rules for text still show:
  // it hung text from the very top of the font, others from 80 % of it. Newer versions have yet other places for text, so
  // the place itself is always measured (`lineShift`).
  const m = x.measureText('x');
  return missing = { filter, lines: filter || (m.fontBoundingBoxAscent > 0 && m.hangingBaseline === m.fontBoundingBoxAscent) };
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
  const up = m.fontBoundingBoxAscent, down = m.fontBoundingBoxDescent, own = up - (measure.call(x, 'x') as TextMetrics).fontBoundingBoxAscent;
  if (!size || !(up + down > 0)) return 0;
  const name = (family?.[1] ?? family?.[2] ?? family?.[3] ?? '').trim().toLowerCase();
  const share = (globalThis as unknown as Record<symbol, Map<string, number> | undefined>)[LINES]?.get(name) ?? up / (up + down);
  return (line === 'middle' ? (share - .5) * size : line === 'top' ? share * size : line === 'hanging' ? .8 * up : (share - 1) * size) - own;
}

/**
 * With letter spacing Chrome turns off the joined and adapted letters of a font; Safari leaves them on, so a dash beside
 * a number sits higher there. Every font of a film is therefore added twice in Safari, the second time without them.
 */
const SPACED = ' (spaced)';
export async function addFont({ document: { fonts }, FontFace }: typeof globalThis, family: string, source: string | BufferSource, look: FontFaceDescriptors): Promise<FontFace[]> {
  const faces = [new FontFace(family, source, look)];
  if (gaps().lines) faces.push(new FontFace(family + SPACED, source, { ...look, featureSettings: '"calt" 0, "liga" 0, "clig" 0' }));
  for (const face of await Promise.all(faces.map(f => f.load()))) fonts.add(face);
  return faces;
}
/** Run a native text call with the font for spaced letters where the text has letter spacing. */
function spaced<T>(x: Native, run: () => T): T {
  if (!('letterSpacing' in x) || !parseFloat(x.letterSpacing)) return run();
  const font = x.font, twin = font.replace(/(px(?:\/\S+)?\s+)(?:"([^"]+)"|'([^']+)'|([^,]+))/, (_, size: string, a?: string, b?: string, c?: string) => `${size}"${(a ?? b ?? c ?? '').trim()}${SPACED}", "${(a ?? b ?? c ?? '').trim()}"`);
  // A generic name must stay without quotes, and has no second font.
  if (/^(?:serif|sans-serif|monospace|cursive|fantasy|system-ui|ui-[a-z-]+|math|emoji)$/.test((/px(?:\/\S+)?\s+([^,]+)/.exec(font)?.[1] ?? '').trim())) return run();
  x.font = twin;
  try { return run(); } finally { x.font = font; }
}

let probe: Offscreen | undefined;
interface Ink { up: number; down: number; left: number; right: number }
const inks = new Map<string, Ink | undefined>();
/**
 * How far the ink of a text reaches above, below, left and right of where it is drawn, as parts of the font size. Safari
 * takes the letter's own space for ink (a quote mark ends above the baseline, most letters start right of their place and
 * end before the next one), so then the pixels are read, once for every text and font.
 */
function ink(font: string, text: string) {
  // Large, so that a quote mark set over half the frame still lands on its pixel.
  const E = 300;
  const plain = font.replace(/([\d.]+)px/, `${E}px`), key = `${plain} ${text}`;
  if (inks.has(key)) return inks.get(key);
  if (inks.size > 500) inks.clear();
  const W = E * 4, H = E * 3, left = E * .4, base = E * 1.8;
  probe ??= new globalThis.OffscreenCanvas(W, H).getContext('2d', { willReadFrequently: true })!;
  probe.clearRect(0, 0, W, H);
  // Only the start of a long text fits: the probe would press the rest together.
  probe.font = plain; probe.fillText(text, left, base);
  const { data } = probe.getImageData(0, 0, W, H);
  let top = H, bottom = -1, first = W, last = -1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (data[(y * W + x) * 4 + 3]! > 127) { top = Math.min(top, y); bottom = y; first = Math.min(first, x); last = Math.max(last, x); }
  const found = bottom < 0 ? undefined : { up: (base - top) / E, down: (bottom + 1 - base) / E, left: (left - first) / E, right: (last + 1 - left) / E };
  inks.set(key, found);
  return found;
}
/** Text measures as Chrome gives them. Films measure text all the time and mostly want its width, so the rest is worked out when it is asked for. */
function measured(x: Native, measure: Method, text: string): TextMetrics {
  const m = measure.call(x, text) as TextMetrics, line = x.textBaseline, font = x.font, align = x.textAlign, size = Number(/([\d.]+)px/.exec(font)?.[1] ?? 0);
  const shift = lineShift(x, measure);
  let plain = m;
  if (line !== 'alphabetic') { x.textBaseline = 'alphabetic'; plain = measure.call(x, text) as TextMetrics; x.textBaseline = line; }
  // Where the text starts, left of the point it is drawn at.
  const spacing = 'letterSpacing' in x ? x.letterSpacing : '';
  const start = align === 'center' ? m.width / 2 : align === 'right' || align === 'end' ? m.width : 0, letters = [...text];
  const out: Record<string, number> = { width: m.width };
  for (const key in m) if (key !== 'width') Object.defineProperty(out, key, { enumerable: true, get() {
    const value = (m as unknown as Record<string, number>)[key]!;
    if (key === 'actualBoundingBoxAscent') return value - shift + (plain.actualBoundingBoxAscent === 0 ? (ink(font, text)?.up ?? 0) * size : 0);
    if (key === 'actualBoundingBoxDescent') return value + shift + (plain.actualBoundingBoxDescent === 0 ? (ink(font, text)?.down ?? 0) * size : 0);
    if (key === 'actualBoundingBoxLeft' && Math.abs(value - start) < .01) return start + (ink(font, letters[0] ?? '')?.left ?? 0) * size;
    // Safari may round the width it takes for the ink.
    if (key === 'actualBoundingBoxRight' && Math.abs(value + start - m.width) < 1) {
      const end = letters.at(-1) ?? '', edge = ink(font, end)?.right;
      if (edge === undefined) return value;
      const now = x.font, gap = 'letterSpacing' in x ? x.letterSpacing : '';
      x.font = font; if (gap) x.letterSpacing = spacing;
      const wide = (measure.call(x, end) as TextMetrics).width;
      x.font = now; if (gap) x.letterSpacing = gap;
      return m.width - start - wide + edge * size;
    }
    return /Ascent$|Baseline$/.test(key) ? value - shift : /Descent$/.test(key) ? value + shift : value;
  } });
  return out as unknown as TextMetrics;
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
const SHADOW = ['shadowColor', 'shadowBlur', 'shadowOffsetX', 'shadowOffsetY'] as const;
const PATH = ['closePath', 'moveTo', 'lineTo', 'quadraticCurveTo', 'bezierCurveTo', 'arcTo', 'arc', 'ellipse', 'rect', 'roundRect'] as const;
const MOVES = ['setTransform', 'resetTransform', 'transform', 'translate', 'scale', 'rotate'] as const;
const DRAWS = ['fill', 'stroke', 'fillRect', 'strokeRect', 'fillText', 'strokeText', 'drawImage'] as const;
type Point = [x: number, y: number];
const place = (list: Point[], m: DOMMatrix) => list.map(([x, y]): Point => [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f]);
const box = (x: number, y: number, w: number, h: number): Point[] => [[x, y], [x + w, y], [x, y + h], [x + w, y + h]];
/** Points that surround a text, with room for any alignment and accent. */
function aroundText(x: Native, measure: Method, args: unknown[]) {
  const [text, left, top] = args as [string, number, number], wide = (measure.call(x, text) as TextMetrics).width, size = Number(/([\d.]+)px/.exec(x.font)?.[1] ?? 16);
  return place(box(left - wide - size, top - size * 2, wide * 2 + size * 2, size * 4), x.getTransform());
}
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
    if (name === 'fillRect' || name === 'strokeRect') points = place(box(n[0]!, n[1]!, n[2]!, n[3]!), now);
    else if (name === 'drawImage') {
      const image = args[0] as { width?: number; height?: number }, wide = args.length >= 9 ? 5 : 1;
      const w = n[wide + 2] ?? image.width, h = n[wide + 3] ?? image.height;
      if (typeof w === 'number' && typeof h === 'number') points = place(box(n[wide]!, n[wide + 1]!, w, h), now);
    } else if (name === 'fillText' || name === 'strokeText') {
      points = aroundText(x, native('measureText'), args);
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

/** Text with a shadow at less than full `globalAlpha`: its shadow, made beside the canvas, is laid in first and then the text, both faded. */
function fadedText(x: Native, name: 'fillText' | 'strokeText', args: unknown[], native: (name: string) => Method) {
  const text = aroundText(x, native('measureText'), args), xs = text.map(p => p[0] + x.shadowOffsetX), ys = text.map(p => p[1] + x.shadowOffsetY), reach = x.shadowBlur * 1.5 + 2;
  const left = Math.max(0, Math.floor(Math.min(...xs) - reach)), right = Math.min(x.canvas.width, Math.ceil(Math.max(...xs) + reach)), top = Math.max(0, Math.floor(Math.min(...ys) - reach)), bottom = Math.min(x.canvas.height, Math.ceil(Math.max(...ys) + reach));
  native('save').call(x);
  if (right > left && bottom > top) {
    const w = Math.ceil((right - left) / 64) * 64, layer = buffer('faded', w, Math.ceil((bottom - top) / 64) * 64), f = layer.getContext('2d')!, m = x.getTransform();
    const copy = f as unknown as Record<string, unknown>, look = x as unknown as Record<string, unknown>;
    for (const key of [...LOOK, ...SHADOW]) if (key in x) copy[key] = look[key];
    f.setLineDash(x.getLineDash());
    // The letters stand left of the layer, only their shadow falls into it.
    const away = Math.ceil(Math.max(...xs) - Math.min(...xs) + Math.abs(x.shadowOffsetX) + w + reach * 2);
    f.shadowOffsetX = x.shadowOffsetX + away;
    f.setTransform(m.a, m.b, m.c, m.d, m.e - left - away, m.f - top);
    (copy[name] as Method)(...args);
    x.shadowColor = 'transparent';
    native('setTransform').call(x, 1, 0, 0, 1, 0, 0);
    native('drawImage').call(x, layer, left, top);
    native('setTransform').call(x, m.a, m.b, m.c, m.d, m.e, m.f);
  }
  x.shadowColor = 'transparent'; x.shadowBlur = x.shadowOffsetX = x.shadowOffsetY = 0;
  (x as unknown as Record<string, Method>)[name]!(...args);
  native('restore').call(x);
}
const clear = (color: string) => color === 'transparent' || /^rgba\(.*,\s*0(?:\.0+)?\)$/.test(color) || /^#[\da-f]{6}00$/i.test(color);

/** This browser draws films as Chrome does. */
export const isEven = () => !gaps().filter && !gaps().lines;
/** Make this 2D context draw filters and place text as Chrome does. Returns it. */
export function evenCanvas<T extends Native>(x: T): T {
  const { filter, lines } = gaps();
  if (EVEN in x) return x;
  if (hasStandIns()) standIn(x);
  if (!filter && !lines) return x;
  Object.defineProperty(x, EVEN, { value: true });
  const proto = Object.getPrototypeOf(x) as Record<string, Method>;
  const native = (name: string) => proto[name]!;
  const own = (name: string, value: unknown) => Object.defineProperty(x, name, { configurable: true, writable: true, value });
  if (lines) {
    const measure = native('measureText');
    for (const name of ['fillText', 'strokeText'] as const) {
      own(name, (text: string, px: number, py: number, ...rest: unknown[]) => {
        if (x.globalAlpha < 1 && (x.shadowBlur || x.shadowOffsetX || x.shadowOffsetY) && !clear(x.shadowColor)) { fadedText(x, name, [text, px, py, ...rest], native); return; }
        const shift = lineShift(x, measure);
        spaced(x, () => native(name).call(x, text, px, py + shift, ...rest));
      });
    }
    own('measureText', (text: string) => measured(x, measure, text));
  }
  if (filter) addFilter(x, own, native);
  return x;
}
