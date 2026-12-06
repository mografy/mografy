// Audio clips (音訊片段) on the timeline's audio tracks: a thin layer over core's audio_* ops, as video-edit.ts is
// for video clips. A sound dropped on the timeline goes on an audio track of its own above the music.
import type { AudioClip, TrackKind } from '@mografy/core';
import { runOps } from './timeline-ops.js';
import type { TimelineState } from './timeline-edit.js';
import { addTrack } from './tracks-edit.js';
import type { TrackNames } from './tracks-edit.js';

export const SOUND_NAME = /\.(mp3|wav|m4a|aac|ogg|oga|flac)$/i;
export const soundFiles = (list: FileList | File[]) => [...list].filter(f => SOUND_NAME.test(f.name));
export const audioOf = (s: TimelineState): AudioClip[] => s.edits.audio ?? [];

/** The sound's length in seconds, as the browser reads it. */
export function soundLength(file: File): Promise<number> {
  return new Promise(resolve => {
    const url = URL.createObjectURL(file), el = new Audio();
    const done = (v: number) => { URL.revokeObjectURL(url); resolve(Number.isFinite(v) && v > 0 ? v : 0); };
    el.preload = 'metadata';
    el.onloadedmetadata = () => done(el.duration); el.onerror = () => done(0);
    el.src = url;
  });
}

type Result = { state: TimelineState; id?: string | undefined; track?: string | undefined; error?: string | undefined };

/** Put `file` (its first `length` seconds) at `start` on `track`, or on a new audio track when none is given. */
export function addSound(s: TimelineState, names: TrackNames, file: string, start: number, length: number, track?: string): Result {
  let base = s, onto = track;
  if (!onto) {
    const made = addTrack(s, names, 'audio' as TrackKind);
    if (made.error || !made.id) return { state: s, error: made.error ?? 'no track' };
    base = made.state; onto = made.id;
  }
  const r = runOps(base, [{ op: 'audio_add', file, start: Math.max(0, start), to: length, track: onto }], [{ file, kind: 'audio', duration: length }]);
  if (r.error) return { state: s, error: r.error };
  const id = audioOf(r.state).find(c => !audioOf(s).some(b => b.id === c.id))?.id;
  return { state: r.state, id, track: onto };
}
export const removeSound = (s: TimelineState, id: string) => runOps(s, [{ op: 'audio_delete', id }]).state;
