// Mografy Motion animations placed on the film: the file is copied into clips/, then the timeline file gets a clip.
import type { AudioClip, Clip } from '@mografy/core';
import { newerLayers, type NewerLayer } from '@mografy/core/browser';
import { uploadApi } from './api.js';
import type { TimelineEditor } from './useTimeline.js';

interface MotionSize { name?: string; width?: number; height?: number }
interface SavedClips { clips: { path: string; name: string; width: number; height: number; seconds: number; sound?: { file: string; start: number; volume: number; seconds?: number } }[]; missing: string[]; length?: number }
export interface PlacedMotion { name: string; /** Layers a newer Motion made. */ newer: NewerLayer[]; /** Fonts that could not be fetched. */ fonts: string[]; /** Frames that start after the film's end, so they are not placed. */ late: string[]; /** Where the last clip ends, and the film's length now. */ end: number; length: number }
const round = (v: number) => Math.round(v * 1e4) / 1e4;

/** A new clip at `at`: the whole animation, as large as fits the film without changing its shape, in the middle. */
export function newClip(taken: readonly Clip[], file: string, motion: MotionSize, film: { width: number; height: number; duration: number; fps: number }, at: number): Clip {
  let id = 'motion';
  for (let n = 2; taken.some(c => c.id === id); n++) id = `motion-${n}`;
  const width = Number(motion.width) || film.width, height = Number(motion.height) || film.height;
  const scale = Math.min(film.width / width, film.height / height), w = round(width * scale / film.width), h = round(height * scale / film.height);
  const name = (motion.name && motion.name !== 'Untitled' ? motion.name : file.replace(/^.*\//, '').replace(/\.mografy$/i, '')).trim().slice(0, 120);
  return { id, ...(name ? { name } : {}), file, start: round(Math.max(0, Math.min(at, film.duration - 1 / film.fps))), x: round((1 - w) / 2), y: round((1 - h) / 2), w, h };
}

/** The clips for a file's Frames, one after the other from `at`, and their sounds. A Frame that would start after the film's end is left out. */
export function clipsFor(taken: readonly Clip[], saved: SavedClips['clips'], title: string, film: Parameters<typeof newClip>[3], at: number, sounds: readonly AudioClip[] = []): { clips: Clip[]; audio: AudioClip[]; late: string[] } {
  const clips: Clip[] = [], audio: AudioClip[] = [], late: string[] = [];
  let start = at;
  for (const { path, name, width, height, seconds, sound } of saved) {
    if (clips.length && start > film.duration - 1 / film.fps) { late.push(name); continue; }
    clips.push(newClip([...taken, ...clips], path, { name: saved.length > 1 ? name : title, width, height }, film, start));
    const from = clips.at(-1)!.start;
    if (sound && sound.start < seconds && from + sound.start < film.duration) {
      let n = 1;
      while ([...sounds, ...audio].some(a => a.id === `au${n}`)) n++;
      audio.push({ id: `au${n}`, file: sound.file, from: 0, to: round(Math.min(seconds - sound.start, sound.seconds ?? Infinity)), start: round(from + sound.start), volume: sound.volume, track: 'a1' });
    }
    start = from + seconds;
  }
  return { clips, audio, late };
}

/** Copy a .mografy file into the project and place it at `at`, each Frame as a clip. */
export async function placeMotionFile(editor: () => TimelineEditor, projectDir: string | undefined, file: File, film: { width: number; height: number; duration: number; fps: number }, at: number): Promise<PlacedMotion> {
  const saved = await uploadApi<SavedClips>(`clips?name=${encodeURIComponent(file.name)}&at=${at}&length=${film.duration}`, file, undefined, projectDir);
  const grown = { ...film, duration: saved.length ?? film.duration };
  const motion = JSON.parse(await file.text()) as MotionSize, { name = '' } = motion;
  let late: string[] = [], shown = name;
  // Fetching fonts takes seconds: the film may have been edited since.
  editor().commit(s => {
    const made = clipsFor(s.edits.clips ?? [], saved.clips, name, grown, at, s.edits.audio);
    late = made.late;
    shown = made.clips.map(c => c.name ?? c.file).join(', ');
    return { ...s, edits: { ...s.edits, clips: [...s.edits.clips ?? [], ...made.clips], ...(made.audio.length ? { audio: [...s.edits.audio ?? [], ...made.audio] } : {}) } };
  });
  return { name: shown, fonts: saved.missing, newer: newerLayers(motion), late, end: at + saved.clips.reduce((sum, c) => sum + c.seconds, 0), length: grown.duration };
}
