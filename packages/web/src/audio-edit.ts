// Sound clips the AI placed on the film with timeline_edit (edits.audio), mixed with the music. The editor shows
// them, sets their volume and deletes them, through core's timeline ops.
import type { AudioClip } from '@mografy/core';
import { runOps } from './timeline-ops.js';
import type { TimelineState } from './timeline-edit.js';

export const audioOf = (s: TimelineState): AudioClip[] => s.edits.audio ?? [];
/** Volume 0–1. */
export const setSoundVolume = (s: TimelineState, id: string, volume: number) =>
  runOps(s, [{ op: 'audio_volume', id, volume: Math.round(Math.min(1, Math.max(0, volume)) * 100) / 100 }]).state;
/** Remove a clip; the others stay where they are. */
export const removeSound = (s: TimelineState, id: string) => runOps(s, [{ op: 'audio_delete', id, ripple: false }]).state;
