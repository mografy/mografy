// A Mografy Motion file can hold several Frames. The open one lies at the top of the file, the others under `frames`
// (the open one's place in that list is only its name). On a film's timeline each Frame is a clip of its own, so each
// becomes a file of its own here; and what a film does not draw is found, to be said.
interface Layer { name?: string; hidden?: boolean; shaders?: { off?: boolean }[]; motionBlur?: unknown }
interface Body {
  name?: string; width?: number; height?: number; layers?: Layer[]; timeline?: { duration?: number; loop?: string }; motionBlur?: unknown;
  frames?: (Partial<Body> & { id: string; name?: string })[]; frame?: string; links?: unknown; audio?: unknown; films?: unknown; [key: string]: unknown;
}
export interface MotionFile { motion?: Body; layers?: Layer[]; embed?: Record<string, unknown>; name?: string; [key: string]: unknown }

export interface MotionFrame { id: string; name: string; data: Buffer; width: number; height: number; seconds: number }
/** Something in the file that a film shows differently: `what`, and the layers or Frames it is about. */
export interface MotionGap { what: 'shaders' | 'motionBlur'; names: string[] }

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

export function motionGaps(data: Buffer): MotionGap[] {
  const file = JSON.parse(data.toString('utf8')) as MotionFile, body = (file.motion ?? file) as Body;
  const layers = [body, ...(body.frames ?? [])].flatMap(b => b.layers ?? []).filter(l => !l.hidden);
  const shaders = [...new Set(layers.filter(l => Array.isArray(l.shaders) && l.shaders.some(s => !s?.off)).map(l => l.name || '…'))];
  const blurred = [...new Set(layers.filter(l => l.motionBlur).map(l => l.name || '…'))];
  return [
    ...(shaders.length ? [{ what: 'shaders' as const, names: shaders }] : []),
    ...(blurred.length || [body, ...(body.frames ?? [])].some(b => b.motionBlur) ? [{ what: 'motionBlur' as const, names: blurred }] : []),
  ];
}
