// Mografy Motion animations placed on the film: the file is copied into clips/, then the timeline file gets a clip.
import type { Clip } from '@mografy/core';
import { uploadApi } from './api.js';
import type { TimelineEditor } from './useTimeline.js';

interface MotionSize { name?: string; width?: number; height?: number }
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

/** Copy a .mografy file into the project and place it at `at`. Returns the clip's name. */
export async function placeMotionFile(editor: TimelineEditor, projectDir: string | undefined, file: File, film: { width: number; height: number; duration: number; fps: number }, at: number) {
  const { path } = await uploadApi<{ path: string }>(`clips?name=${encodeURIComponent(file.name)}`, file, undefined, projectDir);
  const raw = JSON.parse(await file.text()) as MotionSize & { motion?: MotionSize }, motion = { ...raw, ...raw.motion, name: raw.name ?? '' };
  let name = path;
  editor.commit(s => {
    const clip = newClip(s.edits.clips ?? [], path, motion, film, at);
    name = clip.name ?? path;
    return { ...s, edits: { ...s.edits, clips: [...s.edits.clips ?? [], clip] } };
  });
  return name;
}
