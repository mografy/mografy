// Mografy Motion animations placed on the film: the file is copied into clips/, then the timeline file gets a clip.
import type { Clip } from '@mografy/core';
import { uploadApi } from './api.js';
import type { TimelineEditor } from './useTimeline.js';

interface MotionSize { name?: string; width?: number; height?: number }
interface SavedClips { clips: { path: string; name: string; width: number; height: number; seconds: number }[]; gaps: MotionGap[]; missing: string[] }
export interface MotionGap { what: 'shaders' | 'motionBlur'; names: string[] }
export interface PlacedMotion { name: string; gaps: MotionGap[]; /** Fonts that could not be fetched. */ fonts: string[]; /** Frames that start after the film's end, so they are not placed. */ late: string[] }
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

/** The clips for a file's Frames, one after the other from `at`. A Frame that would start after the film's end is left out. */
export function clipsFor(taken: readonly Clip[], saved: SavedClips['clips'], title: string, film: Parameters<typeof newClip>[3], at: number): { clips: Clip[]; late: string[] } {
  const clips: Clip[] = [], late: string[] = [];
  let start = at;
  for (const { path, name, width, height, seconds } of saved) {
    if (clips.length && start > film.duration - 1 / film.fps) { late.push(name); continue; }
    clips.push(newClip([...taken, ...clips], path, { name: saved.length > 1 ? name : title, width, height }, film, start));
    start = clips.at(-1)!.start + seconds;
  }
  return { clips, late };
}

/** Copy a .mografy file into the project and place it at `at`, each Frame as a clip. */
export async function placeMotionFile(editor: TimelineEditor, projectDir: string | undefined, file: File, film: { width: number; height: number; duration: number; fps: number }, at: number): Promise<PlacedMotion> {
  const saved = await uploadApi<SavedClips>(`clips?name=${encodeURIComponent(file.name)}`, file, undefined, projectDir);
  const { name = '' } = JSON.parse(await file.text()) as MotionSize;
  let late: string[] = [], shown = name;
  editor.commit(s => {
    const made = clipsFor(s.edits.clips ?? [], saved.clips, name, film, at);
    late = made.late;
    shown = made.clips.map(c => c.name ?? c.file).join(', ');
    return { ...s, edits: { ...s.edits, clips: [...s.edits.clips ?? [], ...made.clips] } };
  });
  return { name: shown, gaps: saved.gaps, fonts: saved.missing, late };
}
