// Everything that is about this product. An invented one: staff rotas for a chain of cafés.
import { formScreen, noteScreen, paperScreen, windowScreen } from './screens.js';
import type { FilmContent } from './shots.js';
import type { TOOL } from './blueprints.js';

const rows = [
  ['Mira Castell', 'Harbour Street · Barista', 'Mon 06:30', 'Open'], ['Joel Abara', 'Harbour Street · Kitchen', 'Mon 07:00', 'Set'], ['Petra Lind', 'Old Mill · Barista', 'Mon 07:30', 'Set'], ['Sam Okoro', 'Old Mill · Floor', 'Mon 09:00', 'Set'],
  ['Yuki Tanabe', 'Station · Barista', 'Tue 06:30', 'Set'], ['Dario Conti', 'Station · Kitchen', 'Tue 07:00', 'Set'], ['Leila Haddad', 'Harbour Street · Floor', 'Tue 10:00', 'Set'],
] as const;
const week = windowScreen({ app: 'Rotamo', nav: ['Today', 'Rota', 'People', 'Time off', 'Hours', 'Costs'], open: 1, title: 'Week 24', sub: 'Three cafés, 31 people', button: 'New week', columns: ['Person', 'Place and job', 'Starts', 'Shift'], rows, stats: [['Shifts', '148', '+6'], ['Hours', '1,042', '−18'], ['Gaps', '1', '']], after: 'Covered' });
const empty = windowScreen({ app: 'Rotamo', nav: ['Today', 'Rota', 'People', 'Time off', 'Hours', 'Costs'], open: 3, title: 'Time off', sub: 'Drop requests here', button: 'New week', columns: ['Person', 'Place and job', 'From', 'State'], rows: [['Mira Castell', 'Harbour Street · Barista', '10 June', 'New'], ...rows.slice(1, 6).map(r => [r[0], r[1], '3 June', 'Planned'] as const)], after: 'Read' });
const request = paperScreen({ kind: 'Time off', title: 'Mira Castell', sub: 'Barista, Harbour Street', lines: [['First day', 'Mon 10 June'], ['Last day', 'Wed 12 June'], ['Shifts', '3'], ['Can cover', 'Joel, Petra'], ['Reason', 'Sister’s wedding']], total: ['Days', '3'] });
const ask = formScreen({ title: 'Cover for Mira', sub: 'Mon 10 June, 06:30 to 14:00', a: ['Who takes it?', ['Petra Lind', 'Joel Abara']], b: ['Tell them', ['Right now', 'Tonight']], button: 'Ask Petra' });

export const content: FilmContent<typeof TOOL> = {
  brand: { name: 'Rotamo', url: 'rotamo.example' },
  look: { night: '#070b12', day: '#f7faf8', snow: '#f4f8ff', ink: '#111a24', accent: '#2f6bff', tint: '#a9c4ff', warm: '#ff9f6b', paper: '#ffffff', text: '#141c26', soft: '#74808f', line: '#e6eaf0', fill: '#f2f5f9', head: 'Inter', body: 'Inter', weight: 600, radius: 20 },
  shots: {
    S01: { line: 'Next week’s rota' },
    S02: { line: 'is never just a rota', bits: [
      noteScreen({ name: 'Mira', role: 'Harbour Street', lines: ['Can I have Monday off?'], tag: 'New' }), noteScreen({ name: 'Joel', role: 'Kitchen', lines: ['Swap with Petra?'] }), noteScreen({ name: 'Payroll', role: '09:12', lines: ['Hours are due', 'at noon.'], tag: 'Due' }), noteScreen({ name: 'Petra', role: 'Old Mill', lines: ['I said Tuesday,', 'not Thursday'] }),
      noteScreen({ name: 'Station', role: 'Café', lines: ['Nobody on the bar', 'until nine.'], tag: 'Gap' }), noteScreen({ name: 'Dario', role: 'Kitchen', lines: ['Running 20 min late'] }), noteScreen({ name: 'Leila', role: 'Floor', lines: ['Which version', 'is the real one?'] }), noteScreen({ name: 'Sam', role: 'Old Mill', lines: ['Off sick. Sorry!'], tag: 'Today' }) ] },
    S03: { tagline: 'Rotas that fill themselves' },
    S04: { line: 'Drop in who wants time off' },
    S05: { screen: empty, spot: 'button' },
    S06: { screen: empty, spot: 'drop', item: request, line: 'As a photo, a form, a note', lights: 'row0' },
    S07: { screen: request, line: ['Rotamo reads', 'every line'], spots: ['line0', 'line1', 'line2', 'line3', 'line4', 'total'] },
    S08: { line: 'Before the milk is hot' },
    S09: { screen: week, focus: 'button' },
    S10: { screen: week, spot: 'button' },
    S11: { line: 'One gap. One good look.' },
    S12: { screen: week, focus: 'row0' },
    S13: { screen: week, spot: 'row0', line: 'It found who can cover' },
    S14: { screen: ask, spots: ['a0', 'b0'], button: 'button' },
    S15: { rows: [['Petra Lind', 'Takes Monday'], ['Joel Abara', 'Opens the kitchen'], ['Mira Castell', 'Has her days']], done: 'Agreed', line: 'Everyone knows' },
    S16: { line: 'The week is covered' },
    S17: { line: 'Sunday is yours again' },
    S18: {},
  },
};
