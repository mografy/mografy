// A shot's keyframe document as code, and back. The code is data in JavaScript's clothes: it is read from its syntax
// tree and never run. What it does not show (glass, wiggles, pictures …) stays as it is in the document, and a value
// whose text did not change keeps its exact number.
import type { SyntaxNode } from '@lezer/common';
import { parser } from '@lezer/javascript';
import { layer as newLayer, orderLayers } from '@mografy/motion/model/doc.ts';
import { DEFAULT_PROPS, PROP_KEYS, STRING_KEYS } from '@mografy/motion/model/types.ts';
import type { Ease, Keyframe, Layer, LayerKind, MotionDoc, PropKey } from '@mografy/motion/model/types.ts';
import { cloneDoc, isModel, TURN } from './keyframe-doc.js';

/** The words of the code. `code` is a layer the shot's own program draws. */
const WORDS: Record<LayerKind, string> = { rect: 'rect', ellipse: 'ellipse', polygon: 'polygon', star: 'star', path: 'path', text: 'text', image: 'image', group: 'group', film: 'code' };
const KINDS = new Map([...Object.entries(WORDS).map(([kind, word]) => [word, kind as LayerKind] as const), ['model', 'film'] as const]);
const wordOf = (l: Layer) => isModel(l) ? 'model' : WORDS[l.kind];
const TEXT = { size: 'size', weight: 'weight', align: 'align', font: 'font', tracking: 'spacing', lineHeight: 'lineHeight', revealStyle: 'reveal', revealBy: 'revealBy' } as const;
const FIELDS = ['in', 'out', 'hidden', 'blend', 'mask', 'op'] as const;
const EASES = ['linear', 'in', 'out', 'inOut', 'hold', 'spring', 'springOut', 'springPop', 'springCamera'];
/** What a layer can say, for suggestions while typing. */
export const CODE_PROPS: readonly string[] = [...PROP_KEYS, 'turn', ...Object.keys(TEXT), ...FIELDS];
/** Properties that take keyframes; a Three.js model's `turn` is in degrees. */
const MOVES: readonly string[] = [...PROP_KEYS, 'turn'];
export const CODE_EASES: readonly string[] = EASES;
export const CODE_WORDS: readonly string[] = [...KINDS.keys(), 'keys'];

// ---------------------------------------------------------------- document → code
const num = (v: number) => String(Number(v.toFixed(3)));
const quote = (s: string) => `'${s.replace(/[\\']/g, '\\$&').replace(/\n/g, '\\n')}'`;
const say = (v: unknown): string => typeof v === 'number' ? num(v) : typeof v === 'string' ? quote(v) : Array.isArray(v) ? `[${v.map(say).join(', ')}]`
  : v && typeof v === 'object' ? `{ ${Object.entries(v).filter(([, x]) => x !== undefined).map(([k, x]) => `${k}: ${say(x)}`).join(', ')} }` : String(v);
const sayKeys = (keys: Keyframe[]) => `keys(${keys.map((k, i) => `[${num(k.t)}, ${say(k.v)}${i === keys.length - 1 ? '' : `, ${say(k.ease)}`}]`).join(', ')})`;

/** Each layer's name in the code: its own name, numbered when another layer has it too. */
export function codeNames(doc: MotionDoc): Map<string, string> {
  const used = new Set<string>(), out = new Map<string, string>();
  for (const l of doc.layers) { const name = l.name || l.kind; let label = name; for (let i = 2; used.has(label); i++) label = `${name} (${i})`; used.add(label); out.set(l.id, label); }
  return out;
}
function writeProps(doc: MotionDoc, l: Layer): [string, string][] {
  const tracks = doc.timeline.tracks[l.id] ?? {}, out: [string, string][] = [];
  for (const key of PROP_KEYS) {
    const keys = tracks[key];
    if (key === 'filmTime' && isModel(l)) { out.push(['turn', keys?.length ? sayKeys(keys.map(k => ({ ...k, v: TURN.degrees(Number(k.v)) }))) : say(TURN.degrees(l.base.filmTime))]); continue; }
    if (keys?.length) out.push([key, sayKeys(keys)]);
    else if (l.kind === 'path' && key === 'd') out.push(['d', quote(l.base.d || l.path?.d || '')]);
    else if (['x', 'y', 'w', 'h'].includes(key) || (key === 'fill' && l.kind !== 'group' && l.kind !== 'film' && l.kind !== 'image') || l.base[key] !== DEFAULT_PROPS[key]) {
      if (key === 'fill' && (l.kind === 'group' || l.kind === 'film' || l.kind === 'image')) continue;
      out.push([key, say(l.base[key])]);
    }
  }
  if (l.text) for (const [word, field] of Object.entries(TEXT)) if (l.text[field] !== undefined) out.push([word, say(l.text[field])]);
  for (const field of FIELDS) if (l[field] !== undefined && l[field] !== false) out.push([field, say(l[field])]);
  return out;
}
export function writeCode(doc: MotionDoc): string {
  const names = codeNames(doc), kids = new Map<string | undefined, Layer[]>();
  for (const l of doc.layers) { const list = kids.get(l.parent); if (list) list.push(l); else kids.set(l.parent, [l]); }
  const lines: string[] = [];
  const write = (l: Layer, pad: string) => {
    lines.push(`${pad}${wordOf(l)}(${quote(names.get(l.id)!)}${l.text ? `, ${quote(l.text.content)}` : ''}, {`);
    let line = '';
    const flush = () => { if (line) lines.push(`${pad}  ${line}`); line = ''; };
    for (const [key, value] of writeProps(doc, l)) {
      const text = `${key}: ${value},`, alone = value.startsWith('keys(');
      if (alone || line.length + text.length > 64) flush();
      line += (line ? ' ' : '') + text; if (alone) flush();
    }
    flush();
    if (l.kind !== 'group') { lines.push(`${pad}}),`); return; }
    lines.push(`${pad}}, [`); for (const c of kids.get(l.id) ?? []) write(c, `${pad}  `); lines.push(`${pad}]),`);
  };
  for (const l of kids.get(undefined) ?? []) write(l, '    ');
  return `// ${doc.width} × ${doc.height}, ${num(doc.timeline.duration)} s, ${doc.timeline.fps} fps\nexport default film({\n  background: ${quote(doc.background)},\n  layers: [\n${lines.join('\n')}${lines.length ? '\n' : ''}  ],\n});\n`;
}

// ---------------------------------------------------------------- code → what it says
export type CodeProblem = 'syntax' | 'film' | 'word' | 'name' | 'twice' | 'prop' | 'value' | 'keys' | 'time';
export class CodeError extends Error { constructor(readonly problem: CodeProblem, readonly from: number, readonly to: number, readonly about = '') { super(`${problem} ${about}`.trim()); } }
interface Range { from: number; to: number }
export interface CodeProp extends Range { /** The property's value. */ value: unknown; keys?: (Range & { value: unknown[] })[] }
export interface CodeLayer extends Range { kind: LayerKind; label: string; content?: string; props: Record<string, CodeProp>; kids: CodeLayer[] }
export interface CodeFilm { background: string; layers: CodeLayer[]; /** Every layer, by its name in the code. */ all: Map<string, CodeLayer> }

const PUNCTUATION = /^([(),:{}[\]]|LineComment|BlockComment)$/;
export function readCode(src: string): CodeFilm {
  const text = (n: Range) => src.slice(n.from, n.to), all = new Map<string, CodeLayer>();
  const fail = (problem: CodeProblem, n: Range, about = '') => new CodeError(problem, n.from, Math.max(n.to, n.from + 1), about);
  const tree = parser.configure({ dialect: 'ts' }).parse(src);
  tree.iterate({ enter(n) { if (n.type.isError) throw fail('syntax', n); } });
  const parts = (n: SyntaxNode) => { const out: SyntaxNode[] = []; for (let c = n.firstChild; c; c = c.nextSibling) if (!PUNCTUATION.test(c.name)) out.push(c); return out; };
  const value = (n: SyntaxNode): unknown => {
    if (n.name === 'Number') return Number(text(n));
    if (n.name === 'UnaryExpression') { const v = Number(text(n).replace(/\s/g, '')); if (Number.isFinite(v)) return v; }
    if (n.name === 'BooleanLiteral') return text(n) === 'true';
    if (n.name === 'String' && (n.to - n.from < 2 || src[n.to - 1] !== src[n.from])) throw fail('syntax', n);
    if (n.name === 'String') return text(n).slice(1, -1).replace(/\\(.)/gs, (_, c: string) => c === 'n' ? '\n' : c);
    if (n.name === 'ArrayExpression') return parts(n).map(value);
    if (n.name === 'ObjectExpression') return Object.fromEntries(entries(n).map(e => [e.key, value(e.node)]));
    throw fail('value', n, text(n).slice(0, 24));
  };
  const entries = (n: SyntaxNode) => parts(n).map(p => {
    const key = p.firstChild, node = p.lastChild;
    if (p.name !== 'Property' || !key || !node || key.from === node.from) throw fail('syntax', p);
    return { key: key.name === 'String' ? String(value(key)) : text(key), node, from: p.from, to: p.to };
  });
  const call = (n: SyntaxNode) => n.name === 'CallExpression' && n.firstChild && n.lastChild?.name === 'ArgList' ? { word: text(n.firstChild), at: n.firstChild as Range, args: parts(n.lastChild) } : null;
  const checked = (key: string, v: unknown, n: Range) => {
    if (MOVES.includes(key)) { const string = (STRING_KEYS as readonly string[]).includes(key); if (string ? typeof v !== 'string' : typeof v !== 'number' || !Number.isFinite(v)) throw fail('value', n, key); }
    return v;
  };
  const props = (n: SyntaxNode): Record<string, CodeProp> => {
    const out: Record<string, CodeProp> = {};
    for (const e of entries(n)) {
      if (!CODE_PROPS.includes(e.key)) throw fail('prop', e, e.key);
      const keys = call(e.node);
      if (!keys) { out[e.key] = { from: e.from, to: e.to, value: checked(e.key, value(e.node), e.node) }; continue; }
      if (keys.word !== 'keys') throw fail('word', keys.at, keys.word);
      if (!keys.args.length || !MOVES.includes(e.key)) throw fail('keys', e.node);
      const list = keys.args.map(a => {
        const v = value(a);
        if (!Array.isArray(v) || v.length < 2 || typeof v[0] !== 'number' || (typeof v[2] === 'string' && !EASES.includes(v[2]))) throw fail('keys', a);
        if (v[0] < 0) throw fail('time', a);
        checked(e.key, v[1], a);
        return { from: a.from, to: a.to, value: v };
      });
      if (list.some((k, i) => i && Number(k.value[0]) <= Number(list[i - 1]!.value[0]))) throw fail('time', e.node);
      out[e.key] = { from: e.from, to: e.to, value: list.map(k => k.value), keys: list };
    }
    return out;
  };
  const layers = (n: SyntaxNode): CodeLayer[] => {
    if (n.name !== 'ArrayExpression') throw fail('film', n);
    return parts(n).map(item => {
      const c = call(item); if (!c) throw fail('value', item, text(item).slice(0, 24));
      const kind = KINDS.get(c.word); if (!kind) throw fail('word', c.at, c.word);
      const name = c.args[0]; if (name?.name !== 'String') throw fail('name', name ?? item);
      const label = String(value(name)); if (!label) throw fail('name', name); if (all.has(label)) throw fail('twice', name, label);
      const words = kind === 'text' ? c.args[1] : undefined, object = c.args[kind === 'text' ? 2 : 1], inside = kind === 'group' ? c.args[2] : undefined;
      if (kind === 'text' && words?.name !== 'String') throw fail('value', words ?? item, label);
      if (object && object.name !== 'ObjectExpression') throw fail('value', object, label);
      const layer: CodeLayer = { from: item.from, to: item.to, kind, label, ...(words ? { content: String(value(words)) } : {}), props: object ? props(object) : {}, kids: [] };
      all.set(label, layer); if (inside) layer.kids = layers(inside);
      return layer;
    });
  };
  let film: ReturnType<typeof call> = null;
  tree.iterate({ enter(n) { if (!film && n.name === 'CallExpression') { const c = call(n.node); if (c?.word === 'film') film = c; return false; } return undefined; } });
  const object = (film as ReturnType<typeof call>)?.args[0]; if (object?.name !== 'ObjectExpression') throw new CodeError('film', 0, Math.min(1, src.length));
  let background: string | undefined, list: CodeLayer[] | undefined;
  for (const e of entries(object)) {
    if (e.key === 'background') { const v = value(e.node); if (typeof v !== 'string') throw fail('value', e.node, e.key); background = v; }
    else if (e.key === 'layers') list = layers(e.node);
    else throw fail('prop', e, e.key);
  }
  if (!list) throw fail('film', object);
  return { background: background ?? '#ffffff', layers: list, all };
}

// ---------------------------------------------------------------- what changed → the document
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
/** The document with the code's changes, or null when it says what the document already says. */
export function applyCode(doc: MotionDoc, after: CodeFilm): MotionDoc | null {
  const before = readCode(writeCode(doc)), next = cloneDoc(doc), names = codeNames(doc);
  const ids = new Map([...names].map(([id, label]) => [label, id])), byId = new Map(next.layers.map(l => [l.id, l]));
  // A name that is gone beside a new one of the same kind is that layer, renamed.
  const gone = [...before.all.values()].filter(l => !after.all.has(l.label)), was = new Map<string, CodeLayer>(before.all);
  for (const l of after.all.values()) if (!before.all.has(l.label)) {
    const i = gone.findIndex(g => g.kind === l.kind); if (i < 0) continue;
    const [old] = gone.splice(i, 1), id = ids.get(old!.label)!; ids.delete(old!.label); ids.set(l.label, id); was.set(l.label, old!); byId.get(id)!.name = l.label;
  }
  let changed = before.background !== after.background; next.background = after.background;
  const list: Layer[] = [];
  const read = (code: CodeLayer, parent: string | undefined) => {
    const old = was.get(code.label), id = ids.get(code.label); let l = id ? byId.get(id) : undefined;
    if (!l || !old || old.kind !== code.kind) {
      // A picture or a layer the shot's code draws cannot be made from words alone.
      if (code.kind === 'film' || code.kind === 'image') throw new CodeError('word', code.from, code.from + WORDS[code.kind].length, WORDS[code.kind]);
      l = newLayer(code.kind, code.label, {}, code.kind === 'text' ? { text: { content: code.content ?? '', size: 64, weight: 600, align: 'left' } } : code.kind === 'path' ? { path: { d: '', vw: 100, vh: 100 } } : {});
    }
    const layer = l, known = old?.kind === code.kind ? old : undefined, tracks = next.timeline.tracks[layer.id] ??= {};
    if (parent) layer.parent = parent; else delete layer.parent;
    if (code.content !== undefined && code.content !== known?.content) layer.text!.content = code.content;
    for (const key of new Set([...Object.keys(known?.props ?? {}), ...Object.keys(code.props)])) {
      const now = code.props[key], then = known?.props[key];
      if (now && then && same(now.value, then.value) && !now.keys === !then.keys) continue;
      if (MOVES.includes(key)) {
        const turn = key === 'turn', prop = (turn ? 'filmTime' : key) as PropKey, set = (v: unknown) => turn ? TURN.time(Number(v)) : v as string | number, had = tracks[prop];
        if (!now) { delete tracks[prop]; Object.assign(layer.base, { [prop]: turn ? TURN.time(0) : DEFAULT_PROPS[prop] }); }
        else if (now.keys) {
          tracks[prop] = now.keys.map(({ value }, i) => {
            const at = then?.keys?.findIndex(k => same(k.value, value)) ?? -1;
            if (at >= 0 && had?.[at]) return had[at]!;
            const near = then?.keys?.[i]?.value[0] === value[0] ? had?.[i] : undefined;
            return { t: near?.t ?? Number(value[0]), v: set(value[1]), ease: (value[2] as Ease | undefined) ?? near?.ease ?? 'inOut' };
          });
          Object.assign(layer.base, { [prop]: tracks[prop]![0]!.v });
        } else {
          delete tracks[prop];
          if (layer.kind === 'path' && prop === 'd' && !layer.base.d) layer.path = { vw: layer.path?.d ? layer.path.vw : Number(code.props.w?.value ?? 100), vh: layer.path?.d ? layer.path.vh : Number(code.props.h?.value ?? 100), d: String(now.value) };
          else Object.assign(layer.base, { [prop]: set(now.value) });
        }
      } else if (key in TEXT) { if (layer.text) { const field = TEXT[key as keyof typeof TEXT]; if (now) Object.assign(layer.text, { [field]: now.value }); else if (field !== 'size' && field !== 'weight' && field !== 'align') delete layer.text[field]; } }
      else { const field = key as typeof FIELDS[number]; if (now && now.value !== false) Object.assign(layer, { [field]: now.value }); else delete layer[field]; }
      changed = true;
    }
    if (!Object.keys(tracks).length) delete next.timeline.tracks[layer.id];
    if (code.content !== undefined && code.content !== known?.content) changed = true;
    for (const kid of code.kids) read(kid, layer.id);
    list.push(layer);
  };
  for (const l of after.layers) read(l, undefined);
  const placed = (d: { id: string; parent?: string; name: string }[]) => d.map(l => [l.id, l.parent, l.name]);
  next.layers = orderLayers(list);
  const kept = new Set(next.layers.map(l => l.id)); for (const id of Object.keys(next.timeline.tracks)) if (!kept.has(id)) delete next.timeline.tracks[id];
  return changed || !same(placed(next.layers), placed(doc.layers)) ? next : null;
}

/** What stands at a place in the code: a layer, one of its properties, one of that property's keyframes. */
export function codeAt(film: CodeFilm, at: number): { label: string; prop?: string; key?: number } | null {
  let layers = film.layers, found: CodeLayer | undefined;
  for (let l = layers.find(x => at >= x.from && at <= x.to); l; l = layers.find(x => at >= x.from && at <= x.to)) { found = l; layers = l.kids; }
  if (!found) return null;
  const prop = Object.entries(found.props).find(([, p]) => at >= p.from && at <= p.to), key = prop?.[1].keys?.findIndex(k => at >= k.from && at <= k.to) ?? -1;
  return { label: found.label, ...(prop ? { prop: prop[0] } : {}), ...(key >= 0 ? { key } : {}) };
}
/** The smallest change that turns one text into another, so the caret, the folds and the scroll stay. */
export function textChange(from: string, to: string): { from: number; to: number; insert: string } | null {
  if (from === to) return null;
  let a = 0, b = 0; const most = Math.min(from.length, to.length);
  while (a < most && from[a] === to[a]) a++;
  while (b < most - a && from[from.length - 1 - b] === to[to.length - 1 - b]) b++;
  return { from: a, to: from.length - b, insert: to.slice(a, to.length - b) };
}
