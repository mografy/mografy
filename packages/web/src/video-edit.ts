// Video clips (片段) the AI placed on the film with timeline_edit. The editor shows them, sets their volume and
// deletes them, through core's timeline ops (the same checked ops as the MCP's timeline_edit).
import { MIN_CLIP } from '@mografy/core/browser';
import type { VideoClip } from '@mografy/core';
import { runOps } from './timeline-ops.js';
import type { TimelineState } from './timeline-edit.js';

export { MIN_CLIP };
export const clipsOf = (s: TimelineState): VideoClip[] => s.edits.video ?? [];
/** Remove a clip; the others stay where they are. */
export const deleteClip = (s: TimelineState, id: string) => runOps(s, [{ op: 'video_delete', id, ripple: false }]).state;
/** Volume 0–1. */
export const setClipVolume = (s: TimelineState, id: string, volume: number) =>
  runOps(s, [{ op: 'video_volume', id, volume: Math.round(Math.min(1, Math.max(0, volume)) * 100) / 100 }]).state;
