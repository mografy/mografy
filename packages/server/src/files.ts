import { randomUUID, createHash } from 'node:crypto';
import { lstat, mkdir, open, readFile, realpath, rename, stat, unlink } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { clipMadeFrom, withFonts } from './clip-fonts.js';
import { soundOf, splitFrames, type MotionSound } from './clip-frames.js';
import { mediaDuration } from '@mografy/render';
import { PROJECT_STATE_DIR, retryWhileLocked } from '@mografy/render/fs-util';

export const sha256 = (data: string | Buffer) => createHash('sha256').update(data).digest('hex');

/** Write through a temp file + rename so readers never see a half-written file. */
export async function atomicWrite(path: string, data: string | Buffer | AsyncIterable<Uint8Array>, fixedMode?: number) {
  try { if ((await lstat(path)).isSymbolicLink()) throw new Error(`Refusing to write through a symlink: ${path}`); }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
  await mkdir(dirname(path), { recursive: true });
  const temp = join(dirname(path), `.tmp-${randomUUID()}`);
  const mode = fixedMode ?? await stat(path).then(s => s.mode & 0o777).catch(() => 0o644);
  const file = await open(temp, 'wx', mode);
  try {
    if (typeof data === 'string' || Buffer.isBuffer(data)) await file.writeFile(data);
    else for await (const chunk of data) await file.writeFile(chunk);
    await file.sync(); await file.close(); await retryWhileLocked(() => rename(temp, path));
  }
  finally { await file.close().catch(() => {}); await unlink(temp).catch(() => {}); }
}

const SOURCE = /\.(ts|mts|cts|js|mjs|cjs)$/;
/** Data a scene imports, such as the timeline editor's scenes/timeline.json. */
const DATA = /\.json$/;
const RESERVED = new Set([PROJECT_STATE_DIR, 'renders', 'node_modules', '.git', 'assets']);
/** Validate a project-relative scene source path from a client. */
export function sourcePath(root: string, path: string, data = false) {
  const parts = path.split('/');
  if (!path || isAbsolute(path) || path.includes('\\') || path.includes(':') || parts.some(p => !p || p === '.' || p === '..' || p.startsWith('.')))
    throw new Error(`Invalid source path: ${path}`);
  if (RESERVED.has(parts[0]!)) throw new Error(`Source files cannot live in ${parts[0]}/: ${path}`);
  if (!SOURCE.test(path) && !(data && DATA.test(path))) throw new Error(`Source files must be .ts or .js: ${path}`);
  if (data && path === 'mografy.json') throw new Error('mografy.json holds settings, not scene data');
  const file = resolve(root, path), local = relative(root, file);
  if (local.startsWith('..') || isAbsolute(local)) throw new Error(`Outside project: ${path}`);
  return file;
}

export async function readJson<T>(path: string): Promise<T | undefined> {
  try { return JSON.parse(await readFile(path, 'utf8')) as T; } catch { return undefined; }
}

const ASSET = /\.(mp3|wav|m4a|aac|ogg|oga|flac|png|jpe?g|webp|gif|svg|ttf|otf|woff2?|mp4)$/i;
/**
 * Save an uploaded file into the project's assets/ folder under a safe name.
 * An existing file with different content keeps its name; the upload gets -2, -3….
 */
export async function saveAsset(root: string, name: string, data: Buffer) {
  const base = name.split(/[\\/]/).pop()!.normalize('NFC').replace(/[^\p{L}\p{N}._\- ]+/gu, '-').replace(/\s+/g, '-').replace(/^[.-]+/, '');
  if (!base || !ASSET.test(base)) throw new Error('Use an audio, image, font or MP4 video file (mp3, wav, m4a, ogg, flac, png, jpg, webp, svg, ttf, otf, woff, mp4)');
  if (!data.length) throw new Error('The file is empty');
  const dot = base.lastIndexOf('.'), stem = base.slice(0, dot), ext = base.slice(dot);
  for (let i = 1; i < 1000; i++) {
    const file = `${stem}${i === 1 ? '' : `-${i}`}${ext}`, path = join(root, 'assets', file);
    const existing = await readFile(path).catch(() => undefined);
    if (existing && sha256(existing) === sha256(data)) return `assets/${file}`;
    if (!existing) { await atomicWrite(path, data); return `assets/${file}`; }
  }
  throw new Error('Too many files with that name');
}

/**
 * Save a Mografy Motion file (.mografy) into the project's clips/ folder, for a clip on the film's timeline.
 * The same content keeps its existing file; another file of the same name gets -2, -3….
 * A file with several Frames gives a clip for each, in their order. `missing`: fonts that could not be fetched.
 */
export interface SavedClips { clips: { path: string; name: string; width: number; height: number; seconds: number; /** Its sound, saved in assets/. */ sound?: { file: string; start: number; volume: number; seconds?: number | undefined } }[]; missing: string[]; /** The film's length now, when it was made longer. */ length?: number }
/** Saves an animation's sound in assets/, and finds how long it is. */
export async function keepSound(root: string, sound: MotionSound) {
  const file = await saveAsset(root, sound.name, sound.data);
  const seconds = await mediaDuration(join(root, file)).catch(() => undefined);
  return { file, start: sound.start, volume: sound.volume, ...(seconds ? { seconds } : {}) };
}
/** The film's length as written in the empty stage an imported animation gets (CLI, motion-file.ts). */
export const FILM_LENGTH = /^(const duration = )([\d.]+)/m;
/** Make an imported film longer by `by` seconds. Any other scene is the person's own and stays as it is. */
async function growFilm(root: string, by: number) {
  const file = join(root, 'scenes', 'main.ts'), scene = await readFile(file, 'utf8').catch(() => ''), now = FILM_LENGTH.exec(scene);
  if (!now || !scene.startsWith('// An empty stage: the Mografy Motion animation')) return false;
  await atomicWrite(file, scene.replace(FILM_LENGTH, `$1${Number(Math.min(3600, Number(now[2]) + by).toFixed(4))}`));
  return true;
}
/** `place`: where the clips go, in seconds, and the film's length there; an imported film is made long enough for them. */
export async function saveClips(root: string, name: string, data: Buffer, place?: { at: number; length: number }): Promise<SavedClips> {
  const base = name.split(/[\\/]/).pop()!.normalize('NFC').replace(/\.mografy$/i, '').replace(/[^\p{L}\p{N}._\- ]+/gu, '-').replace(/\s+/g, '-').replace(/^[.-]+/, '') || 'clip';
  let doc: { motion?: unknown; format?: unknown; layers?: unknown };
  try { doc = JSON.parse(data.toString('utf8')) as typeof doc; } catch { throw new Error('This is not a .mografy file (it is not JSON)'); }
  const isMotion = (!!doc && typeof doc.motion === 'object' && doc.motion !== null) || ((doc?.format === 'mografy-motion' || doc?.format === 'mografy-app-motion') && Array.isArray(doc.layers));
  if (!isMotion) throw new Error('This .mografy file holds no Mografy Motion animation');
  const missing = new Set<string>(), clips: SavedClips['clips'] = [];
  for (const { name: frame, width, height, seconds, data: own } of splitFrames(data)) {
    const sound = soundOf(own);
    clips.push({ path: await saveOne(root, base, own, missing), name: frame, width, height, seconds, ...(sound ? { sound: await keepSound(root, sound) } : {}) });
  }
  const over = place ? place.at + clips.reduce((sum, c) => sum + c.seconds, 0) - place.length : 0;
  return { clips, missing: [...missing], ...(place && over > 1e-3 && await growFilm(root, over) ? { length: Number((place.length + over).toFixed(4)) } : {}) };
}
async function saveOne(root: string, base: string, data: Buffer, missing: Set<string>) {
  let kept: Buffer | undefined;
  for (let i = 1; i < 1000; i++) {
    const file = `${base}${i === 1 ? '' : `-${i}`}.mografy`, path = join(root, 'clips', file);
    const existing = await readFile(path).catch(() => undefined);
    if (existing && clipMadeFrom(existing, data)) return `clips/${file}`;
    if (existing) continue;
    if (!kept) { const packed = await withFonts(data); kept = packed.data; for (const font of packed.missing) missing.add(font); }
    await atomicWrite(path, kept);
    return `clips/${file}`;
  }
  throw new Error('Too many clips with that name');
}

// Scaffolding and live updates share the same writer for each project directory.
const writers = new Map<string, Promise<unknown>>();
export async function queueProjectWrite<T>(dir: string, task: () => Promise<T>): Promise<T> {
  const key = await realpath(resolve(dir)).catch(() => resolve(dir));
  const next = (writers.get(key) ?? Promise.resolve()).then(task);
  const tail = next.catch(() => {});
  writers.set(key, tail);
  void tail.then(() => { if (writers.get(key) === tail) writers.delete(key); });
  return next;
}
