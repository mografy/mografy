// What a file from Mografy Motion asks for that this version cannot show, or shows in its own way. Said when the file is
// opened, put on the timeline or checked, so nothing is missing without a word.

/** The models Mografy can draw (packages/motion/src/core/three.ts). */
export const MOTION_MODELS: readonly string[] = ['bouquet', 'can', 'bottle', 'gift', 'phone', 'star'];
const KINDS: readonly unknown[] = ['rect', 'ellipse', 'polygon', 'star', 'path', 'text', 'image', 'group', 'film', '3d'];

interface Part { name?: unknown; kind?: unknown; three?: { v?: unknown; mv?: unknown; model?: unknown; look?: { kind?: unknown } } }
interface Body { layers?: unknown; frames?: unknown }
/** The layers of the open Frame and of every other Frame in the file. */
function layersOf(file: unknown): Part[] {
  const raw = file as (Body & { motion?: Body }) | null, body = raw?.motion ?? raw;
  const lists = [body?.layers, ...(Array.isArray(body?.frames) ? body.frames as ({ body?: Body } & Body | null)[] : []).map(f => f?.body?.layers ?? f?.layers)];
  return lists.flatMap(l => (Array.isArray(l) ? l : [])).filter((l): l is Part => !!l && typeof l === 'object');
}

/** Whether a .mografy file (its text) has a layer drawn with Three.js. */
export function hasThreeLayer(text: string): boolean {
  if (!text.includes('"3d"')) return false;
  try { return layersOf(JSON.parse(text)).some(l => l.kind === '3d'); } catch { return false; }
}

export interface NewerLayer { name: string; /** False: nothing of it is shown. True: it is shown, but may look different. */ shown: boolean }
/** The layers that will not look as they do in Motion, since a newer Motion made them. */
export function newerLayers(file: unknown): NewerLayer[] {
  return layersOf(file).flatMap((l): NewerLayer[] => {
    const name = (typeof l.name === 'string' && l.name.trim() || 'Untitled').slice(0, 60), t = l.three;
    if (!KINDS.includes(l.kind)) return [{ name, shown: true }];
    if (l.kind !== '3d') return [];
    if (typeof t?.model !== 'string' || !MOTION_MODELS.includes(t.model)) return [{ name, shown: false }];
    const newer = (v: unknown) => typeof v === 'number' && v > 1;
    return newer(t.v) || newer(t.mv) || (t.look?.kind ?? 'riso') !== 'riso' ? [{ name, shown: true }] : [];
  });
}
/** The same, as sentences for the terminal. */
export function newerNotes(file: unknown): string[] {
  const all = newerLayers(file), names = (shown: boolean) => [...new Set(all.filter(l => l.shown === shown).map(l => `"${l.name}"`))].join(', ');
  const gone = names(false), other = names(true);
  return [
    ...(gone ? [`Not shown: ${gone}. This version of Mografy does not have the 3D model. Update Mografy, then open the file again.`] : []),
    ...(other ? [`May look different from Mografy Motion: ${other}. A newer version of Motion made it. Update Mografy.`] : []),
  ];
}
