# Launch films: a product told in 30–60 seconds

For a launch film, product ad or concept film (發表片、產品廣告、概念片、品牌形象片). Read with [taste.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/taste.md) and [story.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/story.md); the interface itself is redrawn as in [product-walkthrough.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/product-walkthrough.md). Each rule says why; apply the reason to cases it does not name.

## 1. Brief

Before any board, write in `storyboards/storyboard.md`:

- **Audience**: who watches, and where (a phone feed, a landing page, a stage).
- **One message**: the sentence a viewer repeats after watching ("type one sentence, get an invoice").
- **The moment**: the one thing only this product does, shown in a way no other film would. It gets the closest camera, the light and the longest hold.
- **The story object**: one thing that travels through every cut (a dot, a line, a card) and, at the end, becomes part of the logo.
- Product, length (30 s usual, 15 s for one thing shown once, 60 s at most), aspect, copy language, music.

A brief without a message or a moment is not ready: ask.

## 2. The shot table

One row per shot, 2.5–4 s each (the moment longer, 4–6 s), one action per shot.

| Shot | Time (s) | Job | See | Done | Action | Handoff | Camera | Words |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| S02 | 2.5–6.0 | problem | "Invoices take forever" | 5.2 s: the pile is readable, holds 0.8 s, nothing else moves | Paper rows stack and slide off the desk | the last row becomes the input field | still | — |

- **Job**: the shot's part in the story (`hook`, `problem`, `pause`, `reveal`, `demo`, `moment`, `end`); [story.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/story.md) says how fast each one runs.
- **See**: the one sentence the viewer understands when the shot ends. A shot with no `See` is cut.
- **Done**: what can be checked on the paused key pose: what is readable, how long it holds once its last part is in ("all 8 fields readable, hold 2 s"; [story.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/story.md), "Settle before you leave"), what alone moves. The time its last part is in goes into the beat as `settle`, the job as `job`, so `npx mografy check` measures the hold. The review ticks every row (§8).
- Then write the hand-off chain on one line (`dot → caret → line → field → invoice → logo dot`). A missing link is a hard cut there.

The order is the one for every film ([film.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/film.md#3-board-first)): this table, the board and its key frames in `storyboards/`, the person's yes, then the scene. The scene's `beats` copy the approved table's times, and a retimed shot changes in both.

## 3. Structure that works

A 30 s film is two sections of 12–15 s, each: one big detail or line (1.5–2 s) → the interface builds (2–3 s) → the action, close (4–5 s, two or three clicks) → a result made of what was used last. Over the whole film:

hook → problem → **pause** → reveal → demo → **pause** → moment → end

- **Problem** runs a little fast and crowded; **reveal** slows and comes closer; **demo** keeps a steady beat, one step per beat; **the moment** is the slowest, the closest and the longest shot: when a typed line or a full form outlasts it, show less there, never cut the hold or the moment ([story.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/story.md)); the **end** holds still. The change of speed is the story: a viewer knows which part they are in without reading.
- Openers that work: a single detail at 2–4× pulled back to the whole; a line of type that becomes the product's input; a row of app icons where only the product's stays.
- Steps happen inside the interface: the pressed control grows into the next card (container transform), never a lifted close-up of the next step.

## 4. Camera, cursor, hand-offs

- **One camera** for the whole film (`cameraPath` + `withCamera`). It is still while a shot is read; between shots it glides 0.9–1.2 s to what matters next, starting up to 0.5 s before the action so both arrive together. Never move during a click or a reading hold. Zoom about one pivot, so the picture never swings sideways.
- **A pointer as on a real computer** (the system arrow; a hand over a button, a text beam over a field), about as tall as a line and a half of the interface's text, 2–3 clicks a film: a way takes up to 1.1 s on a gentle arc, rests 0.15–0.3 s before the click; the control dips on the same frame and the result grows out of it within 0.2 s.
- **Hand-offs**: the pressed button grows into the window; a row unfolds into the form; a chip grows into the dashboard; a dot travels (caret → period → badge) on one track so nothing jumps. Colour or day/night changes flood out from an object on screen and take the full second. Exits and entrances overlap 0.2–0.5 s; a group fades as one `layer`.
- **Words** come in glyph by glyph (blur + small rise), never a typewriter, except text typed into a real field.

## 5. Concept films: invent the brand

When there is no real product, or the person asks for a concept (虛構、概念、全新品牌):

1. Product in one line, then the story object; the logo is built from it, so the ending closes the loop (a dew drop becomes the bud in the mark; a flight path ends in the sun dot).
2. Name: two syllables, easy in English and Chinese, a real word root that hints at the job; search it first, it must not be a known company.
3. Logo drawn as paths in code, wordmark in the display face at 700, tracking −2 to −4 %. It appears once, at the end.
4. One brand hue plus neutrals, a new hue and trade for every film; invent every person, number and ID and keep them consistent; a placeholder domain marked as such.
5. Call it a concept film. Never present it as client work, never imitate a real brand.

## 6. Retiming a whole film

- To hit a length, cut content first (fewer items, a shorter line), then a shot; then take time from holds that are above their minimum ([story.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/story.md)), never from actions.
- To make the whole film faster or slower, play motion and holds at different rates (motion ×1.1, holds ×1.5 is a typical "calmer" setting), and move 10–15 % at a time; people feel 20 % as a different film.
- Speed up one part only on a cut.
- With music, the score's tempo is part of the pace: anchor the bar grid on the film's biggest moment and pick the tempo so the other key moments land on downbeats (`tempoGrid`, [scene-authoring.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/scene-authoring.md#tempo-and-music)).

## 7. Mistakes people noticed, and the rule

| Seen | Rule |
| --- | --- |
| "Too fast", three times in a row | Slow by lengthening holds and cursor moves; keep every section |
| "Some screens are small" | Every interface 1.1–1.2× bigger than the first instinct; fill the frame |
| A lone chip, a tilted dashboard, an empty editor | One radius, flat interface, never an empty panel |
| A text card that leads nowhere | Give it one live detail (a chip, a dot) and grow the next shot out of it |
| "It stutters" (卡卡的) | One track per object, one `keys` curve per long move, fades end at exactly 0, a still camera (`mografy check --motion`) |
| Two layouts cross-faded | Every cut keeps one shape |
| Card shadows that never quite go away | No shadows on cards; a hairline or light rim |
| Blur on the interface | No depth of field on interface or product |
| A wipe that covers the frame in a quarter of a second | Measure a wipe by when it covers, over the full second |
| Logo at the start and in the middle | One logo, at the end, held, then fade |
| "Too colourful, not premium" | One hue; follow the reference's restraint |
| Sharp, sparkly sounds | Sustained music, nothing bright; drums stop for the ending |

## 8. Before delivery

- [ ] Every row's `Done` ticked on its key pose (S03 ✓, S05 ✗ fixed …), and the table goes to the person with the preview.
- [ ] Muted, the first 10 s say what the product does in one sentence, and the moment is unmistakable.
- [ ] The speed changes with the jobs: no two neighbouring sections at the same pace, a pause before the reveal and before the moment.
- [ ] `mografy check` and `mografy check --motion` clean (every hold still, nothing runs over words); every line meets the caption hold in [taste.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/taste.md) (rule 1).
- [ ] Every cut is a hand-off; no text dissolves over interface; one logo at the end.
