// Small ready-made animations placed in a Mografy Motion file ("pieces"): a group whose layers hold the keyframes of one
// round, starting at `at`. Motion plays that round on a clock of its own, again and again or once. What draws a file
// here reads plain keyframes, so the rounds are written out before anything else looks at it.
import { sampleTrack } from './timeline.ts';
import type { Keyframe } from './types.ts';

interface Piece { at: number; len: number; rest?: number; loop?: boolean }
interface RawLayer { id: string; kind?: string; parent?: string; piece?: Piece }
interface RawBody { layers?: RawLayer[]; timeline?: { duration: number; tracks?: Record<string, Record<string, Keyframe[]>> } }
const EPS = 1e-6, JUST_BEFORE = 5e-4;
const good = (p: Piece | undefined): p is Piece => !!p && Number.isFinite(p.at) && Number.isFinite(p.len) && p.len > 0;
const time = (t: number) => Number(t.toFixed(6));

/** One track of a piece, for the whole timeline. */
function rounds(keys: Keyframe[], p: Piece, end: number, key: string): Keyframe[] {
  const at = p.at, last = keys[keys.length - 1]!, value = (t: number) => sampleTrack(keys, t, key) as Keyframe['v'];
  if (p.loop === false) {
    const stop = at + Math.min(p.len, p.rest ?? p.len);
    if (last.t <= stop + EPS) return keys;
    // Stopped halfway a movement: short straight steps follow its curve up to there.
    const out = keys.filter(k => k.t < stop - EPS).map(k => ({ ...k })), cut = out[out.length - 1];
    if (cut && cut.ease !== 'hold') {
      const steps = Math.max(1, Math.ceil((stop - cut.t) * 30));
      cut.ease = 'linear';
      for (let i = 1; i < steps; i++) { const t = cut.t + (stop - cut.t) * i / steps; out.push({ t: time(t), v: value(t), ease: 'linear' }); }
    }
    return [...out, { t: time(stop), v: value(stop), ease: 'hold' }];
  }
  const round = keys.filter(k => k.t < at + p.len - EPS), out: Keyframe[] = [];
  if (!round.length || at + p.len >= end - EPS) return keys;
  for (let shift = 0; at + shift < end + EPS; shift += p.len) {
    // A round starts as its first keyframe looks and holds its last look until the next one starts.
    if (shift && round[0]!.t > at + EPS) out.push({ t: time(at + shift), v: round[0]!.v, ease: 'hold' });
    out.push(...round.map(k => ({ ...k, t: time(k.t + shift) })));
    if (last.t >= at + p.len - EPS) out.push({ t: time(at + shift + p.len - JUST_BEFORE), v: value(at + p.len - JUST_BEFORE), ease: 'hold' });
    else out[out.length - 1]!.ease = 'hold';
  }
  return out;
}

/** The file with every piece's rounds written out as keyframes; the very same object when it has none. */
export function writeOutPieces<T>(raw: T): T {
  const bodyOf = (file: unknown) => ((file as { motion?: RawBody } | null)?.motion ?? file) as RawBody | null;
  if (!Array.isArray(bodyOf(raw)?.layers) || !bodyOf(raw)!.layers!.some(l => l?.piece)) return raw;
  const file = structuredClone(raw), body = bodyOf(file)!, by = new Map(body.layers!.map(l => [l.id, l])), tracks = body.timeline?.tracks ?? {}, end = body.timeline?.duration ?? 0;
  for (const l of body.layers!) {
    let group = l.parent ? by.get(l.parent) : undefined;
    for (let hops = 0; group && !good(group.piece) && hops < 64; hops++) group = group.parent ? by.get(group.parent) : undefined;
    if (!group || !good(group.piece)) continue;
    for (const [key, keys] of Object.entries(tracks[l.id] ?? {})) if (keys?.length) tracks[l.id]![key] = rounds(keys, group.piece, end, key);
  }
  for (const l of body.layers!) delete l.piece;
  return file;
}
