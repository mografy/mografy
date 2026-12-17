# Review

Check a film after every build and before delivery. A clean build proves only that it builds.

## The loop

1. `npx mografy check --motion [project]` (MCP `check` with `motion: true`): compiles, trial-renders in Chromium, renders each time twice to catch state, measures frame cost and finds jumps, hard starts and hard stops, holds that are not still (`not-settled`, `hold-moves`: shots with a `settle`) and things that run over standing words (`crosses-text`). Fix every error and every `!` warning first; a deliberate cut it reports may stay.
2. `npx mografy review [project]` (MCP `review`): writes stills at `review.times`, a shot sheet of stop frames and a strip per `review.transitions` window into `renders/`. Look at every PNG, raw and output frames when glow, grain or motion blur is on.
3. Judge each frame against [taste.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/taste.md) and `style.md`. Write each problem as a time, what the viewer sees, and the fix: "S02 at 4.1 s: the headline and the chart start together, so neither leads; delay the caption until the chart lands." "Looks premium" is not a finding.
4. Tick every row's **Done** on its key pose and report it: "S01 ✓ · S03 ✗ (fixed: the total now holds 1 s)". Then the whole film ([story.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/story.md)): the energy rises to the moment, neighbouring sections differ in pace, and there is a pause before the reveal and before the moment. Muted, the first 10 s say in one sentence what it is about, and the moment is unmistakable. An interface: run [ux.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/ux.md) 1–6 as well.
5. Fix, then review only the range you changed (`review` with that shot's times, or `render_frame`), not the whole film. For a weak range, render it frame by frame (`render_frame`, or `review` with times every 0.033 s).

Stills sample the film; when you cannot watch it play, say which frames you checked and leave smoothness unverified.

## What to look at

| Frames | Look for |
| --- | --- |
| Each stop frame | The message reads at a glance at the delivered size; one focus; margins; no text on text; every readable string, UI included, at least 24 px; type sizes and the palette follow the design system. |
| Each transition strip | The handed-over object is visible in every frame, nothing jumps between frames, no frame is empty, no half-formed word over an old layout, no two digits stacked in a rolling number, the camera does not stop between story beats. |
| First and last second, holds | Something within 0.3 s; the ending holds still with the biggest type; nothing drifts in a hold. |

## Before delivery

- [ ] `check` passes with no warnings: frame cost under 100 ms, at most 8 filters per frame, no canvases created per frame.
- [ ] `check --motion` reports nothing except deliberate cuts.
- [ ] One `cameraPath`; one `beats([...])` table that `meta.shots`, layer windows, `review.times` and `review.transitions` all come from; beat titles start with their shot IDs.
- [ ] Blurs and glows go through `blurLayer`, `blurText`, `bloom`; buffers through `layer` / `buffer` in film coordinates; groups fade through one `layer`.
- [ ] Every shot's **Done** is ticked, and the ticks go to the person with the preview; muted, the first 10 s say what the film is about.
- [ ] Every caption and result meets its hold; no text overlaps; copy inside the safe margins.
- [ ] Fonts cover every character of the final copy (re-subset after the last copy change, [cjk-typography.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/cjk-typography.md)).
- [ ] Subtitles, when there are any, each sit inside one shot and say what the picture does not.
- [ ] Ids in `scenes/timeline.json` still name declared layers, and colours the person swapped in `colors` still appear; any declared layer has its shot's tag colour.
- [ ] No unused imports, extras, components or media; unused files in `assets/` listed for the person, not deleted.
- [ ] `style.md` exists, written at the board step, and matches what the film now does.

## Report

Tell the person what you checked and how, what you could not check, any layer that starts hidden, and any of their edits or colour swaps that affect what you changed. Export only when they ask for a file ([output.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/output.md)).
