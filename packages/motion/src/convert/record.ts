// Records what a Mografy film draws in one frame and writes it as SVG, so the frame can become editable Motion
// layers (paths, gradients, masks, text). It runs inside the film sandbox: `recordFrame` is sent there as source
// text, so it must not use anything outside its own body.
/* eslint-disable @typescript-eslint/no-explicit-any */

export interface FrameRecording { svg: string; shapes: number; pictures: number; skipped: Record<string, number> }

export interface FrameRecorder { /** Before the film's runtime asks the canvas for its context. */ attach(canvas: HTMLCanvasElement): void; start(): void; finish(): FrameRecording }

/** Call before the film's module is loaded: Path2D objects the film makes while loading are followed too. */
export function makeRecorder(): FrameRecorder {
  type M = [number, number, number, number, number, number];
  let real!: CanvasRenderingContext2D, canvas!: HTMLCanvasElement;
  const n2 = (v: number) => String(Math.round(v * 100) / 100);
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const ctm = (): M => { const t = real.getTransform(); return [t.a, t.b, t.c, t.d, t.e, t.f]; };
  const ap = (m: M, x: number, y: number): [number, number] => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
  const scaleOf = (m: M) => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1;
  /** How wide a line of width 1 ends up when the canvas is stretched unevenly: the width across the way the path runs. */
  const strokeK = (d: string, m: M) => {
    const det = Math.abs(m[0] * m[3] - m[1] * m[2]), sx = Math.hypot(m[0], m[1]), sy = Math.hypot(m[2], m[3]);
    if (!det || (Math.abs(sx - sy) <= 0.02 * Math.max(sx, sy) && Math.abs(m[0] * m[2] + m[1] * m[3]) <= 0.02 * sx * sy)) return Math.sqrt(det) || 1;
    const n = (d.match(/-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/g) ?? []).map(Number);
    let sum = 0, len = 0;
    for (let i = 2; i + 1 < n.length; i += 2) {
      const ux = n[i]! - n[i - 2]!, uy = n[i + 1]! - n[i - 1]!, l = Math.hypot(ux, uy); if (!l) continue;
      // local direction = A⁻¹u; width across = |det| · |A⁻¹u| / |u|
      const lx = (m[3] * ux - m[2] * uy) / (m[0] * m[3] - m[1] * m[2]), ly = (-m[1] * ux + m[0] * uy) / (m[0] * m[3] - m[1] * m[2]);
      sum += det * Math.hypot(lx, ly); len += l;
    }
    return len ? sum / len : Math.sqrt(det);
  };
  const ID: M = [1, 0, 0, 1, 0, 0];

  // ── Paths, kept as SVG path data in canvas pixels ──────────────────────────
  class Rec {
    d: string[]; cur: [number, number] | null; start: [number, number] | null;
    constructor() { this.d = []; this.cur = null; this.start = null; }
    m(t: M, x: number, y: number) { const p = ap(t, x, y); this.d.push('M' + n2(p[0]) + ' ' + n2(p[1])); this.cur = [x, y]; this.start = [x, y]; }
    l(t: M, x: number, y: number) { if (!this.cur) return this.m(t, x, y); const p = ap(t, x, y); this.d.push('L' + n2(p[0]) + ' ' + n2(p[1])); this.cur = [x, y]; }
    c(t: M, a: number, b: number, c: number, d: number, x: number, y: number) {
      if (!this.cur) this.m(t, a, b);
      const p = ap(t, a, b), q = ap(t, c, d), r = ap(t, x, y);
      this.d.push('C' + [p[0], p[1], q[0], q[1], r[0], r[1]].map(n2).join(' ')); this.cur = [x, y];
    }
    q(t: M, a: number, b: number, x: number, y: number) {
      if (!this.cur) this.m(t, a, b);
      const p = ap(t, a, b), r = ap(t, x, y);
      this.d.push('Q' + [p[0], p[1], r[0], r[1]].map(n2).join(' ')); this.cur = [x, y];
    }
    z() { if (this.cur) { this.d.push('Z'); this.cur = this.start; } }
    ellipse(t: M, cx: number, cy: number, rx: number, ry: number, rot: number, a0: number, a1: number, ccw: boolean) {
      const TAU = Math.PI * 2;
      let sweep = a1 - a0;
      if (!ccw) { if (sweep >= TAU) sweep = TAU; else { sweep %= TAU; if (sweep < 0) sweep += TAU; } }
      else { if (sweep <= -TAU) sweep = -TAU; else { sweep %= TAU; if (sweep > 0) sweep -= TAU; } }
      const cr = Math.cos(rot), sr = Math.sin(rot);
      const at = (a: number): [number, number] => { const x = rx * Math.cos(a), y = ry * Math.sin(a); return [cx + x * cr - y * sr, cy + x * sr + y * cr]; };
      const dv = (a: number): [number, number] => { const x = -rx * Math.sin(a), y = ry * Math.cos(a); return [x * cr - y * sr, x * sr + y * cr]; };
      const s = at(a0);
      if (this.cur) this.l(t, s[0], s[1]); else this.m(t, s[0], s[1]);
      const steps = Math.max(1, Math.ceil(Math.abs(sweep) / (Math.PI / 2) - 1e-9)), da = sweep / steps, k = (4 / 3) * Math.tan(da / 4);
      for (let i = 0; i < steps; i++) {
        const u = a0 + da * i, v = u + da, p0 = at(u), p1 = at(v), d0 = dv(u), d1 = dv(v);
        this.c(t, p0[0] + k * d0[0], p0[1] + k * d0[1], p1[0] - k * d1[0], p1[1] - k * d1[1], p1[0], p1[1]);
      }
    }
    arcTo(t: M, x1: number, y1: number, x2: number, y2: number, r: number) {
      if (!this.cur) { this.m(t, x1, y1); return; }
      const [x0, y0] = this.cur;
      const ax = x0 - x1, ay = y0 - y1, bx = x2 - x1, by = y2 - y1, la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
      const cross = ax * by - ay * bx;
      if (!r || la < 1e-9 || lb < 1e-9 || Math.abs(cross) < 1e-9) { this.l(t, x1, y1); return; }
      const cos = (ax * bx + ay * by) / (la * lb), half = Math.acos(Math.max(-1, Math.min(1, cos))) / 2, dist = r / Math.tan(half);
      const p1: [number, number] = [x1 + (ax / la) * dist, y1 + (ay / la) * dist], p2: [number, number] = [x1 + (bx / lb) * dist, y1 + (by / lb) * dist];
      const ux = ax / la + bx / lb, uy = ay / la + by / lb, ul = Math.hypot(ux, uy), cd = r / Math.sin(half);
      const cx = x1 + (ux / ul) * cd, cy = y1 + (uy / ul) * cd;
      this.l(t, p1[0], p1[1]);
      this.ellipse(t, cx, cy, r, r, 0, Math.atan2(p1[1] - cy, p1[0] - cx), Math.atan2(p2[1] - cy, p2[0] - cx), cross > 0);
    }
    rect(t: M, x: number, y: number, w: number, h: number) { this.m(t, x, y); this.l(t, x + w, y); this.l(t, x + w, y + h); this.l(t, x, y + h); this.z(); }
    roundRect(t: M, x: number, y: number, w: number, h: number, radii: any) {
      const list: number[] = (Array.isArray(radii) ? radii : [radii ?? 0]).map((v: any) => (typeof v === 'number' ? v : v?.x ?? 0));
      let [tl, tr, br, bl] = list.length === 1 ? [list[0]!, list[0]!, list[0]!, list[0]!] : list.length === 2 ? [list[0]!, list[1]!, list[0]!, list[1]!] : list.length === 3 ? [list[0]!, list[1]!, list[2]!, list[1]!] : [list[0]!, list[1]!, list[2]!, list[3]!];
      if (w < 0) { x += w; w = -w; } if (h < 0) { y += h; h = -h; }
      const f = Math.min(1, w / Math.max(1e-9, tl + tr), w / Math.max(1e-9, bl + br), h / Math.max(1e-9, tl + bl), h / Math.max(1e-9, tr + br));
      tl *= f; tr *= f; br *= f; bl *= f;
      const H = Math.PI / 2;
      this.m(t, x + tl, y);
      this.l(t, x + w - tr, y); if (tr) this.ellipse(t, x + w - tr, y + tr, tr, tr, 0, -H, 0, false);
      this.l(t, x + w, y + h - br); if (br) this.ellipse(t, x + w - br, y + h - br, br, br, 0, 0, H, false);
      this.l(t, x + bl, y + h); if (bl) this.ellipse(t, x + bl, y + h - bl, bl, bl, 0, H, Math.PI, false);
      this.l(t, x, y + tl); if (tl) this.ellipse(t, x + tl, y + tl, tl, tl, 0, Math.PI, Math.PI + H, false);
      this.z();
    }
  }
  const pathCalls = (rec: () => Rec, t: () => M) => ({
    moveTo: (x: number, y: number) => rec().m(t(), x, y),
    lineTo: (x: number, y: number) => rec().l(t(), x, y),
    bezierCurveTo: (a: number, b: number, c: number, d: number, x: number, y: number) => rec().c(t(), a, b, c, d, x, y),
    quadraticCurveTo: (a: number, b: number, x: number, y: number) => rec().q(t(), a, b, x, y),
    closePath: () => rec().z(),
    arc: (x: number, y: number, r: number, a0: number, a1: number, ccw?: boolean) => rec().ellipse(t(), x, y, r, r, 0, a0, a1, !!ccw),
    ellipse: (x: number, y: number, rx: number, ry: number, rot: number, a0: number, a1: number, ccw?: boolean) => rec().ellipse(t(), x, y, rx, ry, rot, a0, a1, !!ccw),
    arcTo: (x1: number, y1: number, x2: number, y2: number, r: number) => rec().arcTo(t(), x1, y1, x2, y2, r),
    rect: (x: number, y: number, w: number, h: number) => rec().rect(t(), x, y, w, h),
    roundRect: (x: number, y: number, w: number, h: number, r: any) => rec().roundRect(t(), x, y, w, h, r),
  });

  // Path2D objects made by the film: each also keeps its commands (in its own coordinates).
  const RealPath2D = window.Path2D;
  const pathLog = new WeakMap<object, { text?: string; rec: Rec }>();
  const PATH_METHODS = ['moveTo', 'lineTo', 'bezierCurveTo', 'quadraticCurveTo', 'closePath', 'arc', 'ellipse', 'arcTo', 'rect', 'roundRect'] as const;
  (window as any).Path2D = function Path2DRecorder(this: any, arg?: any) {
    const p: any = arg === undefined ? new RealPath2D() : new RealPath2D(arg);
    const src = arg && typeof arg === 'object' ? pathLog.get(arg) : undefined;
    const log = { text: typeof arg === 'string' ? arg : src?.text, rec: new Rec() };
    if (src) { log.rec.d = src.rec.d.slice(); log.rec.cur = src.rec.cur; log.rec.start = src.rec.start; }
    pathLog.set(p, log);
    const calls: any = pathCalls(() => log.rec, () => ID);
    for (const k of PATH_METHODS) { const orig = p[k]?.bind(p); if (orig) p[k] = (...a: any[]) => { calls[k](...a); return orig(...a); }; }
    return p;
  } as any;
  (window as any).Path2D.prototype = RealPath2D.prototype;

  // ── Gradients ──────────────────────────────────────────────────────────────
  const grads = new WeakMap<object, { kind: 'linear' | 'radial'; a: number[]; stops: [number, string][] }>();
  const mkGrad = (g: CanvasGradient, kind: 'linear' | 'radial', a: number[]) => {
    const info = { kind, a, stops: [] as [number, string][] };
    grads.set(g, info);
    const add = g.addColorStop.bind(g);
    g.addColorStop = (at: number, color: string) => { info.stops.push([at, color]); add(at, color); };
    return g;
  };

  // ── What gets written ──────────────────────────────────────────────────────
  const defs: string[] = [], body: { clip: string[]; xml: string; k: string; fn: string }[] = [], skipped: Record<string, number> = {};
  const counts = new Map<string, number>(), clipKeys: Record<string, string> = {};
  (Error as any).stackTraceLimit = 40;
  const site = (): [string, string] => {
    const lines = (new Error().stack ?? '').split('\n').slice(1).filter(l => l.includes('blob:') && !l.includes('__rec__'));
    const pos = lines.map(l => (/:(\d+:\d+)\)?$/.exec(l) || [])[1]).filter(Boolean).slice(0, 14).join('<');
    const fn = (/at (?:Object\.)?([\w$.]+) \(/.exec(lines[0] ?? '') || [])[1] ?? '';
    const n = (counts.get(pos) ?? 0) + 1; counts.set(pos, n);
    return [pos + '#' + n, fn];
  };
  let shapes = 0, pictures = 0, ids = 0, current = new Rec(), clips: string[] = [];
  const clipStack: string[][] = [];
  const skip = (what: string) => { skipped[what] = (skipped[what] ?? 0) + 1; };
  const clipIds = new Map<string, string>();
  const colorProbe = document.createElement('canvas').getContext('2d')!;
  const css = (c: string): { color: string; alpha: number } => {
    colorProbe.fillStyle = '#000'; colorProbe.fillStyle = c;
    const v = colorProbe.fillStyle as string, m = /^rgba?\(([^)]+)\)/.exec(v);
    if (!m) return { color: v, alpha: 1 };
    const p = m[1]!.split(',').map(x => parseFloat(x));
    return { color: '#' + [p[0]!, p[1]!, p[2]!].map(x => Math.round(x).toString(16).padStart(2, '0')).join(''), alpha: p[3] ?? 1 };
  };
  const paint = (style: any, t: M, alpha: number, which: 'fill' | 'stroke'): string | null => {
    if (typeof style === 'string') { const c = css(style); return which + '="' + c.color + '" ' + which + '-opacity="' + n2(c.alpha * alpha) + '"'; }
    const g = grads.get(style);
    if (!g) { skip('pattern'); return null; }
    const id = 'g' + ++ids;
    let stops = g.stops.slice().sort((x, y) => x[0] - y[0]);
    let head: string;
    if (g.kind === 'linear') head = '<linearGradient id="' + id + '" gradientUnits="userSpaceOnUse" x1="' + n2(g.a[0]!) + '" y1="' + n2(g.a[1]!) + '" x2="' + n2(g.a[2]!) + '" y2="' + n2(g.a[3]!) + '"';
    else {
      const r0 = g.a[2]!, r1 = g.a[5]!;
      if (r0 > 0 && r1 > 0) stops = stops.map(s => [(r0 + s[0] * (r1 - r0)) / r1, s[1]] as [number, string]);
      head = '<radialGradient id="' + id + '" gradientUnits="userSpaceOnUse" cx="' + n2(g.a[3]!) + '" cy="' + n2(g.a[4]!) + '" r="' + n2(r1) + '"';
    }
    defs.push(head + ' gradientTransform="matrix(' + t.map(v => String(Math.round(v * 1e5) / 1e5)).join(' ') + ')">' + stops.map(s => { const c = css(s[1]); return '<stop offset="' + n2(s[0]) + '" stop-color="' + c.color + '" stop-opacity="' + n2(c.alpha) + '"/>'; }).join('') + (g.kind === 'linear' ? '</linearGradient>' : '</radialGradient>'));
    return which + '="url(#' + id + ')" ' + which + '-opacity="' + n2(alpha) + '"';
  };
  const common = (): string | null => {
    const op = real.globalCompositeOperation;
    let out = '';
    if (op !== 'source-over') {
      const ok = ['multiply', 'screen', 'overlay', 'darken', 'lighten', 'color-dodge', 'color-burn', 'hard-light', 'soft-light', 'difference', 'exclusion', 'hue', 'saturation', 'color', 'luminosity', 'lighter'];
      if (!ok.includes(op)) { skip('blend ' + op); return null; }
      out += ' style="mix-blend-mode:' + (op === 'lighter' ? 'plus-lighter' : op) + '"';
    }
    const sh = css(real.shadowColor);
    if (sh.alpha > 0 && (real.shadowBlur > 0 || real.shadowOffsetX !== 0 || real.shadowOffsetY !== 0)) {
      const a = Math.round(sh.alpha * 255).toString(16).padStart(2, '0');
      out += ' data-shadow="' + sh.color + a + ' ' + n2(real.shadowOffsetX) + ' ' + n2(real.shadowOffsetY) + ' ' + n2(real.shadowBlur) + '"';
    }
    return out;
  };
  // The canvas state stack: the matrix in force at each save() still open, then the one at the draw call itself.
  // Shapes drawn inside the same save/translate/rotate/scale share those matrices, which is how the converter
  // finds the transform a whole character rides on.
  const tfStack: string[] = [], mstr = (m: M) => m.map(v => String(Math.round(v * 1e4) / 1e4)).join(' ');
  // With each matrix goes its pivot: where the canvas origin was at the last rotate() or scale(), the point the film
  // turned and stretched about ('' when it has only moved things).
  let pivNow = ''; const pivStack: string[] = [], pivAt = () => { const t = ctm(); pivNow = Math.round(t[4] * 100) / 100 + ' ' + Math.round(t[5] * 100) / 100; };
  const chainNow = () => { const cur = mstr(ctm()), ch: string[] = [], pv: string[] = []; tfStack.forEach((v, i) => { if (v !== cur && !ch.includes(v)) { ch.push(v); pv.push(pivStack[i]!); } }); ch.push(cur); pv.push(pivNow); return { ch, pv }; };
  const emit = (xml: string) => { const [k, fn] = site(); body.push({ clip: clips.slice(), xml, k, fn, ...chainNow() }); };
  const dOf = (path: any): string | null => {
    if (!path) return current.d.join('');
    const log = pathLog.get(path);
    if (!log) { skip('path'); return null; }
    return (log.text ?? '') + log.rec.d.join('');
  };
  const drawPath = (kind: 'fill' | 'stroke', path: any, rule?: string) => {
    if (real.globalAlpha <= 0) return;
    if (real.filter && real.filter !== 'none') skip('filter');
    const d = dOf(path);
    if (!d) return;
    const t = ctm(), extra = common();
    if (extra === null) return;
    // A Path2D is in the coordinates of the moment it is drawn; the current path is already in pixels.
    const tf = path ? ' transform="matrix(' + t.map(v => String(Math.round(v * 1e5) / 1e5)).join(' ') + ')"' : '';
    if (kind === 'fill') {
      const p = paint(real.fillStyle, path ? ID : t, real.globalAlpha, 'fill');
      if (!p) return;
      emit('<path d="' + d + '"' + tf + ' ' + p + (rule === 'evenodd' ? ' fill-rule="evenodd"' : '') + extra + '/>');
    } else {
      if (!(real.lineWidth > 0)) return;
      const p = paint(real.strokeStyle, path ? ID : t, real.globalAlpha, 'stroke');
      if (!p) return;
      const k = path ? 1 : strokeK(d, t), dash = real.getLineDash();
      emit('<path d="' + d + '"' + tf + ' fill="none" ' + p + ' stroke-width="' + n2(real.lineWidth * k) + '" stroke-linecap="' + real.lineCap + '" stroke-linejoin="' + real.lineJoin + '"' + (dash.length ? ' stroke-dasharray="' + dash.map(v => n2(v * k)).join(' ') + '" stroke-dashoffset="' + n2(real.lineDashOffset * k) + '"' : '') + (path ? '' : ' data-lw="' + real.lineWidth + '" data-m="' + t.slice(0, 4).map(v => String(Math.round(v * 1e5) / 1e5)).join(' ') + '"') + extra + '/>');
    }
    shapes++;
  };
  const rectPath = (x: number, y: number, w: number, h: number) => { const r = new Rec(); r.rect(ctm(), x, y, w, h); return r.d.join(''); };
  const text = (kind: 'fill' | 'stroke', str: string, x: number, y: number) => {
    if (real.globalAlpha <= 0 || !String(str).trim()) return;
    if (kind === 'stroke') { skip('text outline'); return; }
    const extra = common();
    if (extra === null) return;
    const t = ctm(), p = paint(real.fillStyle, ID, real.globalAlpha, 'fill');
    if (!p) return;
    const font = real.font, size = parseFloat(/(\d+(?:\.\d+)?)px/.exec(font)?.[1] ?? '16'), weight = /\b(bold|[1-9]00)\b/.exec(font.split(/\d+(?:\.\d+)?px/)[0] ?? '')?.[1] ?? '400';
    const family = (font.split(/\d+(?:\.\d+)?px(?:\/\S+)?\s*/)[1] ?? '').split(',')[0]!.replace(/['"]/g, '').trim();
    const m = real.measureText(str), base = real.textBaseline;
    real.textBaseline = 'alphabetic';
    const alpha = real.measureText(str).actualBoundingBoxAscent;
    real.textBaseline = 'middle';
    const mid = (alpha - real.measureText(str).actualBoundingBoxAscent) / (size || 1);
    real.textBaseline = base;
    const by = y - m.actualBoundingBoxAscent + alpha;
    const align = real.textAlign, rtl = real.direction === 'rtl';
    const anchor = align === 'center' ? 'middle' : align === 'right' || (align === 'end' && !rtl) || (align === 'start' && rtl) ? 'end' : 'start';
    emit('<text x="' + n2(x) + '" y="' + n2(by) + '" transform="matrix(' + t.map(v => String(Math.round(v * 1e5) / 1e5)).join(' ') + ')" font-size="' + n2(size) + '" font-weight="' + (weight === 'bold' ? '700' : weight) + '" font-family="' + esc(family) + '" text-anchor="' + anchor + '" data-w="' + n2(m.width) + '" data-mid="' + (Math.round(mid * 1e4) / 1e4) + '" data-ls="' + n2(parseFloat((real as any).letterSpacing) || 0) + '" ' + p + extra + '>' + esc(String(str)) + '</text>');
    shapes++;
  };
  const picture = (args: any[]) => {
    if (real.globalAlpha <= 0) return;
    const extra = common();
    if (extra === null) return;
    const src = args[0];
    const sw0 = src.videoWidth ?? src.naturalWidth ?? src.width, sh0 = src.videoHeight ?? src.naturalHeight ?? src.height;
    let sx = 0, sy = 0, sw = sw0, sh = sh0, dx = args[1], dy = args[2], dw = sw0, dh = sh0;
    if (args.length >= 9) { sx = args[1]; sy = args[2]; sw = args[3]; sh = args[4]; dx = args[5]; dy = args[6]; dw = args[7]; dh = args[8]; }
    else if (args.length >= 5) { dw = args[3]; dh = args[4]; }
    if (!(sw > 0 && sh > 0 && dw && dh)) return;
    try {
      const t = ctm(), k = scaleOf(t), lim = Math.min(1, 2048 / Math.max(sw, sh), (Math.max(Math.abs(dw), Math.abs(dh)) * k * 1.5) / Math.max(sw, sh));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(sw * lim)); c.height = Math.max(1, Math.round(sh * lim));
      c.getContext('2d')!.drawImage(src, sx, sy, sw, sh, 0, 0, c.width, c.height);
      emit('<image x="' + n2(dx) + '" y="' + n2(dy) + '" width="' + n2(dw) + '" height="' + n2(dh) + '" transform="matrix(' + t.map(v => String(Math.round(v * 1e5) / 1e5)).join(' ') + ')" opacity="' + n2(real.globalAlpha) + '" href="' + c.toDataURL('image/png') + '"' + extra + '/>');
      pictures++;
    } catch { skip('picture'); }
  };

  const over: Record<string, any> = Object.assign(pathCalls(() => current, ctm), {
    beginPath: () => { current = new Rec(); },
    save: () => { clipStack.push(clips.slice()); tfStack.push(mstr(ctm())); pivStack.push(pivNow); },
    restore: () => { const c = clipStack.pop(); if (c) clips = c; tfStack.pop(); pivNow = pivStack.pop() ?? ''; },
    reset: () => { clips = []; clipStack.length = 0; tfStack.length = 0; pivStack.length = 0; pivNow = ''; current = new Rec(); },
    rotate: pivAt, scale: pivAt,
    setTransform: () => { pivNow = ''; }, resetTransform: () => { pivNow = ''; },
    clip: (a?: any, b?: any) => {
      const path = a && typeof a === 'object' ? a : undefined, rule = path ? b : a;
      const d = dOf(path);
      if (d === null) return;
      const t = ctm(), sk = site()[0], key = sk;
      let id = clipIds.get(key);
      if (!id) {
        id = 'c' + ++ids; clipIds.set(key, id); clipKeys[id] = sk;
        defs.push('<clipPath id="' + id + '"><path d="' + d + '"' + (path ? ' transform="matrix(' + t.map(v => String(Math.round(v * 1e5) / 1e5)).join(' ') + ')"' : '') + (rule === 'evenodd' ? ' fill-rule="evenodd"' : '') + '/></clipPath>');
      }
      clips = [...clips, id];
    },
    fill: (a?: any, b?: any) => { const path = a && typeof a === 'object' ? a : undefined; drawPath('fill', path, path ? b : a); },
    stroke: (a?: any) => drawPath('stroke', a),
    fillRect: (x: number, y: number, w: number, h: number) => {
      if (real.globalAlpha <= 0) return;
      const extra = common(); if (extra === null) return;
      const p = paint(real.fillStyle, ctm(), real.globalAlpha, 'fill'); if (!p) return;
      emit('<path d="' + rectPath(x, y, w, h) + '" ' + p + extra + '/>'); shapes++;
    },
    strokeRect: (x: number, y: number, w: number, h: number) => {
      if (real.globalAlpha <= 0 || !(real.lineWidth > 0)) return;
      const extra = common(); if (extra === null) return;
      const t = ctm(), p = paint(real.strokeStyle, t, real.globalAlpha, 'stroke'); if (!p) return;
      emit('<path d="' + rectPath(x, y, w, h) + '" fill="none" ' + p + ' stroke-width="' + n2(real.lineWidth * scaleOf(t)) + '" stroke-linejoin="' + real.lineJoin + '"' + extra + '/>'); shapes++;
    },
    clearRect: () => { if (body.length) skip('erase'); },
    fillText: (s: string, x: number, y: number) => text('fill', s, x, y),
    strokeText: (s: string, x: number, y: number) => text('stroke', s, x, y),
    drawImage: (...a: any[]) => picture(a),
    putImageData: () => skip('pixels'),
    createLinearGradient: (x0: number, y0: number, x1: number, y1: number) => mkGrad(real.createLinearGradient(x0, y0, x1, y1), 'linear', [x0, y0, x1, y1]),
    createRadialGradient: (x0: number, y0: number, r0: number, x1: number, y1: number, r1: number) => mkGrad(real.createRadialGradient(x0, y0, r0, x1, y1, r1), 'radial', [x0, y0, r0, x1, y1, r1]),
  });
  let recording = false;
  const attach = (c: HTMLCanvasElement) => {
  canvas = c;
  real = c.getContext('2d') as CanvasRenderingContext2D;
  const proxy = new Proxy(real, {
    get(target: any, key: string) {
      const v = target[key];
      if (typeof v !== 'function') return v;
      const mine = over[key];
      return (...a: any[]) => { if (recording && mine) { const made = mine(...a); if (key === 'createLinearGradient' || key === 'createRadialGradient') return made; } return v.apply(target, a); };
    },
    set(target: any, key: string, value: any) { target[key] = value; return true; },
  });
  const getContext = canvas.getContext.bind(canvas);
  (canvas as any).getContext = (kind: string, ...rest: any[]) => (kind === '2d' ? proxy : (getContext as any)(kind, ...rest));

  };
  const start = () => { defs.length = 0; body.length = 0; counts.clear(); clipIds.clear(); for (const k in clipKeys) delete clipKeys[k]; clips = []; clipStack.length = 0; tfStack.length = 0; pivStack.length = 0; pivNow = ''; current = new Rec(); shapes = 0; pictures = 0; ids = 0; recording = true; };
  const finish = (): FrameRecording => {
  recording = false;

  // Neighbouring drawings under the same clips share one clipped group.
  let xml = '', open: string[] = [];
  for (const it of body) {
    let same = 0;
    while (same < open.length && same < it.clip.length && open[same] === it.clip[same]) same++;
    for (let i = open.length; i > same; i--) xml += '</g>';
    for (let i = same; i < it.clip.length; i++) xml += '<g clip-path="url(#' + it.clip[i] + ')">';
    open = it.clip.slice();
    xml += it.xml;
  }
  for (let i = open.length; i > 0; i--) xml += '</g>';
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + canvas.width + '" height="' + canvas.height + '" viewBox="0 0 ' + canvas.width + ' ' + canvas.height + '"><defs>' + defs.join('') + '</defs>' + xml + '</svg>';
  return { svg, shapes, pictures, skipped, items: body.map((b: any) => ({ k: b.k, fn: b.fn, clip: b.clip.slice(), xml: b.xml, ch: b.ch, pv: b.pv })), defs: defs.slice(), clipKeys: { ...clipKeys }, width: canvas.width, height: canvas.height } as any;
  };
  return { attach, start, finish };
}
