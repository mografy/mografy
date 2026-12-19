# Film: idea, board, structure

The method for planning and building a film; the look is in [taste.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/taste.md). A small fix needs none of it.

## 1. The idea

Before any shot, write the idea in one sentence: **one visual thing that travels through every shot and causes each change** ("a thread of light fills each cup in turn"; "a line becomes the edge of every card"). A row of separate cards joined by crossfades is not an idea, and looks like a template.

Then write the lead action as a causal phrase; it decides order, overlap and attention: "The lead bar travels to the baseline; the other marks align in its wake; their alignment opens space for the headline; the line holds under the words."

Use a reference film ([examples.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/examples.md)) to answer a design question, not as a shot list. Never turn a real product walkthrough into an abstract brand film or redraw a supplied logo.

## 2. Key poses

For each important action fix three compositions: before, decisive, resolved. A paused key pose must already say the message at the delivered size (check type on a phone). Only then choose durations, paths and curves.

Example, an 8 s "Find your focus." bumper ([scene](https://github.com/mografy/mografy/blob/main/extras/motion-design.ts), [rendered poses](https://github.com/mografy/mografy/blob/main/docs/motion-design/poses.png)): three strokes align behind a lead stroke into one line (0–1.8 s); the same line grows to the headline's width as the words appear above it, then holds (1.8–4.6 s); the line retracts to a short accent under the still headline (4.6–8 s). A weaker version fades the strokes, slides in an unrelated title and bounces to the end: every tween works, the film does not.

## 3. Board first

The board is what the person approves; nothing else is built before their yes.

1. **Plan** in `storyboards/storyboard.md`: a **Status** section (below), then audience, message, aspect ratio, length, copy language, music, the idea sentence, the design system as tokens (taste.md 9–12) and the assets. Then the shot table:

| Shot | Time (s) | Job | See | Done | Key frame: composition and assets | Action and poses | Camera | Copy / audio | Handoff to next |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| S01 | 0.0–2.5 | hook | "This is about one sentence" | 1.4 s: the line is readable, holds 1 s, only the caret blinks | One line of type at 2× size, centred, generous margins | Anticipation 0.15, reveal 0.4, settle 0.8, hold | Still, close | The sentence itself | The caret becomes S02's input field |

   **Job** (`hook`, `problem`, `pause`, `reveal`, `demo`, `moment`, `end`) sets how fast the shot runs; **See** is the one sentence the viewer understands when it ends; **Done** is what the review checks on its key pose ([story.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/story.md)). The board's card for each shot shows all three, and in the scene See and Done go into the beat's `note`, the job into its `job`, and the time in Done at which the last part is in or the typed line ends into its `settle` (§5).

2. **Draw** it: `storyboards/storyboard.html` (one card per shot: the ID, time, key frame drawn on Canvas from the tokens or an existing asset, job, See, Done, action, handoff; self-contained, no remote files, no GSAP or SVG layers) and **one PNG per shot's key frame** in `storyboards/` (`S01.png`, …), rendered from the HTML board in Claude (an Artifact as well when available), made with image generation in Codex. Never claim a board you did not make.
3. **Show** the PNGs and the HTML, with the idea in one line, and ask for a yes (**Confirm ①**). Revise the board until the person is satisfied; only then create the scene, add assets or extras and build. Before the yes, write nothing outside `storyboards/` and `style.md` except the reference film you read (create the project folder for it if needed; after the yes `npx mografy init projects/<name>` inside a workspace).

Rules for every board: shot IDs `S01`, `S02`, … in order with contiguous times covering the length, on every panel, PNG and note; each beat title in the scene starts with its ID (`'S01 Open'`). Name what each cut hands over and plan one continuous camera (taste.md 18–20). Give each line its caption hold; cut copy when it does not fit. **Portrait**: label it **9:16 portrait** and draw tall panels with a vertical composition. A board is a concept; only rendered frames prove the film.

## 4. Status and `style.md`: where the work is remembered

The top of `storyboards/storyboard.md` is the film's memory, kept short:

```md
## Status
Brief: 30 s product promo, 9:16, zh-TW copy, slow strings · Idea: one light trail fills each feature card
Board: storyboards/storyboard.html, S01–S06.png · approved 2026-12-06 (v2: S03 shorter)
Decisions: person's yes on ① board, ② cut of demo.mp4 at 4.2–9.0 s; no logo until S06
Done: S01–S03 built and reviewed · Next: S04 card morph
```

Update it at each confirm point and after each build or review step. After a context reset, read it and `style.md` first, then continue; fetch only the section of a reference you need (`read_guide` with `section`).

`style.md` at the project root holds the lasting design and motion decisions: the idea, the design system, the motion character and tempo, composition habits, reference stills, and anything the person calls lasting ("always", "from now on"). Short English rules, each checkable against a frame; mark rules you wrote until the person confirms them; values stay in scene code, defined once. You write and keep it: the editor has no page for it, so when the person states a lasting rule in chat, add it in the same turn and say so. Read it before every change (the person may edit the file). A request that conflicts with it wins; ask whether the style should change. A scene without `style.md` gets one written from what it does, and you say so. Keep it to one page:

```md
# <Film> style
**Idea.** The one sentence.
## Look
Palette by role with hex (background, ink, muted, accent, subject), the four type roles with face and size, card radius and shadow, margins.
## Motion
Entrance, easing and length; the hold per line; how shots join; the camera's character.
## Rules
- Titles are always centred. (person, 2026-12-19)
- Nothing enters in under 0.4 s. (proposed)
```

## 5. Structure: one world, one camera, one table

A film with more than one shot is one world drawn through one camera from one shot table. Start from the closest reference film; `film-starter` (`npx mografy add film-starter <folder>`) is the plain model.

```ts
import { beats, cameraPath, withCamera } from '@mografy/runtime';
import type { Context2D, FrameContext, SetupContext } from '@mografy/runtime';

const C = { bg: '#0E1116', ink: '#EEF2F5', accent: '#1BC6B4' };            // tokens, once
export const BEATS = beats([                                                // the one table of time
  { title: 'S01 A point', end: 3.2, stop: 2.4, handoff: .8, job: 'hook', settle: 1.8, note: 'A point draws a line.' },
  { title: 'S02 One idea', end: 7.2, stop: 6.4, handoff: .8 },
]);
const T = Object.fromEntries(BEATS.list.map(b => [b.title, b.start]));
export const meta = { width: 1920, height: 1080, duration: BEATS.duration, fps: 30, background: C.bg, shots: BEATS.shots };
const LINE = { x0: 760, x1: 1160, y: 600 };                                  // shared geometry
const camera = cameraPath([[0, 760, 600, 2.4], [T['S02 One idea'] + 1, 960, 575, 1]]);

export function drawFilm(c: Context2D, t: number, data: FilmData) { withCamera(c, camera(t), w => world(w, t, data)); }
export function setup(ctx: SetupContext) { ctx.assets.film = prepare(); }
export function renderFrame(ctx: FrameContext, time: number) { ctx.withCanvas(c => drawFilm(c, time, ctx.assets.film as FilmData)); }
```

- `world(c, t)` draws every element from `t` over the whole film, never "shot 3's version", so the end of one shot and the start of the next are the same picture.
- **Shared geometry**: name the objects the viewer follows and build the next object out of them: grow it (draw out a window on its outline's points) or morph it (same point count, corresponding order; check the in-between frames).
- **Camera keys** sit on the table (`T['S02 One idea'] + 1`); `withCamera` centres the camera's (x, y); zoom moves in log space.
- **Retime** a shot by changing its `end` only. With music, build the ends from `tempoGrid(tempo).onBar(n)` ([scene-authoring.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/scene-authoring.md#tempo-and-music)).
- `beats()` gives `shots` (for `meta.shots`), `list`, `at(time)`, `duration`, and `reviewTimes` and `transitions` to copy into `mografy.json` `review.times` / `review.transitions` (step 0.033 s).
- **`settle`** (optional, film seconds) is when the last part of the shot has arrived or its typed line ends, `items` how many parts there are to read, `job` the shot's job. `npx mografy check` warns when less than 1 s (+ 0.2 s per item beyond three) is left until the hand-off begins (`short-hold`), and when the moment is not the longest shot (`moment-not-longest`). A shot without them is skipped. A typed line needs its full reading time (taste.md 1), which you check yourself.
- **Layers** only when the person wants parts adjustable ([layers.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/layers.md)).

Only when the person asks for a board of the finished film, redraw it from the scene ([scene-authoring.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/scene-authoring.md#board-from-the-scene)); otherwise `review`'s shot sheet shows the real frames.
