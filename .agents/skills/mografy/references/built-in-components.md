# Built-in component references

The sixteen built-in animations are working scene references for authoring and storyboards. Read the relevant scene entry and its imported modules before reusing a pattern. Paths below refer to the owning Mografy repository in [project.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/project.md). For an existing user project, inspect its local copies first; they may have been customized.

## Source catalog

The reusable implementations live in [components.ts](https://github.com/mografy/mografy/blob/main/packages/server/template/scenes/components.ts) and [social-components.ts](https://github.com/mografy/mografy/blob/main/packages/server/template/scenes/social-components.ts). Each animation has a complete entry under `packages/server/template/scenes/` in a checkout; in a workspace read the installed copy, `projects/.components/<id>/scenes/` (the player creates it on first start):

| Component | Entry | Function | Authoring reference |
| --- | --- | --- | --- |
| Stagger text | [stagger-text.ts](https://github.com/mografy/mografy/blob/main/packages/server/template/scenes/stagger-text.ts) | `staggerText` | Measured letters rise with staggered opacity and easing. |
| Typewriter | [typewriter.ts](https://github.com/mografy/mografy/blob/main/packages/server/template/scenes/typewriter.ts) | `typewriter` | Character reveal and a caret computed from time. |
| Pop card | [pop-card.ts](https://github.com/mografy/mografy/blob/main/packages/server/template/scenes/pop-card.ts) | `popCard` | Lift, scale, opacity, and local content drawing. |
| Progress bar | [progress-bar.ts](https://github.com/mografy/mografy/blob/main/packages/server/template/scenes/progress-bar.ts) | `progressBar` | Eased progress clipped inside a rounded track. |
| Pulse dots | [pulse-dots.ts](https://github.com/mografy/mografy/blob/main/packages/server/template/scenes/pulse-dots.ts) | `pulseDots` | Phase-offset loading motion from absolute time. |
| Logo reveal | [logo-reveal.ts](https://github.com/mografy/mografy/blob/main/packages/server/template/scenes/logo-reveal.ts) | `logoReveal` | Staged reveal of original Mografy Path2D artwork. |
| Social card | [social-card.ts](https://github.com/mografy/mografy/blob/main/packages/server/template/scenes/social-card.ts) | `socialCard` | A profile card with avatar, text, and a composed entrance. |
| YouTube subscribe | [youtube-subscribe.ts](https://github.com/mografy/mografy/blob/main/packages/server/template/scenes/youtube-subscribe.ts) | `youtubeSubscribe` | A button interaction with cursor and subscribed state. |
| AI chat | [ai-chat.ts](https://github.com/mografy/mografy/blob/main/packages/server/template/scenes/ai-chat.ts) | `aiChat` | Timed prompt/reply bubbles and text reveal. |
| Like burst | [like-burst.ts](https://github.com/mografy/mografy/blob/main/packages/server/template/scenes/like-burst.ts) | `likeBurst` | An expressive heart response with radial secondary motion. |
| Follow badge | [follow-badge.ts](https://github.com/mografy/mografy/blob/main/packages/server/template/scenes/follow-badge.ts) | `followBadge` | Profile identity and a follow-state transition. |
| Notification toast | [notification-toast.ts](https://github.com/mografy/mografy/blob/main/packages/server/template/scenes/notification-toast.ts) | `notificationToast` | A compact status message with staged reveal. |
| Lower third | [lower-third.ts](https://github.com/mografy/mografy/blob/main/packages/server/template/scenes/lower-third.ts) | `lowerThird` | A clipped title/subtitle reveal and clear hierarchy. |
| Count up | [count-up.ts](https://github.com/mografy/mografy/blob/main/packages/server/template/scenes/count-up.ts) | `countUp` | A deterministic numeric value transition. |
| Toggle switch | [toggle-switch.ts](https://github.com/mografy/mografy/blob/main/packages/server/template/scenes/toggle-switch.ts) | `toggleSwitch` | Coordinated knob position, track color, and cursor response. |
| Audio wave | [audio-wave.ts](https://github.com/mografy/mografy/blob/main/packages/server/template/scenes/audio-wave.ts) | `audioWave` | A procedural wave of bars; actual audio-reactive motion needs scene-specific audio or beat input. |

[component-frame.ts](https://github.com/mografy/mografy/blob/main/packages/server/template/scenes/component-frame.ts) supplies the shared 1920 × 1080, eight-second, 30fps scene contract, font selection, speed control, and drawing scopes. `componentFrame` evaluates `time * speed % 4`; account for that four-second reset before changing timing. `centeredComponent` retains the landscape design-space transform and uses component-specific widths around the exact canvas center in portrait. Installed built-in projects and their bundled thumbnails default to 9:16 portrait. All sixteen entries support both landscape and portrait canvases. Follow badges stack vertically; chat, notification, profile, and lower-third copy use measured wrapping or bounded single lines. Dots and bar thickness use the short edge to preserve spacing and proportions. Select Adapt layout when exporting to the other orientation. [brand-logo.ts](https://github.com/mografy/mografy/blob/main/packages/server/template/scenes/brand-logo.ts) supplies the original mark geometry. [showcase.ts](https://github.com/mografy/mografy/blob/main/packages/server/template/scenes/showcase.ts) demonstrates composition of all sixteen motifs.

## Reuse in a project

- The source library is `packages/server/template/`; editable installed copies are under the configured library's `.components/{id}/`. When running from source, the default library is `projects/`. Read `scenes/main.ts` and the manifest of the selected installed project rather than assuming it is identical to the template.
- A new project holds only `scenes/main.ts`; no component module is copied in. Add one only when the film uses it: copy the module you need (`components.ts` or `social-components.ts`, plus what it imports, such as `brand-logo.ts`; an entry also needs `component-frame.ts`) from the source above into the project's `scenes/` with `write_source`, then import from that local copy. Copy only the files the scene imports, and remove them again if the film stops using them. Projects made before this keep their copies. Do not import files outside the animation project; compilation allows project-local modules and `@mografy/runtime` only.
- A component the person drags in from the editor's 元件 rail is a part in `scenes/parts/` instead ([layers.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/layers.md#shots-and-rows)); leave those files alone.
- Copy the useful motion and composition into the selected project's own scene modules. Adapt layout, copy, palette, scale, and timing to its brief. Keep pure time evaluation and isolated Canvas state; retain the project's existing assets and visual identity.
- Use these examples to choose a motif in the storyboard and connect it to a concrete scene function. For a longer sequence with transitions and a brand ending, read [intro.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/intro.md).
- Optional extras (cinema, cjk, three, d3, p5, glass, music, walkthrough, stage) are not installed with Mografy; they are copied into a project when a brief needs them. [extras.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/extras.md) lists what each one is for and which reference to read.

## Review

Open an installed example with `npx mografy dev [project]`. After adapting it, run `npx mografy check --motion [project]` and `npx mografy review [project]`; inspect actual frames at the entrance, extreme, settle, hold, and any loop reset. Verify text measurement, safe margins, clipping, contrast, and out-of-order seeking. The catalog is a source reference, not an acceptance result for a modified scene. Read [scene-authoring.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/scene-authoring.md) and [animation-principles.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/animation-principles.md) for the contract and motion direction.

## Options

New projects made from the built-in template include `scenes/components.ts`, `scenes/social-components.ts` and `scenes/showcase.ts`. Every function takes `(ctx, time, options)`; besides its position it accepts:

| Component | Additional options |
| --- | --- |
| `staggerText` | text,x,y,size?,color?,font?,start?,duration?,stagger?,lift? |
| `typewriter` | text,x,y,size?,color?,font?,start?,duration?,caret? |
| `popCard` | x,y,width,height,color?,radius?,start?,duration?,content?(ctx) |
| `progressBar` | x,y,width,height?,target?,color?,track?,start?,duration? |
| `pulseDots` | x,y,color?,diameter?,spacing?,period?,start? |
| `logoReveal` | x,y,color?,ink?,width?,start?,duration? |
| `socialCard` | x,y,color?,start?,name?,avatar?,caption? |
| `youtubeSubscribe` | x,y,color?,start?,label?,subscribed? |
| `aiChat` | x,y,color?,start?,prompt?,reply?,avatar? |
| `likeBurst` | x,y,color?,start? |
| `followBadge` | x,y,color?,start?,name?,avatar?,label?,following? |
| `notificationToast` | x,y,color?,start?,message? |
| `lowerThird` | x,y,color?,start?,name?,subtitle? |
| `countUp` | x,y,color?,start?,value? |
| `toggleSwitch` | x,y,color?,start? |
| `audioWave` | x,y,color?,start?,bars? (3–40) |
