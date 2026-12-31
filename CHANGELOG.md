# Changelog

[English](CHANGELOG.md) | [繁體中文](CHANGELOG.zh-TW.md)

Notable changes to Mografy. From **Mografy Triangulum v0.1.0**, releases are numbered and follow [semantic versioning](https://semver.org); `npx mografy --version` prints yours. Updates before v0.1.0 are listed by date below it. Installation still contains only the sixteen built-in components; optional extras live in [`extras/`](extras/) on GitHub and are copied into a project only when it needs them.

Update Mografy inside your `mografy` folder:

```sh
npx mografy@latest init
```

In a Git checkout of this repository, `npx mografy update --check` shows what would change and `npx mografy update` updates the checkout. Older checkouts without `update`: stop the player, run `git pull --ff-only` and `pnpm install` once, then reopen with `npx mografy dev`.

## Mografy Triangulum v0.2.2 — unreleased

### Added

- **3D layers from Mografy Motion.** An animation with a 3D model (bouquet, can, bottle, gift box, phone or star) now opens with the model in it: its inks, light, shadow, words and turning are those of Motion, in the player, in every export and on a web page. Before, a plain box stood in its place. A film without a 3D layer does not get larger.
- **A word when something cannot be shown.** If a file was made with a newer Mografy Motion and has a model or a kind of layer this version does not know, its layers are named when you open it, when you drop it on the timeline and in `mografy check`.

### Fixed

- **A Motion animation no longer stays coarse while it plays.** The player makes the picture smaller when a frame takes too long, but it guessed the full size to be slower than it is and hardly ever went back. It now tries a larger size after a moment, so one with 3D or effects plays sharp when the computer can keep up.

## Mografy Triangulum v0.2.1 — 2026-12-31

### Removed

- **The Keyframes panel**, added in v0.2.0, with its code view, its ready-made Three.js models and the `.mografy` download of a shot. Films play and export their own shots again, also where a shot had been turned into keyframes. The files of those versions stay in `scenes/keyframes/`; Mografy no longer reads them.

### Fixed

- In a clip from Mografy Motion that starts between round numbers (at 1.3 s, say), a layer that switches on or off could do so one frame late.
- The README and the editor's shortcut list still described moving and trimming layers on the timeline, which left the editor in v0.1.6. They now say what the editor does.

Opening animations from Mografy Motion (`mografy open`, `.mografy` files) and handing a film off to a web page work as in v0.2.0.

## Mografy Triangulum v0.2.0 — 2026-12-30

Shots can now be edited as layers and keyframes, animations made in Mografy Motion open as films, and a film can go on a web page. The editor and its shots work as before.

### Added

- **`npx mografy@latest open <link>` opens an animation straight from Mografy Motion.** Copy the command in Motion (Export, Open Source) and paste it in the terminal or to Claude Code: the animation becomes a film in your workspace, also when the terminal is in another folder. Sending it again replaces that clip only. A link works once, for 10 minutes.
- **A Mografy Motion file becomes a film you can go on editing.** `npx mografy dev <file.mografy>` makes an ordinary project with the animation as the first clip on its timeline. Add more Motion animations by dropping `.mografy` files on the timeline (or right-click the track names), then subtitles and music. Opening a newer file of the same name replaces that clip only; everything else in the film stays. A film made this way grows when an animation is added at its end or runs past it.
- **Every Frame of a Motion file comes along.** Each is a clip of its own, one after the other; opening a newer file updates each Frame's clip and adds new Frames at the end.
- **Sound in a Motion file goes on the film's own sound rows**, at the same moment as in Motion, where it can be moved, cut and turned down.
- **Keyframes in the left rail.** *Turn into keyframes* makes a shot into layers and keyframes, usually in a few seconds. Pick a layer in the picture or on the timeline, drag it, change its text, position, size, colour or opacity, drag its keyframes on the timeline and choose the speed between them. Undo works throughout. The film's code is never changed: go back to the original at any time, and exports follow the version the film is playing.
- **The shot as code, beside the picture.** Every layer and keyframe is also written as code. Change either side and the other follows; a mistake is marked where it is and leaves the picture as it was. Show the code, the picture, or both.
- **Add layers and Three.js models.** Text, rectangles, ellipses and stars, and six ready-made models (can, bottle, bouquet, gift, phone, star) that turn with keyframes.
- **3D is a layer too.** Three.js, pictures, glass and pixel filters stay one layer drawn by the film's code; it can be moved, scaled, turned and faded between the other layers.
- **A shot can go to Mografy Motion.** The panel's download button gives it as a `.mografy` file. Both draw with the same Rust core.
- **Hand off a film to a web page**: **Hand off** in the player, or `npx mografy deliver <project>`. It makes one script that holds the film, its pictures and only the letters it uses, plus a finished page that plays when you double-click it. For your own page, put the script beside it and paste two lines. The film is drawn live, starts when it scrolls into view and loops. It keeps its motion blur, glow, grain, timeline video clips, music and sound; the page starts silent and a speaker button turns the sound on. Letters that none of the film's fonts holds come in Noto, a free font, so every device shows the same.

### Changed

- **Motion clips are drawn by Mografy Motion's own renderer (WebAssembly)**, so they look as they do in Motion. That includes shader effects, motion blur, film layers and subtracted shapes. While playing, very heavy effects are drawn smaller to keep up; the paused picture and the export are always full size.
- Every Motion clip has a row of its own on the timeline.
- **Fonts come along on import**: the letters a Motion file uses are fetched from Google Fonts once and kept in the project, so the editor and the export look the same, also offline.

### Fixed

- Small animations that loop in Mografy Motion keep looping in a film instead of playing once.
- A picture that cannot be read is left out instead of stopping the whole film.
- Sounds with one channel on the timeline are no longer 3 dB quieter in an export than in the player.
- **Films look the same in Safari**, in the player and on a web page: text centred with `middle` sits where Chrome puts it, glowing and blurred text fades, and `ctx.filter`, `ctx.blur` and blurred gradient text work.
- Launch films: the pointer comes in from outside the frame also right after a fingertip pressed something, instead of standing there all at once.
- Films with p5.js no longer ask a CDN for a file while they load. For a project you already have, run `npx mografy add p5 <project>` again.

## Mografy Triangulum v0.1.9 — 2026-12-25

A fix release after v0.1.8: two worked films compile again, four new launch-film blueprints, and no more export to Mografy Motion.

### Added

- **Four reference blueprints for launch films**, twelve in all, and launch films may now be as short as 15 seconds. `prompt-outline-15`: 15 s, 11 shots, one question and one answer, carried by a single lit outline. `statement-tiles-25`: 25 s, 12 shots, work done out of sight that can be counted, carried by small tiles. `prompt-chat-43`: 43 s, 23 shots, an assistant you talk to, told as one conversation. `prompt-thermal-47`: 47 s, 36 shots, one request that builds a whole app, told very fast. Their rhythms are in `SHEETS` of `@mografy/runtime/launch`.

### Changed

- **Motion blur, glow and grain are mixed in Rust (WebAssembly)** when an export mixes them on the processor, with the same pixels as before. Whole exports took 9 to 20 % less time on a Linux machine without a graphics card. On a Mac that exports on the graphics card (the default there), there is no measurable difference. Nothing to install; a browser that cannot run it uses the earlier code.
- **`mografy check --motion` finds launch-film joins faster**: the search itself is about seven times faster, the whole check about 15 %, with the same results.
- The player's export mascot is a 34 KB picture instead of 659 KB.

### Fixed

- **The worked films `blueprint-tool` and `blueprint-statement` compile again.** An unescaped apostrophe broke both in v0.1.7 and v0.1.8. If you already added one, put a backslash before the apostrophe in the `reasoning` line of `scenes/content.ts`.
- The README describes the editor and the install size as they are now.

### Removed

- **Export to Mografy Motion (`.mografy`)** — the **Mografy Motion** format is gone from the Export dialog and batch export, along with `npx mografy export --format mografy`, `npx mografy pack`, `--editable` and the MCP `export` tool's `editable`. Export a film as MP4, WebM, MOV, Lottie or SVGA. `.mografy` files still open in the player (`npx mografy dev <file>.mografy`) and still work as Motion clips on a film's timeline.

## Mografy Triangulum v0.1.8 — 2026-12-19

A fix release after v0.1.7: faster exports and opening, safer editing, and fewer panels in the editor.

### Changed

- **Exports draw on the graphics card by default on macOS and Windows** — `render.canvas` is now `auto`: the GPU there, the CPU on Linux. A 30-second film with default settings went from 265 s to about 61 s on an M5. Edges can differ slightly from the CPU's; a project that says `"canvas": "cpu"` keeps it. Lottie, SVGA, review sheets, stills and thumbnails follow the same setting.
- **On a Mac, MP4s use its own H.265 encoder by default** — `render.encoding` is now `auto`: VideoToolbox for H.265 on macOS, software everywhere else and for H.264. It looks like software CRF 14 (VMAF 97.6 and 97.9 against 97.6 and 98.2 on two films) and encodes several times faster. Files are larger than the old default's (CRF 18), about 1.5 to 2.5 times, at a higher quality. A project that says `"encoding": "crf"` keeps the software encoder; the Export dialog has both under Encoder.
- **Eight or more motion samples are mixed on the graphics card** when the film is drawn there: one picture is read back per frame instead of one per sample. A 16-sample export takes about 10 % less time. Pixels differ by at most one level of 256.
- **Opening a film no longer keeps the computer busy** — the check after opening runs on the graphics card on macOS and Windows, once the player has been open for 15 seconds, and never beside other background work or an export; the project list's picture comes from the player itself. For a large 3D film the work after opening went from 73 s of every core to about 2 s.

### Removed

- **The editor's colour and style pages** — the player is for watching and checking a film; your agent writes the film's look to `style.md` and changes colours in the scene when you ask. Colours swapped in an earlier version still show. Films open faster the first time: the player no longer sets the whole film up a second time to find its colours.

### Security

- **A film can no longer change your projects through the editor** — every change now needs a key that only the player's own page and the commands on your computer have, and the page may only connect to the editor itself, so a scene cannot send your files to another site. Scenes that load something from the web while playing must bring it into `assets/`. The player and the `mografy` command (or MCP server) must be the same version: restart both after updating. A film still runs inside the editor page, so open only projects you trust.
- vite 8.3.8, ws 8.23.3 and zod 4.6.7.

## Mografy Triangulum v0.1.7 — 2026-12-18

### Added

- **Eight reference blueprints for launch films** — the Skill's `references/blueprints/` holds one folder per blueprint (`tool-dense-47`, `tool-carrier-37`, `tool-long-67`, `app-light-33`, `app-phones-44`, `statement-quick-41`, `statement-long-56`, `prompt-photo-34`): `rhythm.json` (a measured rhythm, numbers only, one line a shot: seconds, job, ground, picture, camera, join, type size, pointer), `blueprint.md` (how a worked film does each shot, why, and what would make it better) and stills of that film. `rhythm.json` is the one source: `SHEETS` in `@mografy/runtime/launch` and each blueprint's rhythm table are generated from it. Blueprints are study material, not forms: `sheetTable` suggests the ready-made shots that fit each line, and a film may take another one with a `why`.
- **Sections mixed across blueprints, and a choice record** — every film is runs of opening, problem, reveal, demo, moment and ending. `mixSheets(name, [{ from, section, run? }])` takes sections from two or three blueprints, checks their order, the reveal, the ending and the seams, and says what is wrong once. Every export writes `<file>.choices.md` beside the video: the blueprints studied, what the film sells, to whom, its moment, where each section came from and why, and every shot's suggestion and choice. Hand-made films write the same reasoning as `meta.reasoning`.
- **One long take** — `long: true` on one beat lets that shot run up to 7 s, as long as its picture keeps moving.
- **`ask` and `sort`**: a request typed into one field and sent; answers settling under two or three labels.
- **Photographs in launch films** — four ready-made shots: `frame` (a photograph in a rounded card, up to four parts of the interface on its edge, one growing from behind it), `backdrop` (a full-frame photograph that keeps pushing in through every shot it is handed to, a headline over a shade chosen for it, a pane of glass beside it), `carousel` (cards slide by and one stays, larger, for the next shot) and `aside` (a line on the left, the interface scrolling on the right). `photoScreen(name)` makes a screen of a photograph. A new gate, `low-contrast`, measures the photograph under the headline on every frame and stops the export below 4.5:1.
- **The straight cut** — `via: 'cut'`, the one join that changes the whole picture at once: allowed only where the ground flips between dark and light and the line stays at the same place and size (lines joined by cuts, one after another, keep one size). The gate fails one that does not (`unheld`).
- **A pointer at the interface's own size** — the arrow is as large as it would be on the interface (34 px when the interface fills the frame) and grows only when the camera pushes in; it turns into a hand as it comes over a control; on a phone a fingertip is put down, presses with a ripple and is lifted. The 112 px hand and the `pointer` setting are gone, so no film mixes sizes. `cursor-size` now allows 12 % a frame, only with the camera, and the new `cursor-small` gate fails a press with an arrow under 26 px or a fingertip under 40 px: push in before it.
- **Launch shots come with Mografy** — the blueprints, the ready-made shots, their joins and the pointer are now part of the npm package: a film imports them from `@mografy/runtime/launch` (the render guard allows this one entry), so a blueprint film is only `scenes/content.ts` and a one-line `scenes/main.ts`, and updates reach it. Films that never import it do not carry its WebGL code. What changes for you: nothing to copy; `npx mografy add launch` now only copies the shots out to change them by hand, and says that such a copy is the project's own, outside updates and the shots' checks. Films made with copied kit files keep working as they are.
- **Launch films** — the `launch` extra (`npx mografy add launch`): interface on tilted slabs with depth of field, a focus pull and a light behind the edge; lines of type that arrive large and soft and keep settling; nine ways to go from one shot to the next; a large pressing hand. The Skill's `launch-film.md` is rewritten round it, with targets measured frame by frame on product films.
- **Three looks for launch films** — the Skill's `launch-styles.md`: Daylight, Glow and Midnight, each with its ground, light, staging, handoffs, type, pace and tempo in numbers, when to use it and when it fails. Photographs may be real free-licence ones, listed for a yes and credited.
- **`meta.pace: 'launch'` and `via`** — a launch film is checked for long shots (`slow-cutting`), handoffs (`no-handoff`, `repeated-handoff`, `few-handoffs`) and a picture that stands still (`dead-time`, `dead-stretch` in `check --motion`).
- **More for launch films** — the `launch` extra gains `phrase` (words that arrive at their own times, or typed with a caret), `petal` (screens on a ring round a line), `iris` and `funnel` (two handoffs), `arrive` (a soft landing) and `shade` (a window that falls off into the dark); `poses` no longer overshoots between keys. `check` warns when a launch film exports above 30 fps (`heavy-playback`) or rushes its moment (`moment-rushed`).
- **Working from a reference film** — the Skill's `launch-film.md` says how to study one shot by shot and compare side by side, without taking its brand, words or artwork.
- **Music** — `beat` (a soft low heartbeat) and `swell` (air and a low chord drawn into a moment); whooshes are softer.

- **Continuity of launch films** — the `launch` extra gains `pan` (two shots on one strip) and `pushed` (a thing driven out by the next one's edge); the Skill's `launch-film.md` asks for one carrier at every cut; `check --motion` warns `not-joined` where a cut passes through an empty frame, brings something nothing led to, flashes or turns back.
- **`steady`** — type that moves or scales slowly glides instead of stepping from pixel to pixel; `kinetic` and `phrase` use it. `swift` softens a slab that crosses the frame too fast for its motion blur.
- **Launch films from ready-made shots** — the `launch` extra gains twenty-five ready-made shots (`shots.ts`) and screens to fill in (`screens.ts`). You write one `content.ts`; a line that is too long is refused. Three worked films to refill: `npx mografy add projects/ blueprint-tool`, `blueprint-app`, `blueprint-statement` (their shot tables are the first three blueprints). The Skill's `launch-blueprints.md` is the method: reason, choose sections, choose shots, build, check.
- **Gates** — `mografy export` (and the MCP `export` tool) makes no file of a launch film that jumps, starts or stops hard, skips a frame, has a cut nothing carries, a shot over its limit, too much standing still, type under 60 px, or a file too heavy to play. It says each problem once: where, measured against the limit, and one fix. Pace and variety (`slow-cutting`, `repeated-handoff`, `moment-too-short`, the film-wide still share) only advise. `--despite-gates` exports anyway, for when the person asks. The player's Export button holds a film to the same checks, lists what failed, and leaves "Export it as it is" to the person; batch export makes no file and says why.
- **`blink`** — a check and a gate for small things: a word or a picture that stands there, is gone for up to ten frames and comes back. It follows what is drawn through layers, cached canvases and WebGL textures, so it sees a row of 40 px that the whole-frame checks miss.
- **Real screenshots in launch films** — `shotScreen` takes `after` (the screenshot an action leads to, which opens out of its spot) and `sharp` (how large a picture may be shown); dark interfaces are recognised and keep their light at night; `detail` shows tall panels large and takes `tap`, the control inside it. Pressing a control in a corner no longer swings the window out of the frame, a large window no longer shows its edge before the strip moves, a dark window drops away instead of fading to grey, and `flood` opens from a narrow panel without a step.
- **One pointer, and everything has a cause** — launch films name the controls that are used; the film moves one pointer from one to the next, in from outside the frame, at rest before each press, the change only after it: an arrow, a hand over controls, a finger on phones. What was switched on or dropped in stays so in later shots. `state` in the content holds numbers once, with totals that are checked. New gates: `cursor-jumps`, `cursor-appears`, `cursor-size`, `two-cursors`, `cursor-misses`, `cursor-rushed`, `no-cause`, `cursor-covers`. `tilt` takes `tap`; windows show a signed-in person only when given `user`.

### Changed

- **A leaner launch Skill** — the four `launch-sheets-*.md` references are gone (their tables are the blueprints now), `launch-film.md` is down from 19 KB to 14 KB (the craft only; numbers live in the gates and the blueprints), and `launch-blueprints.md` is the method. Each rule lives in one place.
- **Checks say each problem once** — consistency mistakes are grouped per detail, frame cost is one line, and for a launch film the general warnings no longer repeat what the gates say.
- **`check --motion` finds more** — hard starts and stops over a ground whose light never rests, and `hitch`: one frame inside a move that hardly changes.
- **Launch films are silent and 30 fps by default** — music only when the person asks; 16 samples and a 180° shutter. Holds drift more, the moment need not be the longest shot, and one handoff may take up to a quarter of the film.
- **`check --motion` looks at holds and words** — it names a shot whose parts still arrive after its `settle` (`not-settled`), something that moves while the shot is read (`hold-moves`), and something that runs over standing words (`crosses-text`).
- **Subtitles fade in and out** over 0.15 s instead of popping; two that touch change at once. The Skill asks for a subtitle only where the words are not already on screen.
- **Music without a piano by default** — the score generator's lead is slow strings and its default rhythm is `flowing`; `lead` asks for a piano, pluck or bell.

### Fixed

- **Launch films could not be checked or exported with a desktop Chrome** — the trial render compared the very first frame, whose gradients a GPU canvas draws one level off, and refused the film as "depends on earlier calls". An npm install uses the desktop Chrome, so every blueprint film failed there; the trial now draws one frame before it compares.
- **The type-size and long-take gates never ran** — the shot sequence the gates read dropped `type` and `long`; it keeps them now.
- **`job`, `settle`, `items` and `handoff` reach the checks** — a film without its own layers lost them, so `short-hold` and `moment-not-longest` never ran on it.

## Mografy Triangulum v0.1.6 — 2026-12-06

### Changed

- **A simpler timeline** — segments (分段) are gone. The timeline is the shot row (with its transitions; click a shot, drag a cut), the subtitle row, the layers and the music. Old files that hold segments still open; the field is ignored.
- **Video and audio are added by the AI** — the editor no longer imports files or cuts clips by hand. Ask the AI to place a video or sound: it shows as a row like a layer, where you can select it, see its name, times and volume, and delete it (later clips do not move up).
- **Layer colours follow the shots** — each layer takes its shot's colour on a colour strip, as before; the selected bar brightens and the others dim, without an outline. The colour pickers are gone.
- **Timeline header** — "N layers" and the zoom slider are back; folding rows out of the list and expanding a layer's properties are gone.
- **The right panel shows what is selected** — the whole film, a shot, a subtitle, a layer, or a video or audio clip. ⌘⌥B folds it.
- **Subtitles look the same everywhere** — subtitles a scene draws itself look the same as those on the subtitle row. Subtitles sit at the top or the bottom.
- **Left icon rail** — kept; the segments tab is gone, the media tab only shows the files, and "Start from a video" is gone.
- **A leaner Skill, storyboard first** — starting a film now takes about 4,300 words of reading instead of about 16,000: `SKILL.md`, `taste.md` (checkable look and motion rules with good and bad cases), `film.md` and `review.md`; everything else is read on demand, and `read_guide` can return one section. The AI shows the storyboard (`storyboard.html` and one PNG per shot) and waits for a yes before building, and asks again before cutting footage or changing what sits over what (`editing.md`). Product promos start from a `stage-*` film with the UI as the hero. The Status at the top of `storyboards/storyboard.md` and `style.md` (written at the board) carry a film across a context reset. MCP tool descriptions and results are about a third shorter.
- **New projects hold only what they use** — a new project gets `scenes/main.ts` and only the modules it imports (built-in components are added when a film uses one), and starts with glow and grain off, so light backgrounds are not washed out. Existing projects are unchanged.

### Added

- **Subtitle row (字幕列)** — the one place for a film's subtitles, drawn the same in the player and every export (`captions` and `captionStyle` in `scenes/timeline.json`). The AI adds them from the script, the scene's text or text you paste, all in one step you can undo at once; Mografy never transcribes speech.
- **MCP `timeline_read` and `timeline_edit`** — an agent reads the tracks, shots, transitions (read only), layers, subtitles, parts, video and audio clips and the media in `assets/`, and changes them in one checked, all-or-nothing write (`dryRun` previews it): `caption_*`, `video_*`, `audio_*`, `track_*`, shot ends and parts. Segment and fold-out ops are refused.
- **MCP `asset_import`** — copies a local video or sound into the project's `assets/` without overwriting anything, converts a video a browser cannot play everywhere (MOV, HEVC, WebM, …) to H.264 MP4, and returns its path, kind and length, ready for `timeline_edit`.
- **Skill** — `references/layers.md` covers the shot row and the subtitle row (and moving an older film's scene-drawn subtitles onto it, with the person's OK); `references/editing.md` covers `asset_import`, subtitles, video and audio clips and tracks, and asking before cutting footage the AI cannot see.

### Fixed

- **Projects open and switch faster** — leaving a 3D film no longer waits for its background thumbnail (6–20 s before, about 0.2 s now); the thumbnail is still saved, so the next open need not draw it again.
- **Subtitle edits no longer reload the film** — the player draws changed subtitles and subtitle style at once, without reloading the film or running the colour scan again.
- **The colour scan no longer stalls the editor** — it stops when you switch project, yields after every frame and remembers films it has seen.

## Mografy Triangulum v0.1.5 — 2026-12-02

### Added

- **Export a film to Mografy Motion (`.mografy`)** — the export dialog has a new format, **Mografy Motion**, and the CLI has `npx mografy export <project> --format mografy` (short: `npx mografy pack <project>`). It writes one `.mografy` file to `renders/`: every layer the scene declares with `timeline([...])` becomes its own layer in Motion, drawn by the film's own compiled scene, so it looks exactly as it does in Mografy and can be moved, scaled, faded, hidden, reordered and keyframed there. Fonts and other assets are packed into the file, and the film's music becomes Motion's soundtrack. The export checks in Chromium that the layers put back together match the whole frame, and notes how each one blends (for example additive glows). A scene without declared layers becomes one layer. In Motion, any frame of a film layer can be turned into editable vector layers.
- **Editable `.mografy` export** — `npx mografy pack <project> --editable` (or `export --format mografy --editable`; MCP `export` with `editable: true`) reads the film frame by frame and writes its shapes, text and groups as Mografy Motion layers with sparse keyframes, so the motion can be edited in Motion and still plays in Mografy. An 8-second character film came out at about 1,800 keyframes in a 0.9 MB file. Layers that draw pictures, use filters or are particles stay film layers, and the export note names them.
- **Motion engine: squash-and-stretch groups, on-stage time and jitter** — a group can stretch about its pivot (`stretch`), a layer can be on stage for part of the film (`in`, `out`) without opacity keys, and a layer can carry jitter waves (`wiggle`, with an animatable strength) in place of dense keyframes. Player, review sheets and exports draw them.
- **`glass` extra: Apple-style Liquid Glass** — `npx mografy add glass projects/<film>` copies `scenes/glass.ts` and a ten-second tour (`scenes/glass-demo.ts`). `glass(ctx, g, shapes, look)` turns pills, continuous-corner rectangles and circles into glass over whatever the frame already shows: tuned frame by frame against Apple's: the bezel bends and slightly smears the backdrop (real refraction through a curved rim, or a magnifying dome for lenses), with light frost, a milky glow inside the edge, a crisp hairline rim lit from one direction and an almost invisible shadow; shapes closer than `merge` melt into one drop, and optional spectral dispersion adds colour fringes. Presets `LOOKS.clear`, `regular`, `lens` and `dark`. One WebGL 2 pass from signed distance fields, no library, follows the camera, and draws the same pixels for the same time, so it exports to video at any size. Skill: `references/liquid-glass.md`.
- **Mografy Motion and Mografy share one engine (`@mografy/motion`)** — a `.mografy` file is now a `mografy.json` with a `motion` field (older Motion files are converted on open, with a backup); `npx mografy dev|check|export <file>.mografy` opens a single file, and the build wraps it as a scene, so the player, review sheets and exports treat it like a code film.
- **Motion: smoother playback** — while the editor plays, the canvas draws straight from the playhead clock instead of re-rendering the editor each frame, and only the timeline's playhead follows it (selection handles hide until playback stops). Exports stay in the browser as before.
- **Motion: Mografy's motion vocabulary** — spring eases (Spring out, Spring pop, Camera spring), word or letter entrances (rise, sharpen, fade), elevation shadows (1–3) and a camera layer that frames the shot on export. The 酷炫貓 template was redone with them (without the camera) and compared frame by frame with the original.
- **Motion clips in films** — `scenes/timeline.json` `clips` place `.mografy` files on a code film by start time and box. In the player, drop a `.mografy` on the timeline to add it at the playhead (saved to `clips/`), drag it to move it, right-click to hide or remove it. Needs a film with declared layers.

### Fixed

- **`npx mografy add <template>` with no folder says what happened** — when the template is already in `templates/`, it prints `Already in templates/, nothing to install` and the command that copies it into a film (`npx mografy add <id> projects/<id>`).
- **`p5` extra: no more "Cannot read properties of undefined (reading 'src')"** — p5's friendly error system is turned off in `extras/p5/p5.ts`; it threw on pages without a `<script>` tag (harmless, but noisy).

## Mografy Triangulum v0.1.4 — 2026-11-24

This is the bug-fix release for 0.1.3 (npm can't publish 0.1.3 twice, so it ships as 0.1.4).

### Fixed

- **Films made in `templates/` now show in the player** — `npx mografy add <template> templates/<name>` created the film in `templates/<name>`, but the player only listed template files there, so the film never showed up. The player now lists films inside `templates/` in its Templates section. `add` installs exactly where you point it; with no folder, a template is installed into `templates/` and listed there too.
- **`npx mografy --help` describes the Skill correctly** — `init` no longer installs the Skill, so the Skill section now leads with `npx skills add mografy/mografy` and says where it goes.

## Mografy Triangulum v0.1.3 — 2026-11-24

### Added

- **`d3` extra: data visualisation with D3** — `npx mografy add d3 projects/<film>` copies `scenes/d3.ts`, a ten-second tour (`scenes/d3-demo.ts`: bars on a canvas axis, a line that draws itself and changes data, a donut, a force network, a turning globe) and D3 7.9.2 (ISC, about 0.23 MB) as `assets/d3.module.js`. D3 does the maths (scales, shapes, layouts, projections, colour, number formats) and everything is drawn on the frame's canvas from time: `axis` for canvas axes, `trimPoints` and `strokeReveal` for lines that draw themselves, `sweepArcs`, `tweenData` instead of d3-transition, `simulate` / `positionsAt` to record a force layout once and show any moment of it, `seeded` for D3's randomness, `loadData` for CSV/TSV/JSON in the project and `zhNumber` for 萬 and 億. Skill: `references/data-viz.md`.
- **`p5` extra: p5.js sketches, frame by frame** — `npx mografy add p5 projects/<film>` copies `scenes/p5.ts`, an eight-second tour (`scenes/p5-demo.ts`) and the official, unmodified p5.js 2.4.0 (LGPL-2.1, about 1.2 MB) as `assets/p5.module.js` with its licence. p5's own draw loop never runs: `sketch()` reseeds `random()` and calls your `draw(p, t, frame)` for exactly the moment Mografy needs, so a sketch exports the same pixels on every run. Skill: `references/p5-sketch.md`, including how to port an existing sketch.
- **Determinism test for library extras** — the render tests now draw the d3 and p5 tours in order, backwards, jumping and on a fresh page, and require identical pixels.

### Changed

- **The player starts on your workspace** — in a workspace with no film yet, `npx mografy dev` no longer opens a built-in component: the stage says to click a component or project on the left, and the sidebar always shows the workspace's `projects/`, `showcase/`, `examples/` and `templates/` folders (an empty one just says so). The built-in components stay in `projects/.components`, folded at the bottom.
- **Templates and reference films come with `init`, offline** — the npm package carries every template and every reference film (the intro and the ten `stage-*` loops; identical font files are stored once, so they add about 1.3 MB), and `init` puts them in the workspace's `templates/` and `examples/` without a download. It only adds what is missing: a film folder you changed or a template file stays as it is. `npx mografy add <template...> projects/<name>` starts a film with templates as before. Showcase films still download when you add them.
- **A showcase/ folder** — films from the website's showcase download into the workspace's new `showcase/` (`npx mografy add showcase/ <film>`), listed in the player under Showcase; `examples/` keeps the reference films.
- **`add` takes the folder to install into** — the folder can come first: `npx mografy add examples/ <film>` puts a reference film in `examples/<film>`, `npx mografy add projects/ <film>` makes it a project of your own in `projects/<film>`, and `npx mografy add templates/ <template...>` installs templates. Any folder that is not a project works the same way, and the folder can still come last.
- **Extras come with Mografy; the Skill is installed on its own** — the npm package now carries every extra (cinema, cjk with its fonts, three, music, walkthrough, stage), so `npx mografy add <extra> projects/<film>` works offline right after `init`. `init` no longer writes the Skill into the workspace: it prints `npx skills add mografy/mografy`, which installs it in that folder (`-g` only for every folder). The package is about 10.5 MB.
- **Extras work like `shadcn add`** — every extra is in the package, and `npx mografy add <extra> projects/<film>` copies only what that film needs, listing each file it writes; the helper's tour (`scenes/<extra>-demo.ts`) comes with it and nothing imports it. A scene that imports an extra the project does not have yet now fails with the exact command to run (`"./cinema.js" is the Mografy extra cinema, which isn't in this project yet. Add it with: npx mografy add cinema projects/<film>`). The workspace `AGENTS.md` lists the extras and the command, and the guide line after `add` says how to install the Skill when it is missing.
- **Small fixes** — a film started from templates titles its shots `S01 …`, `S02 …`; a showcase download under 1 MB shows its size in KB.
- **The Skill is the full knowledge base** — new extras, configuration and developer references; export details moved into `output.md`; `init` and `--help` point to the Skill.

### Fixed

- **`npx mografy check` trial-renders again when no player is running** — opening a project only describes a build that has not passed before, so `check` without a player printed "Compiled and trial-rendered" without drawing a frame and missed errors such as `Math.random` or a throw in `renderFrame`. It now runs the trial before reporting.
- **3D films no longer time out on their trial render** — the trial render's time limit is now 60 s instead of the 20 s given on 2026-10-20 (setup stays at 30 s, each frame at 120 s). The headless browser draws WebGL in software, and a Three.js film's first frames spend about 20 s compiling shaders, so a working 3D scene could be reported as an error.

## Mografy Triangulum v0.1.2 — 2026-11-21

### Changed

- **Every command in the docs is `npx mografy …`** — the README, `docs/`, the Skill and the template, extras and reference-film READMEs now write each command as `npx mografy dev`, `npx mografy check`, `npx mografy export` and so on. In a folder made by `npx mografy@latest init`, `mografy` on its own is not on PATH, so an agent following the Skill no longer runs into "command not found". Inside a Git checkout, `npx mografy` runs that checkout. Only the optional global install (`npm install -g mografy`) gives you a bare `mografy` command.
- **Simpler MCP setup** — `npx -y mografy mcp` starts the server from any folder, and `MOGRAFY_PROJECT` names the project it opens by default, so Claude Desktop and other apps no longer need the full path of the command: `claude mcp add mografy -- npx -y mografy mcp` in your `mografy` folder, or `codex mcp add mografy --env MOGRAFY_PROJECT="$PWD" -- npx -y mografy mcp`. On Windows, put `cmd /c` in front of `npx`.
- **`npx mografy@latest init` makes a workspace** — the `mografy` folder now has the same layout as a checkout: `projects/` (your films; the built-in components in `projects/.components`), `examples/` (reference films from `npx mografy add <film>`) and `templates/` (Mografy Templates, now shipped in the package, so `npx mografy add <template>` works offline), marked by `mografy.workspace.json`. Every command run in the workspace or a folder inside it defaults to it, including `npx mografy@latest` from the npx cache and `npx -y mografy mcp` (or `MOGRAFY_WORKSPACE`), so nothing goes to `~/Mografy` any more. `init` no longer creates a project: the player opens on the built-in components, and `npx mografy init my-film` in the workspace creates `projects/my-film` without reinstalling. Update with `npx mografy@latest init` in the workspace. Folders made by v0.1.1 are single projects and keep working as before.
- **Library projects stay in the library** — a project in the projects library is always listed there, whether or not you have opened it, instead of moving to Recent and leaving the library section empty.

### Removed

- **`mografy install-command`** — `pnpm install` in a checkout no longer puts a `mografy` launcher on PATH. Run `npx mografy …` in the checkout or project folder, or install globally with `npm install -g mografy`.

## Mografy Triangulum v0.1.1 — 2026-11-21

### Added

- **`npx mografy@latest init`** — the new way to start: it creates a `mografy` folder with a new project and installs Mografy and its Skill for Claude Code, Codex and other agents into that folder, not globally; then `cd mografy` and `npx mografy dev` (or `npm run dev`), and describe the animation to your agent in that folder. To update, run `npx mografy@latest` in the folder: it moves its Mografy and Skill to the newest version and opens the player. `init <folder>` names the folder, and deleting the folder removes everything. `npm install -g mografy` and `npx skills add mografy/mografy -g` remain as the optional global route. Its exports use an FFmpeg downloaded into the project (`node_modules/.cache/mografy/tools`) the first time, never the one on PATH, and checks use Chrome or Edge as before.

### Fixed

- **`mografy dev` from any folder** — run outside a project (for example in `~/Documents`, or as `npx mografy@latest dev`), it now opens the player with the built-in components and your library (the last project you opened there) instead of stopping with "No mografy.json found". It never reopens a project from another repository. `check`, `review` and `export` still ask for a project, and `mografy dev <path>` still reports a path that is not a project.

## Mografy Triangulum v0.1.0 — 2026-11-21

The first numbered release.

### Added

- **A new editor** — a layer timeline: drag a layer to move it, drag its ends to trim it, and duplicate, hide, lock, rename, reorder or recolour it; each layer has an enter and an exit motion (fade, fade up, pop, blur in, wipe). Edits snap to beats, the playhead and other layers, can be undone, and are saved to `scenes/timeline.json`, so the scene code is never changed. ⌘K searches projects, layers and commands; the gear opens settings for language, playback, text size, shortcuts and MCP.
- **Layers for every film** — a scene that marks its shots (`meta.shots`, or `slides.shots` left in an older `mografy.json`) gets one layer per shot with no change to its code. Moving a shot moves only that shot: a gap shows the background, and where shots overlap the one that starts later is on top. Scenes declare their own layers with `timeline()` from `@mografy/runtime`; the Skill's new layers reference explains how.
- **How-to films** — the Skill's new how-to reference teaches a product task as an animation with one clip per step, for help centres, in-app hints and onboarding, plus a full cut. When you ask and give a test account, Claude or Codex operate the product with their built-in browser or computer use and capture every state; otherwise they work from your screenshots. The steps are redrawn with the walkthrough kit, each shot starts and ends on a still frame, and the export is cut into numbered step clips with stills and captions.
- **Design system panel** — colour, motion, timing and type for the open film, beside a frame that plays: swap any colour the film draws (saved as `colors` in `mografy.json` and used by the player, review and every export), apply a motion to every layer at once or per layer, set each layer's start and length, and try the scene's number controls.
- **MCP server** — `mografy mcp` runs a local MCP server over stdio, so Claude Code, Codex and any other MCP client can make and check films through tool calls: `list_projects`, `project_info`, `create_project`, `read_source`, `write_source` (compiled and trial-rendered before anything is saved), `check` (with the motion scan), `render_frame`, `review`, `open_player`, `export` (with progress and cancelling) and `read_guide` (the Skill). While the editor has the project open, the tools work through it, so you see each change there. Connect it with `claude mcp add mografy -- mografy mcp` or `codex mcp add mografy -- mografy mcp`.

### Changed

- **Slim installation** — the install steps now check out only what the tool runs on (about 10 MB instead of about 240 MB with Git history). Templates, extras and the ten Stage reference films stay in the same repository and download from GitHub the first time `mografy add` needs them; `examples/catalog.json` lists each film's files. A full `git clone` still works, and `git sparse-checkout disable` turns a slim checkout into a full one.
- **Present mode removed** — Mografy concentrates on making films: the Present mode, its slides, the presentation page, `mografy export --format html` and `pnpm sync:slides` are gone, with the Skill's presentations reference. Shots stay: `meta.shots` still marks each shot on the timeline, and `mografy review` now writes `review-<version>-shots.png` with each shot's stop frame (only for scenes that mark shots; Mografy no longer guesses them). A `slides` entry an older project has in mografy.json is kept and ignored.
- **No Playwright at runtime** — Mografy now drives Chromium itself over the Chrome DevTools Protocol (a pipe, no port), so the installation no longer carries Playwright (about 19 MB). It renders in Playwright's headless shell when one is installed, as before, else in the Google Chrome or Microsoft Edge already on the computer, and downloads the shell only when there is neither. `MOGRAFY_BROWSER` points at any Chromium; `PLAYWRIGHT_CHANNEL=chrome` or `msedge` still works. The tests keep using Playwright to drive the player.
- **The agent Skill installs on its own** — the npm package no longer carries the Skill: install it once with `npx skills add mografy/mografy -g` (the [skills CLI](https://github.com/vercel-labs/skills); `npx skills update` keeps it current), for Claude Code, Codex and other agents in every folder. `mografy dev` from the npm package says so when no agent can find the Skill, and project `AGENTS.md` pointers name the same command. A checkout keeps generating its own Skill in `.agents/skills/mografy`, which is also what the skills CLI installs from GitHub.
- **The Skill, reorganised** — the shared Skill sends each kind of job (fix, new film, product film, craft, editor round trip, output) to its references through one shorter table, documents the MCP tools in a new `references/mcp.md` (agents change scenes through `write_source`, which saves only what compiles and trial-renders), and states the editor rules again: never write `scenes/timeline.json` or `colors` by hand, never rename a layer id that has edits. Project `AGENTS.md` files point to the installed Skill instead of a source checkout; unedited older ones are replaced on the next `mografy dev` or update.
- **Repository moved** — Mografy now lives at [github.com/mografy/mografy](https://github.com/mografy/mografy). Old links and Git remotes redirect; `git remote set-url origin https://github.com/mografy/mografy.git` points a checkout at the new address.
- **Install with npm** — `npm install -g mografy` (or `npx mografy dev` to try it) installs Mografy without Git: a package of about 2 MB (about 65 MB with its dependencies) holding only the built packages, the built-in components and the intro. `pnpm pack:cli` builds it from a checkout. It installs projects to `~/Mografy`, downloads FFmpeg and the Chromium shell on first use, and updates through npm. `pnpm test:package` installs and runs it. See [docs/npm-package.md](docs/npm-package.md).
- **One place for installation paths** — every folder Mografy reads from its installation (built-in components, previews, reference films, runtime types, Skill, entry script) now comes from `installation` in `@mografy/server`.
- **FFmpeg on first export** — FFmpeg is no longer installed with Mografy. Video exports use `ffmpeg` on PATH when it has every encoder they need, otherwise the first export downloads a pinned static build (checked by SHA-256, cached in `~/.mografy/tools`, shared by every installation) and the player shows the download as the first export stage. `mografy setup` downloads FFmpeg and the Chromium shell ahead of time; `mografy setup --check` shows what is used.
- **Headless shell only** — `pnpm install` downloads Playwright's headless Chromium shell instead of the full Chromium; checks and exports already ran on the shell. Older installations can drop the full Chromium with `pnpm exec playwright uninstall` and `pnpm install`.

## Updates before v0.1.0

Before numbered releases, updates were published by date.

## 2026-11-09

### Added

- **Traditional Chinese and English in the player** — every label in the player and editor follows the browser's language; the globe button in the top bar switches it and the choice is remembered.
- **Full screen and an adjustable preview** — `F` or the corner button shows the film alone, with controls that step aside while it plays. Zoom with the − / + buttons, the zoom menu, `+` `-` `0` `1`, or ⌘-scroll and pinch; drag a zoomed preview to look around it; drag a corner of the preview to resize it. The side panels and the timeline have dragging dividers, and dragging the timeline's far enough down folds it away.

### Fixed

- **`mografy update` blocked after every update on Windows** — generators rewrote files with different line endings, which Git reported as changed with an empty diff. A file that differs only in line endings is no longer rewritten, generated files have a fixed line ending, and `update` clears this state by itself. **If your update already stops with `Local changes found`**, run this once in your Mografy folder, then update:

  ```sh
  git add .agents/skills/mografy packages/core/src/skill-text.ts
  ```

- **`mografy update` could leave the old build running** — pnpm skips `postinstall` when only source files changed, so nothing was rebuilt. `update` now always runs it.
- **`mografy update` on Windows, part 2** — it no longer needs `pnpm.cmd` in particular, reports a missing pnpm before anything changes, ignores a lock left by a closed terminal, and is safe when it rewrites the `mografy.cmd` it was started from.
- **The `mografy` command on Windows** now uses the Mografy folder around the current one, like on macOS and Linux, when the folder it was installed from is gone.
- `mografy review` and `mografy export --cancel` now name the project they mean, so they cannot act on another project the player switched to.

## 2026-11-08

### Added

- **Mografy Stage** — short product UI films that read as a real product, simplified to what the viewer needs, framed with intent, with a cause for every motion. `mografy add stage <project>` copies [`extras/stage/stage.ts`](extras/stage/stage.ts):
  - **A script over state.** `play(initial, [wait, click, tap, drag, type, set, focus, mark…], { layout })` compiles once into a timeline: cursor moves take time by distance on a shallow arc, a click's change lands on the press, `focus` pushes the camera in and back. `show.at(time)` samples it, so drawing stays a pure function of time; `s.on()` / `s.is()` / `s.num()` make parts move in and out instead of popping.
  - **A kit from one look.** Windows (`app`, `browser`, `tabs`, the newer macOS `tahoe`, quiet `card`), phones with lock screen and notifications, `pin()` to crop a window off two edges, sidebar nav, buttons, badges, fields, menus, toasts with an action, digits that roll only where they changed, objects that fly into a slot, layered shadows, cursors that change shape over what they point at. Four looks (`light`, `dark`, `blueprint`, `minimal`); `words` decides how many real words stay and turns the rest into placeholder lines.
  - **Checks that fail loudly.** A loop that does not return to its first state, cursor and camera is refused with the reasons; text that overflows its box throws with both widths.
  - Ten reference films: `stage-invoices` (16:9, four looks), `stage-phone` (9:16, taps), `stage-dashboard` (dark, the newer macOS window), `stage-bento` (a bento grid as one picture), `stage-calendar` (drag with a snapping target), `stage-upload` (blueprint diagram with annotations), `stage-command` (keyboard only), `stage-checkout` (browser with tabs), `stage-request` (web and phone together) and `stage-snooze` (feature card). `mografy add stage-invoices <folder>`.
  - **Good and bad side by side:** `stage-invoices` has a **Variant** parameter that draws the same story the five ways faux UI fails (`too-much`, `too-little`, `boxed`, `flat`, `bland`).
  - Kit additions for these: `ui.key` (keycaps), `ui.callout` (annotations), `ui.card`; `s.cursor.dragging` / `lift` for carried objects; taps no longer move the cursor in films that mix both; `play(..., { pointer: false })` for films without a cursor; `words: 'none'`.
  - Skill reference [`ui-stage.md`](.agents/skills/mografy/references/ui-stage.md): the five ways faux UI fails, the seven-step workflow, the script and kit, review checklist.
- **Loop seam check** — set `loop: true` in a scene's `meta` and `mografy check --motion` also compares the last frame with the first (`loop seam clean`, or a *Loop seam* warning).

### Changed

- **Installed films: Stage and the intro only.** `examples/` now holds the ten `stage-*` films and `mografy-intro`. The longer reference films moved to the website's [showcase](https://www.mografy.app/showcase): `film-starter`, `mografy-montage`, `mografy-triangulum`, `mografy-story`, `analytics-product`, `follow-interaction`, `mografy-brand` and the paper theatre films (`paper-theatre-shadow`, `-gestalt`, `-aesthetic-usability`, `-ringelmann`, `-adhd`, `-moon-rabbit-opera`, `-sea-moon`). They are no longer downloaded with the repository; `mografy add <name> [folder]` downloads one from the showcase into your library, and `mografy add` lists them under *Showcase films*. The two 2D Lunar Pop Club films (`paper-theatre-moon-rabbit`, `paper-theatre-moon-rabbit-story`) were removed; the 3D opera version stays on the showcase.
- The Skill reads the [showcase list](https://www.mografy.app/showcase/films.json) when it needs a reference film the installation does not have, and `film-starter` is downloaded the same way.

## 2026-11-07

### Added

- **Batch export** — export many films in one go instead of one by one.
  - CLI: `mografy export <project> <project>...`, or `mografy export --all [folder]` for every project in a folder (default: your projects folder; folders starting with `_`, such as `_to_delete`, are skipped). Same options for each (`--preset`, `--format`, `--resolution`…). A project that fails is reported and the batch goes on; Ctrl+C cancels the current export, stops the batch and prints a summary.
  - Player: **Batch** next to **Export** in the top bar (or *Export several projects…* in the export dialog) opens the batch export dialog. Tick films from every project on the computer on the left, choose a format (MP4, WebM, MOV, Lottie, SVGA), the encoder (each project's own, Share, High or Fast), resolution (each project's own, 720p or 1080p by the shorter side, so 16:9 and 9:16 films keep their shape) and frame rate, with *Use less memory* and *Include music* as switches; *You'll get* previews the files. Films export one after another in the background: the dialog shows the frame being captured with a scan line and a strip of captured frames, and the queue beside it. Close the dialog and a card in the bottom-left corner keeps the progress; switching projects does not stop it. Cancel one film or all.

### Improved

- **Export memory** — `workers: auto` now also looks at the computer's memory: the shared Chromium and Node take about 0.9 GB and each capture segment about 1.3 GB at 1080p, and auto plans for at most 40% of the memory (8 GB: 1 segment, 16 GB: 4). Measured on 4 cores: going from 2 to 4 segments added 3 GB without any speed gain.
- **Use less memory** — `--workers 1` on the CLI, or the *Use less memory* switch in the batch export dialog: one segment per film. Measured: 4.0 GB → 2.4 GB peak, about 20% slower.
- Each H.265 segment's encoder now gets its share of the cores instead of sizing itself for the whole machine, and looks 10 frames ahead instead of 20: about 250 MB less per segment, the same look (SSIM 0.9999 against the previous export) and a slightly smaller file.
- A batch shares one Chromium across projects instead of starting one per film.
- Ctrl+C during a CLI export now cancels cleanly and prints the result, instead of Chromium being killed first.

### Fixed (Windows)

- Ctrl+C in a batch: Windows also sends it to FFmpeg and Chromium, so the current film used to be reported as failed and the batch went on to the next one with a dead Chromium. It is now reported as cancelled and the batch stops.
- An export no longer fails at the very end when Windows still holds the temporary folder locked (just after FFmpeg exits): removal retries and a leftover folder is ignored.
- The hardware encoder test gives up after 20 s and falls back to software, instead of hanging the export on a broken graphics driver.
- FFmpeg runs without opening a console window.

## 2026-11-02

Video export rebuilt for speed, quality and Windows. See [After updating](#after-updating) for what to do next.

### Added

- **Export presets** — pick what the file is for instead of codec settings. Encoder row in the Export dialog, or `mografy export <project> --preset …`:

  | Preset | Output | Use it for |
  | --- | --- | --- |
  | `share` | MP4, H.264 | Any browser, Windows PCs, chat apps, social uploads |
  | `high` (default) | MP4, H.265 10-bit | The smallest file at the same look; Apple devices, Chrome and Edge |
  | `fast` | MP4, hardware H.265 10-bit | The quickest export, drawn and encoded on the graphics card |
  | `master` | MOV, ProRes 422 HQ | Editing in Final Cut, Premiere or DaVinci Resolve |

- **MOV (ProRes) format** — `--format mov`, or MOV in the Export dialog. 10-bit 4:2:2 with uncompressed 48 kHz audio; large files.
- **Hardware encoding on every platform** — VideoToolbox on macOS; NVIDIA NVENC, Intel Quick Sync and AMD AMF on Windows; NVENC, VA-API and Quick Sync on Linux. Mografy tries each with a tiny test encode and uses the first that works; without one it encodes in software and says so. The finished export shows the encoder that wrote it, in the dialog and the terminal. VideoToolbox is measured; the Windows and Linux encoders are new and their quality setting is a first calibration, so please report how `fast` looks and how long it takes on your graphics card.
- **GPU-drawn frames on Windows** (Direct3D 11), as on macOS (Metal). Elsewhere frames are drawn on the CPU.
- **Advanced settings** — shutter angle (360° by default; 180° gives shorter, film-like motion blur), dither gradients (hides banding in soft gradients and glows), hardware quality (1–100), and Auto parallel workers. In `mografy.json`, `render.sampleWindow: "centred"` also places each frame's motion samples around its own time, in step with the audio. All settings are listed in [Configuration](docs/configuration.md#export-settings).
- **`scripts/bench-export.ts`** — times exports and scores them (size, SSIM, VMAF) against a lossless reference. Results for this release are in the [archived development log](docs/archive/STATUS-2026.md).

### Changed

- **Faster exports** — constant quality is now the default and is encoded while frames are drawn, with no lossless intermediate file; still frames are drawn once instead of once per motion sample; only the part of each frame that changed leaves the browser. The 12-second intro at 1080p60 went from 26.2 s to 21.5 s (H.265) and from 21.9 s to 17.7 s (H.264) at the same quality, and takes 14.9 s with `fast`. Scenes with heavy glow gain less in software; use `fast` there.
- **H.265 is 10-bit** (Main 10): smoother gradients at the same size.
- **Audio is 48 kHz**, the rate video platforms and editors expect.
- **Adaptive samples** (off by default) now judge how far a change spreads, so a small, fast object keeps its full motion blur instead of turning into two copies.
- **Colour conversion** uses exact rounding and full chroma, so thin coloured text keeps cleaner edges.
- **Two-pass target bitrate** moved to Advanced settings. It is slower than before for H.265 because H.265 is now 10-bit.

### Fixed

- **Windows exports** — FFmpeg now receives only file names relative to its work folder, so drive letters (`C:`), spaces, apostrophes and backslashes in a project's path can no longer break an export. Finished files that a virus scanner holds for a moment are retried instead of failing.
- **Odd video sizes** are refused before the export starts instead of failing in the encoder.
- Exports work in the project's `.mografy/tmp/` instead of the system temp folder, so the finished video moves into `renders/` without a copy, and two-pass checks free disk space first.

### Unchanged

- **Existing films look the same.** Shutter 360°, sample timing, dither off and adaptive samples off are the defaults, so frames are drawn exactly as before. Settings saved in a project's `mografy.json` (for example `"encoding": "two-pass"` or `"workers": 2`) are kept; only projects that never set them get the new defaults (constant quality, Auto workers).
- WebM, Lottie and SVGA exports, the 60 fps video limit, and every CLI flag that existed before (`--codec h264` still works).

### After updating

1. Update: `mografy update` updates the checkout, rebuilds it and restarts the active player. In an older installation without `update`, stop the player, run `git pull --ff-only` and `pnpm install`, then reopen with `mografy dev`.
2. If you started `mografy dev` yourself, stop it and start it again so the player uses the new export.
3. Optional: choose a preset in the Export dialog, or try one from the terminal with `mografy export <project> --preset fast`. A project that saved `"encoding": "two-pass"` or a fixed `"workers"` keeps them; pick a preset or change them in `mografy.json` to use the new defaults.
4. Windows with an NVIDIA, Intel or AMD graphics card: keep the graphics driver current. If `fast` reports that it encoded in software, set `MOGRAFY_FFMPEG` to an FFmpeg build that includes your card's encoder.

## 2026-11-01

### Added

- **`mografy check --motion`** finds choppy motion that frame cost cannot see. It draws the whole film at 30 fps at quarter size, compares each frame with the next and lists the times of jumps (one frame changes far more than its neighbours: a pop, two tracks that do not meet, a hard cut), hard starts (motion leaves a still frame at full speed) and hard stops (motion halts at full speed: chained eases, a fade that ends above 0). A deliberate cut may stay. About 15 s for a 60 s film on a cloud CPU.
- **The Skill's performance reference** now separates slow frames from choppy motion, with a checklist for each, the causes and fixes of each kind of choppy moment, more costly patterns (re-drawing static UI cards, per-pixel grain) and three Canvas gotchas. The Skill runs `mografy check --motion` before delivery.

## 2026-10-31

### Changed

- **MP4 exports use H.265 (HEVC) by default** — about half the file size at the same look (50–58 % of the H.264 size at the same CRF in tests on a 3D paper-texture film and a 2D motion film). Files are tagged `hvc1`, so they play in QuickTime, Safari, iOS and Android, Chrome and Edge, and upload to YouTube, Instagram and TikTok. Firefox and some Windows PCs play HEVC only with hardware or the HEVC Video Extensions; for a website `<video>` or files sent to unknown players, choose **Codec → H.264** in the Export dialog, `mografy export --codec h264`, or `"codec": "h264"` under `render` in `mografy.json`. CRF and bitrate keep their H.264 meaning, so existing projects keep their quality settings. The bundled FFmpeg already includes the encoder; Encoding takes about as long as before: the `slow` encoder speed uses x265's `medium` preset, which is as fast as x264's `slow` and already compresses better.
- **The compression helper also writes H.265** by default (`--codec h264` for the previous output).
- **Projects open without waiting for the trial render.** Opening reads the scene's meta and params and shows the film at once; the full trial render runs a few seconds later in the background and still reports a broken scene. Its result is saved in `.mografy/verified.json`, so an unchanged scene reopens with no Chromium work at all. Edits still wait for their trial, so a broken edit never replaces a working version. Opening the 74-second 3D film *aesthetic-usability* went from 45.8 s to 0.5 s in the test workspace.
- **Switching between projects** — the player keeps the last two projects loaded (hidden), so switching back to one of them is immediate (about 1 s instead of a full setup), and a project that is still loading shows its saved thumbnail instead of the previous film. Thumbnails are captured a little later, so they no longer compete with the player for the machine.

### Added

- **`extras/cjk/subset-film-fonts.py <project>`** shrinks a project's fonts to the characters its film draws (the CJK pair goes from about 9.5 MB to 300 KB) and points `mografy.json` at the result; the original fonts stay. Run it again after copy changes. The Skill's performance, CJK and 3D references now cover opening speed: font subsets, caching procedural textures, and keeping the Three.js light count constant.

### Fixed

- **The wrong soundtrack after switching projects** — two projects whose audio had the same file name played the first project's track, because the player cached decoded audio by path alone. Audio is now cached per project.

## 2026-10-29

### Changed

- **Mografy Skill rewritten.** `SKILL.md` now opens with hard rules, a glossary and a table of which reference to read for which job, then numbered steps with their outputs and a checklist before delivery. The description lists the requests that should trigger it, in English and Chinese. A new [`taste.md`](.agents/skills/mografy/references/taste.md) gathers the default taste in numbers, each with its reason: caption and result holds, smooth timing, type sizes and safe margins, and a design system (four type roles, a five-role palette, one layout for repeated shots, about 40 % empty space). A new film starts from one visual idea that travels through every shot.
- **Every project keeps a `style.md`.** The Skill writes it when it plans a new film, or from the scene before changing a project that has none. `mografy check` warns when it is missing.

## 2026-10-27

### Added

- **Mografy Templates** — a free library of 43 ready-made templates for product demo videos in [`templates/`](templates/), all in English: 22 native 9:16 templates for short video (hooks, captions, phone and desktop screens, click zoom, typing, AI chat, callouts, before/after, steps, numbers, reviews, logo, end card, transition) and 21 16:9 templates for landing pages, YouTube and decks (ids ending in `-wide`). The 9:16 templates share an editorial look (white page, black Anton headlines, one orange accent; `light` / `dark` themes) and the 16:9 templates the look of the montage film (`night` / `light` / `neon` grounds, spectrum light and kinetic type). Templates that exist in both ratios point at each other with `pair`. Copy, theme and accent are params, and `safeGuide` shows the social safe area in the preview.
- **`mografy add <template...> [folder]`** — copies templates with the shared `kit.ts`, `editorial.ts` and `montage.ts`, Inter (500–800) and Anton into a project and registers the fonts; templates and helpers can be added in one command. When the folder is not a project yet, it is created with the templates' aspect ratio, a `scenes/main.ts` that plays them in order and output glow and grain off. A project without a `tsconfig.json` gets one for editor support, and every template type-checks in strict mode with no implicit `any`. `play(ctx, time, start, template, params)` plays a template inside a film; `backdrop: false` draws overlay templates over the film's picture.
- **Install and update** — `pnpm install` now ends by suggesting a template command (`mografy add hook-impact cta-endcard projects/my-post`) next to the reference films and helpers. `mografy update` brings new templates with the rest of the checkout and re-syncs the Skill, so nothing extra is needed.
- **Templates reference in the Skill** — `references/templates.md` tells the agent when to start from a template, how to add and edit it, and lists the catalog.
- **Maintainer scripts** — `pnpm templates:preview <id> [--theme=<name>]`, `pnpm templates:sync`, `pnpm templates:media <dir>`, `pnpm templates:web <dir>` (the website's live player) and `pnpm templates:typecheck`.

### Fixed

- **`mografy add` without a project** — adding templates to a new folder (`mografy add hook-impact projects/my-film`) failed with "has no mografy.json", outside a project the error suggested a wrong command, and inside the Mografy folder `add` silently put the files into the last opened project. Templates now create the project they need, `add` never falls back to the last opened project, and helpers without a project fail with the command to run.

## 2026-10-25

### Added

- **Film runtime helpers** — `@mografy/runtime` now includes `keys` (monotone cubic keys), `cameraPath` and `withCamera` (one camera for the whole film), `beats` (one shot table for `meta.shots`, review times and handoffs), pooled `buffer`, `bloom`, and a `bounds` option for `layer` and `blurLayer`. `blurText` blurs type with the glyph's shadow instead of a filter. All of them accept the scene context or a plain 2D canvas, so a storyboard page can draw the real film.
- **Frame cost in `mografy check`** — check prints the median and slowest frame time and warns about frames over 100 ms, more than eight filters in one frame, and canvases created on every frame.
- **`film-starter` example** — `mografy add film-starter <folder>` copies a twenty-second model film, with the Inter subsets it uses, to start a new film from: one light the eye follows from a point to a line, a card that grows out of the line and plots an ease curve, a ring of light and the last line's full stop; one camera, one shot table.
- **Reference films** — `examples/` now holds three finished films: mografy-montage (60 s), mografy-triangulum (42 s) and mografy-story (71 s). They use the new runtime helpers and one shot table each; against their earlier versions they look the same frame for frame, and the montage draws a frame about four times faster. `mografy add <name> [folder]` copies one to build on. The Skill's new `examples.md` says what each one teaches.
- **One `mografy add` for films and helpers** — `mografy add` lists the reference films and the helpers together. `mografy add <film> [folder]` copies a film into your library; `mografy add <helper...> [project]` adds one or more helpers at once (`mografy add film music`). Installation ends by suggesting a few of them.
- **Layers in film units** — inside `layer`, `blurLayer` and `bloom`, shadow and filter lengths are now in film units like on the frame, so cards and glows keep their size on a Retina preview and in 4K exports. `TextStyle.family` accepts a CSS font stack.

### Changed

- **Skill** — `SKILL.md` starts with a quality floor for continuity and performance. New references: film architecture, performance, and output (aspect ratio and export, moved out of scene authoring). The Codex-only motion supplement is now the shared `motion-design.md`, with default taste (calm pacing, still holds, big type, one logo, sustained music). Walkthroughs use one film camera with a local zoom per card.
- **Scenes** — `setup` is optional.
- **cinema** — `crossfade` reuses one pooled buffer instead of creating a canvas per frame.

## 2026-10-24

### Fixed

- **Windows install** — `pnpm install` failed on Windows with `No projects matched the filters`, so no package was built and `sync:skills` then stopped on a missing `@mografy/core/dist/index.js`. pnpm runs scripts through `cmd` on Windows, which does not treat single quotes as quotes. The root `package.json` scripts (`build`, `typecheck`, `test`, `test:browser`, `test:compression`, `install:tool`) now use escaped double quotes, which work on macOS, Linux and Windows. Windows users who hit this: run `mografy update` (or `git pull --ff-only`), then `pnpm install`.
- **Windows install, part 2** — `sync:skills` then stopped with `Preserving an existing custom Claude entry: .claude\skills\mografy`. Git on Windows checks the repository's `.claude/skills/mografy` symlink out as a small text file unless symlinks are enabled. `sync:skills` now recognises that placeholder and leaves it as Git wrote it, so the checkout stays clean for `mografy update`; Claude still reads the Skill through the root `CLAUDE.md`. When the entry is missing on Windows it is recreated as a junction, which needs no administrator rights.
- **Windows `mografy` command** — `install-command` only printed a PowerShell function on Windows, so `mografy` was not found in a new window after installing. It now writes `mografy.cmd` into a writable folder already on `PATH` (`%APPDATA%\npm`, `PNPM_HOME` or `%LOCALAPPDATA%\Microsoft\WindowsApps`), which works in both cmd and PowerShell; the PowerShell function remains the fallback.
- **`mografy update` on Windows** — running `pnpm.cmd` failed with `spawn EINVAL` on current Node versions, which no longer start `.cmd` files without a shell. It now runs through the shell on Windows.
- **Windows checkouts stay clean after a build** — Git on Windows checks text files out with CRLF line endings, so `pnpm build` regenerated `packages/core/src/skill-text.ts` with different line endings and left it modified, after which `mografy update` refused to run ("Local changes found"). The generator now normalises the Skill Markdown to LF.
- **Windows file saves** — a virus scanner or the search indexer can hold a just-written file for a moment; saves into a project now retry briefly instead of failing with `EPERM`.
- **Windows project names** — a project named after a Windows device name (`CON`, `NUL`, `COM1`…) or ending in a dot now gets a folder name Windows can create.

## 2026-10-23

### Added

- **Motion helpers in `@mografy/runtime`** — scenes no longer need a copied kit for the basics. New easing curves `ease.outQuart`, `outQuint`, `inOutQuart` and `inOutSine`; eased time windows `at()` and `win()`; one spring that settles exactly on 1 at a set time, `spring(time, start, duration, bounce)`, and spring easing curves `springEase()` with the presets `springs.out / pop / camera / cursor`; follow-through `settle()`, `pulse()` for presses and flashes, and `stagger()`. The walkthrough extra now uses these, with identical frames.
- **One tempo for picture and music** — a scene can declare `meta.tempo = { bpm, beatsPerBar, offset }` and build its timing constants with `tempoGrid(tempo).onBar(n, k)`. `ctx.beat(time)` falls back to `meta.tempo` before the project has audio, and `mografy check` reports a tempo that differs from the `audio` settings in `mografy.json`.
- **Layer helpers** — `roundRect()`, `surface()` (soft two-layer elevation), `text()` / `measure()` with tracking and alpha, `riseWords()` (words rise into a mask) and `blurWords()` (words come into focus), with `separator: ''` for CJK copy. `ctx.draw` gains `linearGradient()`, `radialGradient()` and `conicGradient()`.
- **`mografy add <extra> [project]`** — copies an optional extra (cinema, cjk, three, music, walkthrough) into a project from this checkout, or from GitHub when `extras/` is missing; registers the CJK fonts in `mografy.json`, keeps files you changed unless `--force`, and prints the import line. `mografy add` lists them. Installation still contains only the sixteen built-in components.

### Documentation

- The scene-authoring reference has new **Randomness** (decide in `setup` with `ctx.random()`, use `ctx.noise()` only for per-frame variation), **Tempo and music**, **Time and motion helpers** and **Layer helpers** sections; the extra references use `mografy add`.

- **Product walkthrough films (optional extra)** — `extras/walkthrough/walkthrough.ts` turns an app's screens into a film: the agent looks at a screenshot of each step, redraws the real UI as a large, simplified card (the control being used and just enough context; everything else dropped or turned into skeleton bars, type about 1.5× larger), and films one action per shot. Each card grows out of the control that was just used, each card has its own camera that pushes in on that control, and a big cursor or a finger tap does the clicking. The kit covers cards, buttons, inputs with typing, per-character blur-in text, count-up numbers, check marks, toasts, a phone frame, spring curves, zoom-about-a-point cameras, a cursor that follows moving cameras, and a brand-colour fluid backdrop. The shared Skill's new `product-walkthrough.md` reference describes the workflow (collect a screenshot of each step, inventory each screen, approve a screenshot-versus-redraw sheet, then animate) and how to adapt it to product demos, feature tutorials, what's-new shorts, mobile app previews, social cut-downs and landing-page loops. `walkthrough-demo.ts` is a twelve-second tour. Nothing is installed: the file is copied into a project's `scenes/` only when it needs one.

### Changed

- **Faster exports that no longer run out of memory** — frames travel from the headless browser as a Blob, which removes a per-frame copy that Playwright kept until the export ended (long 1080p exports could run out of memory) and makes each upload about ten times faster. Sample mixing, glow and grain now run in two workers inside the page while the next frame is drawn, and reuse their buffers. A 1080p frame with 4 samples, linear mixing, glow and grain went from about 1.4 s to about 0.35 s in our test, with memory flat over long exports. The pixels are identical to before.
- **`MOGRAFY_CANVAS=gpu`** — optional switch that draws with GPU acceleration, to compare speed on your machine. The default `cpu` canvas reads frames back cheaply and gives the same pixels on every computer; `gpu` can be faster for blur- and shadow-heavy scenes but its edges may differ slightly.
- **Skill guidance is Markdown** — the Skill entrypoint and references now live in `packages/core/skill/` as Markdown files; the core build bundles them, and `guide.ts` only assembles them. Edit the Markdown, then run `pnpm build`.

## 2026-10-22

### Changed

- **`mografy update` gets you unstuck** — when `main` has lost its GitHub upstream, the updater links it to `origin/main` by itself and carries on. Every other stop now prints the exact commands to run: the changed files plus `git stash -u` for local changes, `git checkout main` and `git branch --set-upstream-to=origin/main main` for another branch or a detached HEAD, and `git remote add origin …` for a folder that is not connected to GitHub.

### Fixed

- **Security hardening** — the `mografy` command now uses a Mografy checkout around the current folder only when it was installed on this computer (`pnpm install` records it in `~/.mografy/trusted-checkouts`); a folder that only imitates one is ignored with a note. The headless export host refuses requests for other hosts or from other sites, Vite's hot-reload socket accepts only the same-origin player, and the player's static files are checked against the folder boundary. The README now says to open only projects you trust, because scene code runs with the editor's access.
- **Lighter editing sessions and presentation files** — the player runs each scene version in its own iframe and removes it when the next version is ready, so long sessions no longer keep every version's code, images and fonts in memory; the runtime also removes the fonts it added when a version closes. Presentation HTML embeds only the files the scene loads (plus fonts and music) instead of all of `assets/`. The file watcher relies on filesystem events and rescans every 10 seconds instead of every second, `.mografy/builds/` keeps the newest 16 builds, a missing player file returns 404 instead of the player page, and the export host refuses uploads over 512 MB.

## 2026-10-21

### Added

- **Presentations** — present a project live instead of playing it as a video. Slides come from the scene's shots: a scene lists them in `meta.shots` (`{ end, stop?, title? }`, from the storyboard) and each shot becomes a slide that waits on a settled frame; a scene without shots is one slide, and the timeline in Video mode marks where each slide stops with a triangle. A **Video / Present** switch at the top of the editor turns it into a slides view of the same scene: slide thumbnails on the left (the panel button hides them) and the stage, with a playback menu in the middle (previous, **Play** into the slide as the audience will see it, **Mute** the presentation music, next). ← / → move between slides. Titles, speaker notes and holds (hold the frame, or keep replaying the last seconds so idle motion continues) are written to `slides` in `mografy.json`; slides are never added by hand, only by marking shots. The sixteen built-in components cannot be presented: the switch explains why and stays in Video. **Start** opens the presentation page: it plays to the next stop and waits for you. A top bar (back to the editor, the slide's title, speaker view, full screen) and a bottom menu (previous, next, mute, slide progress) fade away while the mouse rests. → / Space / click advance, ← and a number then Enter jump straight to a slide, M mutes, F goes full screen, B blacks out the screen, P opens a speaker view with notes, the next slide and a timer, and Esc returns to the editor. Music fades out at each stop and back in on the next transition. The window follows live edits while you rehearse, and K locks the current version while you present. **Export HTML** writes one file, `renders/<name>-presentation.html`, and downloads it, with the scene, fonts, images and music embedded: open it in any browser and it presents the same way, offline (`mografy export --format html` from the terminal). Video exports ignore shots and `slides`. `mografy check` validates the shots and `mografy review` adds a sheet of every slide's stop frame. The Skill's new presentations reference tells Claude and Codex how to read a project and mark its shots.
- **Player hot reload** — in a source checkout, `mografy dev` serves the player from source through Vite, so changes to the player's own code appear in the open browser at once, keeping its state. `pnpm install` installs Vite as a development dependency of the player; without it (or with `MOGRAFY_HMR=0`) the player is served from the built `dist/` as before.
- **Contextual music (optional extra)** — `extras/music/score.py` generates a film's score from its context instead of cutting the animation to a found track. The agent writes `music.json` after the storyboard: sections with a mood (calm, warm, hopeful, playful, tech, tense, cosmic, epic) and an energy level or ramp, and hits on the exact seconds where something happens on screen (bursts, impacts, particles gathering or swirling, light sweeps, typing, the final chord). The generator synthesises matching music with Python and numpy, deterministically, plus a timeline image for checking that swells and impacts land on the picture. `rhythm: "flowing"` gives a smoother, sustained score and `texture: "particles"` adds a shimmer for particle pieces. When the timing changes, edit the cues and generate again. Nothing is installed: the script is copied into a project's `music-src/` only when it needs music, and the shared Skill's new `music.md` reference describes the workflow. `music-example.json` scores the twelve-second intro.
- **3D layers with Three.js (optional extra)** — `extras/three/three.ts` renders a Three.js scene as a layer inside a normal frame: 2D backgrounds before it, type after it. Build meshes, lights, materials and glTF / GLB models once in `setup` with `prepareStage`, then pose them from `time` in `renderFrame` with `stage`; helpers cover orbit cameras, studio reflections, model loading and canvas-drawn textures. It renders with WebGL in the player and in every export format. The Three.js r186 bundle (about 0.8 MB, MIT) is copied into a project's `assets/` only when it needs 3D, so installation and existing projects are unchanged. `three-demo.ts` is an eight-second tour, and the shared Skill's new `three-d.md` reference says when to use 3D and how to keep it deterministic.
- **Project style file** — a project can now fix its design and motion decisions in `style.md` at the project root: do and don't rules, motion character, palette, type and tempo choices, composition and reference stills. Values stay in the scene code, defined once and changed there. The shared Skill and storyboard guidance read it before planning or editing. They take precedence over the Skill's default design guidance but never over the scene contract, and the current request still wins. Agents record a decision there only when you state or approve it as lasting. The file is optional; installation and new projects are unchanged.

### Changed

- **Every project has slides, even unmarked ones** — `pnpm install` and `mografy update` now write slides into each of your projects whose scene lists no `meta.shots`: `slides.shots` in `mografy.json`, marked `"guessedFrom"` (`pnpm sync:slides` runs it on demand; bundled components and examples are left alone). A scene can also keep its shots there instead of in `meta`; the scene's own `meta.shots` still win. Present mode, the presentation page and the exported HTML use them, and the player guesses the same way for anything not written yet: from the shot table in `storyboards/storyboard.md` when it covers the whole scene, otherwise from where the picture changes, and waits on the stillest frame shortly before each shot ends. Existing projects need no hand edits; the slide list says the slides were guessed, `mografy check` reports the guess, and `mografy review` always writes the slides sheet. Shots marked by Claude or Codex still replace the guess.
- **Projects open paused at 0s** — opening a project, switching to another one or reloading the player no longer starts playback, in Video and Present alike: Video starts at 0s instead of the last playhead, Present shows the selected slide's stop frame, and nothing plays until you press Play or Space. Live edits to the open project still keep the playhead where it is.
- **The shared Skill keeps itself current** — `pnpm build` now ends with `pnpm sync:skills`, so `pnpm install`, `mografy update` and every build regenerate `.agents/skills/mografy` (and the Claude link and project pointers) from `guide.ts`, including new references such as `music.md`. `mografy dev` also checks on start whether the Skill's sources changed since the last sync, for example after a `git pull` without `pnpm install`, and regenerates it with one line of output. Custom notes in project guides are preserved as before; nothing to run by hand.

## 2026-10-20

### Fixed

- **The `mografy` command survives a moved or deleted checkout** — the launcher that `install-command` puts on PATH used to hard-code the folder it was installed from, so deleting or moving that copy (for example an old `~/Documents/mografy`) made every `mografy` command fail with a Node `MODULE_NOT_FOUND` stack trace. It now looks for Mografy each time it runs: inside any checkout it uses that checkout; outside one it uses the installed copy, and if that copy is gone it prints the one repair command. It uses `node` from PATH, so Node upgrades do not break it either. Existing launchers are replaced the next time `pnpm install`, `mografy update` or `node packages/cli/bin/mografy.js install-command` runs.
- **`mografy dev` only opens projects; the old starter is retired** — `dev` no longer offers to create a missing project, so a mistyped path or a terminal in another repository (for example the website's) can't leave an empty starter behind. A missing folder now fails and points to `mografy dev` (the player with the built-in animations, ready right after `pnpm install`). A relative path that isn't in the current folder but is a project in the Mografy installation (`mografy dev projects/<name>`) opens that project. `--yes` is deprecated and ignored. No starter project is needed to begin. The internal `mografy init` (used only by agents for a new animation, no longer in `--help` or the README) and the player's New project now create a blank project — an empty stage with one breathing dot — instead of the former 8-second "MOGRAFY" title scene. The component modules are still copied so scenes can import them. Built-in component projects are unchanged. `mografy help` is redesigned around the workflow (Start, Review and export, Manage) with the current product line and the teal brand mark on interactive terminals (`NO_COLOR` turns colour off).

- **Scene edits no longer get stuck behind a stalled scene** — work inside Chromium now has time limits: setup 30 s, the trial render 20 s, and each export, still or review frame 120 s. Previously an `await` in `setup` that never resolved (for example an image that never loads) or a loop in `renderFrame` that never ended blocked the project forever: every later edit waited silently, the player kept showing the old version and `mografy check` hung until the player was restarted. Now the scene error names the likely cause, the last working version keeps playing, and the next save is picked up normally.
- **Review no longer blocks live updates** — `mografy review` renders outside the project's write queue, so edits keep publishing while sheets render. Review compares against a video only when you pass `--video` or the player's last finished MP4/WebM export is of the current version. Before, any older `renders/<name>.mp4` was compared, decoding the video from the beginning for every sample. That gave meaningless PSNR and could hold up updates for a minute or more.
- **Bursts of saves collapse into one rebuild** — when several files change while a rebuild is running (multi-file edits, an extracted update archive), Mografy runs one follow-up rebuild with the latest files instead of a full compile and Chromium trial for every intermediate save.
- **Faster rebuilds with large assets** — fonts, images and audio are hashed once and reused until the file changes, instead of being reread on every scene save.
- **Playback resumes after a fix** — when `renderFrame` throws during playback, the player still pauses on that frame, and now resumes automatically once a fixed version loads. A player-side setup that never finishes is also limited to 30 s so later versions still appear.
- **`mografy check` uses the running player** — while a player serves the project, `check` asks it to rebuild from disk (new `POST /__mografy/check`) instead of starting a second Chromium, and the player shows the same result.
- **Chromium crash recovery** — a crashed or closed headless Chromium is relaunched for the next page instead of failing every later trial render.

## 2026-10-19

### Added

- **Codex motion-design guidance** — the existing shared `mografy` Skill now links to a Codex-only reference for visual concepts, type hierarchy, key poses, causal choreography, rhythm, continuity and review of actual rendered output. Small edits use only the relevant guidance. Claude keeps its existing workflow.
- **Motion-design example** — [`extras/motion-design.ts`](extras/motion-design.ts) and [rendered key poses](docs/motion-design/poses.png) demonstrate a continuous graphic handoff and a readable final hold. The authoring guidance remains generated from `packages/core/src/guide.ts`.

### Changed

- **Local visual-reference workflow** — private references connect actual frames and timed excerpts to specific design decisions, controlled comparisons and reconstruction practice. Human feedback is recorded for the relevant brief and kept in the local reference Skill. Disposable evaluation projects, comparison pages and test videos were removed after the useful guidance and still-image references were retained.

## 2026-10-18

### Added

- **WebM export** — VP9 video and optional Opus audio, available from the player and CLI with `--format webm`. Constant quality defaults to CRF 32, with Draft/Standard/High presets at 38/32/26. Both video formats support landscape/portrait sizes, Fit, effects, cancellation and completed-file playback. Size varies with scene complexity; CRF does not guarantee a byte budget.
- **Source updates** — `mografy update --check` checks the tracked upstream; `mografy update` fast-forwards a clean installation, installs/builds, synchronizes Skill guidance and restarts the active player on its original project/port. It waits for exports and rejects local changes, concurrent updates and diverged history. Older installations need the one-time manual update above.

## 2026-10-17

### Added

- **Camera and transitions extra** — [`extras/cinema/cinema.ts`](extras/cinema/cinema.ts)
  - Camera moves on photos or key art: push, pull, pan and tilt, never revealing an image edge (`plate`, `move`).
  - Transitions: crossfade, dip to colour, flash, iris, light slash, whip pan, and particle wipes with sakura petals, stars, circles or hearts (`crossfade`, `dipTo`, `flash`, `iris`, `slash`, `whip`, `particleWipe`).
  - Atmosphere: glow, drifting petals or snow, twinkling stars and light sweeps (`glow`, `drift`, `twinkle`, `lightSweep`).
  - [`cinema-demo.ts`](extras/cinema/cinema-demo.ts) is a fourteen-second tour of every transition.
- **Chinese and Japanese typography extra** — [`extras/cjk/cjk.ts`](extras/cjk/cjk.ts)
  - Vertical text (tategaki) with vertical punctuation and brackets, rotated long marks, small-kana placement, two-digit numbers set horizontally (10月17日), and column wrapping that follows kinsoku rules.
  - Horizontal CJK captions that wrap without punctuation at a line start and without splitting English words.
  - [`cjk-demo.ts`](extras/cjk/cjk-demo.ts) shows both.
- **CJK fonts** — [`extras/cjk/fonts/`](extras/cjk/fonts/): OFL-licensed Noto Sans CJK TC Medium and Noto Serif CJK TC Bold subsets covering kana, common Traditional Chinese, Japanese kanji and common Simplified characters.
- **Skill guidance** — new [camera and transitions](.agents/skills/mografy/references/camera-transitions.md) and [CJK typography](.agents/skills/mografy/references/cjk-typography.md) references. The agent fetches an extra on its own when a brief needs it, for example "make a video with sakura transitions" or "add vertical Japanese copy".

### Unchanged

- The project template, the sixteen built-in components, their thumbnails and the install and check commands.
