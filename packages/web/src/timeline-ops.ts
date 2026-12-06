// The editor's way into core's timeline ops (applyTimelineOps): shots, parts and video clips are edited with the same
// checked ops the MCP's timeline_edit uses, so both make the same files. A failed op leaves the state unchanged.
import { applyTimelineOps, TimelineOpError } from '@mografy/core/browser';
import type { TimelineContext } from '@mografy/core/browser';
import { clean } from './timeline-edit.js';
import type { TimelineState } from './timeline-edit.js';

export type OpMedia = TimelineContext['media'];
export interface OpResult { state: TimelineState; error?: string | undefined; changes: string[] }

/** The project's videos in assets/ with their lengths (the editor's media list), so ops check clips against them. */
let known: OpMedia = [];
export function setOpMedia(list: OpMedia) { known = list; }

/** Apply `ops` to the timeline state; the layers as they play now and the known media are the ops' context. */
export function runOps(s: TimelineState, ops: readonly object[], extra: OpMedia = [], shots?: TimelineContext['shots'], sequence?: boolean): OpResult {
  const media = [...extra, ...known.filter(m => !extra.some(x => x.file === m.file))];
  const context: TimelineContext = { layers: s.layers.map(l => ({ id: l.id, name: l.name, in: l.in, out: l.out, locked: l.locked })), media, shots, sequence };
  try {
    const { edits, changes } = applyTimelineOps(s.edits, ops, context);
    return { state: { ...s, edits: clean(edits) }, changes };
  } catch (error) {
    if (error instanceof TimelineOpError) return { state: s, error: error.message, changes: [] };
    throw error;
  }
}
