// Everything that is about this product. An invented one: a team that answers a shop's customers at night.
import { noteScreen, windowScreen } from '@mografy/runtime/launch';
import type { Blueprint, FilmContent } from '@mografy/runtime/launch';

// This film's own shot table, written from the statement-quick-41 blueprint (the Skill's references/blueprints/statement-quick-41.md):
// each row a ready-made shot from @mografy/runtime/launch. It is a worked example, not a form: change rows when the product asks.
export const TABLE = { name: 'statement-quick-41', shots: [
  { id: 'S01', kind: 'say', seconds: 1.5, job: 'hook', tone: 'night', via: 'slide', big: true, see: 'the question or the claim, two or three words' },
  { id: 'S02', kind: 'type', seconds: 2.2, job: 'hook', tone: 'night', via: 'rise', see: 'what it is about, typed' },
  { id: 'S03', kind: 'wall', seconds: 3.2, job: 'problem', tone: 'night', via: 'sink', see: 'how much of it there is already, as a floor of screens, and the trouble with that' },
  { id: 'S04', kind: 'say', seconds: 1.3, job: 'problem', tone: 'night', via: 'slide', see: 'the trouble in a word or two' },
  { id: 'S05', kind: 'run', seconds: 2.2, job: 'problem', tone: 'night', via: 'rise', see: 'what people really want, as a long line' },
  { id: 'S06', kind: 'name', seconds: 2.3, job: 'reveal', tone: 'night', via: 'sink', see: 'the name, and what it does' },
  { id: 'S07', kind: 'tilt', seconds: 2.6, job: 'demo', tone: 'night', via: 'lift', see: 'what you give it or get from it' },
  { id: 'S08', kind: 'detail', seconds: 2.2, job: 'demo', tone: 'night', via: 'zoom', see: 'the part that makes the difference' },
  { id: 'S09', kind: 'count', seconds: 2.2, job: 'moment', tone: 'night', via: 'sink', see: 'the promise as a number' },
  { id: 'S10', kind: 'fan', seconds: 3, job: 'demo', tone: 'night', via: 'slide', see: 'what four people said' },
  { id: 'S11', kind: 'type', seconds: 2.2, job: 'pause', tone: 'night', via: 'rise', see: 'what changes for you' },
  { id: 'S12', kind: 'press', seconds: 1.9, job: 'demo', tone: 'night', via: 'iris', see: 'the one thing to press; the press brings daylight' },
  { id: 'S13', kind: 'say', seconds: 1.6, job: 'end', tone: 'day', via: 'fold', big: true, see: 'one or two words: how it feels' },
  { id: 'S14', kind: 'cta', seconds: 2.2, job: 'end', tone: 'night', via: 'zoom', see: 'what to do next, as one lit button' },
  { id: 'S15', kind: 'end', seconds: 3.6, job: 'end', tone: 'night', see: 'the mark, the name, the address' },
], reasoning: { studied: ['statement-quick-41'], sold: 'a team that answers every letter while the shop sleeps', to: 'shop owners who lose customers\' questions at night', moment: 'the handover in the morning: 211 of 214 already answered' } } as const satisfies Blueprint;

const people = ['Ivo Brandt', 'Nadia Roos', 'Theo Lam', 'Carla Mendes', 'Owen Pryce', 'Suki Arai', 'Ben Adler'];
const inbox = (title: string, words: readonly string[], open = 1) => windowScreen({ app: 'Nightdesk', nav: ['Tonight', 'Inbox', 'Orders', 'Answers', 'Handover'], open, title, sub: 'While you slept', button: 'Read handover', columns: ['Customer', 'Asked', 'At', 'State'], rows: words.map((w, i) => [people[i % 7]!, w, `0${1 + i % 5}:${12 + i * 6}`, i % 3 ? 'Answered' : 'Waiting'] as const), stats: [['Letters', '214', ''], ['Answered', '211', '+9'], ['For you', '3', '']], after: 'Answered' });
const night = inbox('Night of 4 May', ['Where is my parcel?', 'Wrong size, can I swap?', 'The code does not work', 'Can it arrive by Friday?', 'Two charged, one sent', 'Is it waterproof?']);
const ask = (name: string, at: string, ...lines: string[]) => noteScreen({ name, role: at, lines, tag: at.startsWith('0') ? 'New' : 'Open' });

export const content: FilmContent<typeof TABLE> = {
  brand: { name: 'Nightdesk', url: 'nightdesk.example' },
  look: { night: '#0b0810', day: '#fbf7f4', snow: '#fff6ef', ink: '#1d1420', accent: '#e2574c', tint: '#ffc2a8', warm: '#ffb45e', paper: '#fffdfb', text: '#1d1420', soft: '#86798a', line: '#efe7e6', fill: '#f8f2f0', head: 'Outfit', body: 'Inter', weight: 500, radius: 18 },
  shots: {
    S01: { line: 'Who answers' },
    S02: { line: 'when the shop is asleep?' },
    S03: { screens: [ask('Ivo', '01:12', 'Where is my parcel?'), ask('Nadia', '02:40', 'Wrong size.', 'Can I swap it?'), ask('Theo', '03:05', 'The code fails', 'at the last step'), ask('Carla', '03:31', 'Is anyone there?'), night], line: 'It is 3 a.m. somewhere' },
    S04: { line: 'Nobody waits' },
    S05: { line: 'They just buy it somewhere else' },
    S06: { tagline: 'People, awake for you' },
    S07: { screen: night, focus: 'row0', line: 'Every letter is read' },
    S08: { screen: night, spot: 'row0', line: 'and answered by a person' },
    S09: { from: 0, to: 4, after: ' min', line: 'to a real answer' },
    S10: { cards: [noteScreen({ name: 'Maren', role: 'Ceramics', lines: ['I slept. First time', 'since we opened.'] }), noteScreen({ name: 'Idris', role: 'Bikes', lines: ['They knew the parts', 'better than me.'] }), noteScreen({ name: 'Paola', role: 'Paper goods', lines: ['Three letters left', 'by breakfast.'] }), noteScreen({ name: 'Kit', role: 'Records', lines: ['Nobody noticed', 'it was not me.'] })], line: 'Shops that sleep' },
    S11: { line: 'You wake up to three' },
    S12: { screen: night, spot: 'button' },
    S13: { line: 'Good morning' },
    S14: { line: 'Try one night' },
    S15: {},
  },
};
