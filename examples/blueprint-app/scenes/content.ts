// Everything that is about this product. An invented one: an app that keeps house plants alive.
import { noteScreen, phoneScreen } from '@mografy/runtime/launch';
import type { Blueprint, FilmContent } from '@mografy/runtime/launch';

// This film's own shot table, written from the app-light-33 blueprint (the Skill's references/blueprints/app-light-33.md):
// each row a ready-made shot from @mografy/runtime/launch. It is a worked example, not a form: change rows when the product asks.
export const TABLE = { name: 'app-light-33', shots: [
  { id: 'S01', kind: 'say', seconds: 1.3, job: 'hook', tone: 'day', via: 'rise', big: true, see: 'a wish, in two or three words' },
  { id: 'S02', kind: 'type', seconds: 2, job: 'hook', tone: 'day', via: 'slide', see: 'the rest of the wish, typed' },
  { id: 'S03', kind: 'drop', seconds: 2.8, job: 'reveal', tone: 'day', via: 'zoom', see: 'one thing from life put into the phone' },
  { id: 'S04', kind: 'phones', seconds: 3.4, job: 'demo', tone: 'day', via: 'sink', see: 'the three things it does with it, as three phones' },
  { id: 'S05', kind: 'count', seconds: 2.4, job: 'moment', tone: 'day', via: 'rise', see: 'what that adds up to, as one number' },
  { id: 'S06', kind: 'done', seconds: 2, job: 'demo', tone: 'day', via: 'zoom', see: 'it is yours' },
  { id: 'S07', kind: 'tilt', seconds: 2.4, job: 'demo', tone: 'day', via: 'lift', see: 'the screen you come back to, and a line about it' },
  { id: 'S08', kind: 'detail', seconds: 2.2, job: 'demo', tone: 'day', via: 'slide', see: 'one thing on it, large, switched on' },
  { id: 'S09', kind: 'fan', seconds: 2.8, job: 'demo', tone: 'day', via: 'rise', see: 'four people, places or versions of it' },
  { id: 'S10', kind: 'press', seconds: 1.9, job: 'demo', tone: 'day', via: 'iris', see: 'the button that shares or starts it; the press brings the evening' },
  { id: 'S11', kind: 'say', seconds: 2, job: 'pause', tone: 'night', via: 'slide', see: 'why it matters at the end of the day' },
  { id: 'S12', kind: 'cta', seconds: 2.2, job: 'end', tone: 'night', via: 'flood', see: 'what to do next, as one button that opens into daylight' },
  { id: 'S13', kind: 'end', seconds: 3.6, job: 'end', tone: 'day', see: 'the mark, the name, the address' },
], reasoning: { studied: ['app-light-33'], sold: 'a plant shown to the camera and looked after from then on', to: 'people with house plants they keep losing', moment: 'pointing the phone at a plant tells you what it needs today' } } as const satisfies Blueprint;

const leaf = noteScreen({ name: 'Monstera', role: 'By the window', picture: 'monstera', lines: ['Yellow at the edges'] });
const home = phoneScreen({ title: 'Good morning', sub: 'Two plants are thirsty', picture: 'shelf', rows: [['Monstera', 'A cup of water', 'Now'], ['Fig', 'Half a cup', 'Now'], ['Fern', 'Happy', 'Fri'], ['Aloe', 'Leave it be', '12 d']], button: 'Add a plant' });
const add = phoneScreen({ title: 'New plant', sub: 'Show it to the camera', rows: [['Monstera', 'Found it', ''], ['Light', 'Two metres from glass', ''], ['Water', 'Every nine days', '']], button: 'Add a plant' });
const care = phoneScreen({ title: 'Monstera', sub: 'Thirsty, not sick', picture: 'monstera', rows: [['Water', 'One cup, slowly', 'Now'], ['Light', 'Half a metre closer', ''], ['Leaves', 'Wipe them', 'Sun']], button: 'Share with Noor' });
const light = phoneScreen({ title: 'Light', sub: 'Measured at noon', big: ['640 lx', 'Enough for a fern'], rows: [['Sill', 'Very bright', ''], ['Shelf', 'Just right', ''], ['Hall', 'Only for the aloe', '']], button: 'Find a spot' });

export const content: FilmContent<typeof TABLE> = {
  brand: { name: 'Sprigly', url: 'sprigly.example' },
  look: { night: '#0c1712', day: '#f8faf3', snow: '#f5fbef', ink: '#17251c', accent: '#2f8f4e', tint: '#b9e8b4', warm: '#ffb37a', paper: '#ffffff', text: '#17251c', soft: '#728075', line: '#e5ece3', fill: '#f1f6ee', head: 'Manrope', body: 'Manrope', weight: 700, radius: 26 },
  shots: {
    S01: { line: 'Keep one alive' },
    S02: { line: 'Just one green thing' },
    S03: { screen: add, spot: 'drop', item: leaf, line: 'Show it a leaf', lights: 'row0' },
    S04: { screens: [home, care, light], line: 'It knows what it needs' },
    S05: { from: 0, to: 365, line: 'days and still green' },
    S06: { line: 'Look who made it' },
    S07: { screen: home, focus: 'row0', line: 'Two are thirsty' },
    S08: { screen: home, spot: 'row0', line: 'One cup. That is all.' },
    S09: { cards: [noteScreen({ name: 'Fig', role: 'Kitchen', lines: ['New leaf on Tuesday'] }), noteScreen({ name: 'Fern', role: 'Bathroom', lines: ['Loves the steam'] }), noteScreen({ name: 'Aloe', role: 'Hall', lines: ['Please stop watering'] }), noteScreen({ name: 'Monstera', role: 'Window', lines: ['Taller than Noor'] })], line: 'A name for each' },
    S10: { screen: care, spot: 'button' },
    S11: { line: 'Away? Noor has them.' },
    S12: { line: 'Start with one' },
    S13: {},
  },
};
