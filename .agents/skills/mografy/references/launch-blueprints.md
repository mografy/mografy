# Launch films from reference blueprints

A launch film, product ad or concept film (發表片、產品廣告、概念片、品牌形象片) of 15–70 s. Twelve reference blueprints, each a good launch film measured shot by shot and rebuilt as our own: its rhythm in numbers, how our film does every shot and **why**, and stills of it. Study the one or two closest to the product, then make your own film with your own reasons. The craft that makes any shot reach the bar (the slab, depth, light, joins, type, the hand) is in [launch-film.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/launch-film.md); the look in [launch-styles.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/launch-styles.md).

## The blueprints

Read only the one or two you pick (and their stills):

| Blueprint | Length · shots | Suits |
| --- | --- | --- |
| [tool-dense-47](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/blueprints/tool-dense-47/blueprint.md) | 47 s · 24 | Software people work in all day; one thing followed through it, night and day |
| [tool-carrier-37](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/blueprints/tool-carrier-37/blueprint.md) | 37 s · 20 | A quick tool film; one travelling object carries question to answer |
| [tool-long-67](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/blueprints/tool-long-67/blueprint.md) | 66 s · 25 | Several features, one claim each; people in pictures at both ends |
| [app-light-33](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/blueprints/app-light-33/blueprint.md) | 33 s · 15 | A phone app in daylight; one thing from life put into it |
| [app-phones-44](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/blueprints/app-phones-44/blueprint.md) | 44 s · 17 | An app people set up their own way; many phones, light and dark in turn |
| [statement-quick-41](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/blueprints/statement-quick-41/blueprint.md) | 42 s · 24 | A service said in short words between pictures, dark |
| [statement-long-56](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/blueprints/statement-long-56/blueprint.md) | 56 s · 19 | A platform with many parts; problem first, a long run of cards, a still end |
| [statement-tiles-25](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/blueprints/statement-tiles-25/blueprint.md) | 25 s · 12 | Work done out of sight that can be counted; small tiles carry every join, real objects in the middle, dark |
| [prompt-photo-34](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/blueprints/prompt-photo-34/blueprint.md) | 33 s · 16 | One request typed, then the answers by kind; photographs a third of the film |
| [prompt-outline-15](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/blueprints/prompt-outline-15/blueprint.md) | 15 s · 11 | One question typed, one answer read; a single lit outline carries every join, dark. Also how to keep a camera film smooth |
| [prompt-thermal-47](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/blueprints/prompt-thermal-47/blueprint.md) | 47 s · 36 | One request builds a whole app, told very fast; every picture arrives as a block of heat colour and turns real, light. Also how to make hard cuts feel smooth and flicker feel made |
| [prompt-chat-43](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/blueprints/prompt-chat-43/blueprint.md) | 43 s · 23 | An agent you talk to that keeps offering the next job; one chat carries the film to a phone, mail, a channel and a laptop, light. Also how to make every cut a carried join |

A blueprint is study material, not a form. Its numbers say what worked; its reasons say why; where your product asks for something else, do that and say why in the record.

## Make it

1. **Reason first**, in four lines that go into the choice record: what the film sells, to whom, the moment (the one thing only this product does), and which blueprint(s) you studied and why.
2. **Choose the sections.** Every film is runs of six sections: **opening**, **problem** (optional), **reveal**, **demo**, **moment** (demo and moment may alternate), **ending**. Each blueprint's rhythm table names the section of every shot. Keep one blueprint whole, or take sections from two or three, in the order of the arc: a quiet app opening before a dense tool demo, the photographs of a prompt film inside a statement. `mixSheets` checks the order, the reveal, the ending and the seams before anything is built, and says what is wrong once.
3. **Choose each shot** from the ready-made shots the table suggests for that line, or draw it yourself (as the worked films do) where the line asks for something they do not have. A shot outside the suggestions takes a `why`.
   Before building, name each cut's carrier: the continuity rules are [launch-film.md §3](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/launch-film.md#3-from-one-shot-to-the-next) and [taste.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/taste.md#continuity) 18–19.
4. **Build, then `npx mografy check --motion`**; fix what it says; look at every cut and every press; export when asked. The export writes `<file>.choices.md` beside the video: the blueprints studied, the reasoning, the sections and every shot's choice.

```ts
// scenes/content.ts: two blueprints mixed, the reasoning written once
import { mixSheets, sheetTable } from '@mografy/runtime/launch';
const SHEET = mixSheets('ovenrow-mix', [
  { from: 'app-light-33', section: 'opening' }, { from: 'tool-carrier-37', section: 'problem' },
  { from: 'prompt-photo-34', section: 'reveal' }, { from: 'prompt-photo-34', section: 'demo' }, { from: 'app-light-33', section: 'ending' },
  // Without `run` a part takes every run of that section; `run: 1` takes only the second (counted from 0, in the rhythm table's order).
]);
export const TABLE = sheetTable(SHEET, ['say', 'type', /* one a line */ 'end'], {
  studied: ['app-light-33', 'tool-carrier-37', 'prompt-photo-34'],
  sold: 'every order of three bakeries on one list by five', to: 'owners of small bakeries', moment: 'the morning list prints itself',
  sections: [{ section: 'opening', from: 'app-light-33', why: 'a calm daylight wish suits a leisure app' }, /* … */],
});
// scenes/main.ts: one line; the film lives in content.ts
export const { meta, params, setup, renderFrame } = launchFilm(TABLE, content);
```

A hand-made film (its own `beats([...])` and drawing, like the worked films) writes the same reasoning as `meta.reasoning` (`{ studied, sold, to, moment, sections }`), and its one long take, if any, as `long: true` on that beat (up to 7 s, and it keeps moving).

## Fill

- **`content.ts`**: `brand` (name, address, `mark` or `logo`), `look`, `pictures`, one entry a shot. Screens: `windowScreen`, `phoneScreen`, `formScreen`, `paperScreen`, `noteScreen`, `photoScreen`, or `shotScreen(picture, size, spots)` for a real screenshot. Whole and dense: real names, numbers and dates.
- **Words** within the limits below (`launchFilm` refuses longer). Read the lines alone: they tell the film. What the person gets; no "powerful", "seamless". Verbs on buttons.
- **`look`**: `night` and `day` near black and near white with 2–4 % of the hue, `accent` the hue, `tint` its light, `warm` one second colour. Weight 600–700 for `head`.
- **Real steps**: write them as a user would do them; each press causes the next screen. You name controls (`spot`, `tap`, `button`); the film moves the pointer. One screen object per screen: what happened stays. A number once in `state.fields`, then `{name}` in any text.
- A held join: the same screen object in both shots. The same photograph is never in two neighbouring shots unless it is handed on.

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

## What the checks do not see

`check --motion` and the export say each problem once, with where, measured against the limit and one fix; what a viewer sees as broken stops the export, pace and variety only advise. They do not see: a line that runs out of the frame (full-width type is twice as wide as the limits assume), type over another line or a moving thing, letters that blink as they are drawn, whether the words are good, whether a button does what it says, whether the steps are real, a solid but unrelated thing after another, whether the interface is believable. So look at sixteen frames across every cut and at every shot at a third of its size before you say it is finished.
