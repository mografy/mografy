// `mografy dev|check|review|export <file.mografy>`: a Mografy Motion file becomes a film of its own in the library.
// The film is an ordinary project with the animation as the first clip on its timeline (each Frame of the file a clip), so more clips, subtitles and
// music go around it. Opening a newer file of the same name replaces that clip's file and nothing else: where the clip
// sits and everything else in the film stay as they are. Renders land in the project, not next to the file.
import { existsSync, statSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { atomicWrite, clipMadeFrom, createProject, frameOf, libraryDir, motionGaps, queueProjectWrite, splitFrames, withFonts, type MotionFrame } from '@mografy/server';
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
const stage = (doc: MotionDoc, shots: { title: string; end: number }[], duration: number) => `// An empty stage: the Mografy Motion animation is a clip on the timeline (scenes/timeline.json, clips/).
// Draw here what goes behind it. For a longer film raise \`duration\`; \`shots\` lists its shots by the second each ends.
import type { FrameContext } from '@mografy/runtime';

const duration = ${duration};
export const meta = { width: ${Math.round(doc.width)}, height: ${Math.round(doc.height)}, duration, fps: ${Math.min(60, Math.round(doc.timeline.fps || 60))}, background: '${hex(doc.background)}', shots: [${shots.map((s, i) => `{ title: ${JSON.stringify(s.title)}, end: ${i === shots.length - 1 ? 'duration' : s.end} }`).join(', ')}] };

export const params = {};

export function renderFrame(ctx: FrameContext) {
  ctx.canvas.fillStyle = meta.background;
  ctx.canvas.fillRect(0, 0, ctx.width, ctx.height);
}
`;
/** clipSchema's limit on a timeline. */
const MOST_CLIPS = 32;
const LENGTH = /^(const duration = )([\d.]+)/m;

interface TimelineFile { version?: number; clips?: { id: string; file: string; start: number }[]; [key: string]: unknown }
const readJson = async (file: string): Promise<unknown> => JSON.parse(await readFile(file, 'utf8'));
const writeJson = (file: string, value: unknown) => atomicWrite(file, JSON.stringify(value, null, 2) + '\n');

/** What Motion shows and a film does not (yet), in words, so nothing goes missing without a word. */
export const missing = (data: Buffer): string[] => motionGaps(data).map(({ what, names }) => {
  const list = `${names.slice(0, 5).join(', ')}${names.length > 5 ? `, and ${names.length - 5} more` : ''}`;
  return what === 'shaders' ? `Shader effects are not drawn yet: ${list}.` : 'Motion blur set in Mografy Motion is not drawn on the clip.';
});

const fontNote = (missing: string[]) => missing.length ? `Could not get ${missing.join(', ')} from Google Fonts, so that text shows in another font. Import the file again to try again.` : undefined;

export interface MotionImport { dir: string; result: 'created' | 'replaced' | 'same'; note?: string }

interface Part extends MotionFrame { doc: MotionDoc; length: number }
interface PlacedClip { id: string; name?: string; file: string; start: number; x: number; y: number; w: number; h: number }

/** A clip as large as fits the film without changing its shape, in the middle. */
function placed(taken: readonly { id: string }[], file: string, name: string, part: Part, film: { width: number; height: number }, start: number): PlacedClip {
  const ids = new Set(taken.map(c => c.id)), round = (v: number) => Math.round(v * 1e4) / 1e4;
  let id = 'motion';
  for (let n = 2; ids.has(id); n++) id = `motion-${n}`;
  const scale = Math.min(film.width / part.doc.width, film.height / part.doc.height), w = round(part.doc.width * scale / film.width), h = round(part.doc.height * scale / film.height);
  return { id, name: name.slice(0, 120), file, start: Number(start.toFixed(4)), x: round((1 - w) / 2), y: round((1 - h) / 2), w, h };
}

/**
 * The film for a .mografy file: made the first time, its clips replaced after that. Each Frame of the file is a clip,
 * one after the other; the first lies in clips/<name>.mografy, the others in clips/<name>.2.mografy and on.
 */
export async function importMotion(file: string): Promise<MotionImport> {
  const data = await readFile(file);
  let parts: Part[], gaps: string[], docName: string | undefined;
  try {
    const raw = JSON.parse(data.toString('utf8')) as { motion?: unknown; layers?: unknown } | null;
    if (!raw || typeof raw !== 'object' || !(raw.motion || Array.isArray(raw.layers))) throw new Error('no animation');
    docName = readMotion(raw).name;
    parts = splitFrames(data).map(frame => { const doc = readMotion(JSON.parse(frame.data.toString('utf8'))); return { ...frame, doc, length: motionDuration(doc) }; });
    gaps = missing(data);
  } catch (error) { throw new Error(`${file} is not a Mografy Motion file${error instanceof SyntaxError ? ' (not JSON)' : ''}.`); }
  // A film's own limits (sceneMeta): said here, before anything is written.
  for (const { doc } of parts) if (![doc.width, doc.height].every(n => n >= 2 && n <= 7680)) throw new Error(`${file} is ${Math.round(doc.width)}×${Math.round(doc.height)}; a film can be 2 to 7680 pixels a side. Make the Frame smaller in Mografy Motion first.`);
  if (parts.length > MOST_CLIPS) { gaps.push(`A film holds ${MOST_CLIPS} clips; the last ${parts.length - MOST_CLIPS} Frames were left out.`); parts = parts.slice(0, MOST_CLIPS); }
  const name = slug(file), clip = `clips/${name}.mografy`, first = parts[0]!;

  // A folder of this name that is not this file's film (somebody's own project) is left alone.
  let dir = join(libraryDir(), name);
  for (let n = 2; existsSync(dir) && !(existsSync(join(dir, clip)) && existsSync(join(dir, SCENE))); n++) dir = join(libraryDir(), `${name}-${n}`);
  if (existsSync(join(dir, 'mografy.json'))) {
    const replaced = await replaceClips(dir, name, parts);
    return gaps.length ? { ...replaced, note: [replaced.note, ...gaps].filter(Boolean).join('\n') } : replaced;
  }

  // Another run may have been interrupted: what is there is written again, the manifest comes last (createProject).
  const title = (docName && docName !== 'Untitled' ? docName.trim().slice(0, 120) : '') || name;
  const clips: PlacedClip[] = [], lost = new Set<string>();
  let end = 0;
  for (const [i, part] of parts.entries()) {
    const path = i ? `clips/${name}.${i + 1}.mografy` : clip, packed = await withFonts(part.data);
    for (const font of packed.missing) lost.add(font);
    await atomicWrite(join(dir, path), packed.data);
    clips.push(placed(clips, path, parts.length > 1 ? part.name : title, part, first.doc, end));
    end += part.length;
  }
  const fonts = fontNote([...lost]);
  if (fonts) gaps.push(fonts);
  await writeJson(join(dir, TIMELINE), { version: 1, clips });
  let at = 0;
  await createProject(dir, title, stage(first.doc, parts.length > 1 ? parts.map(p => ({ title: p.name, end: seconds(at += p.length) })) : [{ title, end: 0 }], seconds(end)));
  const music = musicOf(first.doc);
  if (music) {
    await atomicWrite(join(dir, music.path), music.data);
    const manifest = await readJson(join(dir, 'mografy.json')) as Record<string, unknown>;
    await writeJson(join(dir, 'mografy.json'), { ...manifest, audio: { path: music.path, bpm: 120, gain: music.gain } });
  }
  return { dir, result: 'created', ...(gaps.length ? { note: gaps.join('\n') } : {}) };
}

const ownClip = (name: string, file: string) => file === `clips/${name}.mografy` || (file.startsWith(`clips/${name}.`) && /^\.\d+\.mografy$/.test(file.slice(`clips/${name}`.length)));

/** Which file of the film each Frame goes to: the one that holds it now, else a new one. */
async function filesFor(dir: string, name: string, parts: Part[]): Promise<{ path: string; before?: Buffer }[]> {
  const own = (await readdir(join(dir, 'clips'))).filter(f => ownClip(name, `clips/${f}`));
  const now = await Promise.all(own.map(async f => { const before = await readFile(join(dir, 'clips', f)); return { path: `clips/${f}`, before, frame: frameOf(before) }; }));
  const main = now.find(f => f.path === `clips/${name}.mografy`)!, taken = new Set<string>();
  const found = parts.map(part => { const f = part.id ? now.find(x => x.frame === part.id) : undefined; if (f) taken.add(f.path); return f; });
  // The first import had one Frame without a name for it, or the only Frame there is: that is the film's first clip.
  if (!taken.has(main.path) && (parts.length === 1 || !main.frame)) { const i = found.findIndex(f => !f); if (i >= 0) { found[i] = main; taken.add(main.path); } }
  const used = new Set(now.map(f => f.path));
  return found.map(f => {
    if (f) return { path: f.path, before: f.before };
    let n = 2;
    while (used.has(`clips/${name}.${n}.mografy`)) n++;
    used.add(`clips/${name}.${n}.mografy`);
    return { path: `clips/${name}.${n}.mografy` };
  });
}

function replaceClips(dir: string, name: string, parts: Part[]): Promise<MotionImport> {
  return queueProjectWrite(dir, async () => {
    const files = await filesFor(dir, name, parts), lost = new Set<string>(), notes: string[] = [];
    // Read first: a timeline that cannot be read stops the import before anything is written.
    const timelineFile = join(dir, TIMELINE), timeline: TimelineFile = existsSync(timelineFile) ? await readJson(timelineFile) as TimelineFile : { version: 1 };
    const clips = [...timeline.clips ?? []] as PlacedClip[], sceneFile = join(dir, SCENE), scene = await readFile(sceneFile, 'utf8');
    const size = (key: string) => Number(new RegExp(`\\b${key}:\\s*(\\d+)`).exec(scene)?.[1]), film = { width: size('width') || parts[0]!.doc.width, height: size('height') || parts[0]!.doc.height };
    // A clip somebody took off the timeline stays off, unless nothing of the file is left there: it was asked for again.
    const shown = files.some(f => clips.some(c => c.file === f.path));
    let changed = false, added = 0;
    for (const c of clips) if (ownClip(name, c.file) && !files.some(f => f.path === c.file)) notes.push(`${c.name ?? c.file} is no longer in the file; its clip stays in the film as it was.`);
    for (const [i, part] of parts.entries()) {
      const { path, before } = files[i]!;
      // The very file, still without fonts: they could not be fetched last time, so they are asked for again.
      const packed = before && clipMadeFrom(before, part.data) && !before.equals(part.data) ? undefined : await withFonts(part.data);
      for (const font of packed?.missing ?? []) lost.add(font);
      if (packed && !(before && packed.data.equals(before))) { await atomicWrite(join(dir, path), packed.data); changed = true; }
      if (clips.some(c => c.file === path) || (before && shown)) continue;
      const lengths = new Map(files.map((f, n) => [f.path, parts[n]!.length])), end = Math.max(0, ...clips.filter(c => lengths.has(c.file)).map(c => c.start + lengths.get(c.file)!));
      if (clips.length >= MOST_CLIPS) { notes.push(`A film holds ${MOST_CLIPS} clips, so ${part.name} is not on the timeline.`); continue; }
      clips.push(placed(clips, path, part.name || name, part, film, end));
      added++;
      if (!before) notes.push(`${part.name} is new in the file: its clip starts at ${Number(end.toFixed(2))} s.`);
    }
    if (added) await writeJson(timelineFile, { ...timeline, clips });
    // A longer animation would be cut off by the film's end. The film only ever grows, by its one number, and only
    // while that number is written plainly in the scene.
    const spans = parts.flatMap((part, i) => clips.filter(c => c.file === files[i]!.path).map(c => ({ name: part.name, start: c.start, end: c.start + part.length })));
    const end = seconds(Math.max(0, ...spans.map(s => s.end))), now = LENGTH.exec(scene);
    if (changed) for (const s of spans) {
      const next = spans.find(o => o !== s && o.start > s.start && o.start < s.end - 1e-3);
      if (next) notes.push(`${s.name} now runs until ${Number(s.end.toFixed(2))} s, into ${next.name}. Move that clip if both should be seen.`);
    }
    if (!now) notes.push(`The animation ends at ${end} s; make sure the film's duration in scenes/main.ts is at least that.`);
    else if (Number(now[2]) < end - 1e-3) { await atomicWrite(sceneFile, scene.replace(LENGTH, `$1${end}`)); notes.push(`The film is now ${end} s long, as the new animation is longer.`); }
    const fonts = fontNote([...lost]);
    if (fonts) notes.unshift(fonts);
    return { dir, result: changed || added ? 'replaced' : 'same', ...(notes.length ? { note: notes.join('\n') } : {}) };
  });
}

/** Music packed in the file, as a file for the film's own music row. Only for a new film: later it is the film's. */
function musicOf(doc: MotionDoc): { path: string; data: Buffer; gain: number } | undefined {
  const m = /^data:audio\/([\w.+-]+)[^,]*;base64,(.+)$/s.exec(doc.audio?.src ?? '');
  if (!m) return undefined;
  const kind = m[1]!.toLowerCase(), ext = { mpeg: 'mp3', mp3: 'mp3', wav: 'wav', 'x-wav': 'wav', wave: 'wav', mp4: 'm4a', 'x-m4a': 'm4a', m4a: 'm4a', aac: 'aac', ogg: 'ogg', flac: 'flac' }[kind];
  return ext ? { path: `assets/music.${ext}`, data: Buffer.from(m[2]!, 'base64'), gain: Math.max(0, Math.min(4, doc.audio!.volume ?? 1)) } : undefined;
}
