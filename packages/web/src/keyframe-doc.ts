// What the Keyframes panel does to a shot's Motion document. Pure: a change works on a copy, so the one before stays for undo.
import { applyM, boxMatrix, invert, multiply } from '@mografy/motion/model/geom.ts';
import type { Matrix, Pt } from '@mografy/motion/model/geom.ts';
import { groupWorld } from '@mografy/motion/model/scene.ts';
import { animatedProps, keyRef, parseKeyRef, PROP_GROUPS, removeKey, sampleLayer, sampleTimeline, sameTime, snapTime, trackOf, upsertKey, writeKeyed } from '@mografy/motion/model/timeline.ts';
import { layer as newLayer, orderLayers } from '@mografy/motion/model/doc.ts';
import { rgbaOf, paintColor } from '@mografy/motion/model/paint.ts';
import type { Ease, FilmSource, Layer, MotionDoc, PropKey } from '@mografy/motion/model/types.ts';

/** A copy whose layers, values and keyframes can change; the film's code and pictures (large, never changed) are shared. */
export const cloneDoc = (doc: MotionDoc): MotionDoc => ({
  ...doc,
  layers: doc.layers.map(l => ({ ...l, base: { ...l.base }, ...(l.text ? { text: { ...l.text } } : {}) })),
  timeline: { ...doc.timeline, tracks: Object.fromEntries(Object.entries(doc.timeline.tracks).map(([id, tr]) => [id, Object.fromEntries(Object.entries(tr).map(([k, keys]) => [k, keys!.map(x => ({ ...x }))]))])) },
});

/** A Three.js model the editor added: a film layer whose own time is the model's turn, so Motion's format and player need nothing new. */
export const isModel = (l: Pick<Layer, 'film'>) => !!l.film?.id.startsWith('model-');
/** One second of a model's film is 30°; it starts a minute in, so that it can turn both ways. */
export const TURN = { degrees: (time: number) => Math.round((time - 60) * 30 * 1000) / 1000, time: (degrees: number) => 60 + degrees / 30 };

/** The group around everything, when there is one: new layers go inside it, and lists leave it out. */
export function rootGroup(doc: MotionDoc): string | undefined {
  let root: string | undefined;
  for (;;) { const top = doc.layers.filter(l => l.parent === root); if (top.length !== 1 || top[0]!.kind !== 'group' || top[0]!.op) return root; root = top[0]!.id; }
}
export type NewLayer = 'text' | 'rect' | 'ellipse' | 'star';
/** A new layer in the middle of the picture, in front of the rest. */
export function addLayer(doc: MotionDoc, kind: NewLayer, words: string): string {
  const [r, g, b] = rgbaOf(paintColor(doc.background)), light = .3 * r + .59 * g + .11 * b > .5, u = Math.min(doc.width, doc.height) / 1080, r2 = Math.round;
  const w = r2((kind === 'text' ? 900 : kind === 'rect' ? 480 : 360) * u), h = r2((kind === 'text' ? 156 : kind === 'rect' ? 270 : 360) * u);
  const font = [...doc.layers].reverse().find(l => l.text?.font)?.text?.font;
  const l = newLayer(kind, { text: 'Text', rect: 'Rectangle', ellipse: 'Ellipse', star: 'Star' }[kind], { x: r2((doc.width - w) / 2), y: r2((doc.height - h) / 2), w, h, fill: kind === 'text' ? light ? '#111318' : '#ffffff' : '#2dd4bf', ...(kind === 'star' ? { inner: .5 } : {}) },
    kind === 'text' ? { text: { content: words, size: r2(120 * u), weight: 700, align: 'center', ...(font ? { font } : {}) } } : {});
  return place(doc, l);
}
/** A Three.js model in the middle of the picture; two of the same share their film. */
export function addModel(doc: MotionDoc, model: string, name: string, film: FilmSource): string {
  const id = `model-${model}`;
  const h = Math.round(doc.height * .8), w = Math.round(h * film.width / film.height);
  doc.films = { ...doc.films, [id]: doc.films?.[id] ?? film };
  return place(doc, newLayer('film', name, { x: Math.round((doc.width - w) / 2), y: Math.round((doc.height - h) / 2), w, h, filmTime: TURN.time(0) }, { film: { id } }));
}
/** The films of models no layer shows any more: large, and nothing else in the file needs them. */
export function dropUnusedModels(doc: MotionDoc) {
  const used = new Set(doc.layers.map(l => l.film?.id)), gone = Object.keys(doc.films ?? {}).filter(id => id.startsWith('model-') && !used.has(id));
  if (gone.length) doc.films = Object.fromEntries(Object.entries(doc.films!).filter(([id]) => !gone.includes(id)));
}
function place(doc: MotionDoc, l: Layer) { const root = rootGroup(doc); if (root) l.parent = root; doc.layers = orderLayers([...doc.layers, l]); return l.id; }

export interface LayerRow { layer: Layer; depth: number; group: boolean; open: boolean }
/** The layers as a list, front one first, with the layers of open groups under their group. One group around everything is left out. */
export function layerRows(doc: MotionDoc, open: ReadonlySet<string>): LayerRow[] {
  const kids = new Map<string | undefined, Layer[]>();
  for (const l of doc.layers) { const list = kids.get(l.parent); if (list) list.push(l); else kids.set(l.parent, [l]); }
  const root = rootGroup(doc);
  const rows: LayerRow[] = [];
  const walk = (parent: string | undefined, depth: number) => {
    for (const layer of [...kids.get(parent) ?? []].reverse()) {
      const group = layer.kind === 'group' && !!kids.get(layer.id)?.length, isOpen = open.has(layer.id);
      rows.push({ layer, depth, group, open: isOpen });
      if (group && isOpen) walk(layer.id, depth + 1);
    }
  };
  walk(root, 0);
  return rows;
}
/** The groups a layer sits in, innermost first. */
export function parentsOf(doc: MotionDoc, id: string): string[] {
  const out: string[] = [];
  for (let l = doc.layers.find(x => x.id === id); l?.parent && !out.includes(l.parent); l = doc.layers.find(x => x.id === l!.parent)) out.push(l.parent);
  return out;
}

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];
/** The layer's box on the film at `t`: its four corners. */
export function layerBox(doc: MotionDoc, id: string, t: number): Pt[] | null {
  const frame = sampleTimeline(doc, t), p = frame[id], layer = doc.layers.find(l => l.id === id);
  if (!p || !layer) return null;
  const m = multiply(groupWorld(doc, frame)(layer.parent).m ?? IDENTITY, boxMatrix(p));
  return ([[0, 0], [p.w, 0], [p.w, p.h], [0, p.h]] as Pt[]).map(([x, y]) => applyM(m, x, y));
}
/** Is a point inside a box of `layerBox`? */
export function inBox(box: Pt[], x: number, y: number) {
  const sides = box.map(([ax, ay], i) => { const [bx, by] = box[(i + 1) % 4]!; return (bx - ax) * (y - ay) - (by - ay) * (x - ax); });
  return sides.every(s => s >= 0) || sides.every(s => s <= 0);
}

/** One value: a property that already moves gets a keyframe at `t`, any other simply changes. */
export const setValue = (doc: MotionDoc, id: string, key: PropKey, value: number | string, t: number) => writeKeyed(doc, { stateId: '', time: t, autoKey: false }, id, key, value);
/** Move a layer by film pixels, whatever its groups do to it. */
export function moveLayer(doc: MotionDoc, id: string, dx: number, dy: number, t: number) {
  const layer = doc.layers.find(l => l.id === id), p = sampleLayer(doc, id, t); if (!layer || !p) return;
  const m = groupWorld(doc, sampleTimeline(doc, t))(layer.parent).m ?? IDENTITY;
  const [x, y] = applyM(invert([m[0], m[1], m[2], m[3], 0, 0]), dx, dy);
  setValue(doc, id, 'x', Math.round((p.x + x) * 100) / 100, t); setValue(doc, id, 'y', Math.round((p.y + y) * 100) / 100, t);
}

/** Properties people think of as one thing are one row: position is x and y. */
export interface PropRow { id: string; keys: PropKey[] }
export function animatedRows(doc: MotionDoc, id: string): PropRow[] {
  const left = new Set(animatedProps(doc, id)), rows: PropRow[] = [];
  for (const g of PROP_GROUPS) { const keys = g.keys.filter(k => left.has(k)); if (keys.length) { rows.push({ id: g.id, keys }); for (const k of keys) left.delete(k); } }
  for (const key of left) rows.push({ id: key, keys: [key] });
  return rows;
}
/** The moments with keyframes (of `keys`, or of every property), each with the keyframes it stands for. */
export function moments(doc: MotionDoc, id: string, keys = animatedProps(doc, id)): { t: number; refs: string[] }[] {
  const at = new Map<string, { t: number; refs: string[] }>();
  for (const key of keys) for (const k of trackOf(doc, id, key) ?? []) {
    const known = at.get(k.t.toFixed(4)); if (known) known.refs.push(keyRef(id, key, k.t)); else at.set(k.t.toFixed(4), { t: k.t, refs: [keyRef(id, key, k.t)] });
  }
  return [...at.values()].sort((a, b) => a.t - b.t);
}
/** Is there a keyframe of one of `keys` at `t` (on the frame), and do they move at all? */
export function keyState(doc: MotionDoc, id: string, keys: readonly PropKey[], t: number): 'none' | 'animated' | 'key' {
  const tracks = keys.map(k => trackOf(doc, id, k)).filter(x => x?.length);
  return !tracks.length ? 'none' : tracks.some(track => track!.some(k => sameTime(k.t, snapTime(doc, t)))) ? 'key' : 'animated';
}
/** The diamond beside a property: adds a keyframe with the present value at `t`, or takes the one there away. */
export function toggleKey(doc: MotionDoc, id: string, keys: readonly PropKey[], t: number) {
  const at = snapTime(doc, t), present = sampleLayer(doc, id, t), had = keyState(doc, id, keys, t) === 'key';
  if (!present) return;
  for (const key of keys) if (had) removeKey(doc, id, key, at); else upsertKey(doc, id, key, at, present[key] as number | string);
}
export function setEase(doc: MotionDoc, refs: Iterable<string>, ease: Ease) {
  for (const { layerId, key, t } of [...refs].map(parseKeyRef)) { const k = trackOf(doc, layerId, key)?.find(x => sameTime(x.t, t)); if (k) k.ease = ease; }
}
export function deleteKeys(doc: MotionDoc, refs: Iterable<string>) {
  for (const { layerId, key, t } of [...refs].map(parseKeyRef)) removeKey(doc, layerId, key, t);
}

const NAMES_ZH: [RegExp, string][] = [[/^Rectangle$/, '矩形'], [/^Ellipse$/, '圓形'], [/^Star$/, '星形'], [/^Can$/, '飲料罐'], [/^Bottle$/, '瓶子'], [/^Bouquet$/, '花束'], [/^3D star$/, '立體星星'], [/^Gift$/, '禮物盒'], [/^Phone$/, '手機'], [/^Clip group\b/, '裁切群組'], [/^Background\b/, '背景'], [/^Shape\b/, '形狀'], [/^Line\b/, '線條'], [/^Mask\b/, '遮罩'], [/^Group\b/, '群組'], [/^Text\b/, '文字'], [/ \(code\)$/, '（程式）'], [/ \(body\)$/, '（底）'], [/ \(back\)$/, '（後面）'], [/ \(front\)$/, '（前面）']];
/** The names the conversion gives, in the editor's language; names people wrote stay as written. */
export const layerLabel = (name: string, zh: boolean) => zh ? NAMES_ZH.reduce((s, [from, to]) => s.replace(from, to), name) : name;
