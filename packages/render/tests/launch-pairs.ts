// The scene behind launch-shots.test.ts (copied into a project's scenes/ there): a walk over the pairs of ready-made shots.
// @ts-nocheck the modules it imports are beside it only in that project
import { allowed, launchFilm, SHOTS } from './shots.js';
import { formScreen, noteScreen, paperScreen, phoneScreen, photoScreen, windowScreen } from './screens.js';

const look = { night: '#05070f', day: '#f6f9f7', snow: '#f4f7ff', ink: '#10131c', accent: '#2f6bff', tint: '#b8cbff', warm: '#ff9a6b', paper: '#ffffff', text: '#141824', soft: '#6d7486', line: '#e6e9f1', fill: '#f2f4f9', head: 'Inter', body: 'Inter', weight: 650, radius: 26 };
const rows = [['Mira Castell', 'Harbour Street', '10 June', 'Open'], ['Joel Abara', 'Harbour Street', '3 June', 'Set'], ['Petra Lind', 'Old Mill', '3 June', 'Set'], ['Sam Okoro', 'Old Mill', '3 June', 'Set'], ['Yuki Tanabe', 'Station', '3 June', 'Set']];
const win = windowScreen({ app: 'Rotamo', nav: ['Today', 'Rota', 'People', 'Hours'], open: 1, title: 'Week 24', sub: 'Three places', button: 'New week', stats: [['Shifts', '148', '+4'], ['Hours', '1,042', '+9'], ['Gaps', '1', '-3']], columns: ['Person', 'Place', 'Starts', 'State'], rows });
const phone = phoneScreen({ title: 'Today', sub: 'Two things to do', picture: 'a', rows: [['Mira', 'A cup of water', 'Now'], ['Joel', 'Half a cup', 'Now'], ['Petra', 'Fine', 'Fri']], button: 'Add one' });
const form = formScreen({ title: 'Cover for Mira', sub: 'Monday', a: ['Who takes it?', ['Petra Lind', 'Joel Abara']], b: ['Tell them', ['Right now', 'Tonight']], button: 'Ask Petra' });
const paper = paperScreen({ kind: 'Time off', title: 'Mira Castell', sub: 'Barista', lines: [['First day', 'Mon 10'], ['Last day', 'Wed 12'], ['Shifts', '3'], ['Cover', 'Joel'], ['Reason', 'Wedding']], total: ['Days', '3'] });
/** Cards that no other shot shows, for the shots that bring many at once: the same card going and coming back reads as a blink. */
const answer = (n: number) => noteScreen({ name: ['Ada Brook', 'Ravi Sol', 'Lena Ott', 'Tomas Ek'][n % 4]!, role: 'Answer', lines: ['Can take it', 'from nine.'] });
const note = (n: number) => noteScreen({ name: ['Maren', 'Idris', 'Paola', 'Kit'][n % 4], role: 'Ceramics', lines: ['I slept. First time', 'since we opened.'] });
const dusk = photoScreen('dusk', [1200, 800]), day = photoScreen('day', [1200, 800]), PHOTO = new Set(['frame', 'backdrop', 'carousel']);
const LINE = { frame: 'Every order, one card', backdrop: 'Open the door at six', carousel: 'Pick the one you need', aside: 'Every shift lands in the right place', ask: 'Ask for the week', sort: 'Sorted before you look', say: 'Sunday is yours', type: 'You wake up to three', run: 'Drop the request on the week you want', swarm: 'Twenty people, nine chats', tilt: 'Every letter is read', detail: 'It found who can cover', drop: 'A photo or a note', phones: 'It knows what it needs', fan: 'A name for each', count: 'days and still green', done: 'The week is covered', wall: 'More of it every day', cta: 'Start with one', end: 'Free for a month' };

/** Films of `per` shots that walk over the pairs one after the other; film `part` of them. */
export function pairs(part: number, per: number, which: string) {
  const kinds = Object.keys(SHOTS), edges: [string, string, string, boolean][] = [];
  for (const a of kinds) if (a !== 'end') for (const b of kinds) for (const change of [false, true]) for (const via of allowed(a, b, change)) edges.push([a, b, via, change]);
  const only = which && which !== 'all' ? which.split(',') : undefined, seen = new Set<string>();
  // Every way out of a shot and every way into one, the partner changing from one to the next (397 has no factor in common with the count).
  const mixed = edges.map((_, i) => edges[(i * 397) % edges.length]!), jobs = which === 'all' ? edges : only ? edges.filter(([a, b]) => only.includes(a) || only.includes(b))
    : mixed.filter(([a, b, via]) => { const out = `${a}>${via}`, into = `${via}>${b}`; return (!seen.has(out) || !seen.has(into)) && !!seen.add(out).add(into); });
  const left = new Map<string, [string, string, boolean][]>(); for (const [a, b, via, change] of jobs) left.set(a, [...(left.get(a) ?? []), [b, via, change]]);
  // Walk: take a way out that is still to be looked at, best one that leads on; else go on by any way.
  const walk: { kind: string; via?: string; change?: boolean }[] = [{ kind: 'say' }]; let n = jobs.length;
  while (n > 0) {
    const now = walk[walk.length - 1]!, can = left.get(now.kind) ?? [], k = can.reduce((best, c, i) => ((left.get(c[0])?.length ?? 0) > (best < 0 ? -1 : left.get(can[best]![0])?.length ?? 0) ? i : best), -1);
    if (k >= 0) { const [b, via, change] = can.splice(k, 1)[0]!; n--; now.via = via; now.change = change; walk.push({ kind: b }); continue; }
    const way = (k: string) => allowed(now.kind, k).find(v => v !== 'stay' && v !== 'lift'), to = [...left].filter(([k, v]) => v.length && way(k)).sort((x, y) => y[1].length - x[1].length)[0]?.[0] ?? 'say', via = way(to)!; now.via = via; now.change = false; walk.push({ kind: to });
  }
  const from = part * (per - 1), piece = walk.slice(from, from + per); let tone = 'night', group = 0;
  const shots = piece.map((w, i) => { const r = { id: `S${String(i + 1).padStart(2, '0')}`, kind: w.kind, seconds: SHOTS[w.kind].seconds[0], job: 'demo', tone, see: w.kind, ...(i < piece.length - 1 ? { via: w.via } : {}) }; if (w.change) tone = tone === 'night' ? 'day' : 'night'; return r; });
  const screens: unknown[] = []; for (let i = 0; i < shots.length;) { let e = i; while (shots[e]!.via === 'stay' || shots[e]!.via === 'lift') e++; const chain = shots.slice(i, e + 1), s = chain.some(r => r.kind === 'choose') ? form : chain.every(r => PHOTO.has(r.kind)) ? (group++ % 2 ? day : dusk) : group++ % 2 ? phone : win; for (; i <= e; i++) screens[i] = s; }
  const content = Object.fromEntries(shots.map((r, i) => {
    const s = screens[i] as typeof win, row = s === form ? 'a0' : 'row0', line = LINE[r.kind];
    const slot = { say: { line }, type: { line }, run: { line }, swarm: { line, bits: [note(0), note(1), phone, note(2), note(3)] }, name: { tagline: 'The rota that writes itself' }, tilt: { screen: s, line, focus: row }, press: { screen: s, spot: 'button' }, detail: { screen: s, spot: row, line }, read: { screen: paper, line: ['Rotamo reads', 'every line'], spots: ['line0', 'line1', 'line2', 'line3', 'line4', 'total'] }, drop: { screen: s, spot: row, item: i % 2 ? paper : note(i), line, lights: row }, choose: { screen: form, spots: ['a0', 'b0'], button: 'button' }, stack: { rows: [['Petra Lind', 'Takes Monday'], ['Joel Abara', 'Opens'], ['Mira Castell', 'Has her days']], done: 'Agreed', line: 'Everyone knows' }, phones: { screens: [phone, phone, phone], line }, fan: { cards: [note(0), note(1), note(2), note(3)], line }, count: i % 2 ? { from: 0, to: 1365, line } : { from: 90, to: 4, after: ' min', line }, done: { line }, wall: { screens: [win, phone, paper, note(0), form], line }, cta: { line }, end: { line }, frame: { screen: s, line, bits: [note(0), note(1), note(2)], grow: i % 2 ? phone : undefined }, backdrop: { screen: s, line, glass: i % 2 ? undefined : note(1) }, carousel: { cards: [s === day ? dusk : day, answer(0), s, answer(1), answer(2)], keep: 2, line }, aside: { line, screen: i % 2 ? phone : paper }, ask: { prompt: 'Cover the Sunday shifts for the bakery', line: i % 2 ? undefined : line }, sort: { groups: [['People', [s, answer(0)]], ['Shifts', [answer(1), answer(2)]], ['Notes', [answer(3)]]], line: i % 2 ? undefined : line } }[r.kind]; return [r.id, slot];
  }));
  return launchFilm({ name: 'pairs', shots }, { brand: { name: 'Rotamo', url: 'rotamo.example' }, look, pictures: { dusk: 'assets/dusk.jpg', day: 'assets/day.jpg' }, shots: content }, { free: true });
}
