// Three launch films as tables: how many shots, how long each is, what it does, which component draws it and how it
// becomes the next. Fill the content and the film is done; the table itself is what makes it work, so it stays as it is.
import type { Blueprint } from './shots.js';

/** A dense product people work in all day: night and day in turn, big windows, one thing followed from start to end. 44 s. */
export const TOOL = { name: 'tool', shots: [
  { id: 'S01', kind: 'say', seconds: 1.4, job: 'hook', tone: 'night', via: 'rise', big: true, see: 'the job, in two or three words, filling the frame' },
  { id: 'S02', kind: 'swarm', seconds: 3, job: 'problem', tone: 'night', via: 'sink', see: 'what that job is like today: the line in the middle of everything that wants attention' },
  { id: 'S03', kind: 'name', seconds: 2.2, job: 'reveal', tone: 'night', via: 'slide', see: 'the product by name, and what it does in a few words' },
  { id: 'S04', kind: 'run', seconds: 2, job: 'demo', tone: 'night', via: 'rise', see: 'the first thing you do, as an instruction too long for the frame' },
  { id: 'S05', kind: 'press', seconds: 1.9, job: 'demo', tone: 'night', via: 'stay', see: 'the one button that starts it, pressed' },
  { id: 'S06', kind: 'drop', seconds: 3, job: 'demo', tone: 'night', via: 'zoom', see: 'the thing itself dropped into the window, which takes it' },
  { id: 'S07', kind: 'read', seconds: 4.2, job: 'moment', tone: 'night', via: 'rise', see: 'the product reads it, line by line' },
  { id: 'S08', kind: 'say', seconds: 1.4, job: 'pause', tone: 'night', via: 'sink', see: 'how fast that was' },
  { id: 'S09', kind: 'tilt', seconds: 2.6, job: 'demo', tone: 'night', via: 'stay', see: 'the whole product with the result in it' },
  { id: 'S10', kind: 'press', seconds: 1.8, job: 'demo', tone: 'night', via: 'iris', see: 'the button that opens it; the press turns night into day' },
  { id: 'S11', kind: 'type', seconds: 2.2, job: 'pause', tone: 'day', via: 'rise', see: 'the one thing left for a person to do' },
  { id: 'S12', kind: 'tilt', seconds: 2.4, job: 'demo', tone: 'day', via: 'lift', see: 'the list by day, one row about to be picked' },
  { id: 'S13', kind: 'detail', seconds: 2.2, job: 'demo', tone: 'day', via: 'flood', see: 'that row, large; pressed, it opens the next screen' },
  { id: 'S14', kind: 'choose', seconds: 3.6, job: 'demo', tone: 'night', via: 'zoom', see: 'two choices and the button' },
  { id: 'S15', kind: 'stack', seconds: 3.2, job: 'demo', tone: 'night', via: 'zoom', see: 'the people or steps that agree, one after the other' },
  { id: 'S16', kind: 'done', seconds: 2.4, job: 'demo', tone: 'night', via: 'fold', see: 'it is done' },
  { id: 'S17', kind: 'say', seconds: 1.8, job: 'end', tone: 'day', via: 'slide', see: 'what your day is like now' },
  { id: 'S18', kind: 'end', seconds: 3.6, job: 'end', tone: 'day', see: 'the mark, the name, the address' },
] } as const satisfies Blueprint;

/** Something people carry in a pocket: daylight, phones, pictures, one evening shot. 32 s. */
export const APP = { name: 'app', shots: [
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
] } as const satisfies Blueprint;

/** A service or an idea said mostly in words: dark, large type, few screens. 36 s. */
export const STATEMENT = { name: 'statement', shots: [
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
] } as const satisfies Blueprint;
