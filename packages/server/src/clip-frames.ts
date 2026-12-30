// A Mografy Motion file can hold several Frames. The open one lies at the top of the file, the others under `frames`
// (the open one's place in that list is only its name). On a film's timeline each Frame is a clip of its own, so each
// becomes a file of its own here.
interface Layer { name?: string; hidden?: boolean; }
interface Body {
  name?: string; width?: number; height?: number; layers?: Layer[]; timeline?: { duration?: number; loop?: string };
  frames?: (Partial<Body> & { id: string; name?: string })[]; frame?: string; links?: unknown; audio?: unknown; films?: unknown; [key: string]: unknown;
}
export interface MotionFile { motion?: Body; layers?: Layer[]; embed?: Record<string, unknown>; name?: string; [key: string]: unknown }

export interface MotionFrame { id: string; name: string; data: Buffer; width: number; height: number; seconds: number }

/** What belongs to the whole file, not to the Frame that happens to be open. */
const WHOLE = new Set(['frames', 'frame', 'format', 'version', 'v', 'springs', 'styles', 'films', 'tokens']);
const secondsOf = (b: Partial<Body>) => (Number(b.timeline?.duration) || 2) * (b.timeline?.loop === 'pingpong' ? 2 : 1);

/** The Frames of a file in their order, each as a file of its own. A file with one Frame comes back as it is, byte for byte. */
export function splitFrames(data: Buffer): MotionFrame[] {
  const file = JSON.parse(data.toString('utf8')) as MotionFile, wrapped = file.motion !== undefined, body = (file.motion ?? file) as Body;
  const one = (b: Partial<Body>, id: string, name: string, bytes: Buffer): MotionFrame => ({ id, name, data: bytes, width: Number(b.width) || 0, height: Number(b.height) || 0, seconds: secondsOf(b) });
  const list = Array.isArray(body.frames) ? body.frames : [];
  if (list.length < 2) return [one(body, body.frame ?? list[0]?.id ?? '', list[0]?.name ?? '', data)];
  const open = body.frame ?? list.find(f => !Array.isArray(f.layers))?.id, shared = Object.fromEntries(Object.entries(body).filter(([key]) => WHOLE.has(key) && key !== 'frames' && key !== 'frame'));
  return list.flatMap((entry, i) => {
    const { id, name, ...own } = entry;
    const content = id === open || !Array.isArray(own.layers) ? id === open ? Object.fromEntries(Object.entries(body).filter(([key]) => !WHOLE.has(key))) as Partial<Body> : undefined : own as Partial<Body>;
    if (!content) return [];
    const title = name?.trim() || `Frame ${i + 1}`, alone: Body = { ...shared, ...content, frame: id };
    return [one(content, id, title, Buffer.from(JSON.stringify(wrapped ? { ...file, motion: alone } : { ...alone, ...(file.embed ? { embed: file.embed } : {}) })))];
  });
}

/** The id of the Frame a clip's file holds ('' when its file had only one). */
export function frameOf(clip: Buffer): string {
  try { const file = JSON.parse(clip.toString('utf8')) as MotionFile; return ((file.motion ?? file) as Body).frame ?? ''; } catch { return ''; }
}

/** The sound a Frame plays: the file, the moment of its timeline it begins at, and how loud it is. */
export interface MotionSound { name: string; data: Buffer; start: number; volume: number; /** How long the file is, when that is known. */ seconds?: number | undefined }
const SOUNDS: Record<string, string> = { mpeg: 'mp3', mp3: 'mp3', wav: 'wav', 'x-wav': 'wav', wave: 'wav', mp4: 'm4a', 'x-m4a': 'm4a', m4a: 'm4a', aac: 'aac', ogg: 'ogg', flac: 'flac', 'x-flac': 'flac' };
export function soundOf(frame: Buffer): MotionSound | undefined {
  const file = JSON.parse(frame.toString('utf8')) as MotionFile, a = ((file.motion ?? file) as Body).audio as { src?: string; name?: string; start?: number; volume?: number } | undefined;
  const m = /^data:audio\/([\w.+-]+)[^,]*;base64,(.+)$/s.exec(a?.src ?? ''), ext = m && SOUNDS[m[1]!.toLowerCase()];
  if (!m || !ext) return undefined;
  return { name: `${(a!.name ?? '').replace(/\.\w{2,4}$/, '').trim() || 'music'}.${ext}`, data: Buffer.from(m[2]!, 'base64'), start: Math.max(0, Number(a!.start) || 0), volume: Math.min(1, Math.max(0, a!.volume ?? 1)) };
}
/** That sound as a piece of the film's sound row, for a clip that starts at `at` and lasts `seconds`. Undefined when it would begin after the clip. */
export function soundPiece(taken: readonly { id: string }[], sound: Pick<MotionSound, 'start' | 'volume' | 'seconds'> & { file: string }, at: number, seconds: number) {
  const round = (n: number) => Number(n.toFixed(4)), length = Math.min(seconds - sound.start, sound.seconds ?? Infinity);
  if (length <= 0) return undefined;
  let n = 1;
  while (taken.some(t => t.id === `au${n}`)) n++;
  return { id: `au${n}`, file: sound.file, from: 0, to: round(length), start: round(at + sound.start), volume: sound.volume, track: 'a1' };
}
