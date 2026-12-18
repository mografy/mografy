# Launch films from a rhythm sheet

A launch film is **filled in, not designed**: you study a rhythm sheet (the measured pace of a good film, one line a shot), choose for each line the ready-made shot its suggestion names for your content, and write what is on the screens. The shots, joins, pointer and gates come with Mografy (`@mografy/runtime/launch`). Design a film of your own only when the person asks for one: then [launch-film.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/launch-film.md).

## The sheets

Read only the one or two you pick:

| Sheet | Type | Length | Shots | Suits |
| --- | --- | --- | --- | --- |
| `tool-dense-47` | Tool | 47 s | 24 | Software people work in all day; one thing followed through it |
| `tool-carrier-36` | Tool | 36 s | 21 | A quick tool film; one object travels from question to answer |
| `tool-long-67` | Tool | 66 s | 25 | Several features, one claim each; footage at both ends |
| `app-light-33` | App | 33 s | 15 | A phone app in daylight; one thing from life put into it |
| `app-phones-44` | App | 44 s | 17 | An app people set up their own way; light and dark in turn |
| `statement-quick-41` | Statement | 42 s | 24 | A service said in short words between pictures, dark |
| `statement-long-56` | Statement | 56 s | 19 | A platform with many parts; problem first, a long run of cards |
| `prompt-photo-34` | Prompt | 33 s | 16 | One request typed, then the answers by kind; photographs |

Their lines: [Tool](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/launch-sheets-tool.md), [App](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/launch-sheets-app.md), [Statement](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/launch-sheets-statement.md), [Prompt](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/launch-sheets-prompt.md). A worked example, a sheet filled in: `npx mografy add projects/ blueprint-tool` (or `-app`, `-statement`); read only its `scenes/content.ts`.

## Make it

1. Pick the type by the product, then one sheet by length and pace.
2. One sentence to remember: the one case (person, thing, number) the film follows.
3. Line by line, take the shot the suggestion names for what you have, and say why:

```ts
// scenes/content.ts
import { SHEETS, sheetTable, windowScreen } from '@mografy/runtime/launch';
import type { FilmContent } from '@mografy/runtime/launch';
export const TABLE = sheetTable(SHEETS['prompt-photo-34'], ['say', 'say', 'name', { kind: 'backdrop', why: 'the street photo opens it' }, /* one a line */ 'end']);
export const content: FilmContent<typeof TABLE> = { brand, look, pictures, shots: { S01: { line: 'Free Saturday' }, /* … */ S16: {} } };
// scenes/main.ts
import { launchFilm } from '@mografy/runtime/launch';
import { content, TABLE } from './content.js';
export const { meta, params, setup, renderFrame } = launchFilm(TABLE, content);
```

4. `npx mografy check --motion`; fix what fails; look across every cut and every press; export when asked.

`sheetTable` refuses a shot the line does not list and a join no pairing test passed, and says what would do; it picks every handoff. Every export writes `<file>.choices.md` beside the video: each shot's options, the one chosen and why. "S07: detail instead" changes that one word. A line that says "Nothing keeps it as it is" changes its length or camera, or takes a photograph for footage: tell the person. A bad result from an allowed choice is fixed in the shot or the allowed list, never patched in the film. `check` warns when a film beside it took the same sheet and mostly the same shots.

Sheets hold structure and numbers only: never a source film's name, words, frames, colours or ideas.

## Fill

- **`content.ts`**: `brand` (name, address, `mark` or `logo`), `look`, `pictures`, one entry a shot. Screens: `windowScreen`, `phoneScreen`, `formScreen`, `paperScreen`, `noteScreen`, `photoScreen`, or `shotScreen(picture, size, spots)` for a real screenshot. Whole and dense: real names, numbers and dates.
- **Words** within the limits below (`launchFilm` refuses longer). Read the lines alone: they tell the film. What the person gets; no "powerful", "seamless". Verbs on buttons.
- **The moment** is the one thing only this product does.
- **`look`**: `night` and `day` near black and near white with 2–4 % of the hue, `accent` the hue, `tint` its light, `warm` one second colour. Weight 600–700 for `head`.
- **Real steps**: write them as a user would do them; each press causes the next screen. You name controls (`spot`, `tap`, `button`); the film moves the pointer. One screen object per screen: what happened stays. A number once in `state.fields`, then `{name}` in any text. The same person, date and sum in every shot; read all screens in a row for this.
- A held join: the same screen object in both shots. The same photograph is never in two neighbouring shots unless it is handed on.
- Photographs: free licence, no identifiable people without the person's consent, credits in `assets/CREDITS.md`.

## Real screenshots

A real window is denser, darker and fuller of small controls than a drawn one. `shotScreen(picture, size, spots, options)`:

- **Capture at 2× or more** (a 1440 × 900 window as 2880 × 1800) and save as JPEG under 400 KB. Spots are in the picture's own pixels. Nothing is shown larger than twice its pixels (`sharp`), so a 30 px icon stays small: press a labelled button rather than an icon, or capture that part larger.
- **Capture before and after** every press in one sitting, with the same file open, so the option is not already chosen and the picture in the dialog is the one in the window.
- **What an action changes is a second screenshot**: `{ after: { built: 'design' } }` and `lights: 'built'` in a `drop`, or the pressed spot itself in `press`, `tilt`, `detail` and `choose`; the new picture opens out of that spot and stays. Without it the window looks the same after the drop. Same window, same size.
- **Crop for `read` and `choose`**: a list or a dialog alone, as its own picture, taller than wide. The whole window does not fit those two.
- **`detail` wants a panel or a wide row**, at least a sixth as high as it is wide; a track or a table row of 40:1 is a thread. `tap` names the control inside it that is pressed.
- **The order follows the product**: the screen `S05` presses must be the one `S06` drops into, and the one `S09` shows must hold the button of `S10`. Find those two screens first.
- A dark interface is recognised and less shaded at night. Show no customer's work, private link or account.

## The twenty-five shots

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
| `ask` | A request typed into one large field; the pointer sends it. | 2.4–4.2 s | `prompt` (at most 64 letters), `line`? | 5 words, 30 letters |
| `sort` | Answers arrive one after another and settle under two or three labels. | 2.6–4.2 s | `groups` ([label, cards][]), `line`? | 5 words, 30 letters |
| `end` | The last card: a ring of light closes into the mark, the name is written beside it, the address under both. | 2.8–4.6 s | `line`? | 6 words, 34 letters |

`say` takes `big: true` in the table for an opening word that fills the frame. `?` is optional.

**Photographs** (`photoScreen(picture, size)`): real free-licence photographs, listed for the person first, under 500 KB, with `assets/CREDITS.md`; no one who can be recognised unless the person approved that portrait. A photograph goes on by `stay`: `backdrop` into `backdrop` keeps it and its push (two or three shots at most), `backdrop` into `frame` shrinks it into the card, `carousel` into `frame` or `tilt` takes the kept card. The headline of `backdrop` is measured against the photograph on every frame (`low-contrast`): put the calm part of the photograph bottom left.

**In 9:16** (decided, not built yet; launch films are 16:9 today): `aside` puts its line on top and the interface below it, scrolling; `backdrop` keeps its headline in the lower third and its pane above it; `frame` and `carousel` stack their line over the card.

## Gates

`npx mografy export` makes no file of a launch film that fails a gate; `check --motion` lists the same, each with its shot, value, limit and fix. Fix the film; never go round a gate. `--despite-gates` belongs to the person, only when they ask for the file as it is.

The gates do not see everything: a line that runs out of the frame (Chinese and other full-width type is twice as wide as the limits assume: at most half the letters, and look), type that arrives over another line or over a moving thing, a headline whose letters are drawn one by one and blink, whether the words are good, whether a button does what it says, whether the steps are the real ones, whether a solid but unrelated thing follows another, whether the interface is believable. So look at sixteen frames across every cut and at every shot at a third of its size before you say it is finished.

