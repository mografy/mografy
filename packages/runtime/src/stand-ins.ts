// A film handed off to a web page may name fonts it does not hold: those of the computer it was made on. There the page
// would show whatever each visitor's device has. With stand-ins, every font list is read as: the film's own fonts, then a
// free font that came with the film, then the device's (for emoji).
type Native = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export interface StandIns {
  /** Families the film holds, in small letters. */
  own: string[];
  /** The family that stands in for each kind of font. */
  sans?: string | undefined; serif?: string | undefined; mono?: string | undefined;
}
/** Global key: a delivered film's player and its scene each hold a copy of this file. Films on one page share the free fonts' names, not their own. */
const KEY = Symbol.for('mografy.standIns');
const shared = globalThis as unknown as Record<symbol, (StandIns & { lists: Map<string, string> }) | undefined>;
export const hasStandIns = () => { const s = shared[KEY]; return !!(s?.sans || s?.serif || s?.mono); };
export function setStandIns(next: StandIns) {
  const old = shared[KEY];
  shared[KEY] = { ...old, ...next, own: [...new Set([...old?.own ?? [], ...next.own])], lists: new Map() };
}

/** The families of a CSS font list, as written. */
export const familiesOf = (font: string) => (font.replace(/^.*?[\d.]+(?:px|em|rem|pt|%)(?:\/\S+)?\s+/, '').match(/"[^"]*"|'[^']*'|[^,]+/g) ?? []).map(f => f.trim()).filter(Boolean);
export const plainFamily = (family: string) => family.replace(/^["']|["']$/g, '').toLowerCase();
/** The kind of a font by its name; a font list has the kind of the first one the film does not hold. */
export function fontKind(family: string): 'sans' | 'serif' | 'mono' {
  const name = plainFamily(family);
  if (/mono|courier|menlo|consol|monaco/.test(name)) return 'mono';
  if (/sans|gothic/.test(name)) return 'sans';
  return /serif|times|georgia|garamond|palatino|song|ming|mincho|宋|明/.test(name) ? 'serif' : 'sans';
}
export function withStandIns(font: string, names: StandIns): string {
  const all = familiesOf(font), kept = all.filter(f => names.own.includes(plainFamily(f))), others = all.filter(f => !kept.includes(f));
  const family = names[fontKind(others[0] ?? 'sans-serif')];
  if (!family || all.some(f => plainFamily(f) === family.toLowerCase())) return font;
  return font.slice(0, font.length - font.replace(/^.*?[\d.]+(?:px|em|rem|pt|%)(?:\/\S+)?\s+/, '').length) + [...kept, `"${family}"`, 'sans-serif'].join(', ');
}
/** Make every font this context is given name the stand-ins. */
export function standIn(x: Native) {
  if (Object.prototype.hasOwnProperty.call(x, 'font')) return;
  const native = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(x), 'font')!;
  Object.defineProperty(x, 'font', {
    configurable: true, enumerable: true,
    get() { return native.get!.call(x) as string; },
    set(font: string) {
      const names = shared[KEY]!, { lists } = names;
      let next = lists.get(font);
      if (next === undefined) { native.set!.call(x, font); lists.set(font, next = withStandIns(native.get!.call(x) as string, names)); }
      native.set!.call(x, next);
    },
  });
}
