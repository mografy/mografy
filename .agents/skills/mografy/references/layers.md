# Layers, edits and colours

Read this when the person asks you to adjust a part of the film (retime, hide, copy, rename, lock or reorder a title, a card, a background), changes colours, or when the project has `scenes/timeline.json` or `colors`.

The editor shows shots (with their subtitles), the clips you place and the music. It shows no layers of the scene: a person who wants a part changed asks you, and you change the scene. The editor writes only its own changes (shot ends, subtitles; layer edits and colour swaps only in files from older editors) to `scenes/timeline.json` and `mografy.json` `colors`; the server compiles and trial-renders them like any edit, so the player, review sheets and exports agree.

## Layers are optional

Plan shots (`S01`, … in `meta.shots`) for every film. Declare layers only when the person wants parts inside a shot to be adjustable, or when the film already has them. A scene without layers still gets one layer per shot (from `meta.shots`, else the older `slides.shots`), drawn as the whole frame.

## Declare from the beat table

The beat table stays the one source of time. Take each layer's `in` and `out` from `beats([...])`:

```ts
import { beats, timeline, shotColour, FILM_COLOUR } from '@mografy/runtime';
import edits from './timeline.json'; // create it as {}

export const BEATS = beats([{ title: 'S01 Open', end: 3 }, { title: 'S02 Offer', end: 8 }, { title: 'S03 Close', end: 12 }]);
const [open, offer, close] = BEATS.list;
export const TIMELINE = timeline([
  // top to bottom
  { id: 's01-title', name: 'S01 Title', colour: shotColour(1), in: open!.start + .4, out: offer!.end, enter: 'fade-up', exit: 'fade' },
  { id: 's02-card', name: 'S02 Offer card', colour: shotColour(2), in: offer!.start, out: close!.end, enter: 'pop' },
  { id: 'film-bg', name: 'Background', colour: FILM_COLOUR, in: 0, out: BEATS.duration, still: true, locked: true },
], edits);
export const meta = { /* width, height, duration, fps, background */ shots: BEATS.shots, layers: TIMELINE.meta };
```

- `id`: stable, `[\w-]`, at most 64 characters, starting with the lower-case shot ID (`s02-card`); `name` starts with the shot ID. Never rename or remove an id that has edits in `timeline.json`: the person's work on it would be orphaned.
- `colour`: `shotColour(n)` for shot `S0n` (all layers of one shot share it), `FILM_COLOUR` for parts under the whole film. `npx mografy check` warns when a declared layer has none.
- `enter` / `exit`: `none`, `fade`, `fade-up`, `pop`, `blur-in`, `wipe`; each has a fixed length, so lengthening a layer lengthens only its hold.
- `still: true` for a part that does not change while at rest (drawn once, pixels reused). `hidden: true` starts it hidden; say so in your report. `locked: true` marks a fixed part (a background).
- `subtitles`: older films only; subtitles belong in `captions` ([editing.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/editing.md#subtitles)).

## Draw: pick one of three

| Method | Use when |
| --- | --- |
| `TIMELINE.draw(c, time, { title: (c, own, look) => …, … }, anchors)` | Each part can be drawn on its own; the usual choice |
| `TIMELINE.drawFrame(ctx, time, { … }, anchors)` | The scene draws with `ctx.draw` |
| `TIMELINE.each(c, 'title', time, (c, own, look) => …, anchor)` | Parts share a camera, a mask or one pass and keep the scene's order |

- `own` is the layer's own time: its declared window stretched onto where an edit put it. Animate inside a layer from `own`, not film time.
- `look` holds `opacity`, `y`, `scale`, `blur`, `reveal`, `local`, `progress`; the methods apply it (one `layer`, `blurLayer`, a clip for `wipe`). `anchors` (per base id) is where rise and scale happen. Callbacks are keyed by the base id, so a copy draws with its original's function.
- `TIMELINE.time(id, t)` gives own time elsewhere; `TIMELINE.visible(t)` lists what is on screen.

To layer an existing film: name the parts the person wants to adjust, give each its window from the beat table, wrap its drawing in one of the three methods reading `own`, then verify with an empty `timeline.json` that frame hashes at 12 times match the original.

## Shots and parts

- Dragging the edge between two shots moves that shot's end (`timeline_edit` `shot_set {index, end}`): every shot end is written to `shots` in `timeline.json`, which moves `meta.shots`; no layer moves. In a film without layers it moves the two shot layers.
- Transitions are drawn by the scene and listed in `review.transitions`; `timeline_read` lists them, `timeline_edit` cannot change them. Change the scene.
- A component the person adds from the editor's 元件 rail is a part: listed in `timeline.json` `parts`, its module in `scenes/parts/`, drawn over the scene. Leave it alone unless asked; `part_delete` removes it (ask first). To make it the film's own, rebuild the motion in the scene, then delete the part.
- Older files may hold `segments`; the field is ignored.

## The Keyframes panel

The Keyframes panel (關鍵影格) in the editor's left rail turns a shot into layers and keyframes the person edits by hand: on the timeline, in the picture, in the cards under it, or in the code beside it (a view of the file, not a file of its own). They can also add text, shapes and six ready-made Three.js models there. Both versions stay: `scenes/keyframes.json` `{ "on": true, "shots": ["shot-1"] }` says which shots have one and whether the film plays them; each is a Mografy Motion file, `scenes/keyframes/<shot>.mografy`. A shot without one plays from the scene.

- **While `on` is true, a change to the scene does not show in a shot that has a keyframe version**; `check`, `review`, `render_frame` and `export` follow it too. Read `scenes/keyframes.json` before you change a film. When the change is in such a shot, say so and let the person choose: press 換回原本的鏡頭 (Back to the original), or 再轉一次 (Remake), which makes the layers again from the new code and drops their edits to that shot.
- Never edit, delete or remake a keyframe version yourself unless the person asks. Asked to change one value, change that layer's `base` or its keys in `motion.timeline.tracks` (`{ t, v, ease }`, seconds from the start of the shot) and leave the rest.
- Pictures, 3D (Three.js), pixel filters and glass cannot become shapes: they stay one layer named `… (code)`, drawn by the shot's code, which moves, scales, turns and fades as a whole.
- A model added in the panel is a film layer whose `film.id` starts with `model-`; its `filmTime` is its turn (60 = front, 1 second = 30°).
- Values from `params` and `colors` are fixed at the moment the shot is turned; changing them later needs 再轉一次.
- The panel's download button gives the shot as a `.mografy` file for Mografy Motion.

## Edits are the person's

- Change the declarations to animate. Change subtitles, clips, tracks and shot ends only through `timeline_edit`, which checks every op and writes nothing when one fails.
- An edit wins over the declaration. A layer edit left by an older editor pins that layer, so changing its declaration alone will not show: say so and name the layer before you change it.
- Read `timeline.json` before changing a film that has one.

## Colours the person swapped

The editor has no colour or style page: a person who wants another colour asks you, and you change the token in the scene. An older editor could swap colours without touching code; those swaps still live in `mografy.json` as `"colors": { "#12b5a5": "#e05d44" }` (from → to) and apply everywhere; alpha, gradients and shadows follow.

- Read `colors` before changing the palette. A swap wins over the scene, so a new token value can stay invisible: when you change a colour that is swapped, write the value the person wants into the scene's tokens, delete that key, and say so. Leave the other swaps alone and never add one.
- Keep palette values as tokens in one place in the scene and in `style.md`, and change both together ([film.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/film.md#4-status-and-stylemd-where-the-work-is-remembered)).
