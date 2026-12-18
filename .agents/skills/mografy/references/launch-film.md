# Launch films: a product told in 30–60 seconds

For a launch film, product ad or concept film (發表片、產品廣告、概念片、品牌形象片). Read with [taste.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/taste.md) and [story.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/story.md); the interface itself is redrawn as in [product-walkthrough.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/product-walkthrough.md). Each rule says why; apply the reason to cases it does not name.

**Start from a blueprint** ([launch-blueprints.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/launch-blueprints.md)): three finished shot tables to fill in, with twenty-three ready-made shots that keep these rules by themselves. This file is the reasons behind them, and what you need when the person asks for a design of their own.

## 1. Brief

Before any board, write in `storyboards/storyboard.md`:

- **Audience**: who watches, and where (a phone feed, a landing page, a stage).
- **One message**: the sentence a viewer repeats after watching ("type one sentence, get an invoice").
- **The moment**: the one thing only this product does, shown in a way no other film would. It gets the closest camera and the light.
- **The story object**: one thing that travels through every cut (a dot, a line, a card) and, at the end, becomes part of the logo.
- Product, length (30 s usual, 15 s for one thing shown once, 60 s at most), aspect, copy language. **No music or sound unless the person asks**: the film must work silent; say in one line that it can be added.
- **The look**: one of the three recipes in [launch-styles.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/launch-styles.md) (Daylight, Glow, Midnight), chosen by what the product can show.

The person often gives one line. Do not send it back: choose the audience, the message and the moment yourself, write them down as your choice, and show them with the board. Ask only for what you cannot know or invent: real screenshots, a logo, a real price or date.

## 2. What the good ones do, in numbers

Three product films that people call excellent, taken apart frame by frame, against a film made of held cards. These are the targets of `meta.pace: 'launch'`, and `npx mografy check` measures the ones in bold.

| | Launch films | Held cards |
| --- | --- | --- |
| **Shots** | 15 in 33 s, 24 in 41–48 s: something new about every 2 s | 7 in 30 s |
| **The picture stands still** | 6–17 % of the time, 2 s at most before the end card | 77 % |
| **Ways from one shot to the next** | four or more families; hard cuts 0–2 | one |
| Interface tilted in space | a third of the film | never |
| Depth of field | on almost every interface shot | none |
| Interface | a whole, full, believable screen, then close on one part | three rows on a card |
| Product on screen by | 5 s (a pure question film 11 s) | 7.5 s |
| Words on screen | 1–6 at a time | a sentence |
| Opening line | 15–20 % of the frame's height; later lines 6–12 % | 15 % |
| A line at rest | goes on shrinking, 3–9 % a second | frozen |
| A window at rest | still pushes, turns or sinks: 3–5 % and 3–6° a second | frozen |
| A move | fastest about a third of the way in, then a long soft landing (`arrive`) | starts at full speed |
| Cursor | a small arrow at the interface's own size (3 % of the frame high when the interface fills it), larger only on a push-in; a hand over a control; a fingertip dot on a phone | a large hand, or a cursor too small to see where it clicks |
| End card | 3–4.5 s, its mark made from something already on screen | a logo fades in |

So for this kind of film these rules replace the general ones: [taste.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/taste.md) 3 (2.5–4 s a shot), 11 and 12 (40 % empty, no texture), 13 (nothing drifts), 20 (a still camera) and [story.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/story.md)'s one-second settle. Everything else there still holds. A how-to, a walkthrough or an explainer keeps the general rules.

## 3. The shot table

One row per shot: 12–16 for 30 s, most of them 1–2.5 s, the end 3–4 s. The moment need not be the longest here; it is the strongest change of light or scale, and no shorter than the shots round it.

| Shot | Time (s) | Job | See | Done | Via | Camera | Words |
| --- | --- | --- | --- | --- | --- | --- | --- |
| S02 | 2.0–4.5 | problem | "Every place is full" | 4.2 s: the wall is dark but one, 滿位 readable on four cards | lift | a wall of 20 cards, tilted 50°, sinking | — |

- **Job**, **See**, **Done** as in [story.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/story.md); leave `settle` out of a shot whose only text is a short line.
- **Via**: how the next shot comes out of this one (§5). It goes into the beat as `via`; no kind more than a quarter of the film, four kinds or more.
- Write the hand-off chain on one line. It carries the **story object**: one thing that changes size and role (a lit window: in a wall → the ground → a pin on the map → the photograph → the view → the mark).
- Alternate: a short line alone, then interface, then a short line. Never the same two in a row three times.
- Change the ground two to four times (night → day → night), each time because something on screen opened into it.

An order that works for 30 s: question (2 s) → the trouble, crowded, in perspective (2.5 s) → a short line over it, out of focus (1.2 s) → **the turn**: the ground changes, 3–5 words (1.5 s) → the whole product rises (2 s) → close on the one action (2.5 s) → the press (1 s) → what it understood, as parts in space (2 s) → it works, seen from above (2.2 s) → the one result (1.8 s) → it is yours (1.8 s) → **the moment**, full frame (2–3 s) → what it means for people (1.7 s) → two or three words (1.2 s) → the name (3.2 s).

## 4. The interface in space: the `launch` extra

`@mografy/runtime/launch` holds the renderer (WebGL 2, no library) with the ready-made shots and blueprints ([launch-blueprints.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/launch-blueprints.md)). For a design of your own, import `prepareLaunch`, `slab`, `poses` and the rest from it as below. Make it once in setup: `ctx.assets.launch = prepareLaunch(ctx)`.

- **Draw the screen flat and whole**, at the size you would design it (1760 × 1080 for a desktop window, 760 × 1000 for a card): side bar, search, chips, nine cards with pictures, a map, names, numbers, badges. Density is what makes it believable; nobody reads all of it. Nothing is a grey bar.
- **`slab(ctx, launch, { size, pose, … }, draw)`** puts that drawing in perspective. `pose` is `{ x, y, z, scale, rx, ry, rz }`: 15–25° with `ry` for a window, `rx` 40–60° for a wall, a map or a plan seen from above, 8–12° for a card beside a line of type.
- **Depth of field**: `lens` 35–60 with `focus` on the part that matters; the far side softens by itself. **Focus pull**: raise `blur` on the window while the pressed part, drawn as its own slab with `part(pose, size, rect)`, stays sharp and comes 5 % forward.
- **Falloff**: a white window in a dark film takes `shade` (`{ color: ground, by: .8, to: 42, from: .22 }`): lit at one corner, sunk in the ground at the other. An evenly white one looks pasted on.
- **Light**: `rim` (two colours, `glow` 60–90) is the light behind the window; `shadow` takes the accent's dark shade, never grey; `light()` puts one big soft glow at the bottom edge of the ground and a second hue in a corner, both wandering slowly. A little `grain` (0.006) in `render` keeps them free of bands; twice that makes the file four times as big.
- **Never at rest**: `poses([...])` for the moves, and `drift(pose, time, start)` or a later key for the hold: 3–5 % closer and 3–6° round per second, while the ground's lights sway. Slow enough to read, never zero. Less than that is the first thing people call lifeless.
- **A row of cards steps**: go one place in 0.25 s, stand nearly still 0.4 s, go on. A row that slides evenly is a blur nobody reads.
- **Things round words**: `petal(size, middle, angle, gap, { tilt })` stands phones or cards on a ring, tops towards the line; turn every angle together.
- **Close means close**: crop in until the typed line is 5–6 % of the frame's height. Use `aim(size, point, to, pose)` to put a point of the screen where you want it.
- **`render`**: `"canvas": "gpu", "fps": 30, "samples": 16, "shutter": 180, "includeAudio": false`. At 60 fps a browser drops frames of a film this busy, and it looks choppy however smooth the motion is. Fewer samples show copies; a wider shutter smears what should be read.
- Give a slab whose drawing does not change a `key`, so its texture is kept. Paint pictures once into an `OffscreenCanvas` per size.
- Pictures you do not have: draw a small scene in the film's palette (a dish from above, a window at dusk) with gradients, highlights and blur, not a grey box or an emoji. That is the last resort where a photograph belongs (people, food, rooms, places): a drawn one always looks like an illustration. Use the person's own, or propose real free-licence photographs (Unsplash, Pexels): list what each is for with its link at Confirm ①, and after their yes download them, scale to the size shown, compress to 500 KB or less, and write photographer and link in `assets/CREDITS.md`.

## 5. From one shot to the next

**The film reads as one movement.** Nothing pops, vanishes, starts again from rest or turns back for no reason, and no two unrelated pictures follow each other. Smooth frames are not enough: a line that fades out softly, an empty ground, then a window that fades in softly has no jump in it, and it is what people call choppy.

**One carrier a cut.** Before building, name for every row of the shot table the one thing that is on screen on both sides. At the cut it has one place, size, colour and speed, drawn by one owner. Four ways, in this order:

1. **It becomes the next thing**: a pressed button the drop, a capsule the mark, the dropped file the bill. Lerp box, radius and colour; inside words leave before the shape changes.
2. **It stays**: the same window, row or card, and the camera moves on. Lift a part with `part()` and `mixPose`.
3. **It is pushed**: the next thing's edge drives it out (`pushed(rest, edge)`), so both move at one speed.
4. **One strip**: with nothing in common, both shots ride one camera move, `const p = pan(t, cut, [0, -1080])`: the old one drawn at `p.out`, the new one at `p.in`, both whole, fastest on the cut.

So: no fade between shots (a fade is for light and for small things beside the carrier), entrances from off the frame or out of the carrier, speed above zero through the cut, the direction of the last cut kept unless something turns it, and 6–12 frames in which both are seen. The same holds inside a shot: a second line pushes the first, and what is put down is the thing that is there afterwards.

`npx mografy check --motion` warns `not-joined` for cuts with an empty frame, a newcomer nothing leads to, a flash or a turn back. It misses a solid thing that is simply unrelated, so still look at sixteen frames across every cut.

The ready-made shots have their own nine (`slide`, `rise`, `sink`, `stay`, `lift`, `zoom`, `flood`, `iris`, `fold`), drawn for you. In a design of your own:

| `via` | What happens | With |
| --- | --- | --- |
| `rise` | The next thing comes up from below in perspective while the line leaves upwards | `poses` from `y` 1700, `rx` 50–60, 0.6–0.9 s `arrive` |
| `lift` | What was pressed stays, comes to the middle and grows; the rest falls out of focus and away | `lift(k)`, `part()`, 0.45 s |
| `push` | Closer on one part of the same screen | `poses` with `aim`, 0.8 s |
| `flood` | A thing opens until it is the new ground | `flood(ctx, box, k, nextGround)`, 0.65 s |
| `close` | The ground contracts into a mark | `flood` with `k` running back and `even: true`, 0.7 s |
| `through` | The old shot rushes past the eye, the new one is behind it | `through(k)` and `view()`, 0.75 s |
| `turn` | A card turns to its edge; what comes round is the next screen | `ry` to 90 in, from −88 out, 0.35 s + 0.5 s |
| `tuck` | The full frame shrinks into a picture inside the next screen | a clip and a scale to the `project()`ed box, 0.8 s |
| `swap` | One line of type replaces another in the same place | `pan`: the new line pushes the old one out, never a fade in place |
| `carry` | The line is taken sideways or down, the next comes after it as if on one strip | `pan` sideways, 0.8 s |
| `pull` | From one part, filling the frame, back to the whole it belongs to | `poses` with `aim`, 0.5 s |
| `morph` | One shape becomes another: rows a capsule, a bar a badge, tiles a ring of dots | one owner, `lerp` its box and radius; give each piece the nearest place so no two cross |
| `iris` | The pressed point opens in rings of colour until the next ground is there | `iris(ctx, x, y, k, next)`, 0.7 s |
| `funnel` | The whole frame narrows at the waist and is drawn away | `funnel(ctx, box, k, draw)`, 0.6 s |

Each overlaps its neighbour by 0.2–0.4 s: the next is already arriving as the last one leaves.

## 6. Type, hand and pace

- **`kinetic(ctx, line, x, y, style, time, start, options)`**: the line starts 1.3–1.5× too big, its characters arrive soft and faint from left to right in the accent's light, then it settles fast and keeps shrinking (`settle` .03). One short line at a time, 130–270 px, always alone or over something out of focus. `out` and `leave` ('up', 'blur', 'through', 'shrink') take it away. Only text typed into a real field is typed.
- **`phrase(ctx, line, x, y, style, time, start, { step, tail, reach })`** when the words have their own times: `step: [5.7, 5.9, 6.5]` is when each can be **read** (it starts a little earlier). The line opens from its middle as words come; `tail` is the hue its newest letters still carry, and goes to the style's colour before the line leaves. `by: ''` with `caret` types it, unevenly. A line wider than the frame: the camera follows its writing edge.
- A line of up to six CJK characters is on screen 1.2–1.7 s, all of it; the caption hold of [taste.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/taste.md) 1 stays for anything longer.
- **`hand(ctx, x, y, { press, size, shape })`** with `handPath`: `shape: 'arrow'` at the interface's own size (34 px when the interface fills the frame, times the camera's push), `'hand'` over a control, `'dot'` (about 60 px) on a phone; two or three presses a film. It arrives 0.1–0.2 s before the press; the control answers on the same frame. Too small to see at the press? Push in first.
- The moment: full frame or one word alone, the largest type after the name, the most light; with a score, its only low hit. Give it a place, not a tick: the evening behind the window, the packed hall, the finished page.
- Only when music was asked for: put the shot ends on the beat grid (`meta.tempo`), a soft air sound on each big handoff and one low `impact` on the moment ([music.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/music.md)).

## 7. Concept films: invent the brand

When there is no real product, or the person asks for a concept (虛構、概念、全新品牌):

1. Product in one line, then the story object; the logo is built from it, so the ending closes the loop (a dew drop becomes the bud in the mark; a flight path ends in the sun dot).
2. Name: two syllables, easy in English and Chinese, a real word root that hints at the job; search it first, it must not be a known company.
3. Logo drawn as paths in code, wordmark in the display face at 700, tracking −2 to −4 %. It appears once, at the end.
4. One brand hue plus neutrals, a new hue and trade for every film; invent every person, number and ID and keep them consistent; a placeholder domain marked as such.
5. Call it a concept film. Never present it as client work, never imitate a real brand.

## 8. Retiming a whole film

- To hit a length, cut content first (fewer items, a shorter line), then a shot; then take time from holds that are above their minimum ([story.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/story.md)), never from actions.
- To make the whole film faster or slower, play motion and holds at different rates (motion ×1.1, holds ×1.5 is a typical "calmer" setting), and move 10–15 % at a time; people feel 20 % as a different film.
- Speed up one part only on a cut.
- With music, the score's tempo is part of the pace: anchor the bar grid on the film's biggest moment and pick the tempo so the other key moments land on downbeats (`tempoGrid`, [scene-authoring.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/scene-authoring.md#tempo-and-music)).

## 9. Mistakes people noticed, and the rule

| Seen | Rule |
| --- | --- |
| "It just sits there" | Nothing stands still for 1.5 s: drift, settle, light; three times more of it than feels needed on a still |
| "Playback is not smooth" | 30 fps (§4); then look for steps of a frame in the motion |
| Every word a little late | Time a word by when it can be read, not by when it starts |
| The last line still there under the next | Both on one strip (`pan`), so they never share a place |
| "The animation is not continuous" | An old thing fades out, a new one fades in: give the cut a carrier (§5) |
| A white flash when a window opens | Let light reach it from the pressed part outwards, 0.5 s |
| Something flies through the middle to its new place | Order the pieces by angle or place before they move |
| "Too empty" | A whole screen first, with pictures, names and numbers; then close on one part |
| "Too fast" | Fewer words and fewer things per shot; then lengthen the two or three shots that carry the message |
| "Some screens are small" | Every slab fills or leaves the frame; what is read is 5 % of the height or more |
| A word over busy interface | Focus pull first (`blur` 14–16, half as bright), then the line |
| Two buttons for a moment, a hole where a card was | One owner per object at a time: hand it over on the frame, and look at the frames round it |
| The same handoff all the way | No `via` over a quarter of the film |
| A glow with a visible edge, bands in the dark | `light()` (it fades smoothly) and a little grain |
| Yellow or grey edges on a light ground | The rim takes the accent, the shadow the accent's dark shade |
| "It stutters" (卡卡的) | One track per object, fades end at exactly 0 (`mografy check --motion`) |
| A fade that jumps on its first frame | `at(t, a, b)` alone is `ease.outCubic`: a third of it is over after one frame. Fades, colours and leaves take `ease.inOutSine`; only arrivals take `arrive` |
| What leaves with `inCubic` is cut off at the end | A third of it is still there one frame before the last: `alpha: (1 - k) ** 2` beside the move's own `k` |
| Letters tremble while a line slowly shrinks | Canvas type sits on whole pixels. `kinetic` and `phrase` draw it steady; other type that moves slowly goes through `steady(ctx, name, bounds, draw)` |
| Combs of copies on a window that rushes past | More than about 60 units a frame: give the move more time, pull the camera back while it travels, or add `swift(way, t, size)` to the slab's `blur` |
| A colour or gradient that changes in one frame | `lerp` every value that differs across the change, the ground's light included; `t < 12.6 ? a : b` on anything visible is a jump |
| An empty frame in the middle of a camera move | Pull back until the next thing enters before the last one has left |
| A see-through shape shows its own seams | Fade a thing made of several shapes as one, with `layer` |
| Logo at the start and in the middle | One logo, at the end, made from the story object |
| "Too colourful, not premium" | One accent, one second hue for the light behind |
| Sharp, sparkly sounds | Sustained music, soft air and low hits, nothing bright |

## 10. When the person brings a reference film

Asked for "this good" or "like this one", do not work from a memory of it. This is what closes the distance:

1. Take five frames a second and write its shot table: the end of every shot to 0.1 s, its job, the words on screen, camera, handoff, height of the type, when each thing lands.
2. Build a film with the same job, length and move in every shot, and **your own** brand, words, colours, interface and pictures. Never its frames, marks, copy or artwork; the frames stay on the person's computer.
3. Put both side by side at the same second, three moments a shot. Write down what differs (size, place, time, light, how full), fix it, look again. The first round finds framing, the second finds timing; two or three are needed.
4. Compare motion too: the change between frames inside each shot. Where theirs never rests and yours does, add drift.

When the person only wants that quality and not that structure, do the same on three or four shots, then make the film its own.

## 11. Before delivery

- [ ] Every row's `Done` ticked on its key pose (S03 ✓, S05 ✗ fixed …), and the table goes to the person with the preview.
- [ ] Sixteen frames across every handoff looked at, its carrier named: no empty frame, no double, no hole, nothing cut by the edge by accident.
- [ ] `mografy check` and `mografy check --motion` clean: no `slow-cutting`, `repeated-handoff`, `no-handoff`, `not-joined`, `dead-time` or `dead-stretch`. Export makes no file while a gate fails ([launch-blueprints.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/launch-blueprints.md#gates)).
- [ ] Muted, the first 10 s say what the product does in one sentence, and the moment is unmistakable.
- [ ] Every word is spelled right at full size, every name, date and number agrees from shot to shot, and nothing overlaps.
- [ ] One logo, at the end.
- [ ] The film's numbers stand beside its recipe's ([launch-styles.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/launch-styles.md)), and where it differs you can say why.
