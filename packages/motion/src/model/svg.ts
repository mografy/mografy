// SVG → layers. Used for dropped or picked .svg files and for SVG text pasted from Figma ("Copy as SVG"),
// Illustrator or any icon set. Shapes become editable path layers in canvas coordinates; <g> becomes a
// group; linear and radial gradients become paint strings; text becomes a text layer; embedded images
// become image layers. Runs without a DOM, so it works in tests and on the server too.
import { formatColor, parseColor } from './color.ts';
import { blankDoc, orderLayers, uid } from './doc.ts';
import { applyM, contoursBounds, ellipseContours, fixWinding, multiply, polyContour, rectContours, transformContours, type Matrix, type Pt } from './geom.ts';
import { formatPaint, type Gradient, type Stop } from './paint.ts';
import { contoursToD, parsePath, type Contour } from './path.ts';
import { BLEND_MODES, DEFAULT_PROPS, type BlendMode, type Layer, type LineCap, type LineJoin, type MotionDoc, type Props } from './types.ts';

// ── A small XML reader ───────────────────────────────────────────────────────
export interface XNode { name: string; attrs: Record<string, string>; kids: XNode[]; text: string }

const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decode = (s: string) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) =>
  e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : ENT[e.toLowerCase()] ?? m);

export function parseXml(src: string): XNode {
  const root: XNode = { name: '#root', attrs: {}, kids: [], text: '' };
  const stack = [root];
  const re = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<![^>]*>|<\?[\s\S]*?\?>|<\/\s*([^\s>]+)\s*>|<([^\s/>]+)((?:\s+[^\s=/>]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*(\/?)>|([^<]+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    const top = stack[stack.length - 1]!;
    if (m[1] !== undefined) top.text += m[1];
    else if (m[2]) { const name = m[2].replace(/^.*:/, ''); for (let i = stack.length - 1; i > 0; i--) if (stack[i]!.name === name) { stack.length = i; break; } }
    else if (m[3]) {
      const attrs: Record<string, string> = {};
      const ar = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
      let a: RegExpExecArray | null;
      while ((a = ar.exec(m[4] ?? ''))) attrs[a[1]!] = decode(a[2] ?? a[3] ?? a[4] ?? '');
      const node: XNode = { name: m[3].replace(/^.*:/, ''), attrs, kids: [], text: '' };
      top.kids.push(node);
      if (!m[5]) stack.push(node);
    } else if (m[6] !== undefined) top.text += decode(m[6]);
  }
  return root;
}

// ── Colours, lengths, transforms ─────────────────────────────────────────────
const NAMED: Record<string, string> = {
  black: '#000000', white: '#ffffff', red: '#ff0000', green: '#008000', blue: '#0000ff', yellow: '#ffff00', cyan: '#00ffff', aqua: '#00ffff',
  magenta: '#ff00ff', fuchsia: '#ff00ff', gray: '#808080', grey: '#808080', silver: '#c0c0c0', maroon: '#800000', olive: '#808000', lime: '#00ff00',
  navy: '#000080', purple: '#800080', teal: '#008080', orange: '#ffa500', pink: '#ffc0cb', brown: '#a52a2a', gold: '#ffd700', indigo: '#4b0082',
  violet: '#ee82ee', coral: '#ff7f50', salmon: '#fa8072', tomato: '#ff6347', crimson: '#dc143c', darkgray: '#a9a9a9', lightgray: '#d3d3d3',
  whitesmoke: '#f5f5f5', transparent: 'transparent',
};

/** Any CSS colour SVG files use → '#rrggbb(aa)'; `alpha` multiplies its opacity. */
export function cssColor(c: string, alpha = 1): string {
  let s = c.trim().toLowerCase();
  if (!s || s === 'none' || s === 'transparent') return 'transparent';
  if (NAMED[s]) s = NAMED[s]!;
  let rgba: [number, number, number, number];
  const fn = /^(rgba?|hsla?)\(([^)]*)\)$/.exec(s);
  if (fn) {
    const parts = fn[2]!.split(/[\s,/]+/).filter(Boolean);
    const v = (i: number, max: number) => { const p = parts[i] ?? '0'; return p.endsWith('%') ? parseFloat(p) / 100 : parseFloat(p) / max; };
    if (fn[1]!.startsWith('rgb')) rgba = [v(0, 255), v(1, 255), v(2, 255), parts[3] !== undefined ? v(3, 1) : 1];
    else {
      const h = (parseFloat(parts[0] ?? '0') % 360) / 360, sat = v(1, 100), l = v(2, 100);
      const q = l < 0.5 ? l * (1 + sat) : l + sat - l * sat, p = 2 * l - q;
      const hue = (t: number) => { t = (t + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; };
      rgba = [hue(h + 1 / 3), hue(h), hue(h - 1 / 3), parts[3] !== undefined ? v(3, 1) : 1];
    }
  } else if (s.startsWith('#')) rgba = parseColor(s);
  else return '#000000';
  rgba[3] *= alpha;
  return formatColor(rgba);
}

const num = (s: string | undefined, d = 0, ref = 100) => {
  if (s === undefined || s === '') return d;
  const v = parseFloat(s);
  if (!Number.isFinite(v)) return d;
  return s.trim().endsWith('%') ? (v / 100) * ref : v;
};

export function parseTransform(s: string | undefined): Matrix {
  let m: Matrix = [1, 0, 0, 1, 0, 0];
  if (!s) return m;
  const re = /(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^)]*)\)/g;
  let t: RegExpExecArray | null;
  while ((t = re.exec(s))) {
    const a = t[2]!.split(/[\s,]+/).filter(Boolean).map(Number);
    let n: Matrix = [1, 0, 0, 1, 0, 0];
    switch (t[1]) {
      case 'matrix': if (a.length === 6) n = a as Matrix; break;
      case 'translate': n = [1, 0, 0, 1, a[0] ?? 0, a[1] ?? 0]; break;
      case 'scale': n = [a[0] ?? 1, 0, 0, a[1] ?? a[0] ?? 1, 0, 0]; break;
      case 'rotate': {
        const r = ((a[0] ?? 0) * Math.PI) / 180, c = Math.cos(r), sn = Math.sin(r), cx = a[1] ?? 0, cy = a[2] ?? 0;
        n = multiply(multiply([1, 0, 0, 1, cx, cy], [c, sn, -sn, c, 0, 0]), [1, 0, 0, 1, -cx, -cy]);
        break;
      }
      case 'skewX': n = [1, 0, Math.tan(((a[0] ?? 0) * Math.PI) / 180), 1, 0, 0]; break;
      case 'skewY': n = [1, Math.tan(((a[0] ?? 0) * Math.PI) / 180), 0, 1, 0, 0]; break;
    }
    m = multiply(m, n);
  }
  return m;
}

// ── Styles: attributes, style="", and simple <style> rules ───────────────────
const INHERITED = ['fill', 'stroke', 'stroke-width', 'fill-opacity', 'stroke-opacity', 'fill-rule', 'stroke-linecap', 'stroke-linejoin', 'stroke-dasharray', 'stroke-dashoffset', 'font-family', 'font-size', 'font-weight', 'text-anchor', 'visibility', 'display'] as const;
const OWN = ['opacity', 'stop-color', 'stop-opacity', 'transform', 'mask', 'clip-path', 'filter', 'mix-blend-mode'] as const;
type Style = Record<string, string>;

function cssRules(root: XNode): Map<string, Style> {
  const rules = new Map<string, Style>();
  const walk = (n: XNode) => {
    if (n.name === 'style') {
      const css = n.text.replace(/\/\*[\s\S]*?\*\//g, '');
      for (const r of css.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
        const decl = parseDecl(r[2]!);
        for (const sel of r[1]!.split(',').map(x => x.trim()).filter(Boolean)) rules.set(sel, { ...(rules.get(sel) ?? {}), ...decl });
      }
    }
    n.kids.forEach(walk);
  };
  walk(root);
  return rules;
}
const parseDecl = (s: string): Style => Object.fromEntries(s.split(';').map(d => d.split(':')).filter(p => p.length >= 2).map(([k, ...v]) => [k!.trim().toLowerCase(), v.join(':').trim()]));

function ownStyle(n: XNode, rules: Map<string, Style>): Style {
  const st: Style = {};
  for (const k of [...INHERITED, ...OWN]) if (n.attrs[k] !== undefined) st[k] = n.attrs[k]!;
  const cls = (n.attrs.class ?? '').split(/\s+/).filter(Boolean);
  for (const sel of [n.name, ...cls.map(c => '.' + c), ...cls.map(c => n.name + '.' + c), n.attrs.id ? '#' + n.attrs.id : '']) if (sel && rules.has(sel)) Object.assign(st, rules.get(sel));
  if (n.attrs.style) Object.assign(st, parseDecl(n.attrs.style));
  return st;
}

// ── Gradients ────────────────────────────────────────────────────────────────
interface GradDef { type: 'linear' | 'radial'; attrs: Record<string, string>; stops: Stop[]; units: 'box' | 'user'; m: Matrix }

function gradients(root: XNode, rules: Map<string, Style>): Map<string, GradDef> {
  const raw = new Map<string, XNode>();
  const walk = (n: XNode) => { if ((n.name === 'linearGradient' || n.name === 'radialGradient') && n.attrs.id) raw.set(n.attrs.id, n); n.kids.forEach(walk); };
  walk(root);
  const out = new Map<string, GradDef>();
  const resolve = (id: string, depth = 0): GradDef | null => {
    if (out.has(id)) return out.get(id)!;
    const n = raw.get(id);
    if (!n || depth > 8) return null;
    const href = (n.attrs.href ?? n.attrs['xlink:href'] ?? '').replace(/^#/, '');
    const base = href ? resolve(href, depth + 1) : null;
    let stops: Stop[] = n.kids.filter(k => k.name === 'stop').map(k => {
      const st = ownStyle(k, rules);
      const off = k.attrs.offset ?? '0', at = Math.min(1, Math.max(0, off.endsWith('%') ? parseFloat(off) / 100 : parseFloat(off) || 0));
      return { at, color: cssColor(st['stop-color'] ?? '#000000', num(st['stop-opacity'], 1)) };
    });
    if (!stops.length && base) stops = base.stops;
    const attrs = { ...(base?.attrs ?? {}), ...n.attrs };
    const g: GradDef = {
      type: n.name === 'radialGradient' ? 'radial' : 'linear', attrs, stops,
      units: (attrs.gradientUnits ?? 'objectBoundingBox') === 'userSpaceOnUse' ? 'user' : 'box',
      m: n.attrs.gradientTransform ? parseTransform(n.attrs.gradientTransform) : base?.m ?? [1, 0, 0, 1, 0, 0],
    };
    out.set(id, g);
    return g;
  };
  for (const id of raw.keys()) resolve(id);
  return out;
}

/** A gradient on a shape: handles in the shape's box units (0..1), as paint strings use. */
function gradientPaint(g: GradDef, shapeM: Matrix, box: { x: number; y: number; w: number; h: number }, local: { x: number; y: number; w: number; h: number }, alpha: number): string {
  const stops = g.stops.length ? g.stops : [{ at: 0, color: '#000000' }];
  const A = g.attrs;
  let a: Pt, b: Pt;
  if (g.type === 'linear') {
    a = [num(A.x1, 0, 1), num(A.y1, 0, 1)]; b = [num(A.x2, 1, 1), num(A.y2, 0, 1)];
    if (g.units === 'user') { a = [num(A.x1, 0, local.w), num(A.y1, 0, local.h)]; b = [num(A.x2, local.w, local.w), num(A.y2, 0, local.h)]; }
  } else {
    const cx = num(A.cx, 0.5, 1), cy = num(A.cy, 0.5, 1), r = num(A.r, 0.5, 1);
    a = g.units === 'user' ? [num(A.cx, local.w / 2, local.w), num(A.cy, local.h / 2, local.h)] : [cx, cy];
    b = g.units === 'user' ? [a[0] + num(A.r, local.w / 2, local.w), a[1]] : [cx + r, cy];
  }
  // Into canvas space: box units go through the shape's own box, user units through the shape's matrix.
  const toCanvas = (p: Pt): Pt => {
    const q = applyM(g.m, p[0], p[1]);
    if (g.units === 'box') return applyM(shapeM, local.x + q[0] * local.w, local.y + q[1] * local.h);
    return applyM(shapeM, q[0], q[1]);
  };
  const ca = toCanvas(a), cb = toCanvas(b);
  const f = (p: Pt): [number, number] => [box.w ? (p[0] - box.x) / box.w : 0.5, box.h ? (p[1] - box.y) / box.h : 0.5];
  const grad: Gradient = { type: g.type, a: f(ca), b: f(cb), stops: stops.map(s => ({ at: s.at, color: alpha < 1 ? cssColor(s.color, alpha) : s.color })) };
  return formatPaint(grad);
}

// ── Import ───────────────────────────────────────────────────────────────────
export interface SvgImport {
  /** Layers in canvas coordinates, bottom first, with groups after their layers. */
  layers: Layer[];
  /** The drawing's own size (viewBox or width/height). */
  width: number; height: number;
  /** Elements that could not be brought in (filters, masks, patterns…), by tag name. */
  skipped: string[];
}

export interface SvgOptions {
  /** Where the drawing's top-left goes, and how large it may be (it is scaled down to fit, never up). */
  x?: number; y?: number; maxW?: number; maxH?: number;
  /** Name of the group that holds everything (when there is more than one layer). */
  name?: string;
}

export const looksLikeSvg = (s: string) => /^\s*(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*(<!DOCTYPE[^>]*>\s*)?<svg[\s>]/i.test(s);

export function importSvg(src: string, opt: SvgOptions = {}): SvgImport {
  const doc = parseXml(src);
  const svg = findFirst(doc, 'svg');
  if (!svg) throw new Error('This is not an SVG file');
  const rules = cssRules(doc), grads = gradients(doc, rules), byId = new Map<string, XNode>();
  const index = (n: XNode) => { if (n.attrs.id) byId.set(n.attrs.id, n); n.kids.forEach(index); };
  index(doc);

  const vb = (svg.attrs.viewBox ?? '').split(/[\s,]+/).map(Number);
  const hasVb = vb.length === 4 && vb.every(Number.isFinite) && vb[2]! > 0 && vb[3]! > 0;
  const width = num(svg.attrs.width, hasVb ? vb[2]! : 300), height = num(svg.attrs.height, hasVb ? vb[3]! : 150);
  const vw = hasVb ? vb[2]! : width, vh = hasVb ? vb[3]! : height;
  const fit = Math.min(1, (opt.maxW ?? Infinity) / width, (opt.maxH ?? Infinity) / height);
  // viewBox → drawing size (uniform, centred, as preserveAspectRatio's default does) → canvas.
  const k = Math.min(width / vw, height / vh) * fit;
  const root: Matrix = [k, 0, 0, k, (opt.x ?? 0) + ((width * fit) - vw * k) / 2 - (hasVb ? vb[0]! * k : 0), (opt.y ?? 0) + ((height * fit) - vh * k) / 2 - (hasVb ? vb[1]! * k : 0)];

  const out: Layer[] = [], skipped = new Set<string>();
  const r2 = (v: number) => Math.round(v * 100) / 100;

  const visit = (n: XNode, m: Matrix, inh: Style, parent: string | undefined, depth: number): number => {
    if (depth > 40) return 0;
    const own = ownStyle(n, rules);
    const st: Style = { ...inh };
    for (const k of INHERITED) if (own[k] !== undefined && own[k] !== 'inherit') st[k] = own[k]!;
    if (st.display === 'none' || st.visibility === 'hidden') return 0;
    const mm = multiply(m, parseTransform(own.transform));
    const opacity = num(own.opacity, 1);
    const clipRef = /^url\(\s*["']?#([^"')\s]+)/.exec(own['clip-path'] ?? '')?.[1];
    const clipNode = clipRef && (n.name === 'g') ? byId.get(clipRef) : undefined;
    if (own.mask || (own['clip-path'] && !(clipNode && clipNode.name === 'clipPath'))) skipped.add(own.mask ? 'mask' : 'clip-path');
    if (own.filter) skipped.add('filter');
    const blend = blendOf(own['mix-blend-mode']);
    const extras = (from: number) => {
      // The layer this element became is the last one made for it (a group comes after its layers).
      const l = out.length > from ? out[out.length - 1]! : undefined;
      if (!l) return;
      if (blend) l.blend = blend;
      const sh = (n.attrs['data-shadow'] ?? '').match(/^(\S+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+([\d.]+)$/);
      if (sh && l.kind !== 'group') { l.base.shadow = cssColor(sh[1]!); l.base.shadowX = r2(+sh[2]!); l.base.shadowY = r2(+sh[3]!); l.base.shadowBlur = r2(+sh[4]!); }
    };
    const from = out.length;

    switch (n.name) {
      case 'svg': case 'g': case 'a': case 'switch': {
        if (n !== svg && n.name === 'svg') skipped.add('nested svg');
        const gid = uid('l'), before = out.length;
        let count = 0;
        for (const kid of n.kids) count += visit(kid, mm, st, n === svg ? parent : gid, depth + 1);
        if (n === svg) return count;
        const made = out.slice(before).filter(l => l.parent === gid);
        if (made.length === 0) return 0;
        // clip-path on a group: the clip's outline becomes a mask layer under the group's layers.
        let clipped = false;
        if (clipNode && clipNode.name === 'clipPath') {
          const cm = multiply(mm, parseTransform(clipNode.attrs.transform));
          const cs = clipNode.kids.flatMap(k => { const c = shapeContours(k); return c ? transformContours(c, multiply(cm, parseTransform(k.attrs.transform))) : []; });
          const b = contoursBounds(cs);
          if (b && b.w > 0 && b.h > 0) {
            const rel = cs.map(c => ({ ...c, start: [c.start[0] - b.x, c.start[1] - b.y] as [number, number], segs: c.segs.map(sg => sg.map((v, i) => v - (i % 2 ? b.y : b.x)) as Contour['segs'][number]) }));
            out.splice(before, 0, { id: uid('l'), name: 'Mask', kind: 'path', mask: true, base: { ...DEFAULT_PROPS, x: r2(b.x), y: r2(b.y), w: r2(b.w), h: r2(b.h), fill: '#000000' }, path: { d: contoursToD(rel), vw: r2(b.w), vh: r2(b.h) }, parent: gid });
            clipped = true;
          }
        }
        if (made.length === 1 && opacity === 1 && !clipped && !blend) { made[0]!.parent = parent; return 1; }
        out.push({ id: gid, name: label(n, 'Group'), kind: 'group', base: { ...DEFAULT_PROPS, opacity, fill: 'transparent' }, ...(parent ? { parent } : {}), ...(blend ? { blend } : {}) });
        return 1;
      }
      case 'defs': case 'style': case 'title': case 'desc': case 'metadata': case 'linearGradient': case 'radialGradient': case 'clipPath': case 'mask': case 'symbol': case 'marker': case 'pattern': case 'filter':
        return 0;
      case 'use': {
        const ref = byId.get((n.attrs.href ?? n.attrs['xlink:href'] ?? '').replace(/^#/, ''));
        if (!ref) return 0;
        const t = multiply(mm, [1, 0, 0, 1, num(n.attrs.x), num(n.attrs.y)]);
        if (ref.name === 'symbol') return ref.kids.reduce((c, kid) => c + visit(kid, t, st, parent, depth + 1), 0);
        return visit(ref, t, st, parent, depth + 1);
      }
      case 'text': { const c = text(n, mm, st, opacity, parent); extras(from); return c; }
      case 'image': { const c = image(n, mm, opacity, parent); extras(from); return c; }
      default: {
        const cs = shapeContours(n);
        if (!cs) { if (!['tspan', 'foreignObject'].includes(n.name)) skipped.add(n.name); return 0; }
        if (!cs.length) return 0;
        const c = shape(n, cs, mm, st, opacity, parent);
        extras(from);
        return c;
      }
    }
  };

  const paintOf = (v: string | undefined, alpha: number, m: Matrix, box: { x: number; y: number; w: number; h: number }, local: { x: number; y: number; w: number; h: number }): string => {
    if (v === undefined) return '#000000';
    const s = v.trim();
    const u = /^url\(\s*['"]?#([^'")\s]+)['"]?\s*\)/.exec(s);
    if (u) {
      const g = grads.get(u[1]!);
      if (g) return gradientPaint(g, m, box, local, alpha);
      skipped.add('pattern');
      const fallback = s.slice(u[0].length).trim();
      return fallback ? cssColor(fallback, alpha) : 'transparent';
    }
    if (s === 'currentColor') return cssColor('#000000', alpha);
    return cssColor(s, alpha);
  };

  function shape(n: XNode, local: Contour[], m: Matrix, st: Style, opacity: number, parent: string | undefined): number {
    let cs = transformContours(local, m);
    if (st['fill-rule'] === 'evenodd') cs = fixWinding(cs);
    const b = contoursBounds(cs), lb = contoursBounds(local);
    if (!b || !lb) return 0;
    const w = Math.max(b.w, 0.01), h = Math.max(b.h, 0.01);
    const rel = cs.map(c => ({ ...c, start: [c.start[0] - b.x, c.start[1] - b.y] as [number, number], segs: c.segs.map(s => s.map((v, i) => v - (i % 2 ? b.y : b.x)) as Contour['segs'][number]) }));
    const box = { x: b.x, y: b.y, w, h };
    const fill = paintOf(st.fill, num(st['fill-opacity'], 1), m, box, lb);
    const scale = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1;
    const sw = st.stroke && st.stroke !== 'none' ? num(st['stroke-width'], 1) * scale : 0;
    const stroke = sw > 0 ? paintOf(st.stroke, num(st['stroke-opacity'], 1), m, box, lb) : 'transparent';
    const dash = (st['stroke-dasharray'] ?? 'none').split(/[\s,]+/).map(Number).filter(Number.isFinite);
    const p: Props = { ...DEFAULT_PROPS, x: r2(b.x), y: r2(b.y), w: r2(w), h: r2(h), fill, stroke, strokeWidth: r2(sw), opacity };
    if (dash.length) { p.dash = r2((dash[0] ?? 0) * scale); p.gap = r2((dash[1] ?? dash[0] ?? 0) * scale); p.dashOffset = r2(num(st['stroke-dashoffset']) * scale); }
    const cap = st['stroke-linecap'] as LineCap | undefined, join = st['stroke-linejoin'] as LineJoin | undefined;
    out.push({
      id: uid('l'), name: label(n, NAME[n.name] ?? 'Path'), kind: 'path', base: p,
      path: { d: contoursToD(rel), vw: r2(w), vh: r2(h) },
      ...(parent ? { parent } : {}),
      ...(cap && cap !== 'butt' && ['round', 'square'].includes(cap) ? { cap } : {}),
      ...(join && ['round', 'bevel'].includes(join) ? { join } : {}),
    });
    return 1;
  }

  function text(n: XNode, m: Matrix, st: Style, opacity: number, parent: string | undefined): number {
    const content = (n.text + n.kids.map(k => k.text).join('')).replace(/\s+/g, ' ').trim();
    if (!content) return 0;
    const tspan = n.kids.find(k => k.name === 'tspan');
    const scale = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1;
    const size = num(st['font-size'], 16) * scale;
    const x = num(n.attrs.x ?? tspan?.attrs.x), y = num(n.attrs.y ?? tspan?.attrs.y);
    const [cx, cy] = applyM(m, x, y);
    const anchor = st['text-anchor'], w = num(n.attrs['data-w'], 0) > 0 ? num(n.attrs['data-w']) * scale : Math.max(20, content.length * size * 0.6), h = size * 1.3;
    const left = anchor === 'middle' ? cx - w / 2 : anchor === 'end' ? cx - w : cx;
    const weight = st['font-weight'] === 'bold' ? 700 : num(st['font-weight'], 400);
    const font = (st['font-family'] ?? '').split(',')[0]!.replace(/['"]/g, '').trim();
    out.push({
      id: uid('l'), name: content.slice(0, 24), kind: 'text',
      base: { ...DEFAULT_PROPS, x: r2(left), y: r2(cy - size), w: r2(w), h: r2(h), fill: paintOf(st.fill, num(st['fill-opacity'], 1), m, { x: left, y: cy - size, w, h }, { x: 0, y: 0, w, h }), opacity },
      text: { content, size: r2(size), weight, align: anchor === 'middle' ? 'center' : anchor === 'end' ? 'right' : 'left', ...(font ? { font } : {}) },
      ...(parent ? { parent } : {}),
    });
    return 1;
  }

  function image(n: XNode, m: Matrix, opacity: number, parent: string | undefined): number {
    const href = n.attrs.href ?? n.attrs['xlink:href'] ?? '';
    if (!href.startsWith('data:image/')) { skipped.add('linked image'); return 0; }
    const x = num(n.attrs.x), y = num(n.attrs.y), w = num(n.attrs.width), h = num(n.attrs.height);
    const b = contoursBounds(transformContours([polyContour([[x, y], [x + w, y], [x + w, y + h], [x, y + h]])], m));
    if (!b || !w || !h) return 0;
    out.push({ id: uid('l'), name: label(n, 'Image'), kind: 'image', base: { ...DEFAULT_PROPS, x: r2(b.x), y: r2(b.y), w: r2(b.w), h: r2(b.h), fill: 'transparent', opacity }, src: href, ...(parent ? { parent } : {}) });
    return 1;
  }

  const total = visit(svg, root, { fill: '#000000' }, undefined, 0);
  // Several top-level layers: hold them in one group named after the file.
  const top = out.filter(l => !l.parent);
  if (total > 1 && top.length > 1) {
    const gid = uid('l');
    for (const l of top) l.parent = gid;
    out.push({ id: gid, name: opt.name ?? 'SVG', kind: 'group', base: { ...DEFAULT_PROPS, fill: 'transparent' } });
  } else if (top.length === 1 && opt.name && top[0]!.kind === 'group') top[0]!.name = opt.name;
  fitGroups(out);
  return { layers: out, width: width * fit, height: height * fit, skipped: [...skipped] };
}

const blendOf = (v: string | undefined): BlendMode | undefined => {
  const b = v === 'plus-lighter' ? 'lighter' : v;
  return b && b !== 'normal' && (BLEND_MODES as readonly string[]).includes(b) ? (b as BlendMode) : undefined;
};
const NAME: Record<string, string> = { path: 'Path', rect: 'Rectangle', circle: 'Ellipse', ellipse: 'Ellipse', line: 'Line', polyline: 'Line', polygon: 'Polygon' };
const label = (n: XNode, d: string) => (n.attrs['inkscape:label'] ?? n.attrs['data-name'] ?? n.attrs.id ?? d).replace(/[_-]+/g, ' ').trim().slice(0, 40) || d;

function findFirst(n: XNode, name: string): XNode | null {
  if (n.name === name) return n;
  for (const k of n.kids) { const f = findFirst(k, name); if (f) return f; }
  return null;
}

function shapeContours(n: XNode): Contour[] | null {
  const a = n.attrs;
  switch (n.name) {
    case 'path': try { return parsePath(a.d ?? ''); } catch { return []; }
    case 'rect': {
      const x = num(a.x), y = num(a.y), w = num(a.width), h = num(a.height);
      if (w <= 0 || h <= 0) return [];
      let rx = num(a.rx, NaN), ry = num(a.ry, NaN);
      if (!Number.isFinite(rx)) rx = Number.isFinite(ry) ? ry : 0;
      if (!Number.isFinite(ry)) ry = rx;
      const r = Math.min(rx, ry, w / 2, h / 2);
      return offset(rectContours(w, h, [r, r, r, r]), x, y);
    }
    case 'circle': { const r = num(a.r); return r > 0 ? offset(ellipseContours(r * 2, r * 2), num(a.cx) - r, num(a.cy) - r) : []; }
    case 'ellipse': { const rx = num(a.rx), ry = num(a.ry); return rx > 0 && ry > 0 ? offset(ellipseContours(rx * 2, ry * 2), num(a.cx) - rx, num(a.cy) - ry) : []; }
    case 'line': return [polyContour([[num(a.x1), num(a.y1)], [num(a.x2), num(a.y2)]], false)];
    case 'polyline': case 'polygon': {
      const v = (a.points ?? '').split(/[\s,]+/).filter(Boolean).map(Number);
      const pts: Pt[] = [];
      for (let i = 0; i + 1 < v.length; i += 2) pts.push([v[i]!, v[i + 1]!]);
      return pts.length >= 2 ? [polyContour(pts, n.name === 'polygon')] : [];
    }
    default: return null;
  }
}

const offset = (cs: Contour[], x: number, y: number): Contour[] => transformContours(cs, [1, 0, 0, 1, x, y]);

/** Groups made here start empty-boxed: give each one the box of what it holds (inner groups first). */
function fitGroups(layers: Layer[]) {
  const byParent = new Map<string, Layer[]>();
  for (const l of layers) if (l.parent) byParent.set(l.parent, [...(byParent.get(l.parent) ?? []), l]);
  const box = (l: Layer): { x0: number; y0: number; x1: number; y1: number } | null => {
    if (l.kind !== 'group') return { x0: l.base.x, y0: l.base.y, x1: l.base.x + l.base.w, y1: l.base.y + l.base.h };
    let r: { x0: number; y0: number; x1: number; y1: number } | null = null;
    for (const k of byParent.get(l.id) ?? []) {
      const b = box(k);
      if (b) r = r ? { x0: Math.min(r.x0, b.x0), y0: Math.min(r.y0, b.y0), x1: Math.max(r.x1, b.x1), y1: Math.max(r.y1, b.y1) } : b;
    }
    if (r) { const f = (v: number) => Math.round(v * 1000) / 1000; l.base.x = f(r.x0); l.base.y = f(r.y0); l.base.w = f(Math.max(1, r.x1 - r.x0)); l.base.h = f(Math.max(1, r.y1 - r.y0)); }
    return r;
  };
  for (const l of layers) if (l.kind === 'group' && !l.parent) box(l);
  for (const l of layers) if (l.kind === 'group') box(l);
}

/** A new file made from an SVG: the canvas takes the drawing's size (kept within 4K), the layers sit on it. */
export function svgDoc(src: string, fileName = 'SVG'): MotionDoc {
  const name = fileName.replace(/\.svg$/i, '') || 'SVG';
  const probe = importSvg(src, { name });
  const k = Math.min(1, 3840 / Math.max(1, probe.width), 3840 / Math.max(1, probe.height));
  const res = k < 1 ? importSvg(src, { name, maxW: probe.width * k, maxH: probe.height * k }) : probe;
  if (!res.layers.length) throw new Error(`${fileName} has nothing to draw`);
  const doc = blankDoc(name, Math.max(16, Math.round(res.width)), Math.max(16, Math.round(res.height)));
  doc.background = 'transparent';
  doc.layers = orderLayers(res.layers);
  return doc;
}
