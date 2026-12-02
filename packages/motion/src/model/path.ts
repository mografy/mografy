// SVG path data → closed/open cubic contours, so Lottie (bezier vertices) and SVGA (path d) share one parse.
// Supports M L H V C S Q T A Z in absolute and relative forms (arcs become cubic curves).

export interface Contour { start: [number, number]; segs: [number, number, number, number, number, number][]; closed: boolean }

export function parsePath(d: string): Contour[] {
  const tokens = d.match(/[a-zA-Z]|-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/g) ?? [];
  const out: Contour[] = [];
  let i = 0, cmd = '', x = 0, y = 0, sx = 0, sy = 0, lcx = 0, lcy = 0, lqx = 0, lqy = 0, prev = '';
  let cur: Contour | null = null;
  const num = () => { const t = tokens[i++]; if (t === undefined || /[a-zA-Z]/.test(t)) throw new Error('Bad path data'); return parseFloat(t); };
  const hasNum = () => i < tokens.length && !/[a-zA-Z]/.test(tokens[i]!);
  const cubic = (c1x: number, c1y: number, c2x: number, c2y: number, ex: number, ey: number) => {
    if (!cur) { cur = { start: [x, y], segs: [], closed: false }; out.push(cur); }
    cur.segs.push([c1x, c1y, c2x, c2y, ex, ey]);
    lcx = c2x; lcy = c2y; x = ex; y = ey;
  };
  const line = (ex: number, ey: number) => cubic(x + (ex - x) / 3, y + (ey - y) / 3, x + 2 * (ex - x) / 3, y + 2 * (ey - y) / 3, ex, ey);
  const quad = (qx: number, qy: number, ex: number, ey: number) => {
    cubic(x + 2 / 3 * (qx - x), y + 2 / 3 * (qy - y), ex + 2 / 3 * (qx - ex), ey + 2 / 3 * (qy - ey), ex, ey);
    lqx = qx; lqy = qy;
  };
  while (i < tokens.length) {
    if (/[a-zA-Z]/.test(tokens[i]!)) cmd = tokens[i++]!;
    else if (!cmd) throw new Error('Path must start with a command');
    const rel = cmd === cmd.toLowerCase(), C = cmd.toUpperCase();
    const ox = rel ? x : 0, oy = rel ? y : 0;
    switch (C) {
      case 'M': {
        x = num() + ox; y = num() + oy; sx = x; sy = y;
        cur = { start: [x, y], segs: [], closed: false }; out.push(cur);
        cmd = rel ? 'l' : 'L';
        break;
      }
      case 'L': line(num() + ox, num() + oy); break;
      case 'H': line(num() + ox, y); break;
      case 'V': line(x, num() + oy); break;
      case 'C': { const a = num() + ox, b = num() + oy, c = num() + ox, e = num() + oy; cubic(a, b, c, e, num() + ox, num() + oy); break; }
      case 'S': {
        const r1x = /[CS]/i.test(prev) ? 2 * x - lcx : x, r1y = /[CS]/i.test(prev) ? 2 * y - lcy : y;
        const c = num() + ox, e = num() + oy; cubic(r1x, r1y, c, e, num() + ox, num() + oy); break;
      }
      case 'Q': { const a = num() + ox, b = num() + oy; quad(a, b, num() + ox, num() + oy); break; }
      case 'T': {
        const qx = /[QT]/i.test(prev) ? 2 * x - lqx : x, qy = /[QT]/i.test(prev) ? 2 * y - lqy : y;
        quad(qx, qy, num() + ox, num() + oy); break;
      }
      case 'A': {
        const rx = num(), ry = num(), rot = num(), large = num(), sweep = num(), ex = num() + ox, ey = num() + oy;
        for (const c of arcToCubics(x, y, rx, ry, rot, large !== 0, sweep !== 0, ex, ey)) cubic(c[0], c[1], c[2], c[3], c[4], c[5]);
        x = ex; y = ey;
        break;
      }
      case 'Z': {
        if (cur) { if (x !== sx || y !== sy) line(sx, sy); cur.closed = true; }
        x = sx; y = sy; cur = null; break;
      }
      default: throw new Error(`Unsupported path command ${cmd}`);
    }
    prev = C;
    if (C === 'Z' && hasNum()) cmd = 'L';
  }
  return out.filter(c => c.segs.length > 0);
}

/** Contours scaled into a w × h box (path drawn in a vw × vh viewBox). */
export function scaleContours(cs: Contour[], sx: number, sy: number): Contour[] {
  return cs.map(c => ({ closed: c.closed, start: [c.start[0] * sx, c.start[1] * sy], segs: c.segs.map(s => s.map((v, k) => v * (k % 2 ? sy : sx)) as Contour['segs'][number]) }));
}

export function contoursToD(cs: Contour[]): string {
  const f = (n: number) => +n.toFixed(2);
  return cs.map(c => `M${f(c.start[0])} ${f(c.start[1])}` + c.segs.map(s => `C${s.map(f).join(' ')}`).join('') + (c.closed ? 'Z' : '')).join('');
}

/** An SVG elliptical arc from (x1, y1) to (x2, y2) as cubic segments (SVG spec F.6). */
export function arcToCubics(x1: number, y1: number, rx: number, ry: number, rotDeg: number, large: boolean, sweep: boolean, x2: number, y2: number): [number, number, number, number, number, number][] {
  if (x1 === x2 && y1 === y2) return [];
  rx = Math.abs(rx); ry = Math.abs(ry);
  if (!rx || !ry) return [[x1 + (x2 - x1) / 3, y1 + (y2 - y1) / 3, x1 + 2 * (x2 - x1) / 3, y1 + 2 * (y2 - y1) / 3, x2, y2]];
  const phi = (rotDeg * Math.PI) / 180, cos = Math.cos(phi), sin = Math.sin(phi);
  const dx = (x1 - x2) / 2, dy = (y1 - y2) / 2;
  const x1p = cos * dx + sin * dy, y1p = -sin * dx + cos * dy;
  const lam = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
  if (lam > 1) { const k = Math.sqrt(lam); rx *= k; ry *= k; }
  const num = rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p, den = rx * rx * y1p * y1p + ry * ry * x1p * x1p;
  let co = Math.sqrt(Math.max(0, num / den));
  if (large === sweep) co = -co;
  const cxp = (co * rx * y1p) / ry, cyp = (-co * ry * x1p) / rx;
  const cx = cos * cxp - sin * cyp + (x1 + x2) / 2, cy = sin * cxp + cos * cyp + (y1 + y2) / 2;
  const ang = (ux: number, uy: number, vx: number, vy: number) => { const a = Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy); return a; };
  const t1 = ang(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
  let dt = ang((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry);
  if (!sweep && dt > 0) dt -= 2 * Math.PI; else if (sweep && dt < 0) dt += 2 * Math.PI;
  const n = Math.max(1, Math.ceil(Math.abs(dt) / (Math.PI / 2) - 1e-9)), step = dt / n, k = (4 / 3) * Math.tan(step / 4);
  const pt = (t: number): [number, number] => [cx + rx * Math.cos(t) * cos - ry * Math.sin(t) * sin, cy + rx * Math.cos(t) * sin + ry * Math.sin(t) * cos];
  const dv = (t: number): [number, number] => [-rx * Math.sin(t) * cos - ry * Math.cos(t) * sin, -rx * Math.sin(t) * sin + ry * Math.cos(t) * cos];
  const out: [number, number, number, number, number, number][] = [];
  for (let i = 0; i < n; i++) {
    const a = t1 + i * step, b = a + step, p0 = pt(a), p1 = pt(b), d0 = dv(a), d1 = dv(b);
    out.push([p0[0] + k * d0[0], p0[1] + k * d0[1], p1[0] - k * d1[0], p1[1] - k * d1[1], i === n - 1 ? x2 : p1[0], i === n - 1 ? y2 : p1[1]]);
  }
  return out;
}
