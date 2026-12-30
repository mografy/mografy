// `mografy check --motion` on a launch film: does every cut read as one movement? `smoothness` sees a jump between two
// frames; it cannot see a thing that fades to an empty frame before the next fades in, which is what people call "not
// continuous". This looks at the frames round each cut for what is carried across it.
import { joinCore } from './join-core.js';
import type { Carried } from './join-core.js';
import type { MotionFrames } from './smoothness.js';

/**
 * Set on 60 cuts of three films that were graded by eye before and after they were joined, as the check sees them (without
 * motion blur). around: seconds looked at on each side of a cut. thin: with less detail than this, against what stands there
 * before and after, the frame is nearly bare; then one thing must be there whole. empty: its strongest edge, against theirs,
 * below which even that thing is fading. lost: the share of a frame's detail that stood in the frame two before it, moved or
 * a little blurred; below it, in a frame under `sparse`, nothing leads to the new thing. light: the change of mean brightness
 * (0–255) in one frame that reads as a flash. flow: the speed, in widths a second, from which a turn back counts.
 */
export const CONTINUITY = { around: .4, thin: .4, empty: .88, sparse: .6, lost: .1, light: 42, flow: .5 } as const;

export type JoinFault = 'empty' | 'unrelated' | 'flash' | 'reverses' | 'unheld';
export interface Join {
  shot: number; time: number;
  /** When the picture is thinnest. */ at: number;
  /** Detail left at that moment, and its strongest edge, against the shots on both sides (1 = as much). */ left: number; solid: number;
  /** Smallest share of a frame's detail that came from the frames before it. */ carried: number;
  /** Largest change of mean brightness in one frame. */ light: number;
  faults: JoinFault[];
}

const round = (n: number, k = 100) => Math.round(n * k) / k;
const median = (v: number[]) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)] ?? 0;

/** One entry for every cut between two shots. Empty without `width`. The search runs compiled (join-core) unless `engine` is 'js'; both give the same numbers. */
export function joins(frames: MotionFrames, shots: readonly { end: number }[] = [], engine: 'auto' | 'js' = 'auto'): Join[] {
  const { size, data, step, width: W } = frames;
  if (!W) return [];
  const H = size / W, count = Math.floor(data.length / size), cache = new Map<number, { d: Float32Array; mass: number; peak: number; mean: number }>();
  // Detail: how far a pixel stands out from the soft ground round it.
  const look = (f: number) => {
    const known = cache.get(f); if (known) return known;
    const o = f * size, R = 6, sum = new Float64Array((W + 1) * (H + 1)), d = new Float32Array(size); let total = 0, mass = 0;
    for (let y = 0; y < H; y++) { let row = 0; for (let x = 0; x < W; x++) { row += data[o + y * W + x]!; sum[(y + 1) * (W + 1) + x + 1] = sum[y * (W + 1) + x + 1]! + row; } total += row; }
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const x0 = Math.max(0, x - R), x1 = Math.min(W, x + R + 1), y0 = Math.max(0, y - R), y1 = Math.min(H, y + R + 1);
      const ground = (sum[y1 * (W + 1) + x1]! - sum[y0 * (W + 1) + x1]! - sum[y1 * (W + 1) + x0]! + sum[y0 * (W + 1) + x0]!) / ((x1 - x0) * (y1 - y0));
      mass += d[y * W + x] = Math.min(40, Math.max(0, Math.abs(data[o + y * W + x]! - ground) - 3));
    }
    const top = Float32Array.from(d).sort(), n = Math.max(1, Math.round(size * .002)); let peak = 0;
    for (let i = size - n; i < size; i++) peak += top[i]! / n;
    const out = { d, mass, peak, mean: total / size }; cache.set(f, out); return out;
  };
  const B = 8, S = 22, T = 16; // a pan across the frame in .84 s goes 20 tiny pixels in two frames
  const search = engine === 'auto' && shots.length > 1 ? joinCore(W, H) : undefined;
  /** How much of frame b stood in frame a, and the mean way it went in pixels. */
  const from = (a: number, b: number): Carried => {
    const d = look(b).d;
    if (search) return search(data.subarray(a * size, (a + 1) * size), data.subarray(b * size, (b + 1) * size), d);
    const A = a * size, C = b * size; let all = 0, got = 0, gx = 0, gy = 0;
    for (let y = 0; y + B <= H; y += B) for (let x = 0; x + B <= W; x += B) {
      let w = 0, mq = 0, qq = 0;
      for (let j = y; j < y + B; j++) for (let i = x; i < x + B; i++) { w += d[j * W + i]!; const v = data[C + j * W + i]!; mq += v; qq += v * v; }
      if (w < 60) continue;
      mq /= B * B; const nq = Math.sqrt(Math.max(1e-3, qq - mq * mq * B * B)); let best = 0, bx = 0, by = 0;
      for (let v = Math.max(0, y - T); v <= Math.min(H - B, y + T); v++) for (let u = Math.max(0, x - S); u <= Math.min(W - B, x + S); u++) {
        let m = 0, mm = 0, c = 0;
        for (let j = 0; j < B; j++) { const p = A + (v + j) * W + u, q = C + (y + j) * W + x; for (let i = 0; i < B; i++) { const s = data[p + i]!; m += s; mm += s * s; c += s * data[q + i]!; } }
        m /= B * B; const ns = Math.sqrt(Math.max(1e-3, mm - m * m * B * B)); if (ns < nq * .45) continue;
        const r = (c - m * mq * B * B) / (ns * nq) - (Math.abs(u - x) + Math.abs(v - y)) * .0005; if (r > best) { best = r; bx = x - u; by = y - v; }
      }
      const k = Math.min(1, Math.max(0, (best - .6) / .3)) * w; all += w; got += k; gx += k * bx; gy += k * by;
    }
    return { share: all ? got / all : 1, x: got ? gx / got : 0, y: got ? gy / got : 0 };
  };
  return shots.slice(0, -1).map(({ end }, shot) => {
    const c = Math.round(end / step), r = Math.round(CONTINUITY.around / step), lo = Math.max(2, c - r), hi = Math.min(count - 1, c + r);
    const range = (a: number, b: number) => Array.from({ length: Math.max(0, Math.min(count - 1, b) - Math.max(0, a) + 1) }, (_, i) => Math.max(0, a) + i);
    const rest = (key: 'mass' | 'peak') => Math.max(1, Math.min(median(range(lo - 8, lo).map(f => look(f)[key])), median(range(hi, hi + 8).map(f => look(f)[key]))));
    const mass = rest('mass'), peak = rest('peak'), list = range(lo, hi); if (!list.length) return { shot, time: end, at: end, left: 1, solid: 1, carried: 1, light: 0, faults: [] };
    let at = lo, solid = Infinity, left = Infinity, light = 0, carried = 1; const way: { x: number; y: number }[] = [];
    for (const f of list) {
      const l = look(f); left = Math.min(left, l.mass / mass); if (l.peak / peak < solid) { solid = l.peak / peak; at = f; }
      light = Math.max(light, Math.abs(l.mean - look(f - 1).mean)); const g = from(f - 2, f); carried = Math.min(carried, g.share); way.push({ x: g.x / 2, y: g.y / 2 });
    }
    const faults: JoinFault[] = [];
    // Judged as it is told: a share shown as 10 % passes a limit of 10 %.
    if (left < CONTINUITY.thin && solid < CONTINUITY.empty) faults.push('empty');
    else if (left < CONTINUITY.sparse && round(carried) < CONTINUITY.lost) faults.push('unrelated');
    if (light > CONTINUITY.light) faults.push('flash');
    const mean = (a: { x: number; y: number }[]) => ({ x: a.reduce((s, v) => s + v.x, 0) / a.length / W / step, y: a.reduce((s, v) => s + v.y, 0) / a.length / W / step });
    const mid = Math.max(1, Math.min(way.length - 3, c - lo)), a = mean(way.slice(Math.max(0, mid - 5), mid)), b = mean(way.slice(mid + 2, mid + 7)), la = Math.hypot(a.x, a.y), lb = Math.hypot(b.x, b.y);
    if (la > CONTINUITY.flow && lb > CONTINUITY.flow && (a.x * b.x + a.y * b.y) / (la * lb) < -.5) faults.push('reverses');
    cache.clear();
    return { shot, time: end, at: round(at * step), left: round(left), solid: round(solid), carried: round(carried), light: round(light, 10), faults };
  });
}

const FAULT: Record<JoinFault, (j: Join) => string> = {
  empty: j => `the frame is nearly empty at ${j.at.toFixed(2)}s (${Math.round(j.left * 100)} % of the detail left)`,
  unrelated: j => `nothing before it leads to what comes at ${j.at.toFixed(2)}s`,
  flash: j => `the light changes by ${j.light} of 255 in one frame`,
  reverses: () => 'the movement turns back on its way',
  unheld: () => 'a straight cut, but the ground does not flip or the line does not stay at its place and size',
};

/**
 * A straight cut (`via: 'cut'`) is the one cut that may flash: when the ground flips between light and dark and a line stands
 * at the same place and size on both sides of it, so the line carries the cut. flip: the least change of mean brightness
 * (0–255) across it; place: how far the line's middle may move, in pixels of a frame 1920 wide; size: its height, as a share.
 */
export const STRAIGHT_CUT = { flip: 60, place: 24, size: .05 } as const;
/** The joins with the straight cuts judged by that rule instead: passed whole, or failed as `unheld`. */
export function straightCuts(list: readonly Join[], frames: MotionFrames & { traces?: readonly { lines: readonly { box: readonly number[] }[] }[] | undefined }, shots: readonly { end: number; via?: string | undefined }[] = []): Join[] {
  const { size, data, step } = frames, count = Math.floor(data.length / Math.max(1, size)), mean = (f: number) => { const o = Math.max(0, Math.min(count - 1, f)) * size; let t = 0; for (let i = 0; i < size; i++) t += data[o + i]!; return t / size; };
  return list.map(j => {
    if (shots[j.shot]?.via !== 'cut') return j;
    const c = Math.round(shots[j.shot]!.end / step), flip = Math.abs(mean(c + 2) - mean(c - 2)), a = frames.traces?.[c - 2]?.lines ?? [], b = frames.traces?.[c + 1]?.lines ?? [];
    const mid = (x: readonly number[]) => [x[0]! + x[2]! / 2, x[1]! + x[3]! / 2] as const;
    const held = a.some(p => b.some(q => { const [px, py] = mid(p.box), [qx, qy] = mid(q.box); return Math.hypot(px - qx, py - qy) <= STRAIGHT_CUT.place && Math.abs(p.box[3]! / q.box[3]! - 1) <= STRAIGHT_CUT.size; }));
    return { ...j, faults: flip >= STRAIGHT_CUT.flip && held ? [] : ['unheld'] };
  });
}
/** Warnings of `mografy check --motion` for the cuts that do not read as one movement. */
export function joinWarnings(list: readonly Join[]): string[] {
  const bad = list.filter(j => j.faults.length), name = (n: number) => `S${String(n + 1).padStart(2, '0')}`;
  return bad.length ? [`not-joined: ${bad.length} of ${list.length} cuts do not read as one movement: ${bad.map(j => `${name(j.shot)}→${name(j.shot + 1)} ${j.time}s, ${j.faults.map(f => FAULT[f](j)).join(' and ')}`).join('; ')}. Let one thing carry each cut: both shots on one strip (\`pan\`), a thing pushed out by the next one's edge (\`pushed\`), or one thing that becomes the next; no fade to an empty frame (the Skill's launch-film.md).`] : [];
}
