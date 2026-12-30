// Fonts for a Mografy Motion file that comes without them (Motion's own download names its fonts only). The letters it
// uses are fetched from Google Fonts once, when the file is placed, and kept in the project's copy: the clip then looks
// the same in the editor (which loads nothing from other sites), in exports and offline.
import { createHash } from 'node:crypto';

interface Text { content?: string; font?: string; weight?: number }
interface Body { layers?: { kind?: string; hidden?: boolean; text?: Text }[] }
export interface ClipFile { motion?: Body; layers?: Body['layers']; embed?: { fonts?: { family: string; weight: number; src: string }[]; from?: string; uploaded?: boolean; [key: string]: unknown }; [key: string]: unknown }

/** What Motion writes text without a font in, and the letters a font does not have. `system-ui` is its name in a file. */
const STAND_IN = 'system-ui', STAND_IN_FONT = 'Noto Sans TC';
/** Letters a request: an address may only be so long. */
const MOST = 400;
type Get = (url: string) => Promise<Response>;
// Google answers a program that is no browser with TrueType, the kind the renderer reads.
const fetchFont: Get = url => fetch(url, { signal: AbortSignal.timeout(10_000) });
const hash = (data: Buffer) => createHash('sha256').update(data).digest('hex');

/** Whether a project's clip was made from this file. */
export const clipMadeFrom = (clip: Buffer, file: Buffer) => {
  if (clip.equals(file)) return true;
  try { return (JSON.parse(clip.toString('utf8')) as ClipFile).embed?.from === hash(file); } catch { return false; }
};

/** The file as it is kept in the project, and the fonts that could not be fetched (their text shows in another font). */
export async function withFonts(data: Buffer, get: Get = fetchFont): Promise<{ data: Buffer; missing: string[] }> {
  const file = JSON.parse(data.toString('utf8')) as ClipFile;
  // A one-time link brings the fonts the person uploaded to Motion (`uploaded`); the others are still to be fetched.
  // Any other file with fonts in it holds all it needs.
  const own = file.embed?.fonts ?? [];
  if (own.length && (!file.embed?.uploaded || file.embed.from)) return { data, missing: [] };
  const has = new Set(own.map(f => f.family));
  const wanted = new Map<string, { name: string; family: string; weight: number; letters: Set<string> }>();
  const want = (name: string, family: string, weight: number, content: string) => {
    const key = `${name}|${weight}`, w = wanted.get(key) ?? { name, family, weight, letters: new Set<string>() };
    for (const c of content) if (c === ' ' || c.trim()) w.letters.add(c);
    wanted.set(key, w);
  };
  for (const l of (file.motion ?? file).layers ?? []) {
    const text = l.kind === 'text' ? l.text : undefined;
    if (!text?.content?.trim()) continue;
    const weight = Number(text.weight) || 400;
    if (text.font && !has.has(text.font)) want(text.font, text.font, weight, text.content);
    want(STAND_IN, STAND_IN_FONT, weight, text.content);
  }
  if (!wanted.size) return { data, missing: [] };
  const missing = new Set<string>();
  const fonts = (await Promise.all([...wanted.values()].map(async w => {
    const files = await letters(w.family, w.weight, [...w.letters], get).catch(() => null);
    if (!files) { missing.add(w.family); return []; }
    return files.map(f => ({ family: w.name, weight: w.weight, src: `data:font/ttf;base64,${f.toString('base64')}` }));
  }))).flat();
  if (!fonts.length) return { data, missing: [...missing] };
  // With a font missing the file is not marked as done: placing it again tries again.
  const embed = { ...file.embed, fonts: [...own, ...fonts], ...(missing.size ? {} : { from: hash(data) }) };
  return { data: Buffer.from(JSON.stringify({ ...file, embed })), missing: [...missing] };
}

/** TrueType files that hold these letters; null when Google has no such font. */
async function letters(family: string, weight: number, all: string[], get: Get): Promise<Buffer[] | null> {
  // Latin letters are spaced against each other, so they come in one file.
  const latin = all.filter(c => c.codePointAt(0)! < 0x2e80).sort(), rest = all.filter(c => c.codePointAt(0)! >= 0x2e80).sort();
  const parts = [[...new Set(['\u00a0', ...latin]), ...rest.splice(0, MOST)]];
  while (rest.length) parts.push(['\u00a0', ...rest.splice(0, MOST)]);
  const ask = async (axis: string, part: string[]) => {
    const r = await get(`https://fonts.googleapis.com/css2?family=${encodeURIComponent(family.trim())}${axis}&text=${encodeURIComponent(part.join(''))}`);
    return r.ok ? /url\((https:\/\/fonts\.gstatic\.com\/[^)]+)\)/.exec(await r.text())?.[1] : undefined;
  };
  // A weight the family does not have is refused: the nearest it has is taken, as Motion does.
  const weights = Array.from({ length: 9 }, (_, i) => (i + 1) * 100).sort((a, b) => Math.abs(a - weight) - Math.abs(b - weight) || a - b);
  let axis: string | undefined;
  if (await ask('', ['A', '\u00a0', ...parts[0]!.slice(0, 1)]) === undefined) return null;
  for (const w of weights) if (await ask(`:wght@${w}`, parts[0]!)) { axis = `:wght@${w}`; break; }
  return Promise.all(parts.map(async part => {
    const url = await ask(axis ?? '', part);
    if (!url) throw new Error(`No ${family}`);
    const r = await get(url);
    if (!r.ok) throw new Error(`${family}: ${r.status}`);
    return Buffer.from(await r.arrayBuffer());
  }));
}
