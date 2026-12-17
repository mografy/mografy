# Scene authoring

The scene contract and the runtime API: read it when writing scene code. Animation lives only in scene modules (normally `scenes/main.ts`); `mografy.json` holds settings. `npx mografy dev` opens the player; after a change compiles and passes a Chromium trial render, the player switches to it at the same time.

To start a film, add the closest reference film (`npx mografy add <film> projects/<name>`) or create an empty project with `npx mografy init <name>` in the workspace (it holds only `scenes/main.ts`, `mografy.json` and a font), replace `scenes/main.ts`, and open it with `npx mografy dev projects/<name>`. Create the project yourself; do not ask the person to.

## File format

A scene module exports `meta`, `params`, optional `setup`, and synchronous `renderFrame`:

```ts
import { lerp, at, springs } from '@mografy/runtime';
import type { FrameContext, SetupContext } from '@mografy/runtime';

export const meta = { width: 1920, height: 1080, duration: 8, fps: 30, background: '#0f1115' };

export const params = {
  title: { name: 'Title', type: 'string' as const, default: 'Hello' },
  accent: { name: 'Accent', type: 'color' as const, default: '#12b5a5' },
  energy: { name: 'Energy', type: 'number' as const, default: 1, min: 0, max: 2, step: 0.01 },
  layout: { name: 'Layout', type: 'enum' as const, default: 'center', options: ['center', 'left'] },
};

export async function setup(ctx: SetupContext) { /* load images or prepare seeded data once */ }

export function renderFrame(ctx: FrameContext, time: number, p: any) {
  const mografy = ctx.draw;
  mografy.fill(p.accent);
  mografy.circle(ctx.width / 2, ctx.height / 2, lerp(20, 160, at(time, 0.2, 1.2, springs.out)));
}
```

This is the shape of a single shot. A film with several shots or a moving camera is one world, one camera, one shot table ([film.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/film.md#5-structure-one-world-one-camera-one-table)).

## Aspect ratio

Read `mografy.json.aspectRatio` (`"16:9"` or `"9:16"`) before planning or editing; when absent, use the scene's `meta.width / meta.height`. The runtime applies the saved ratio before setup, so `SetupContext` and `FrameContext` both receive the effective dimensions: use `ctx.width` and `ctx.height`, never imported meta dimensions, for layout, backgrounds, clipping and camera bounds. A portrait brief is authored natively at 1080 × 1920, never fitted from a landscape scene. Read [output.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/output.md) for portrait layout, safe margins, export sizes and formats.

## Required behavior

1. Treat `renderFrame` as a pure function of `time`, resolved params, and assets prepared by `setup`. Do not read a previous frame, accumulate module state, or read a clock. The player may seek in any order, and validation renders the same time twice to detect state leaks.
2. `Math.random`, `Date.now`, and `performance.now` throw inside `renderFrame`. Prepare random choices once with `ctx.random()` in `setup`, and use `ctx.noise(...coordinates)` only for values that must vary per frame (see Randomness below).
3. The runtime resets and fills the canvas before every call. `renderFrame` must finish synchronously.
4. Import only files inside the project and `@mografy/runtime`.
5. Put fonts in `assets/`, list them in `mografy.json` under `fonts`, then select them with `mografy.textFont('Family', 400)`. Only loaded weights are reliable.
6. Express effect distances such as `shadowBlur`, shadow offsets, and filter pixels in logical units on `ctx.canvas`; the runtime scales them for output resolution, but not for your own transforms (a camera zoom) and not on your own offscreen contexts. Never set `ctx.filter` around a group of draws: blur a layer with `blurLayer`, type with `blurText` / `blurWords`, light with `bloom` (see [performance.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/performance.md)). Use `ctx.vignette(strength)` for a canvas vignette.
7. Never create a canvas in `renderFrame`. Use `layer`, `blurLayer`, `bloom` or `buffer(name, w, h)`, which reuse pooled memory sized in film coordinates.
8. Never draw subtitles in the scene: they go in `captions` ([editing.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/editing.md#subtitles)), and new scenes declare no `role: 'subtitle'` params. Titles, chat text, buttons, hints, code examples and brand copy stay in the scene for you to edit; do not turn every string into a param. Every color or numeric param must control a visible result. Do not add a dot grid unless the user explicitly asks for one.

## Randomness

Decide random things once, in `setup`, and store them in `ctx.assets`: particle positions, sizes, colours, delays, star fields, the order of a scatter. `ctx.random()` is seeded by the project seed, so the same seed always gives the same film, and changing `seed` in mografy.json gives a new but equally stable variation. In `renderFrame`, read those values and move them with `time`:

```ts
import { spring } from '@mografy/runtime';

export function setup(ctx: SetupContext) {
  ctx.assets.dots = Array.from({ length: 120 }, () => ({
    x: ctx.random() * ctx.width, y: ctx.random() * ctx.height,
    size: 4 + ctx.random() * 10, delay: ctx.random() * .6,
  }));
}
export function renderFrame(ctx: FrameContext, time: number) {
  for (const d of ctx.assets.dots as { x: number; y: number; size: number; delay: number }[]) {
    const k = spring(time, .4 + d.delay);
    ctx.draw.circle(d.x, d.y - 40 * (1 - k), d.size * k);
  }
}
```

Use `ctx.noise(...coordinates)` when a value must change over time or space and cannot be listed in advance: flicker, jitter, grain-like texture, shimmer. Pass whole-number or stepped coordinates (`ctx.noise(i, Math.floor(time * 12))` for a 12 fps flicker) and smooth between steps yourself when the motion should glide. Noise is order-independent, so seeking stays exact. Never keep a random generator in module scope and call it during frames.

## Tempo and music

When a film is cut to music, declare its grid once in the scene and build every timing constant from it:

```ts
import { tempoGrid } from '@mografy/runtime';
const tempo = { bpm: 120, beatsPerBar: 4 };
export const grid = tempoGrid(tempo);          // grid.beat = 0.5 s, grid.bar = 2 s
export const meta = { width: 1920, height: 1080, duration: grid.onBar(12), fps: 30, background: '#101114', tempo };
const LOGO_IN = grid.onBar(10, 2);             // bar 10, beat 3
```

`grid.onBar(n, k)` is the start of bar `n` plus `k` beats, `grid.onBeat(n)` a beat, and `grid.snap(t)` the nearest beat to a hand-picked moment. `ctx.beat(time)` returns `{ beat, bar, beatInBar, phase, period }` from the project audio, or from `meta.tempo` when the project has no audio yet, so pulses written against it work before the music exists. Keep `audio.bpm`, `audio.offset` and `audio.beatsPerBar` in mografy.json equal to `meta.tempo`; `npx mografy check` reports any difference. When the tempo changes, change `meta.tempo` only and every cut moves with it.

## FrameContext

| Member | Purpose |
| --- | --- |
| `ctx.draw` | Common drawing API. Prefer `const mografy = ctx.draw`; methods may be destructured. |
| `ctx.canvas` | Native 2D context in logical coordinates. |
| `ctx.width`, `ctx.height` | Logical canvas dimensions. |
| `ctx.noise(...n)` | Seeded 0–1 noise independent of call order. |
| `ctx.beat(time)` | `{ beat, bar, beatInBar, phase, period }` from the project audio, or `meta.tempo` without audio; otherwise `undefined`. |
| `ctx.shadow(color, blur, x?, y?)`, `ctx.blur(px)`, `ctx.vignette(strength)` | Visual effects. |
| `ctx.withCanvas(canvas => { ... })` | Synchronous scope that restores native state and Mografy fill/stroke state, including after an error. |
| `ctx.clip(path2d, () => { ... }, rule?)` | Synchronous Path2D clipping scope; default rule is `nonzero`. |
| `ctx.assets` | Read-only assets prepared by `setup`. |
| `ctx.seed`, `ctx.renderScale` | Project seed and output scale. |

`SetupContext` provides `ctx.random()`, `ctx.loadImage('assets/x.png')`, `ctx.assets`, `ctx.seed`, `ctx.width`, and `ctx.height`.

## Time and motion helpers

All are pure functions of absolute time, imported from `@mografy/runtime`. Use them instead of writing curves, springs and cameras in each project; which one for which job is [taste.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/taste.md) rule 14 (`ease.inOutSine` only for deliberate loops).

| Helper | Use |
| --- | --- |
| `pr(time, start, end)` | Map a time range to 0–1 (clamped). |
| `lerp(a, b, p)`, `clamp(n, min?, max?)`, `colorLerp(a, b, p, 'srgb' or 'linear')`, `hashNoise(seed, ...n)` | Interpolation and seeded hashing. |
| `ease.linear / inQuad / outCubic / inOutCubic / outExpo / outQuart / outQuint / inOutQuart / inOutSine` | Easing curves for p in 0–1. `outQuint` is for word rises. |
| `at(time, start, end, curve?)` | Eased progress of a time window (default `ease.outCubic`). |
| `win(time, a, b, c, d, enter?, exit?)` | In over [a, b], out over [c, d]: 0 → 1 → 0. |
| `spring(time, start, duration?, bounce?)` | A spring from 0 to 1 that settles exactly on 1 by `start + duration × 1.6` (defaults 0.7 s, bounce 0.18; bounce 0 has no overshoot). |
| `springEase(stiffness?, damping?)`, `springs.out / pop / camera / cursor` | Spring easing curves for p in 0–1, normalised to land on 1; pass them as `curve` to `at`. `pop` overshoots about 1.5 %. |
| `settle(time, start, duration, amplitude, cycles?)` | Follow-through: a decaying wobble around 0 after a landing or impact. |
| `pulse(time, at, width?)` | A bump that peaks at 1 at `at`: presses, flashes, highlights. |
| `stagger(i, count, step, curve?)` | Delay for item `i`; with a curve, the group's delays are eased. |
| `tempoGrid({ bpm, beatsPerBar?, offset? })` | Bar and beat times for timing constants (see Tempo and music). |
| `keys([[t, v], …])` | One smooth curve through several keys (monotone cubic): velocity carries through inner keys, no overshoot. For long moves and camera paths. |
| `cameraPath([[t, x, y, zoom?, roll?], …])`, `withCamera(c, camera, draw)` | The film's one camera: keyed position and roll, zoom in log space; `withCamera` puts the camera's (x, y) at the frame centre. |
| `beats([{ title, end, stop?, handoff?, note?, job?, settle?, items? }, …])` | The shot table: `shots` for `meta.shots`, `list` start/end/stop times, `reviewTimes`, `transitions`, `at(time)`. |

## Layer and text helpers

Common drawing patterns that would otherwise be copied into every film. Each runs in its own canvas scope and takes either the `FrameContext` or a native 2D context; inside a `layer`, `blurLayer` or `bloom` callback, pass the context the callback receives.

| Helper | Use |
| --- | --- |
| `roundRect(x, y, w, h, radius or [tl, tr, br, bl])` | Rounded-rectangle `Path2D`; a single radius is clamped to half the shorter side. |
| `surface(ctx, path, fill, { elevation?, tint? })` | Fill a path with a soft two-layer shadow: 0 flat, 1 resting card, 2 lifted. |
| `text(ctx, value, x, y, style)`, `measure(ctx, value, style)` | One line with its own `size`, `color`, `family`, `weight`, `align`, `baseline`, `tracking` (letter spacing), `alpha` and `maxWidth`. |
| `riseWords(ctx, line, x, y, style, time, start, { stagger?, duration?, curve?, exit?, colors?, separator? })` | Words rise into a mask one after another (0.07 s apart, 0.8 s each, `ease.outQuint`). Returns each word's `[left, right]` for underlines or cursors. `exit` 0–1 lifts the line out. |
| `blurWords(ctx, line, x, y, style, time, start, { …, blur?, lift? })` | Words come into focus: blur, a small rise and opacity resolve together. Uses `blurText`, never a filter. |
| `blurText(ctx, value, x, y, style, radius)` | One blurred line drawn through its shadow: about the cost of sharp text. |
| `steady(ctx, name, [x, y, w, h], draw)` | Type that moves or scales slowly without trembling: it stands still on a finer buffer, and that picture moves. |
| `layer(c, name, alpha, draw, { res?, mode?, bounds? })` | Draw a group into a pooled layer and composite it once: group fades without flashing overlaps, blend modes, reduced resolution. |
| `blurLayer(c, name, radius, draw, { alpha?, res?, mode?, bounds? })` | Blur a group in one pass; `radius` in current units (follows the camera); strong blurs drop resolution automatically. |
| `bloom(c, draw, { radius?, strength?, halo?, mode?, res?, bounds? })` | Glow for lights and neon at quarter resolution: a tight glow and a wide halo. Draws only the glow. |
| `buffer(name, w, h)` | A pooled, cleared offscreen canvas in device pixels, for custom effects. |
| `devScale(c)`, `outputScale(c)`, `deviceTransform(c)` | Device pixels per current unit (with camera) and per film unit (output scale); multiply your own offscreen filter and shadow lengths by them. |
| `filmFrame(c, width, height, base?)` | Tag a plain canvas (a storyboard page) with its film frame so the helpers above work on it. |

`bounds: [x, y, w, h]` (current coordinates) limits a layer to the area it covers; use it for anything smaller than about half the frame.

Pass `separator: ''` to animate CJK copy character by character. For a family, use one registered under `fonts` in mografy.json.

## Drawing API

`ctx.draw` is a thin layer over the native Canvas context. Both APIs share styles, transforms, clipping, and resolution scaling. It is not a p5.js compatibility layer and does not create a draw loop.

| Function | Behavior |
| --- | --- |
| `fill(color)`, `noFill()` | Set and enable or disable fill. A color may be a CSS color, CanvasGradient, or CanvasPattern. |
| `stroke(color)`, `noStroke()` | Set and enable or disable stroke. |
| `strokeWeight(px)`, `strokeCap(value)`, `strokeJoin(value)` | Logical line width and native cap/join values. |
| `opacity(0..1)` | Set current alpha, clamped to 0–1. It does not multiply the previous value. |
| `push()`, `pop()` | Save and restore native state plus Mografy fill/stroke state. Keep pairs balanced. |
| `translate(x,y)`, `rotate(radians)`, `scale(x,y?)` | Transform the coordinate system; omitted `y` means uniform scale. |
| `rect(x,y,w,h,radius?)` | Top-left coordinates, with an optional uniform corner radius. |
| `circle(x,y,diameter)`, `ellipse(x,y,w,h)` | Center coordinates; circles use diameter. |
| `arc(x,y,w,h,start,end)` | Center, size, and radians. An open arc closes implicitly only when filled. |
| `line(x1,y1,x2,y2)` | Uses the active stroke. |
| `triangle(...)`, `path(path2d,rule?)` | Fill and/or stroke. Path fill rule defaults to `nonzero`. |
| `textFont(family,weight?)`, `textSize(px)` | Select loaded type and logical font size. |
| `textAlign(align,baseline?)` | Native horizontal alignment and baseline. |
| `text(value,x,y,maxWidth?)`, `textWidth(value)` | Draw or measure text. `maxWidth` condenses a line; it does not wrap. |
| `image(source,x,y,w?,h?)` | Draw at top-left; provide both width and height or neither. |
| `linearGradient(x1,y1,x2,y2,stops)`, `radialGradient(x,y,radius,stops,inner?)`, `conicGradient(x,y,angle,stops)` | Return a gradient to pass to `fill` or `stroke`. `stops` is `[[0, '#fff'], [1, '#000']]` or evenly spaced colours `['#fff', '#000']`. |
| `background(color)` | Clear and repaint the logical canvas while preserving state. It still respects the current clip. |

At the start of every frame, fill is enabled and stroke is disabled. Call `fill` and `stroke` explicitly. Use the gradient helpers above for fills, and `ctx.canvas` for multiline layout, batched paths, and complex clipping. Do not cross-pair `mografy.push()` with `canvas.restore()`.

```ts
const mografy = ctx.draw;
mografy.push();
mografy.opacity(ease.outCubic(pr(time, 0.2, 0.8)));
mografy.fill(p.accent);
mografy.rect(100, 100, 320, 180, 16);
mografy.fill('#ffffff');
mografy.textFont('ABeeZee', 400);
mografy.textSize(44);
mografy.textAlign('center', 'middle');
mografy.text(p.title, 260, 190);
mografy.pop();
```

## Built-in scene components

The sixteen built-in components (stagger text, typewriter, cards, counters, social widgets and more) are pure time functions you can copy into a scene; their functions, options and source files are in [built-in-components.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/built-in-components.md).

## Shots

Export `meta.shots` (`[{ end, stop?, title?, handoff?, job?, settle?, items? }, …]`, from the beat table) so the player's timeline marks each shot and `npx mografy review` writes `review-<version>-shots.png` with the frame each one settles on. `stop` is that settled frame; by default one frame before `end`. Video export ignores shots.

Subtitles belong in `captions`, each inside one shot, never in the scene ([editing.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/editing.md#subtitles)).

## Board from the scene

To redraw a board from the scene, so it shows the film's real pixels: bundle a `board.ts` that imports `drawFilm`, `prepare` and `BEATS` with esbuild (alias `@mografy/runtime` to `packages/runtime/src/scene.ts` in a checkout, `node_modules/mografy/lib/node_modules/@mografy/runtime/dist/scene.js` in a workspace), tag each panel canvas with `filmFrame(c, 1920, 1080)` and call `drawFilm(c, beat.stop, prepare())`. Never fork the drawing into the board.
