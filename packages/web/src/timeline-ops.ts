// The editor's way into core's timeline ops (applyTimelineOps): segments and video clips are edited with the same
// checked ops the MCP's timeline_edit uses, so both make the same files. A failed op leaves the state unchanged.
import { applyTimelineOps, TimelineOpError } from '@mografy/core/browser';
import type { TimelineContext } from '@mografy/core/browser';
import { clean } from './timeline-edit.js';
import type { TimelineState } from './timeline-edit.js';

export type OpMedia = TimelineContext['media'];
export interface OpResult { state: TimelineState; error?: string | undefined; changes: string[] }

/** Apply `ops` to the timeline state; the layers as they play now are the ops' context. */
export function runOps(s: TimelineState, ops: readonly object[], media: OpMedia = []): OpResult {
  const context: TimelineContext = { layers: s.layers.map(l => ({ id: l.id, name: l.name, in: l.in, out: l.out, locked: l.locked })), media };
  try {
    const { edits, changes } = applyTimelineOps(s.edits, ops, context);
    return { state: { ...s, edits: clean(edits) }, changes };
  } catch (error) {
    if (error instanceof TimelineOpError) return { state: s, error: error.message, changes: [] };
    throw error;
  }
}
