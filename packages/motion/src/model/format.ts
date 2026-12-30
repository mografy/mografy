// The .mografy file format. A .mografy file is a mografy.json: the same settings (name, render, fonts, review …)
// with the animation in `motion` instead of a `scene` module, so Mografy opens it as a film as it is.
//
//   { "version": 1, "name": "…", "render": { "fps": 60, … }, "motion": { "v": 4, "width": …, "layers": […], "timeline": {…} } }
//
// Files from before this format ({ "format": "mografy-motion", "version": 3, … }) still open; they are written in
// the new shape the next time they are saved.
import { compactDoc, normalizeDoc } from './doc.ts';
import type { MotionDoc } from './types.ts';
import { writeOutPieces } from './pieces.ts';
import { autoGlow, FILM_LOOK } from './look.ts';

const FILM_GLOW = FILM_LOOK.glow;

/** Version of the document inside `motion`. 4 = the first one stored inside a mografy.json. */
export const MOTION_V = 4;
type Body = Omit<MotionDoc, 'format' | 'version' | 'name' | 'project'> & { v: number };
export interface MotionFile { version: 1; name: string; motion: Body; [setting: string]: unknown }

/** A legacy Motion file (format: 'mografy-motion' / 'mografy-app-motion'). */
export const isLegacyMotion = (raw: unknown): boolean => {
  const f = (raw as { format?: unknown } | null)?.format;
  return f === 'mografy-motion' || f === 'mografy-app-motion';
};
/** A .mografy / mografy.json that holds a Motion animation. */
export const isMotionFile = (raw: unknown): raw is MotionFile => !!raw && typeof raw === 'object' && typeof (raw as { motion?: unknown }).motion === 'object' && (raw as { motion?: unknown }).motion !== null;

/** Any .mografy file (new or legacy) as the document Motion edits. */
export function readMotion(file: unknown): MotionDoc {
  const raw = writeOutPieces(file);
  if (!isMotionFile(raw)) return normalizeDoc(raw);
  const { motion, name, version: _version, ...project } = raw;
  const { v: _v, ...body } = motion;
  const doc = normalizeDoc({ ...body, format: 'mografy-motion', version: 3, name: typeof name === 'string' && name ? name : 'Untitled' });
  if (Object.keys(project).length) doc.project = project;
  return doc;
}

/** The document as a .mografy file (a mografy.json with `motion`). Settings read from the file are kept. */
export function writeMotion(doc: MotionDoc): MotionFile {
  const { format: _f, version: _v, name, project, ...body } = compactDoc(doc);
  const keep = { ...(project ?? {}) };
  delete keep.scene;
  const render: Record<string, unknown> = { ...((keep.render as Record<string, unknown> | undefined) ?? {}), fps: doc.timeline.fps };
  // Mografy's glow washes light backgrounds out to white: follow the background unless the file set its own value.
  if (render.glow === undefined || render.glow === 0 || render.glow === FILM_GLOW) render.glow = autoGlow(doc.background);
  return { version: 1, name: name || 'Untitled', ...keep, render, motion: { v: MOTION_V, ...body } };
}

export const serializeMotion = (doc: MotionDoc) => JSON.stringify(writeMotion(doc), null, 2) + '\n';
