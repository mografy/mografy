# Launch films from a blueprint

A launch film is **filled in, not designed**: three tables of shots whose length, order, camera, light, type and handoffs are set, and twenty-three ready-made shots that draw them. You choose the table and write what is on the screens. Design a film of your own only when the person asks for one. Why each rule is there: [launch-film.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/launch-film.md).

```sh
npx mografy add projects/ blueprint-tool    # or blueprint-app, blueprint-statement: a whole film to refill
```

The shots, joins and blueprints come with Mografy: a film imports them from `@mografy/runtime/launch` and has only `scenes/content.ts` and a one-line `scenes/main.ts`:

```ts
import { launchFilm, TOOL } from '@mografy/runtime/launch';
import { content } from './content.js';
export const { meta, params, setup, renderFrame } = launchFilm(TOOL, content);
```

Mografy's updates and checks reach them there. `npx mografy add launch <project>` copies them into the project only to change a shot by hand: the copy is then the project's own, and neither updates nor the guarantee of the ready-made shots reach it. Say so to the person before copying.

## Choose by what the product can show

| | `TOOL` (44.9 s, 18 shots) | `APP` (31 s, 13 shots) | `STATEMENT` (34.2 s, 15 shots) |
| --- | --- | --- | --- |
| For | Software people work in all day | Something carried in a pocket | A service, an idea, anything without a pretty screen |
| You need | One whole window, one document, one form, all about the same case | Three phone screens, four small cards; two or three photographs help | One window, four short quotes, one number that is true |
| Ground | Night and day in turn | Day, one evening shot | Night, one morning |
| Follows | One thing (a request, a bill, a ticket) from its arrival to done | A wish, and the one thing that answers it | A claim, the trouble with it, a promise |

Two fit? Take the one whose screens you can fill with true content. A second film for the same person takes another one, another hue and other words.

## Fill

1. **One case.** Name the person, the thing and the number the film follows, before any line. Every screen shows that same case; the same name, date and sum come back in every shot.
2. **`scenes/content.ts`**: `brand` (name, address, `mark` or `logo`), `look` (colours and type, below), `pictures`, and one entry a shot. Screens are `windowScreen`, `phoneScreen`, `formScreen`, `paperScreen`, `noteScreen` from `@mografy/runtime/launch`, or `shotScreen(picture, size, spots)` for a real screenshot. A screen is whole and dense: real names, numbers and dates, no "Lorem", no grey bars.
3. **Words.** A line has at most the words and letters in the table, so it is large enough; `launchFilm` refuses a longer one and says which. Read the lines one after another without the pictures: they must tell the film. Say what the person gets, never "powerful", "seamless", "next-level". Verbs on buttons ("Ask Petra"), not "Submit".
4. **The moment** (its `job` is `moment`) is the one thing only this product does. If that shot could stand in another product's film, choose another case.
5. **`look`**: `night` and `day` are near black and near white with 2–4 % of the hue, `accent` the hue, `tint` its light, `warm` one second colour for the edge of things. Not indigo unless it is the brand's. Fonts stand in `mografy.json`; weight 600–700 for `head`.
6. `stay` and `lift` go on with the **same screen object** in both shots; both shots name it.
7. Check, look at every cut, then export when asked (the gates are below).

## The pointer, and what it causes

A viewer knows how a computer works. One thing that happens by itself and the film is not believed.

- **You name controls; you never place a pointer.** `press` (`spot`), `drop` (`spot`, `lights`), `detail` (`tap` or `spot`), `choose` (`spots`, `button`), `tilt` (`tap`) and `cta` say what is used. The film moves one pointer over everything: in from outside the frame, a third of a second at rest on the control, the press, then the change, then on or out. A small arrow, as large as it would be on the interface (3 % of the frame high when the interface fills the frame), which grows only when the camera pushes in; it turns into a hand as it comes over what can be pressed; on a phone a fingertip dot that is put down on the control, presses with a ripple and is lifted (it never travels in from the edge). A large button of its own (`cta`) counts as a close shot of a real one, so the pointer is as much larger. There is no setting for its size or shape. Where a press would be too small to see (a wide or tilted shot), push in first or make the press a close shot (`press`, `detail`).
- **Write the real steps first**, as someone using the product would do them, then fill the table with them. Each press must cause the next screen: a button that says Export opens the export dialog, not a list. No screen that does? Another control, or another case.
- **What happened stays.** The film keeps the state of each screen object: a row that was ticked is ticked in every later shot, and the row in `lights` is not in the list until the drop brings it. So use one object for one screen; do not draw a "before" and "after" by hand.
- **A number is written once.** `state: { fields: { usual: 80, more: 40, order: 120 }, totals: { order: ['usual', 'more'] }, then: { S14: { clashes: 0 } } }`, and `{order}` in any text. A total that does not add up, an unknown field, or the same person's same value read two ways stops the film, with the shot.
- **Names, dates, people**: whoever is Agnes in one shot is Agnes in all; who lent what to whom holds; a date fits the weekday; who is signed in (`user`) is the same. Read all screens one after the other for this: no check does.
- `areas` of a `shotScreen` are spots nobody presses: where something is dropped, lines that are read.
- The person on screen does what that person would: the customer posts, the mender ticks off.

## Real screenshots

A real window is denser, darker and fuller of small controls than a drawn one. `shotScreen(picture, size, spots, options)`:

- **Capture at 2× or more** (a 1440 × 900 window as 2880 × 1800) and save as JPEG under 400 KB. Spots are in the picture's own pixels. Nothing is shown larger than twice its pixels (`sharp`), so a 30 px icon stays small: press a labelled button rather than an icon, or capture that part larger.
- **Capture before and after** every press in one sitting, with the same file open, so the option is not already chosen and the picture in the dialog is the one in the window.
- **What an action changes is a second screenshot**: `{ after: { built: 'design' } }` and `lights: 'built'` in a `drop`, or the pressed spot itself in `press`, `tilt`, `detail` and `choose`; the new picture opens out of that spot and stays. Without it the window looks the same after the drop. Same window, same size.
- **Crop for `read` and `choose`**: a list or a dialog alone, as its own picture, taller than wide. The whole window does not fit those two.
- **`detail` wants a panel or a wide row**, at least a sixth as high as it is wide; a track or a table row of 40:1 is a thread. `tap` names the control inside it that is pressed.
- **The order follows the product**: the screen `S05` presses must be the one `S06` drops into, and the one `S09` shows must hold the button of `S10`. Find those two screens first.
- A dark interface is recognised and less shaded at night. Show no customer's work, private link or account.

## What you may not change

The table: order, kinds, seconds, `via`, tone. They are what makes the film read as one movement, and `meta.blueprint` holds the film to them at export. Import them from `@mografy/runtime/launch` and copy nothing: what a film needs goes into `content.ts`. Do not add a fade, a title card, music, or a shot "because there is more to say": leave the weakest point out.

When the person asks for another order or their own idea, write a table of your own: `launchFilm(myTable, content, { free: true })`. The shots, limits and handoffs still hold; every other gate too.

## The three tables

### TOOL

| Shot | Seconds | What it shows | Kind | Fill | Words | Becomes the next by |
| --- | --- | --- | --- | --- | --- | --- |
| S01 | 1.4 | the job, in two or three words, filling the frame | `say` | `line` | ≤ 5 | `rise` |
| S02 | 3 | what that job is like today: the line in the middle of everything that wants attention | `swarm` | `line`, `bits` (4–8 screens or notes) | ≤ 5 | `sink` |
| S03 | 2.2 | the product by name, and what it does in a few words | `name` | `tagline` | ≤ 5 | `slide` |
| S04 | 2 | the first thing you do, as an instruction too long for the frame | `run` | `line` | ≤ 8 | `rise` |
| S05 | 1.9 | the one button that starts it, pressed | `press` | `screen`, `spot` | — | `stay` |
| S06 | 3 | the thing itself dropped into the window, which takes it | `drop` | `screen`, `spot`, `item`, `line`, `lights`? | ≤ 5 | `zoom` |
| S07 | 4.2 | the product reads it, line by line | `read` | `screen` (a paper), `line` [left, right], `spots` | ≤ 3 each half | `rise` |
| S08 | 1.4 | how fast that was | `say` | `line` | ≤ 5 | `sink` |
| S09 | 2.6 | the whole product with the result in it | `tilt` | `screen`, `line`?, `focus`? | ≤ 5 | `stay` |
| S10 | 1.8 | the button that opens it; the press turns night into day | `press` | `screen`, `spot` | — | `iris` |
| S11 | 2.2 | the one thing left for a person to do | `type` | `line` | ≤ 8 | `rise` |
| S12 | 2.4 | the list by day, one row about to be picked | `tilt` | `screen`, `line`?, `focus`?, `tap`? | ≤ 5 | `lift` |
| S13 | 2.2 | that row, large; pressed, it opens the next screen | `detail` | `screen`, `spot`, `line` | ≤ 5 | `flood` |
| S14 | 3.6 | two choices and the button | `choose` | `screen` (a form), `spots` [2], `button` | — | `zoom` |
| S15 | 3.2 | the people or steps that agree, one after the other | `stack` | `rows` (3–4 × [name, role]), `done`, `line` | ≤ 4 | `zoom` |
| S16 | 2.4 | it is done | `done` | `line` | ≤ 5 | `fold` |
| S17 | 1.8 | what your day is like now | `say` | `line` | ≤ 5 | `slide` |
| S18 | 3.6 | the mark, the name, the address | `end` | `line`? | ≤ 6 | — |

### APP

| Shot | Seconds | What it shows | Kind | Fill | Words | Becomes the next by |
| --- | --- | --- | --- | --- | --- | --- |
| S01 | 1.3 | a wish, in two or three words | `say` | `line` | ≤ 5 | `rise` |
| S02 | 2 | the rest of the wish, typed | `type` | `line` | ≤ 8 | `slide` |
| S03 | 2.8 | one thing from life put into the phone | `drop` | `screen`, `spot`, `item`, `line`, `lights`? | ≤ 5 | `zoom` |
| S04 | 3.4 | the three things it does with it, as three phones | `phones` | `screens` [3], `line` | ≤ 5 | `sink` |
| S05 | 2.4 | what that adds up to, as one number | `count` | `from`, `to`, `before`?, `after`?, `line` | ≤ 5 | `rise` |
| S06 | 2 | it is yours | `done` | `line` | ≤ 5 | `zoom` |
| S07 | 2.4 | the screen you come back to, and a line about it | `tilt` | `screen`, `line`?, `focus`? | ≤ 5 | `lift` |
| S08 | 2.2 | one thing on it, large, switched on | `detail` | `screen`, `spot`, `line` | ≤ 5 | `slide` |
| S09 | 2.8 | four people, places or versions of it | `fan` | `cards` [4], `line` | ≤ 5 | `rise` |
| S10 | 1.9 | the button that shares or starts it; the press brings the evening | `press` | `screen`, `spot` | — | `iris` |
| S11 | 2 | why it matters at the end of the day | `say` | `line` | ≤ 5 | `slide` |
| S12 | 2.2 | what to do next, as one button that opens into daylight | `cta` | `line` | ≤ 4 | `flood` |
| S13 | 3.6 | the mark, the name, the address | `end` | `line`? | ≤ 6 | — |

### STATEMENT

| Shot | Seconds | What it shows | Kind | Fill | Words | Becomes the next by |
| --- | --- | --- | --- | --- | --- | --- |
| S01 | 1.5 | the question or the claim, two or three words | `say` | `line` | ≤ 5 | `slide` |
| S02 | 2.2 | what it is about, typed | `type` | `line` | ≤ 8 | `rise` |
| S03 | 3.2 | how much of it there is already, as a floor of screens, and the trouble with that | `wall` | `screens` (4–8), `line` | ≤ 5 | `sink` |
| S04 | 1.3 | the trouble in a word or two | `say` | `line` | ≤ 5 | `slide` |
| S05 | 2.2 | what people really want, as a long line | `run` | `line` | ≤ 8 | `rise` |
| S06 | 2.3 | the name, and what it does | `name` | `tagline` | ≤ 5 | `sink` |
| S07 | 2.6 | what you give it or get from it | `tilt` | `screen`, `line`?, `focus`? | ≤ 5 | `lift` |
| S08 | 2.2 | the part that makes the difference | `detail` | `screen`, `spot`, `line` | ≤ 5 | `zoom` |
| S09 | 2.2 | the promise as a number | `count` | `from`, `to`, `before`?, `after`?, `line` | ≤ 5 | `sink` |
| S10 | 3 | what four people said | `fan` | `cards` [4], `line` | ≤ 5 | `slide` |
| S11 | 2.2 | what changes for you | `type` | `line` | ≤ 8 | `rise` |
| S12 | 1.9 | the one thing to press; the press brings daylight | `press` | `screen`, `spot` | — | `iris` |
| S13 | 1.6 | one or two words: how it feels | `say` | `line` | ≤ 5 | `fold` |
| S14 | 2.2 | what to do next, as one lit button | `cta` | `line` | ≤ 4 | `zoom` |
| S15 | 3.6 | the mark, the name, the address | `end` | `line`? | ≤ 6 | — |

## The twenty-three shots

| Kind | What it does | Length | Fill | Its line, at most |
| --- | --- | --- | --- | --- |
| `say` | A short line, alone. With `big` it nearly fills the frame. A stroke of light is drawn under its last word. | 1.1–2.6 s | `line` | 5 words, 28 letters |
| `type` | A line that is being typed, unevenly, with its caret. | 1.7–3.6 s | `line` | 8 words, 34 letters |
| `run` | A line too long for the frame: the camera follows its writing edge. | 1.8–3 s | `line` | 8 words, 40 letters |
| `swarm` | A line in the middle of everything that wants attention: small cards at many depths while the camera backs away. | 2.4–4 s | `line`, `bits` (4–8 screens or notes) | 5 words, 28 letters |
| `name` | The product's name as a word, then what it does in a lit pill. | 1.9–3 s | `tagline` | 5 words, 30 letters |
| `tilt` | A whole screen in perspective, always turning a little; the far side is out of focus. With a line, the line stands over it. `tap` is pressed on the way. | 1.9–4 s | `screen`, `line`?, `focus`?, `tap`? | 5 words, 30 letters |
| `press` | One control, as large as a hand: the camera is already there, the pointer comes and presses. | 1.6–3 s | `screen`, `spot` | none |
| `detail` | One part of a screen on its own, flat and large, with a line under it; pressed, it switches on, or opens the next ground (`flood`, `iris`). | 1.6–3 s | `screen`, `spot`, `line`, `tap`? | 5 words, 30 letters |
| `read` | A document hangs in the air between two halves of a line, turns to face us, and is read from top to bottom. | 3.2–5 s | `screen` (a paper), `line` [left, right], `spots` | 3 words, 14 letters |
| `drop` | Something is carried in by the pointer and let go over a window, which takes it: the row in `lights` comes in. | 2.5–4 s | `screen`, `spot`, `item`, `line`, `lights`? | 5 words, 30 letters |
| `choose` | The camera walks down a form: one answer, another, the button. | 3–4.8 s | `screen` (a form), `spots` [2], `button` | none |
| `stack` | Names arrive one under the other, each is ticked, and together they close into one lit line. | 2.6–4 s | `rows` (3–4 × [name, role]), `done`, `line` | 4 words, 24 letters |
| `phones` | Three phones stand up side by side at three depths under a line, and the camera walks past them. | 2.4–4.2 s | `screens` [3], `line` | 5 words, 30 letters |
| `fan` | Four cards come out from behind a line and stand round it. | 2.2–4 s | `cards` [4], `line` | 5 words, 28 letters |
| `count` | One number, as large as the frame allows, rolls to its value while light rises inside it. | 1.9–3.4 s | `from`, `to`, `before`?, `after`?, `line` | 5 words, 30 letters |
| `done` | A ring is drawn, a tick lands in it, and a line says what is true now. | 1.7–3 s | `line` | 5 words, 30 letters |
| `wall` | Everything there is, laid out as a floor the camera glides over; then it falls out of focus under a line. | 2.4–4.2 s | `screens` (4–8), `line` | 5 words, 28 letters |
| `cta` | One lit button, as large as the frame allows, pressed. | 1.6–3.2 s | `line` | 4 words, 22 letters |
| `frame` | A photograph in a rounded card that carries the shot; up to four small parts of the interface land on its edge (`bits`), one can grow from behind it (`grow`). | 2–4 s | `screen` (a `photoScreen`), `bits`? [≤4], `grow`?, `line`? | 5 words, 30 letters |
| `backdrop` | A photograph fills the frame and keeps pushing in; a headline stands bottom left over a shade the shot sets for it, a pane of the interface (`glass`) beside it. | 2–4.5 s | `screen` (a `photoScreen`), `line`, `glass`? | 6 words, 34 letters |
| `carousel` | Cards slide by, soft while fast, and slow until the one at `keep` stands in the middle, larger: it is handed on. | 2.4–4 s | `cards` [3–7], `keep`, `line`? | 5 words, 28 letters |
| `aside` | Two or three rows of a line on the left; the interface scrolls by on the right. | 2.4–4.2 s | `line`, `screen` (taller than the part shown) | 8 words, 42 letters |
| `end` | The last card: a ring of light closes into the mark, the name is written beside it, the address under both. | 2.8–4.6 s | `line`? | 6 words, 34 letters |

`say` takes `big: true` in the table for an opening word that fills the frame. `?` is optional.

**Photographs** (`photoScreen(picture, size)`): real free-licence photographs, listed for the person first, under 500 KB, with `assets/CREDITS.md`; no one who can be recognised unless the person approved that portrait. A photograph goes on by `stay`: `backdrop` into `backdrop` keeps it and its push (two or three shots at most), `backdrop` into `frame` shrinks it into the card, `carousel` into `frame` or `tilt` takes the kept card. The headline of `backdrop` is measured against the photograph on every frame (`low-contrast`): put the calm part of the photograph bottom left.

**In 9:16** (decided, not built yet; launch films are 16:9 today): `aside` puts its line on top and the interface below it, scrolling; `backdrop` keeps its headline in the lower third and its pane above it; `frame` and `carousel` stack their line over the card.

## The ten ways from one to the next

| `via` | What carries the cut | When |
| --- | --- | --- |
| `slide`, `rise`, `sink` | Both shots on one strip; the camera goes right, down or up it | Nothing in common. Not out of `press`; only `rise` into it |
| `stay` | The same screen; the camera moves on | Same screen, into `press`, `drop`, `choose`, `frame` or `backdrop` |
| `lift` | The part stays and comes forward, the rest falls away | `tilt` or `drop` into `detail`, same screen |
| `zoom` | The thing handed on opens, the next shot is inside | Out of a control, a row, a ring, a number |
| `flood`, `iris` | The other ground opens out of the thing handed on, or out of the press | Night to day or back |
| `fold` | The whole frame becomes a card and goes up; the next follows it | Night to day or back, with nothing to open |
| `cut` | A straight cut: the ground flips, the line stays at its place and size and the next line takes it | Night to day or back, from `say` or `type` into `say`; the two lines are set at one size. The gate fails any straight cut where the ground does not flip or the line moves |

`allowed(a, b, groundChanges, sameScreen)` (from `@mografy/runtime/launch`) lists what may stand between two kinds, best first. No way more than a quarter of the cuts.

## Gates

`npx mografy export` makes **no file** of a launch film that fails one of these, and says when, in which shot, how much, the limit and the fix. `npx mografy check --motion` lists the same without exporting. The editor's Export button and its batch export check the same; there only the person can press "Export it as it is".

| Gate | Limit |
| --- | --- |
| `heavy` | 30 frames a second; 30 Mbit a second on average |
| `jump` | No frame changes over 4× the frames round it |
| `hard-start`, `hard-stop` | The first or last frame of a move at most 60 % of its fastest |
| `skipped-frame` | No frame inside a move under 40 % of its neighbours |
| `blink` | No word or picture that stands there may go and come back within 10 frames |
| `cursor-jumps`, `cursor-appears`, `cursor-size`, `two-cursors` | 240 px a frame; in and out only past the edge, never faded; its size changes 12 % a frame at most, only with the camera; one at a time |
| `cursor-small` | Where it presses: an arrow 26 px high, a fingertip 40 px. Push in before the press instead of drawing it larger |
| `cursor-misses`, `cursor-rushed`, `no-cause` | It presses a control (6 px beside it at most), stands on it 3 frames first, and nothing changes before its press |
| `cursor-covers` | Over a line of type for 8 frames at most |
| `not-joined` | No cut with an empty frame, a newcomer nothing leads to, a flash, or a turn back; a straight cut (`cut`) only with the ground flipping and the line held (24 px, 5 % of its size) |
| `shot-too-long` | 5 s; the last shot 6 s |
| `slow-cutting` | Half of the shots under 2.6 s |
| `still-too-long` | Nothing moves for at most 30 % of the film and 1.5 s at a time |
| `repeated-handoff` | One `via` for a quarter of the cuts at most |
| `type-too-small` | 60 px in a frame 1080 high (the interface is not counted) |
| `low-contrast` | 4.5 : 1 between a line over a photograph and the lightest (or darkest) tenth under its glyphs, on every frame |
| `moment-too-short` | 1.8 s, and three quarters of the median shot |
| `blueprint-changed` | The table is the blueprint's |

**Fix the film; never go round a gate.** `--despite-gates` exports anyway. It belongs to the person: use it only when they ask for the file as it is after you have told them what fails, never on your own, and never raise a limit or rename `meta.pace` to get past one.

The gates do not see everything: a line that runs out of the frame (Chinese and other full-width type is twice as wide as the limits assume: at most half the letters, and look), type that arrives over another line or over a moving thing, a headline whose letters are drawn one by one and blink, whether the words are good, whether a button does what it says, whether the steps are the real ones, whether a solid but unrelated thing follows another, whether the interface is believable. So look at sixteen frames across every cut and at every shot at a third of its size before you say it is finished.
