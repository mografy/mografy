# Layers

A layer is one part of the film the user may want to retime, hide, copy, rename, lock or reorder: a title, a card, a background. Declare the parts with `timeline(...)` from `@mografy/runtime`. The editor's timeline does not show layers and has no layer selection or layer page: the person asks you, and you change the declarations in the scene. The editor never edits scene code: it writes only its changes (the **edits**: shot ends, subtitles, colour swaps; layer edits only in files from older editors) to `scenes/timeline.json`, and the server compiles and trial-renders them like any other edit, so the player, review sheets and exports agree.

## Declare from the beat table

The beat table stays the one source of time. Take each layer's `in` and `out` from `beats([...])`, never from separate numbers:

```ts
import { beats, timeline, shotColour, FILM_COLOUR } from '@mografy/runtime';
import edits from './timeline.json'; // create it as {}; the editor rewrites it

export const BEATS = beats([{ title: 'S01 Open', end: 3 }, { title: 'S02 Offer', end: 8 }, { title: 'S03 Close', end: 12 }]);
const [open, offer, close] = BEATS.list;
export const TIMELINE = timeline([
  // top to bottom, as the timeline lists them
  { id: 's01-title', name: 'S01 Title', colour: shotColour(1), in: open!.start + .4, out: offer!.end, enter: 'fade-up', exit: 'fade', subtitles: ['title'] },
  { id: 's02-card', name: 'S02 Offer card', colour: shotColour(2), in: offer!.start, out: close!.end, enter: 'pop' },
  { id: 's03-logo', name: 'S03 Logo', colour: shotColour(3), in: close!.start, out: close!.end, enter: 'blur-in' },
  { id: 'film-bg', name: 'Background', colour: FILM_COLOUR, in: 0, out: BEATS.duration, still: true, locked: true },
], edits);
export const meta = { /* width, height, duration, fps, background */ shots: BEATS.shots, layers: TIMELINE.meta };
```

- `id`: stable, `[\w-]`, at most 64 characters. Once the project has edits, never rename an id: the user's changes to it would be orphaned.
- `enter` / `exit`: `none`, `fade`, `fade-up`, `pop`, `blur-in`, `wipe` (see [motion-design.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/motion-design.md)). Each motion has a fixed length; lengthening a layer lengthens only its hold.
- `locked: true` marks it as fixed (a background, a camera bed); older editors would not move it. `hidden: true` starts it hidden.
- `still: true` for a part that does not change with time while at rest (a background, a static panel): it is drawn once and its pixels are reused; its motions still apply.
- `subtitles`: in older films only, the `role: 'subtitle'` parameters the layer shows. New films put subtitles in `captions` (**Subtitles**).
- `colour`: the layer's tag colour (not the film), shown wherever the layer is listed, such as `timeline_read`. Always set it; see **Tag colours**.

## Tag colours

Give every declared layer a `colour` before handing the film over, so the user can see at a glance which parts belong to which shot:

- Layers of shot `S0n` use `shotColour(n)`: green, pink, blue, violet, amber, teal, copper, then round again. All layers of one shot share its colour, and neighbouring shots never share one. Shot layers get the same colours, so a film keeps its colours when it gains real layers.
- Parts under the whole film (background, grain, a camera bed, music) use the grey `FILM_COLOUR`.
- The layer `name` starts with the shot ID (`S02 Offer card`) and the `id` with its lower-case form (`s02-card`), matching the storyboard's Layers column ([storyboard.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/storyboard.md#shot-ids-become-shots-and-layers)).
- When layering an existing film whose ids already have edits, keep the ids and add only `colour` and the `name` prefix.

## Draw: pick one of three

| Method | Use when | Editor's reorder applies |
| --- | --- | --- |
| `TIMELINE.draw(c, time, { title: (c, own, look) => …, … }, anchors)` | Each part can be drawn on its own; the usual choice | Yes |
| `TIMELINE.drawFrame(ctx, time, { … }, anchors)` | The scene draws with the FrameContext (`ctx.draw`) | Yes |
| `TIMELINE.each(c, 'title', time, (c, own, look) => …, anchor)` | Parts share a camera, a mask or one pass and must stay in the scene's own order | No |

- The callbacks are keyed by the **base** id: a copy (made by an older editor) has its own id but draws with its original's function.
- `own` is the layer's own time: its declared window stretched onto where an edit put it, so a part keeps its internal timing when it is moved or retimed. Animate inside a layer from `own`, not from film time.
- `look` holds `opacity`, `y`, `scale`, `blur`, `reveal`, `local` and `progress`; the methods apply it for you (one `layer` so groups fade as one, `blurLayer` for blur, a clip for `wipe`). `anchors` (per base id) is where rise and scale happen; default the frame's centre.
- `TIMELINE.time(id, t)` gives the own time for code outside the three methods; `TIMELINE.visible(t)` lists what is on screen.

## Layering an existing film

1. Name the parts the user would want to adjust; one layer each, named and coloured by the shot it enters in (**Tag colours**). Parts that cannot be separated stay one layer.
2. Give each the window it is on screen, from the beat table.
3. Wrap its existing drawing in `draw`, `drawFrame` or `each`, reading time from `own`.
4. Verify the layered film is unchanged: with an empty `timeline.json`, compare frame hashes at 12 times spread over the film against the original (`npx mografy review` sheets side by side as a fallback). Every frame must match.

## Films without layers

A scene that declares no layers still gets editable layers: the build splits it into one layer per shot (from `meta.shots`, else the older `slides.shots` some `mografy.json` files still carry), and you can retime, reorder or copy them when the person asks; edits older editors made to them (including enter and exit motions) still apply. Old projects get this without any change. When a multi-shot film has no `meta.shots`, add them from the beat table (`shots: BEATS.shots`, beat titles starting `S01`, `S02`, …) so the timeline shows its shots. Declare real layers when the user wants to adjust parts inside a shot.

## Shots and rows

The editor's timeline has only these rows: the shot row (鏡頭: the shots of the beat table, with their transitions, each holding the subtitles that start in it), the video and audio clips you place, and the music (配樂). There is no separate subtitle row. It shows no layers: a person who wants a part retimed, hidden, copied or reordered asks you, and you change the scene's declarations (`timeline_read` still lists the layers and any older edits to them). In a film that declares no layers, each shot is also a layer (a shot layer), drawn as the whole frame. The person can select a clip you placed, see its name, times and volume, and delete it.

- Dragging the edge between two shots moves that shot's end (`timeline_edit` `shot_set {index, end}`): it writes every shot end to `shots` in `scenes/timeline.json`, which moves `meta.shots` (markers, stop frames, review); no layer moves. In a film without layers the edge moves the two shot layers instead.
- Transitions between shots are drawn by the scene code and listed in `mografy.json` `review.transitions`; `timeline_read` lists them, and `timeline_edit` does not change them. To change how a transition looks, change the scene.
- A built-in component the user drops from the editor's left rail (元件) is a part: one ordinary layer, listed in `scenes/timeline.json` `parts` (`{ id, component, name, in, out }`), its module copied into `scenes/parts/`, drawn by the build over the scene. Leave the part and its files alone unless the user asks; delete it with `timeline_edit` `part_delete` (ask first). To make it the film's own, rebuild that motion in the scene and then delete the part.
- Older files may still hold `segments` (groups of layers from an earlier editor). They still open; the field is ignored and changes nothing in the film.

## Subtitles

A film's subtitles (字幕) live only in `captions` in `scenes/timeline.json` (`{ id, text, in, out }`, ids `t1`, `t2`, …), drawn by the build over everything else in one film-wide `captionStyle` (`position` bottom or top, `size` s, m or l, `background` band or outline, `lines` 1 or 2). The player and every export draw them the same way.

- Subtitles belong to shots: the editor groups each one under the shot its `in` falls in. The person selects a shot to see its subtitles, edit their wording or delete one; the style is on the whole-film page.
- Keep every subtitle inside one shot's time range (`timeline_read` lists the shot times): never let one cross a cut. A sentence that spans a cut becomes two subtitles, one per shot. When you move a shot's end, check the subtitles around it.

- You add them, with `timeline_edit`: one `caption_add {text, in, out}` per subtitle, all in one call, so the person undoes the whole set with one ⌘Z. Write them from the script, the scene's own text or text the person pastes; never transcribe speech ([video.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/video.md#subtitles)). Once the person has edited them, they are the person's words.
- New films never draw subtitles in scene code and declare no `role: 'subtitle'` params.
- An older film that draws its subtitles in the scene (`role: 'subtitle'` params, or caption text drawn in the scene's code) shows both if you also add `captions`. Move them only with the person's OK: read each subtitle's text and its time from the scene, add them in one `timeline_edit` call, then remove or turn off the scene's own subtitle drawing with `write_source`, and check that each one now shows once.

## Edits are the user's

- Never write `timeline.json` by hand. Change the declarations to animate; change subtitles, video and audio clips, tracks and shot ends only through `timeline_edit` (or let the user do it in the editor), which checks every op and writes nothing when one fails.
- An edit wins over the declaration. A layer edit left in `timeline.json` by an older editor pins that layer, so changing its declaration alone will not show; say so and name the layer before you change it.
- Read `scenes/timeline.json` before changing a layered film, so you know what the user has adjusted.

## Colours the user changed

The editor's **Design** page (設計; with the whole film selected, the right panel shows its colours and opens it) shows the colours of the shot under the playhead and can swap any colour the film draws for another, without touching scene code. The swaps live in `mografy.json` as `"colors": { "#12b5a5": "#e05d44" }` (from → to, `#rrggbb`) and apply in the player, review sheets and every export. Alpha is kept, and gradients and shadows follow.

- Read `colors` before changing a film's palette. A swap wins over the scene: when you change a colour the user already swapped, tell them, and leave the swap alone unless they ask you to fold it into the scene (then write the new value in the scene's tokens and delete that key).
- Keep palette values as tokens in one place in the scene and in `style.md`, so each shot lists a short, clean palette.
- The same page edits `style.md` in place, and its **Open design system** page (設計系統) gathers the film's motions, colours, fonts and `timeline.json` in one view. Everything else the user decides about the look (motion, timing, type, rules) goes there, not into editor controls: read `style.md` again before every change, because the user may have edited it since your last turn, and apply new rules to the scene code.
