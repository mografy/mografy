// `mografy dev|check|review|export <file.mografy>`: a Mografy Motion file becomes a film of its own in the library.
// The film is an ordinary project with the animation as the first clip on its timeline, so more clips, subtitles and
// music go around it. Opening a newer file of the same name replaces that clip's file and nothing else: where the clip
// sits and everything else in the film stay as they are. Renders land in the project, not next to the file.
import { existsSync, statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { atomicWrite, clipMadeFrom, createProject, libraryDir, queueProjectWrite, withFonts } from '@mografy/server';
import { motionDuration, paintColor, parseColor, readMotion, type MotionDoc } from '@mografy/motion';

export const isMotionFileArg = (arg: string) => /\.mografy$/i.test(arg) && existsSync(arg) && statSync(arg).isFile();

const TIMELINE = join('scenes', 'timeline.json'), SCENE = join('scenes', 'main.ts');
/** The name without what a browser adds to a second download: `Launch (1).mografy` is a newer `Launch.mografy`.
 * Names Windows keeps for itself (CON, NUL) cannot be folders there. */
const slug = (file: string) => basename(file).replace(/\.mografy$/i, '').replace(/\s*\(\d{1,3}\)$/, '').normalize('NFC').trim()
  .replace(/[^\p{L}\p{N}._-]+/gu, '-').replace(/-{2,}/g, '-').replace(/^[-.]+|[-.]+$/g, '').slice(0, 80).replace(/^(?=(con|prn|aux|nul|com\d|lpt\d)(\.|$))/i, 'motion-') || 'motion';
const seconds = (n: number) => Number(Math.max(1 / 60, n).toFixed(4));
// Behind an animation without a background the stage is white: what is drawn for a page is mostly dark.
const hex = (paint: string) => {
  const [r, g, b, a] = parseColor(paintColor(paint) || 'transparent');
  return a === 0 ? '#ffffff' : `#${[r, g, b].map(v => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0')).join('')}`;
};

/** The film under the clip: an empty stage of the animation's size and length. */
const stage = (doc: MotionDoc, title: string, duration: number) => `// An empty stage: the Mografy Motion animation is a clip on the timeline (scenes/timeline.json, clips/).
// Draw here what goes behind it. For a longer film raise \`duration\`; \`shots\` lists its shots by the second each ends.
import type { FrameContext } from '@mografy/runtime';

const duration = ${duration};
export const meta = { width: ${Math.round(doc.width)}, height: ${Math.round(doc.height)}, duration, fps: ${Math.min(60, Math.round(doc.timeline.fps || 60))}, background: '${hex(doc.background)}', shots: [{ title: ${JSON.stringify(title)}, end: duration }] };

export const params = {};

export function renderFrame(ctx: FrameContext) {
  ctx.canvas.fillStyle = meta.background;
  ctx.canvas.fillRect(0, 0, ctx.width, ctx.height);
}
`;
const LENGTH = /^(const duration = )([\d.]+)/m;

interface TimelineFile { version?: number; clips?: { id: string; file: string; start: number }[]; [key: string]: unknown }
const readJson = async (file: string): Promise<unknown> => JSON.parse(await readFile(file, 'utf8'));
const writeJson = (file: string, value: unknown) => atomicWrite(file, JSON.stringify(value, null, 2) + '\n');

/** What Motion shows and a film does not (yet), in words, so nothing goes missing without a word. */
export function missing(raw: unknown): string[] {
  interface Part { name?: string; hidden?: boolean; shaders?: { off?: boolean }[]; motionBlur?: unknown }
  const body = ((raw as { motion?: unknown }).motion ?? raw) as { layers?: Part[]; frames?: unknown[]; motionBlur?: unknown }, shown = (body.layers ?? []).filter(l => !l.hidden);
  const shaders = shown.filter(l => Array.isArray(l.shaders) && l.shaders.some(s => !s?.off)).map(l => l.name || 'a layer');
  return [
    ...(shaders.length ? [`Shader effects are not drawn yet: ${shaders.slice(0, 5).join(', ')}${shaders.length > 5 ? `, and ${shaders.length - 5} more` : ''}.`] : []),
    ...(body.motionBlur || shown.some(l => l.motionBlur) ? ['Motion blur set in Mografy Motion is not drawn on the clip.'] : []),
    ...((body.frames?.length ?? 0) > 1 ? [`The file has ${body.frames!.length} Frames; only the one that was open is in the film.`] : []),
  ];
}

const fontNote = (missing: string[]) => missing.length ? `Could not get ${missing.join(', ')} from Google Fonts, so that text shows in another font. Import the file again to try again.` : undefined;

export interface MotionImport { dir: string; result: 'created' | 'replaced' | 'same'; note?: string }

/** The film for a .mografy file: made the first time, its clip replaced after that. */
export async function importMotion(file: string): Promise<MotionImport> {
  const data = await readFile(file);
  let doc: MotionDoc, gaps: string[];
  try {
    const raw = JSON.parse(data.toString('utf8')) as { motion?: unknown; layers?: unknown } | null;
    if (!raw || typeof raw !== 'object' || !(raw.motion || Array.isArray(raw.layers))) throw new Error('no animation');
    doc = readMotion(raw); gaps = missing(raw);
  } catch (error) { throw new Error(`${file} is not a Mografy Motion file${error instanceof SyntaxError ? ' (not JSON)' : ''}.`); }
  // A film's own limits (sceneMeta): said here, before anything is written.
  if (![doc.width, doc.height].every(n => n >= 2 && n <= 7680)) throw new Error(`${file} is ${Math.round(doc.width)}×${Math.round(doc.height)}; a film can be 2 to 7680 pixels a side. Make the Frame smaller in Mografy Motion first.`);
  const name = slug(file), clip = `clips/${name}.mografy`, length = motionDuration(doc);

  // A folder of this name that is not this file's film (somebody's own project) is left alone.
  let dir = join(libraryDir(), name);
  for (let n = 2; existsSync(dir) && !(existsSync(join(dir, clip)) && existsSync(join(dir, SCENE))); n++) dir = join(libraryDir(), `${name}-${n}`);
  if (existsSync(join(dir, 'mografy.json'))) {
    const replaced = await replaceClip(dir, clip, data, doc, length);
    return gaps.length ? { ...replaced, note: [replaced.note, ...gaps].filter(Boolean).join('\n') } : replaced;
  }

  // Another run may have been interrupted: what is there is written again, the manifest comes last (createProject).
  const packed = await withFonts(data), fonts = fontNote(packed.missing);
  if (fonts) gaps.push(fonts);
  await atomicWrite(join(dir, clip), packed.data);
  const title = (doc.name && doc.name !== 'Untitled' ? doc.name.trim().slice(0, 120) : '') || name;
  await writeJson(join(dir, TIMELINE), { version: 1, clips: [{ id: 'motion', name: title, file: clip, start: 0, x: 0, y: 0, w: 1, h: 1 }] });
  await createProject(dir, title, stage(doc, title, seconds(length)));
  const music = musicOf(doc);
  if (music) {
    await atomicWrite(join(dir, music.path), music.data);
    const manifest = await readJson(join(dir, 'mografy.json')) as Record<string, unknown>;
    await writeJson(join(dir, 'mografy.json'), { ...manifest, audio: { path: music.path, bpm: 120, gain: music.gain } });
  }
  return { dir, result: 'created', ...(gaps.length ? { note: gaps.join('\n') } : {}) };
}

function replaceClip(dir: string, clip: string, data: Buffer, doc: MotionDoc, length: number): Promise<MotionImport> {
  return queueProjectWrite(dir, async () => {
    const before = await readFile(join(dir, clip));
    // The very file, still without fonts: they could not be fetched last time, so they are asked for again.
    const packed = clipMadeFrom(before, data) && !before.equals(data) ? undefined : await withFonts(data), same = !packed || packed.data.equals(before);
    // Read first: a timeline that cannot be read stops the import before anything is written.
    const timelineFile = join(dir, TIMELINE), timeline: TimelineFile = existsSync(timelineFile) ? await readJson(timelineFile) as TimelineFile : { version: 1 };
    const clips = timeline.clips ?? [], placed = clips.filter(c => c.file === clip);
    if (!same) await atomicWrite(join(dir, clip), packed.data);
    // Taken off the timeline since: it was asked for again, so it is put back at the start.
    if (!placed.length) {
      const ids = new Set(clips.map(c => c.id));
      let id = 'motion';
      for (let n = 2; ids.has(id); n++) id = `motion-${n}`;
      await writeJson(timelineFile, { ...timeline, clips: [...clips, { id, file: clip, start: 0, x: 0, y: 0, w: 1, h: 1 }] });
    }
    // A longer animation would be cut off by the film's end. The film only ever grows, by its one number, and only
    // while that number is written plainly in the scene.
    const end = seconds(Math.max(0, ...placed.map(c => c.start)) + length), sceneFile = join(dir, SCENE), scene = await readFile(sceneFile, 'utf8'), now = LENGTH.exec(scene);
    const notes = [packed && fontNote(packed.missing)];
    if (!now) notes.push(`The animation ends at ${end} s; make sure the film's duration in scenes/main.ts is at least that.`);
    else if (Number(now[2]) < end - 1e-3) { await atomicWrite(sceneFile, scene.replace(LENGTH, `$1${end}`)); notes.push(`The film is now ${end} s long, as the new animation is longer.`); }
    return { dir, result: same && placed.length ? 'same' : 'replaced', ...(notes.some(Boolean) ? { note: notes.filter(Boolean).join('\n') } : {}) };
  });
}

/** Music packed in the file, as a file for the film's own music row. Only for a new film: later it is the film's. */
function musicOf(doc: MotionDoc): { path: string; data: Buffer; gain: number } | undefined {
  const m = /^data:audio\/([\w.+-]+)[^,]*;base64,(.+)$/s.exec(doc.audio?.src ?? '');
  if (!m) return undefined;
  const kind = m[1]!.toLowerCase(), ext = { mpeg: 'mp3', mp3: 'mp3', wav: 'wav', 'x-wav': 'wav', wave: 'wav', mp4: 'm4a', 'x-m4a': 'm4a', m4a: 'm4a', aac: 'aac', ogg: 'ogg', flac: 'flac' }[kind];
  return ext ? { path: `assets/music.${ext}`, data: Buffer.from(m[2]!, 'base64'), gain: Math.max(0, Math.min(4, doc.audio!.volume ?? 1)) } : undefined;
}
