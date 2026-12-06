// Shot markers and shy rows on the timeline: thin layers over core's timeline ops (applyTimelineOps, shared with the
// MCP's timeline_edit), so the editor and the MCP change the timeline file the same way.
import type { TimelineState } from './timeline-edit.js';
import { runOps } from './timeline-ops.js';

/** Mark layers or tracks shy, or not (op shy_set): the timeline can hide them; they still draw. */
export const setShy = (s: TimelineState, ids: string[], shy: boolean) => ids.length ? runOps(s, [{ op: 'shy_set', ids, shy }]).state : s;
export const shyOf = (s: TimelineState) => new Set(s.edits.shy ?? []);
/**
 * Move where shot `index` ends (and the next starts): core's shot_set, as the MCP does. In a film with its own layers it
 * writes every shot end to `shots` and no layer moves; in a film without (`sequence`: its layers are its shots) it
 * moves the boundary between the two shot layers, which the state shows at once.
 */
export function setShotEnd(s: TimelineState, shots: readonly { end: number; title?: string | undefined }[], index: number, end: number, sequence = false): { state: TimelineState; error?: string | undefined } {
  const r = runOps(s, [{ op: 'shot_set', index, end }], [], shots, sequence);
  if (r.error || !sequence) return { state: r.state, error: r.error };
  const edits = r.state.edits.layers ?? {};
  const layers = r.state.layers.map(l => {
    const e = edits[l.id], was = s.edits.layers?.[l.id];
    if (!e || (e.in === was?.in && e.out === was?.out)) return l;
    const edited = new Set(l.edited); if (e.in !== undefined) edited.add('in'); if (e.out !== undefined) edited.add('out');
    return { ...l, in: e.in ?? l.in, out: e.out ?? l.out, edited: [...edited] };
  });
  return { state: { ...r.state, layers } };
}
/** The shot a time falls in (0-based), or -1 past the last shot. */
export const shotIndexAt = (shots: readonly { end: number }[], t: number) => shots.findIndex(x => t < x.end - 1e-6);
