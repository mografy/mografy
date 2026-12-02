// Arrowheads on the open ends of a stroke. Drawn as filled shapes in the stroke's paint, sized from
// the stroke weight, and pointing the way the line leaves its end (curves included).
import type { Contour } from './path.ts';

export type ArrowHead = 'arrow' | 'triangle' | 'circle' | 'diamond' | 'bar';
export const ARROW_HEADS: ArrowHead[] = ['arrow', 'triangle', 'circle', 'diamond', 'bar'];
export const ARROW_LABELS: Record<ArrowHead | 'none', string> = { none: 'None', arrow: 'Line arrow', triangle: 'Triangle', circle: 'Circle', diamond: 'Diamond', bar: 'Bar' };

type P = [number, number];
const poly = (pts: P[]): Contour => ({ start: pts[0]!, segs: pts.slice(1).concat([pts[0]!]).map(([x, y], i, a) => { const [px, py] = i ? a[i - 1]! : pts[0]!; return [px + (x - px) / 3, py + (y - py) / 3, px + 2 * (x - px) / 3, py + 2 * (y - py) / 3, x, y]; }), closed: true });
function circle(cx: number, cy: number, r: number): Contour {
  const k = 0.5523 * r;
  return { start: [cx + r, cy], closed: true, segs: [
    [cx + r, cy + k, cx + k, cy + r, cx, cy + r], [cx - k, cy + r, cx - r, cy + k, cx - r, cy],
    [cx - r, cy - k, cx - k, cy - r, cx, cy - r], [cx + k, cy - r, cx + r, cy - k, cx + r, cy]] };
}

/** One head at point `e`, pointing along the unit vector (ux, uy). */
export function headAt(kind: ArrowHead, e: P, ux: number, uy: number, sw: number): Contour {
  const w = Math.max(sw, 0.5), nx = -uy, ny = ux;
  const at = (a: number, b: number): P => [e[0] + ux * a + nx * b, e[1] + uy * a + ny * b];
  switch (kind) {
    case 'triangle': return poly([at(w * 1.5, 0), at(-w * 2.5, w * 2), at(-w * 2.5, -w * 2)]);
    case 'circle': return circle(e[0], e[1], w * 1.8);
    case 'diamond': return poly([at(w * 2.4, 0), at(0, w * 2.2), at(-w * 2.4, 0), at(0, -w * 2.2)]);
    case 'bar': return poly([at(w / 2, w * 2.6), at(-w / 2, w * 2.6), at(-w / 2, -w * 2.6), at(w / 2, -w * 2.6)]);
    default: {
      // An open chevron as one outline: two arms `w` thick that meet at the tip.
      const L = w * 4, s = Math.sin(0.62), c = Math.cos(0.62), t = w / 2 / s;
      return poly([at(w * 0.35, 0), at(w * 0.35 - L * c, L * s), at(w * 0.35 - L * c - t * 0.9, L * s - w * 0.6), at(w * 0.35 - t * 2, 0), at(w * 0.35 - L * c - t * 0.9, -(L * s - w * 0.6)), at(w * 0.35 - L * c, -L * s)]);
    }
  }
}

const unit = (dx: number, dy: number): P | null => { const d = Math.hypot(dx, dy); return d > 1e-6 ? [dx / d, dy / d] : null; };

/** The heads for every open contour of `src` (the part of the outline the stroke follows). */
export function arrowHeads(src: Contour[], start: ArrowHead | undefined, end: ArrowHead | undefined, sw: number): Contour[] {
  const out: Contour[] = [];
  if (!start && !end) return out;
  for (const c of src) {
    if (c.closed || !c.segs.length) continue;
    if (end) {
      const s = c.segs[c.segs.length - 1]!, prev = c.segs.length > 1 ? c.segs[c.segs.length - 2]! : null;
      const from: P = prev ? [prev[4], prev[5]] : c.start;
      const u = unit(s[4] - s[2], s[5] - s[3]) ?? unit(s[4] - s[0], s[5] - s[1]) ?? unit(s[4] - from[0], s[5] - from[1]);
      if (u) out.push(headAt(end, [s[4], s[5]], u[0], u[1], sw));
    }
    if (start) {
      const s = c.segs[0]!;
      const u = unit(c.start[0] - s[0], c.start[1] - s[1]) ?? unit(c.start[0] - s[2], c.start[1] - s[3]) ?? unit(c.start[0] - s[4], c.start[1] - s[5]);
      if (u) out.push(headAt(start, c.start, u[0], u[1], sw));
    }
  }
  return out;
}
