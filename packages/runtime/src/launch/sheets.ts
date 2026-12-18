// Rhythm sheets: the pace of a measured film as structure and numbers only, one line a shot. A sheet does not say which
// component draws a line: each line lists the ones that fit it (picture, camera, length, pointer), and the film's own
// content decides which one it is. The joins between the chosen components are the ones the pairing tests passed.
import { allowed, GROUND_CHANGES, SHOTS } from './shots.js';
import type { Blueprint, Job, Row, ShotKind, Tone, Via } from './shots.js';

/** What the shot shows: only words, the interface, a photograph, moving footage, or words and pictures together. */
export type Picture = 'type' | 'ui' | 'photo' | 'footage' | 'mixed';
/** How the camera moves in the shot: a slow drift, pushing in, pulling back, round a tilted slab, or along a row. */
export type Camera = 'drift' | 'push' | 'pull' | 'tilt' | 'track';
/** What carries the join: the camera going on (`way`), the same thing kept (`hold`), the thing opening (`open`), the ground turning over out of it (`flip`) or a straight cut on a flip (`cut`). */
export type Join = 'way' | 'hold' | 'open' | 'flip' | 'cut';
export type Scale = 'big' | 'mid' | 'small';
export interface Line { seconds: number; job: Job; ground: Tone; picture: Picture; camera: Camera; join?: Join; scale: Scale; cursor: boolean; /** In a mixed sheet: the blueprint the line was taken from. */ from?: string }
export type SheetType = 'tool' | 'app' | 'statement' | 'prompt' | 'mixed';
export interface Sheet { name: string; type: SheetType; /** In a few words: pace and character, never a source. */ about: string; lines: readonly Line[] }

export const JOINS: Readonly<Record<Join, readonly Via[]>> = { way: ['slide', 'rise', 'sink'], hold: ['stay', 'lift'], open: ['zoom'], flip: ['flood', 'iris', 'fold'], cut: ['cut'] };

/** What each component can stand for. `cursor`: true it always acts, false never, 'may' either. */
export const FITS: Readonly<Record<ShotKind, { picture: readonly Picture[]; camera: readonly Camera[]; cursor: boolean | 'may' }>> = {
  say: { picture: ['type'], camera: ['drift', 'push'], cursor: false },
  type: { picture: ['type'], camera: ['drift', 'track'], cursor: false },
  run: { picture: ['type'], camera: ['track'], cursor: false },
  swarm: { picture: ['mixed', 'ui'], camera: ['push', 'drift'], cursor: false },
  name: { picture: ['type'], camera: ['drift', 'pull'], cursor: false },
  tilt: { picture: ['ui'], camera: ['tilt', 'drift', 'pull'], cursor: 'may' },
  press: { picture: ['ui'], camera: ['push', 'drift'], cursor: true },
  detail: { picture: ['ui'], camera: ['push'], cursor: 'may' },
  read: { picture: ['ui'], camera: ['tilt', 'drift'], cursor: false },
  drop: { picture: ['ui'], camera: ['push', 'tilt'], cursor: true },
  choose: { picture: ['ui'], camera: ['tilt', 'drift'], cursor: true },
  stack: { picture: ['ui'], camera: ['drift'], cursor: false },
  phones: { picture: ['ui'], camera: ['track', 'tilt'], cursor: false },
  fan: { picture: ['ui', 'mixed'], camera: ['drift'], cursor: false },
  count: { picture: ['type'], camera: ['push'], cursor: false },
  done: { picture: ['type'], camera: ['drift', 'push'], cursor: false },
  wall: { picture: ['ui', 'mixed'], camera: ['track', 'tilt'], cursor: false },
  cta: { picture: ['ui'], camera: ['push'], cursor: true },
  frame: { picture: ['photo', 'mixed'], camera: ['pull', 'drift'], cursor: false },
  backdrop: { picture: ['photo', 'mixed'], camera: ['push'], cursor: false },
  carousel: { picture: ['photo', 'ui'], camera: ['track'], cursor: false },
  aside: { picture: ['mixed', 'ui'], camera: ['track', 'drift'], cursor: false },
  ask: { picture: ['ui'], camera: ['push'], cursor: true },
  sort: { picture: ['ui', 'photo'], camera: ['drift'], cursor: false },
  end: { picture: ['type'], camera: ['pull', 'drift'], cursor: false },
};
/** Components that only stand where the film's arc has them. */
const PLACE: Partial<Record<ShotKind, (l: Line, last: boolean) => boolean>> = { end: (_, last) => last, name: l => l.job === 'reveal', cta: l => l.job === 'end' };

export interface Fit { kind: ShotKind; /** Why it does not fit exactly: the line's length, camera or picture it cannot keep. */ near?: string }
/** The components that fit a line, exact ones first; when none fits exactly, the nearest, each with what it changes. */
export function fits(sheet: Sheet, i: number): Fit[] {
  const l = sheet.lines[i]!, last = i === sheet.lines.length - 1, kinds = Object.keys(FITS) as ShotKind[];
  const placed = kinds.filter(k => (PLACE[k]?.(l, last) ?? true) && (k !== 'end' || last) && !(last && k !== 'end'));
  const fitsPicture = (k: ShotKind, p: Picture) => FITS[k].picture.includes(p), length = (k: ShotKind) => { const [a, b] = SHOTS[k].seconds; return l.seconds >= a - .05 && l.seconds <= b + .05; };
  const pointer = (k: ShotKind) => FITS[k].cursor === 'may' || FITS[k].cursor === l.cursor;
  const exact = placed.filter(k => fitsPicture(k, l.picture) && FITS[k].camera.includes(l.camera) && length(k) && pointer(k));
  if (exact.length) return exact.map(kind => ({ kind }));
  const said = (k: ShotKind) => { const [a, b] = SHOTS[k].seconds, why: string[] = []; if (!length(k)) why.push(`${l.seconds} s becomes ${Math.min(Math.max(l.seconds, a), b)} s`); if (!FITS[k].camera.includes(l.camera)) why.push(`its camera ${FITS[k].camera[0]} for ${l.camera}`); return why.join(', '); };
  const picture = l.picture === 'footage' ? 'photo' : l.picture;
  for (const keep of [(k: ShotKind) => FITS[k].camera.includes(l.camera) && pointer(k), (k: ShotKind) => length(k) && pointer(k), pointer]) {
    const near = placed.filter(k => fitsPicture(k, picture) && keep(k));
    if (near.length) return near.map(kind => ({ kind, near: [l.picture === 'footage' ? 'a photograph for the footage' : '', said(kind)].filter(Boolean).join(', ') }));
  }
  return [];
}
/** The lines no component keeps as they are: the components still missing. */
export function gaps(sheet: Sheet): string[] {
  return sheet.lines.flatMap((l, i) => { const f = fits(sheet, i); return f[0]?.near !== undefined || !f.length ? [`${id(i)} ${l.seconds} s ${l.job} ${l.picture} ${l.camera}${l.cursor ? ' pointer' : ''}: ${f.length ? `nearest ${f.map(x => x.kind).join(', ')} (${f[0]!.near})` : 'nothing'}`] : []; });
}
const id = (i: number) => `S${String(i + 1).padStart(2, '0')}`;

/** What content each component is for, in plain words: the line's suggestion is built from these. */
export const FOR: Readonly<Record<ShotKind, string>> = {
  say: 'a few words alone', type: 'a longer line, typed', run: 'a line too long for the frame', swarm: 'one line among many small notes or screens',
  name: 'the product\'s name and what it does', tilt: 'a whole window or screen', press: 'one button, pressed', detail: 'one row or part, large',
  read: 'a document read line by line', drop: 'a file or note dropped into a window', choose: 'a form: two choices and a button', stack: 'people or steps that agree, one by one',
  phones: 'three phone screens', fan: 'four short quotes or cards', count: 'a number that is true', done: 'a word that says it is finished',
  wall: 'many screens at once', cta: 'what to do next, as one button', frame: 'a photograph in a card', backdrop: 'a photograph filling the frame',
  carousel: 'several pictures or cards, one kept', aside: 'a line beside a scrolling screen', ask: 'a request typed and sent', sort: 'answers settling under two or three labels',
  end: 'the mark, the name, the address',
};
const JOB: Readonly<Record<Job, string>> = { hook: 'catches the eye', problem: 'how it is today, without the product', pause: 'lets the last thing land', reveal: 'brings the product in', demo: 'the product doing one thing', moment: 'the result of what was just done', end: 'where to go' };
/** A line's suggestion in plain words: what the shot is for, which component for which content, what to avoid. One option: the line is fixed. */
export function advice(sheet: Sheet, i: number): string {
  const l = sheet.lines[i]!, f = fits(sheet, i), next = sheet.lines[i + 1];
  const head = `${id(i)} ${l.seconds} s, ${l.ground === 'night' ? 'dark' : 'light'}: ${JOB[l.job]}.`;
  const pick = f.length === 1 ? `Fixed: ${f[0]!.kind}.` : `${f.map(x => `${FOR[x.kind]} → ${x.kind}`).join('; ')}.`;
  const avoid = [f[0]?.near ? `Nothing keeps it as it is (${f[0].near}).` : '', l.cursor ? 'The pointer presses something that then changes.' : '',
    next && l.join === 'hold' ? 'Show the same screen or photograph in the next shot.' : '', next && l.join === 'cut' ? 'Straight cut: two lines alone, the second where the first was.' : '',
    i && sheet.lines[i - 1]!.picture === l.picture && l.picture !== 'type' ? 'Not the component of the shot before.' : ''].filter(Boolean).join(' ');
  return [head, pick, avoid].filter(Boolean).join(' ');
}
/** The whole sheet as something to study: its character, then one suggestion a line. */
export function study(sheet: Sheet): string {
  const total = sheet.lines.reduce((a, l) => a + l.seconds, 0);
  return [`${sheet.name} (${sheet.type}, ${total.toFixed(1)} s, ${sheet.lines.length} shots): ${sheet.about}.`, ...sheet.lines.map((_, i) => advice(sheet, i))].join('\n');
}

/** A choice for one line: a component; with the way it becomes the next; or with why the content called for it, which the choice record keeps. */
export type Pick = ShotKind | readonly [ShotKind, Via] | { kind: ShotKind; via?: Via; why?: string };
const kindOf = (p: Pick | undefined) => p === undefined ? undefined : typeof p === 'string' ? p : 'kind' in p ? p.kind : p[0];
const viaOf = (p: Pick | undefined) => p === undefined || typeof p === 'string' ? undefined : 'kind' in p ? p.via : p[1];
const whyOf = (p: Pick | undefined) => p && typeof p === 'object' && 'kind' in p ? p.why : undefined;

/**
 * Why the film is what it is, in the agent's own words: written once, kept in the choice record beside every export.
 * `studied`: the blueprints read; `sold`: what the film sells, `to` whom; `moment`: the one thing only this product does;
 * `sections`: for a mixed film, which section came from which blueprint and why.
 */
export interface Reasoning { studied: readonly string[]; sold: string; to: string; moment: string; sections?: readonly { section: Section; from: string; why: string }[] }
export interface Choice { shot: string; options: string[]; chose: string; why?: string; from?: string }

/**
 * The table of a film made from a sheet: one component for each line, joined by a handoff the pairing tests passed. The
 * line's `fits` are suggestions, not a fence: another component is taken when its `why` says what the content needs that
 * the suggestions do not give, and the record shows it as a departure. A join no pairing test passed is refused with what
 * would do.
 */
export function sheetTable(sheet: Sheet, picks: readonly Pick[], reasoning?: Reasoning): Blueprint & { choices: Choice[]; reasoning?: Reasoning } {
  const wrong: string[] = []; if (picks.length !== sheet.lines.length) wrong.push(`${sheet.name} has ${sheet.lines.length} lines; ${picks.length} choices were given.`);
  const kinds = picks.map(kindOf), used: Partial<Record<Via, number>> = {};
  /** Of the handoffs that would do, the one used least so far: no kind of change may be more than a quarter of the film. */
  const most = Math.ceil((sheet.lines.length - 1) / 4), least = (vs: readonly Via[]) => { const v = [...vs].sort((x, y) => (used[x] ?? 0) - (used[y] ?? 0))[0]; if (v) used[v] = (used[v] ?? 0) + 1; return v; };
  /** The sheet's own kind of join while it has room under the limit, else any other join on the same ground the pair allows. */
  const under = (vs: readonly Via[]) => vs.filter(v => (used[v] ?? 0) < most);
  const last = sheet.lines.length - 1;
  const shots = sheet.lines.map((l, i): Row => {
    const kind = kinds[i] ?? 'say', f = fits(sheet, i);
    if (kinds[i] && !f.some(x => x.kind === kind)) {
      if ((kind === 'end') !== (i === last)) wrong.push(`${id(i)}: ${kind === 'end' ? 'end is the last shot only' : 'the last shot is end'}.`);
      else if (!whyOf(picks[i])) wrong.push(`${id(i)}: ${kind} is not among this line's suggestions (${f.map(x => x.kind).join(', ') || 'none'}). Take one of them, or keep ${kind} and say in its \`why\` what your content needs that they do not give.`);
    }
    const [a, b] = SHOTS[kind].seconds, seconds = Math.round(Math.min(Math.max(l.seconds, a), b) * 100) / 100, next = sheet.lines[i + 1], nextKind = kinds[i + 1];
    let via: Via | undefined; if (next && nextKind) {
      const change = l.ground !== next.ground, family = JOINS[l.join ?? (change ? 'flip' : 'way')], can = allowed(kind, nextKind, change, true), chosen = viaOf(picks[i]);
      via = chosen ?? least(under(family.filter(v => can.includes(v)))) ?? least(under(can.filter(v => change === GROUND_CHANGES.includes(v)))) ?? least(family.filter(v => can.includes(v))) ?? (l.join === 'cut' ? least(can.filter(v => v !== 'cut' && GROUND_CHANGES.includes(v))) : undefined) ?? (l.join === 'hold' || l.join === 'open' ? least(can.filter(v => JOINS.way.includes(v))) : undefined);
      if (!via || !can.includes(via)) wrong.push(`${id(i)} ${kind} → ${nextKind}: the sheet joins them by ${l.join ?? (change ? 'flip' : 'way')} (${family.join(', ')}); these two join only by ${can.join(', ') || 'nothing'}. Choose another component for one of them.`);
    }
    return { id: id(i), kind, seconds, job: l.job, tone: l.ground, ...(via ? { via } : {}), see: `${l.job}: ${l.picture}, camera ${l.camera}`, ...(l.scale === 'big' && (kind === 'say') ? { big: true as const } : {}) };
  });
  if (reasoning) for (const k of ['sold', 'to', 'moment'] as const) if (!reasoning[k].trim()) wrong.push(`The reasoning says nothing of \`${k}\`: one plain sentence.`);
  if (reasoning && !reasoning.studied.length) wrong.push('The reasoning names no blueprint studied.');
  if (wrong.length) throw new Error(`This sheet's choices cannot make a film yet:\n${wrong.join('\n')}`);
  const choices = shots.map((r, i): Choice => { const why = whyOf(picks[i]), from = sheet.lines[i]!.from; return { shot: r.id, options: fits(sheet, i).map(f => f.kind), chose: r.kind, ...(why ? { why } : {}), ...(from ? { from } : {}) }; });
  return { name: sheet.name, shots, choices, ...(reasoning ? { reasoning } : {}) };
}

// ---------------------------------------------------------------- sections and mixing

/** The six parts of a launch film. A pause belongs to the section before it. */
export type Section = 'opening' | 'problem' | 'reveal' | 'demo' | 'moment' | 'ending';
export const SECTIONS: readonly Section[] = ['opening', 'problem', 'reveal', 'demo', 'moment', 'ending'];
const SECTION_OF: Readonly<Record<Exclude<Job, 'pause'>, Section>> = { hook: 'opening', problem: 'problem', reveal: 'reveal', demo: 'demo', moment: 'moment', end: 'ending' };
/** Each line's section. A demo and its moments that follow one another are one stretch: `sections` gives them in order. */
export function sectionOf(sheet: Sheet, i: number): Section {
  for (let k = i; k >= 0; k--) { const j = sheet.lines[k]!.job; if (j !== 'pause') return SECTION_OF[j]; }
  return 'opening';
}
/** The sheet as runs of one section, in order: where each starts, how many lines, how long. A section may come back (demo, moment, demo). */
export function sections(sheet: Sheet): { section: Section; from: number; lines: number; seconds: number }[] {
  const out: { section: Section; from: number; lines: number; seconds: number }[] = [];
  sheet.lines.forEach((l, i) => { const s = sectionOf(sheet, i), r = out.at(-1); if (r && r.section === s) { r.lines++; r.seconds = Math.round((r.seconds + l.seconds) * 100) / 100; } else out.push({ section: s, from: i, lines: 1, seconds: l.seconds }); });
  return out;
}
/** One part of a mixed film: a section of a blueprint, all its runs (`run` picks one of them when it comes back). */
export interface MixPart { from: SheetName | Sheet; section: Section; run?: number }
/**
 * A sheet made of sections from different blueprints, checked before anything is built. The order is the arc (opening,
 * problem, reveal, demo, moment, ending; demo and moment may alternate; problem is optional); an ending is last; the seam
 * between two blueprints turns the ground over when the grounds differ, and the line before it keeps its own join otherwise.
 */
export function mixSheets(name: string, parts: readonly MixPart[]): Sheet {
  const wrong: string[] = [], lines: Line[] = [], rank = (s: Section) => s === 'moment' ? SECTIONS.indexOf('demo') : SECTIONS.indexOf(s);
  let at = -1;
  parts.forEach((p, n) => {
    const sheet = typeof p.from === 'string' ? SHEETS[p.from] : p.from; if (!sheet) { wrong.push(`${String(p.from)}: no such blueprint.`); return; }
    const runs = sections(sheet).filter(r => r.section === p.section), chosen = p.run === undefined ? runs : runs[p.run] ? [runs[p.run]!] : [];
    if (!chosen.length) { wrong.push(`${sheet.name} has no ${p.section}${p.run !== undefined ? ` run ${p.run}` : ''}: it has ${[...new Set(sections(sheet).map(r => r.section))].join(', ')}.`); return; }
    if (rank(p.section) < at) wrong.push(`${p.section} from ${sheet.name} comes after a later part of the arc: keep the order ${SECTIONS.join(', ')}.`);
    at = Math.max(at, rank(p.section));
    if (p.section === 'ending' && n !== parts.length - 1) wrong.push('the ending is the last part.');
    for (const r of chosen) for (let i = r.from; i < r.from + r.lines; i++) lines.push({ ...sheet.lines[i]!, from: sheet.name });
  });
  if (!parts.some(p => p.section === 'reveal')) wrong.push('no reveal: the product is never named. Take a reveal from any blueprint.');
  if (parts.at(-1)?.section !== 'ending') wrong.push('the film does not end: the last part is an ending.');
  if (wrong.length) throw new Error(`These sections cannot make one film:\n${wrong.join('\n')}`);
  // Seams: where the source changes, the join follows the grounds; the last line has none.
  const out = lines.map((l, i) => { const next = lines[i + 1]; if (!next) { const { join: _, ...rest } = l; return rest; } if (next.from !== l.from) return { ...l, join: (next.ground !== l.ground ? 'flip' : l.join === 'cut' || l.join === 'flip' ? 'way' : l.join) as Join }; return l; });
  const total = out.reduce((a, l) => a + l.seconds, 0), from = [...new Set(out.map(l => l.from))];
  return { name, type: 'mixed', about: `${out.length} shots, ${total.toFixed(1)} s, sections from ${from.join(', ')}`, lines: out };
}

// ---------------------------------------------------------------- the sheets
// Written from frame-by-frame measurements of films people pointed to. Only structure and numbers are kept: no names,
// wording, frames, colours or ideas of the films they came from.

const G: Record<string, Tone> = { d: 'day', n: 'night' };
/** `seconds job ground picture camera join scale cursor`, as in `2.2 demo n ui tilt way mid +`. The last line has no join. */
const sheet = (name: string, type: SheetType, about: string, rows: readonly string[]): Sheet => ({ name, type, about, lines: rows.map((r, i) => {
  const [s, job, g, picture, camera, join, scale, cursor] = r.split(' ') as [string, Job, string, Picture, Camera, string, Scale, string];
  return { seconds: Number(s), job, ground: G[g]!, picture, camera, ...(i < rows.length - 1 ? { join: join as Join } : {}), scale, cursor: cursor === '+' };
}) });

export const SHEETS = {
  'tool-dense-47': sheet('tool-dense-47', 'tool', 'dense and quick: 24 shots, half night, one object followed through the product', [
    '1.1 hook n type drift way big -', '3.4 problem n mixed push way mid -', '0.9 reveal n type drift way mid -', '2.4 reveal n type pull way big -', '1.9 demo n type track way mid -',
    '1.2 demo n ui push hold mid +', '1.8 demo n ui push open mid +', '1.5 demo n ui push way mid +', '2.5 moment n ui tilt way mid -', '2.9 moment n ui tilt way mid -',
    '1.4 pause n type drift way mid -', '1.1 demo n ui tilt hold mid -', '1.2 demo n ui push flip mid +', '3.7 moment d type push way big -', '1.5 demo d ui tilt way mid -',
    '1.5 demo d ui push flip mid -', '3.4 demo n ui tilt open mid +', '1.7 demo n ui push way mid +', '2.0 demo n ui drift way mid -', '1.0 moment n type push way mid -',
    '1.9 moment n type drift flip mid -', '2.1 end d type drift way mid -', '1.7 end d type drift way mid -', '3.4 end d type pull - mid -']),
  'app-light-33': sheet('app-light-33', 'app', 'bright and light: 15 shots, one thing from life put into the phone', [
    '1.1 hook d type drift way big -', '1.0 hook d type drift way mid -', '2.4 hook d type track way mid -', '1.2 reveal d ui push hold mid +', '4.2 reveal d ui push way mid +',
    '3.1 moment d type push way mid -', '1.5 pause d type drift way mid -', '1.2 demo d ui track way mid -', '1.8 demo d ui track hold mid -', '0.6 demo d ui push open mid +',
    '2.0 demo d ui drift way mid -', '2.0 moment d ui drift way mid -', '2.4 end d ui push flip mid +', '4.0 end n type drift flip big -', '4.6 end d type pull - mid -']),
  'statement-quick-41': sheet('statement-quick-41', 'statement', 'dark and quick: 24 shots, short words between pictures', [
    '1.9 hook n type drift way big -', '1.2 hook n type drift way mid -', '0.9 problem n ui push way mid +', '1.6 problem n type drift way mid -', '1.4 problem n type drift way mid -',
    '3.1 problem n ui track way mid -', '1.1 reveal n type push way mid -', '1.6 reveal n type pull way big -', '3.3 demo n ui drift way mid -', '2.2 demo n ui drift way mid -',
    '1.4 demo n ui push way mid +', '1.5 demo n type drift way mid -', '1.2 demo n ui push way mid -', '1.8 demo n ui track way mid -', '2.2 demo n ui tilt way mid -',
    '1.2 pause n type drift way mid -', '1.3 moment n type push way mid -', '1.8 moment n type drift way mid -', '0.9 problem n type drift way mid -', '2.2 pause n type drift way mid -',
    '0.9 end n type drift way mid -', '1.6 end n type drift way mid -', '2.4 end n ui push way mid +', '3.1 end n type pull - mid -']),
  'prompt-photo-34': sheet('prompt-photo-34', 'prompt', 'one request, then answers by category; photographs a third of the film', [
    '1.0 hook d type drift way big -', '1.6 hook d type drift way mid -', '1.7 reveal d type pull way big -', '2.4 reveal d type drift way mid -', '2.3 demo d photo push hold mid -',
    '2.8 demo d ui push hold mid +', '2.0 demo d ui push flip mid +', '1.7 pause n type drift flip mid -', '1.5 demo d mixed push way mid -', '2.7 demo d photo track hold mid -',
    '1.3 moment d photo pull way mid -', '2.3 pause d type drift way mid -', '2.0 demo d photo push way mid -', '1.8 demo d photo drift way mid -', '2.0 pause d type drift way mid -',
    '4.2 end d type pull - mid -']),
  'tool-carrier-36': sheet('tool-carrier-36', 'tool', 'fast, one travelling object; light problem, dark product', [
    '1.7 hook d type drift way big -', '2.5 problem d mixed push way mid -', '1.5 problem d type push way big -', '1.3 problem d type drift way mid -', '1.3 problem d type drift flip mid -',
    '1.1 demo n ui tilt hold mid -', '1.0 demo n ui push way mid -', '1.1 demo n type track way mid -', '1.0 demo n ui tilt way mid +', '1.4 moment n type track way mid -',
    '1.3 moment n type drift way mid -', '1.3 moment n type drift way mid -', '1.5 moment n type push way big -', '0.9 demo n ui tilt hold mid -', '1.9 demo n ui tilt way mid +',
    '2.4 demo n ui tilt way mid +', '1.9 moment n type push way mid -', '0.9 demo n ui tilt hold mid -', '3.4 demo n ui tilt way mid +', '4.6 moment n type drift flip big -',
    '1.9 end d type pull - mid -']),
  'app-phones-44': sheet('app-phones-44', 'app', 'always drifting: 17 shots, many phones, a fingertip, light and dark in turn', [
    '4.5 problem d mixed track way mid -', '2.3 reveal d type drift way big -', '2.7 reveal d mixed drift flip mid -', '2.1 demo n ui track way mid -', '2.4 demo n ui track flip mid -',
    '2.2 demo d ui drift way mid +', '2.3 demo d ui drift flip mid +', '2.5 demo n ui tilt hold mid -', '2.6 demo n ui push flip mid +', '2.5 moment d mixed drift way mid -',
    '1.5 moment d ui push way mid -', '2.2 demo d ui track way mid -', '1.9 demo d ui drift way mid +', '2.1 pause d type drift way mid -', '3.4 demo d mixed drift way mid -',
    '2.4 end d ui push way mid +', '3.9 end d type pull - mid -']),
  'statement-long-56': sheet('statement-long-56', 'statement', 'long: 19 shots, the ground flips often, a long run of cards, a still end', [
    '2.4 hook n type push cut big -', '1.2 hook d type drift way mid -', '3.2 problem d mixed push flip mid -', '3.5 problem n type track way mid -', '4.5 problem n ui tilt flip mid -',
    '1.7 problem d ui drift way mid -', '1.8 moment d type track way mid -', '3.6 moment d mixed drift way mid -', '1.8 reveal d type drift way big -', '2.2 demo d ui pull flip mid -',
    '1.5 pause n type drift way mid -', '6.9 demo n ui track flip mid -', '2.0 moment d type push way mid -', '2.2 demo d ui track way mid -', '5.3 demo d ui tilt flip mid -',
    '1.8 moment n type drift flip mid -', '2.4 demo d mixed drift way mid -', '2.2 pause d type drift way mid -', '5.4 end d type pull - mid -']),
  'tool-long-67': sheet('tool-long-67', 'tool', 'long: 25 shots, footage in three of them, one claim per feature', [
    '2.0 hook d footage pull hold mid -', '2.7 problem d mixed track flip mid -', '1.8 problem n mixed push way mid -', '2.0 problem n type drift way big -', '1.8 reveal n type pull flip big -',
    '3.0 reveal d mixed drift way mid -', '2.8 demo d ui push way mid +', '2.3 demo d ui tilt flip mid -', '3.2 demo n ui push way mid +', '3.4 moment n type push way mid -',
    '2.7 demo n ui drift way mid -', '3.4 demo n ui tilt way mid -', '2.4 demo n ui push way mid -', '1.6 problem n footage drift way mid -', '1.6 reveal n type drift flip mid -',
    '7.8 demo d ui tilt way mid +', '1.4 moment d type drift way mid -', '1.4 moment d type drift way mid -', '1.8 moment d footage drift way mid -', '2.0 moment d type track way mid -',
    '4.2 demo d ui tilt way mid -', '1.8 reveal d type pull way big -', '3.6 end d mixed drift way mid -', '2.4 end d ui push way mid +', '3.0 end d type pull - mid -']),
} as const satisfies Record<string, Sheet>;
export type SheetName = keyof typeof SHEETS;
