# Three looks for a launch film: Daylight, Glow, Midnight

Read after [launch-film.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/launch-film.md), when choosing the look of a launch film. Each recipe was measured frame by frame on a finished product film and then tried on a new 30 s film; the numbers are targets, the names are ours. Take the structure and the craft, never a film's artwork, words, marks or music.

## Choose

| | **Daylight** | **Glow** | **Midnight** |
| --- | --- | --- | --- |
| Feels | Light, friendly, clean | Serious product, rich | Precise, calm, expensive |
| Use for | Home, learning, health, family, photo-rich apps | Work tools, booking, dashboards: the interface is the argument | Money, infrastructure, AI, anything without a pretty screen |
| You need | Photographs, objects | A real, dense interface | One idea that can be drawn as light |
| Ground | One pale ground all film | Changes with the story: dark → light → dark | One near-black all film |
| Colour | One warm or cool gradient; photographs are the rest | One hue, and a second behind the windows | One hue, nothing else |
| Shots in 30 s, median | 15–17, 2.0 s | 16–18, 1.8 s | 18–20, 1.6 s |
| Nearly still | about 22 % | about 10–20 % | about 20 % |
| Interface tilted | 35 % | 31 % | 33 % |
| Only type on screen | 25 % | 25 % | 45 % |
| Type on screen at once | 4 words (4–6 characters) | 5 words (6–8) | 1–4 words (2–6) |
| Tempo, if music is asked for | 118 BPM | 100 BPM | 115 BPM |
| The end | 3.5–4 s | 3.5–4 s | 3–3.5 s |

Choose by what the product can show, not by taste: photographs and things → Daylight; a screen full of real work → Glow; an invisible process → Midnight. Do not mix two. A second film for the same person takes another recipe, another hue and another ending.

"Nearly still" is the share of frames that differ from the one before by under 0.4 of 255 levels at 30 fps and 96 × 54 pixels, the end card included.

## Daylight

- **Ground** `#f6f9fc`, or any white with 2–4 % of the hue, from the first frame to the last. Two wide lights low in the hue, one opposite hue high, all wandering. It never goes dark.
- **Edge and shadow**: a 2 px edge and a shadow in the hue (`alpha` .25), never grey. Screens are white; their content is dark ink.
- **Type** 500 weight, 8–15 % of the height, enters in the hue's light and turns to ink. A line may stand on both sides of an object.
- **Staging**: things stand **round** the words. Four to six cards or phones on a ring (`petal`), large and cropped at the bottom, small and soft at the top; a word changes and the ring turns one place. Screens tilt 15–20°.
- **Handoffs**: half of them keep the object and change what it is (a button becomes the ball that bounces out the last words); two turns, two swaps, no hard cut.
- **Liquid progress**: a wide stream of the hue narrows into a bar, the camera draws back as the number climbs, the full bar rounds into a badge, and small paper pieces fly once.
- **The moment**: one large photograph, full frame, the result over it at 30–40 % of the height.
- **End**: the object that bounced out the words sits down on the mark.
- **Fails when** there are no photographs (it turns into an empty white page) or a third hue comes in.

## Glow

- **Ground** plum, navy or green black (`#0d0712`), one big glow from the bottom edge (a wide dark one and a narrow bright one, both wandering); a warm white for the part where someone chooses; dark again when it is done. Each change opens out of something on screen (`flood`).
- **Windows**: whole screens with 60–120 real words and numbers, tilted 13–29°, `shade` on the white ones, the light behind them from the hue at one corner to the second hue at the other (`rim.glow` 80–110). `lens` 44–52: what the sentence is about is sharp, the rest melts.
- **One document travels**: a slip, an invoice or a ticket leaves the first screen, is read (corner brackets and one band of light, its fields fill in order), and what it says comes back on every later screen. Check that name, time and sum agree.
- **Camera in and out** is a third of the handoffs: one button fills a third of the frame, then the camera draws back to the whole window; one row lifts out of the list and the camera runs along it to its button.
- **Type** 8–20 % of the height, white, its later characters still in the hue. A name may have a capsule under it that grows with its line and becomes the next shot's button.
- **The trouble** is crowded: the question stands still while six small refusals gather round it.
- **End**: rows close into one lit capsule, the capsule opens into the moment, the moment closes into the mark.
- **Fails when** the interface is thin: three rows on a card look poor in this light.

## Midnight

- **Ground** `#05080b`, one hue, one weak wide light high and one low. White type and the hue, no third colour except one warning shade in the trouble.
- **The interface is reduced**: 4–8 facts on a dark slab with a thin lit edge, no side bar, no menu. One chart at most.
- **Type is half the film**: 15–20 % of the height for one or two words, 6–8 % for a sentence. It lands 10 % too big, gives that back in the first second, then creeps.
- **The running line**: one line wider than the frame, the camera follows it as it is said, then the whole line falls back into a small capsule over the next picture.
- **Everything closes to a point** once before the turn, half a second of near silence, and the point bursts into the big picture (a globe, a wall, a field of dots).
- **Handoffs**: a third are quick swaps of words, a quarter are lines carried off sideways, a third are things that become another; a hard cut or two is allowed here.
- **The moment** is one word over the closest view, rings of light leaving it.
- **End**: the point draws the mark's line and stays lit on it.
- **Fails when** dots and thin lines are too faint: look at it at a third of its size, and raise them until they still read.

## Check against the recipe

Put your frames beside these numbers before delivery, not beside your memory: shots and median length, near-still share (`check --motion`), one screenshot of every tilted window at full size, and the share of the film that is type only. Say where the film differs and why.
