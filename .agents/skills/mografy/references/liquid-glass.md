# Liquid Glass

[glass.ts](https://github.com/mografy/mografy/blob/main/extras/glass/glass.ts) draws Apple-style Liquid Glass in a Mografy frame: shapes that bend what is already drawn behind them at the rim, split it into colour fringes, frost it, light their edge, cast a soft shadow, and melt into one body when they come close. [glass-demo.ts](https://github.com/mografy/mografy/blob/main/extras/glass/glass-demo.ts) is a ten-second tour: a clear pill sweeping over a headline, two lenses melting into one drop and pulling apart, and a frosted tab bar whose selection slides and stretches between tabs over scrolling cards.

The defaults are tuned frame by frame against Apple's Liquid Glass: nearly colourless, lightly frosted, a crisp hairline rim brightest toward the light and on the opposite corner, a narrow bezel that bends and slightly smears what is under it, a milky glow just inside the edge, and an almost invisible shadow. Push effects past that only when the brief asks for a stylised look.

It is one WebGL 2 pass per `glass()` call, drawn from signed distance fields, with no library and no state between frames, so it exports to MP4, WebM and MOV at any size and every frame is the same on every run.

## When to use it

Glass buttons, tab bars, toolbars, cards, sheets and lenses in product, UI and launch films; a "glass" look for a brand piece; a magnifier over type or a screen. Glass needs something behind it to bend: colour fields, type, photos, UI. Over a flat colour it only shows its rim and shadow. Lottie and SVGA cannot carry it: export those formats only from films without glass.

## Add to a project

If the project already has `scenes/glass.ts`, reuse it. Otherwise:

```sh
npx mografy add glass projects/<name>
```

It copies `scenes/glass.ts` and the tour `scenes/glass-demo.ts` (nothing imports it; delete it unless the user wants the tour). No assets, no licence file: the shader is part of Mografy (MIT).

## Contract

- `prepareGlass(ctx)` in `setup`, stored in `ctx.assets`. It creates the WebGL context and the scratch canvases; never call it in `renderFrame`.
- `glass(ctx, g, shapes, look)` in `renderFrame`, after everything the glass should bend and before what sits on it (labels, icons). It reads the frame drawn so far around the shapes and writes the glass back over that patch.
- Shapes use the current coordinate system: `withCamera`, `translate`, `scale` and `rotate` move and scale the glass like any other draw, and every length in the look (blur, bezel, thickness, merge, shadow) is in the same units.
- Draw glass on the frame itself. Inside `layer`, `blurLayer` or a timeline layer that draws into a buffer, the glass only sees that buffer (usually transparent). To fade glass, use `look.alpha`, not a layer.
- Shapes in one call share one look and melt together within `look.merge`. Use one call per look: a frosted bar and the clear selection pill on it are two calls, bar first.
- At most 16 shapes per call.

```ts
import { prepareGlass, glass, pill, circle, rect, LOOKS } from './glass.js';
import type { Glass } from './glass.js';

export function setup(ctx: SetupContext) {
  ctx.assets.glass = prepareGlass(ctx);
}

export function renderFrame(ctx: FrameContext, time: number) {
  const g = ctx.assets.glass as Glass;
  drawBackground(ctx, time);                                   // what the glass bends
  const x = 300 + 900 * ease.inOutCubic(pr(time, 0.5, 3));
  glass(ctx, g, [pill(x, 420, 560, 200)], LOOKS.clear);        // the glass
  drawLabel(ctx, 'Now in glass', x + 280, 520);                // what sits on it
}
```

## Shapes

| Helper | Shape |
| --- | --- |
| `rect(x, y, w, h, radius, { smoothing?, rotation? })` | Rounded rectangle with continuous corners (`smoothing` 0.6 by default, like Apple's; 0 is a plain arc). |
| `pill(x, y, w, h, rotation?)` | Fully rounded ends: buttons, tab selections, toggles. |
| `circle(cx, cy, r)` | Circle: lenses, round buttons, drops. |

A shape is a plain object `{ x, y, width, height, radius?, smoothing?, rotation? }`, so it can be built from layout data directly. Animate shapes by computing them from `time`; a selection that stretches while it moves (wider and a little flatter at mid-move, as in the tour) reads as liquid.

## Looks

Start from a preset and change what the shot needs: `{ ...LOOKS.regular, tint: '#ff7a1a22' }`. Fields left out of `look` come from `LOOKS.regular`.

| Preset | Use |
| --- | --- |
| `LOOKS.clear` | No frost; the bezel bends the backdrop: over photos, video, bright colour fields. |
| `LOOKS.regular` | Lightly frosted and milky: bars, buttons, cards and lists with text on them. |
| `LOOKS.lens` | A round dome over the whole shape: magnifies what is under it and smears it at the edge. Magnifiers, drops, lenses over type. |
| `LOOKS.dark` | Dark tinted frost for light text on top. |

| Field | Effect |
| --- | --- |
| `blur` | Frost: Gaussian blur of what shows through. 0 is clear. |
| `bezel` | Width of the curved rim. Inside it the glass is flat and shows the backdrop undistorted. `'auto'` is 45 % of the short half-side, at most 40. A bezel as large as the shape makes a lens. |
| `thickness` | How far the rim bends the backdrop. `'auto'`: 30 for a squircle, 45 % of the short half-side for a dome, so a lens magnifies the same at any size. |
| `profile` | `'squircle'`: a bezel round a flat middle (bars, buttons, cards). `'dome'`: curved all over, magnifies (lenses). |
| `edgeBlur` | Extra blur on the curved rim: the bezel smears what it bends. |
| `ior` | Index of refraction (1.5 is glass). Higher bends more. |
| `dispersion` | 0–1: colour fringes along the rim, sampled across the spectrum. Off in every preset, as in Apple's glass; use a little for a stylised prism look. |
| `merge` | Melt distance: shapes closer than this flow into one body (smooth union). 0 keeps them apart. |
| `tint` | Any CSS colour laid over what shows through; its alpha is the amount. Colour swaps in `mografy.json` apply. |
| `saturation`, `brightness` | Vibrancy of what shows through. |
| `lightAngle` | Where the light comes from, in screen degrees (-90 from above, -125 from the top left). Fixed on screen, so it does not turn with the camera. |
| `rim`, `rimWidth` | The crisp hairline on the edge and its width: brightest where it faces the light and on the opposite corner. |
| `glow` | Milky light just inside the rim. |
| `specular` | Small bloom on the rim corner that faces the light. |
| `shadow` | `{ opacity, blur, x, y }` soft drop shadow; opacity 0 removes it. |
| `alpha` | Opacity of the whole glass, for entrances and exits. |

## Taste

- Glass sits on a busy, colourful backdrop and carries little: one short label or an icon. Keep text on glass high-contrast (`LOOKS.regular` or `LOOKS.dark` behind it).
- Let the backdrop move under still glass, or glass glide over still type: the rim bending something as it passes is what sells the material.
- Entrances: scale up from 0.9 with a spring and fade `alpha`; merging and splitting with `merge` 60–160 for liquid moments. Do not wobble glass that holds text.
- One light direction for the whole film.

## Rendering and review

- WebGL 2 runs on the GPU in the player and on Mac and Windows exports. In a headless Linux sandbox it is software-rendered (SwiftShader): correct but slow, so review at `renderScale` 0.5.
- `npx mografy check` renders the middle frame twice; the glass draws the same pixels for the same time in any order.
- Look at stills at full size where the rim crosses type: the fringes and the bend should read, without a hard seam where the patch ends.

## Cost

- Each `glass()` call copies the patch around its shapes, blurs it when `blur` > 0 and runs one shader pass over the shapes' bounds. Cost grows with the area of the shapes, the frost and the number of calls, not with the number of shapes in a call.
- Prefer one call with several shapes over several calls with one shape each when they share a look.
- Large blurs are computed on a reduced copy, so frost costs about the same at 10 and at 40.
