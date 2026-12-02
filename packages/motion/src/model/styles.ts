// Saved styles: named paints and glass looks a file keeps, so the same colour or glass can be
// used on many layers. A layer that uses a style remembers it, and changing the style changes them all.
import { uid } from './doc.ts';
import type { Layer, MotionDoc, Props } from './types.ts';

export const GLASS_KEYS = ['glassBlur', 'glassRefract', 'glassDepth', 'glassDisperse', 'glassTint', 'glassLight', 'glassAngle', 'glassSat', 'glassMelt', 'glassProg', 'glassProgAngle'] as const;
export type GlassKey = typeof GLASS_KEYS[number];
export type DocStyle =
  | { id: string; name: string; kind: 'paint'; value: string }
  | { id: string; name: string; kind: 'glass'; value: Partial<Pick<Props, GlassKey>> };
export type StyleSlot = 'fill' | 'stroke' | 'glass';

export const stylesOf = (doc: MotionDoc, kind?: DocStyle['kind']) => (doc.styles ?? []).filter(s => !kind || s.kind === kind);
export const glassLook = (p: Props): Partial<Pick<Props, GlassKey>> => Object.fromEntries(GLASS_KEYS.filter(k => k in p).map(k => [k, p[k]])) as Partial<Pick<Props, GlassKey>>;

/** Saves a look as a new style and returns its id. Names count up: Colour 1, Colour 2… */
export function addStyle(doc: MotionDoc, kind: DocStyle['kind'], value: DocStyle['value'], name?: string): string {
  const list = (doc.styles ??= []);
  const base = kind === 'paint' ? 'Colour' : 'Glass';
  let n = list.filter(s => s.kind === kind).length + 1;
  while (list.some(s => s.name === `${base} ${n}`)) n++;
  const id = uid('st');
  list.push({ id, name: name?.trim() || `${base} ${n}`, kind, value: structuredClone(value) } as DocStyle);
  return id;
}

/** Writes the style's look into a layer's own values and links them. */
function put(l: Layer, s: DocStyle, slot: StyleSlot) {
  if (s.kind === 'paint' && slot !== 'glass') l.base[slot] = s.value;
  if (s.kind === 'glass' && slot === 'glass') Object.assign(l.base, s.value);
}
export function applyStyle(doc: MotionDoc, layerId: string, styleId: string, slot: StyleSlot): boolean {
  const l = doc.layers.find(x => x.id === layerId), s = doc.styles?.find(x => x.id === styleId);
  if (!l || !s || (s.kind === 'glass') !== (slot === 'glass')) return false;
  put(l, s, slot);
  (l.styles ??= {})[slot] = s.id;
  return true;
}
/** Stops a layer following a style; its look stays as it is. */
export function detachStyle(doc: MotionDoc, layerId: string, slot: StyleSlot) {
  const l = doc.layers.find(x => x.id === layerId);
  if (!l?.styles) return;
  delete l.styles[slot];
  if (!Object.keys(l.styles).length) delete l.styles;
}
/** Changes a style and every layer that uses it. Returns how many layers changed. */
export function updateStyle(doc: MotionDoc, styleId: string, value: DocStyle['value']): number {
  const s = doc.styles?.find(x => x.id === styleId);
  if (!s) return 0;
  s.value = structuredClone(value) as never;
  let n = 0;
  for (const l of doc.layers) for (const slot of ['fill', 'stroke', 'glass'] as const) if (l.styles?.[slot] === s.id) { put(l, s, slot); n++; }
  return n;
}
export function renameStyle(doc: MotionDoc, styleId: string, name: string) {
  const s = doc.styles?.find(x => x.id === styleId);
  if (s && name.trim()) s.name = name.trim();
}
/** Deletes a style. Layers keep their look and stop following it. */
export function removeStyle(doc: MotionDoc, styleId: string) {
  doc.styles = (doc.styles ?? []).filter(s => s.id !== styleId);
  if (!doc.styles.length) delete doc.styles;
  for (const l of doc.layers) for (const slot of ['fill', 'stroke', 'glass'] as const) if (l.styles?.[slot] === styleId) detachStyle(doc, l.id, slot);
}
/** How many layers use a style. */
export const styleUses = (doc: MotionDoc, styleId: string) => doc.layers.filter(l => l.styles && Object.values(l.styles).includes(styleId)).length;
