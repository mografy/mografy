# Contextual music

[score.py](https://github.com/mografy/mografy/blob/main/extras/music/score.py) generates a film's score from its context. Instead of finding a track and cutting the animation to it, the agent describes what each part of the film needs in a cue file, `music.json`, and the generator synthesises music that follows it: sections with a mood and an energy level, and hits on the exact seconds where something happens on screen. When the animation's timing changes, update the cues and generate again; the music stays in sync. [music-example.json](https://github.com/mografy/mografy/blob/main/extras/music/music-example.json) scores the twelve-second intro.

## When to use it

Use it when the user wants music and has none, or asks for music that fits the film: product intros, logo stings, explainers, and abstract or particle pieces where atmosphere, rhythm and hits matter more than a memorable melody. If the user supplies a track, use theirs and align the scene to `ctx.beat(time)` instead. For a song with vocals or a strong hook, write the same cues as a text brief for an external music tool or library search, and use the generator only as a placeholder.

## Add to a project

The generator is an optional extra, not part of the installed template. It needs Python 3 with numpy (`pip install numpy`; Mografy installs no Python packages); MP3 output uses ffmpeg, and the timeline image uses Pillow. If the project already has `music-src/score.py`, reuse it. Otherwise add it:

```sh
npx mografy add music projects/<name>
```

`add` keeps any project file you changed (`--force` replaces it); [extras.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/extras.md#adding-one) covers where it copies from. It copies `music-src/score.py` and, when the project has none, an example `music-src/music.json` to rewrite for this film. Without the `mografy` command, download the same files from `https://raw.githubusercontent.com/mografy/mografy/main/extras/music/`.

`music-src/` is outside `scenes/` and `assets/`: the scene never imports it, and only the generated audio file goes in `assets/`.

## Default taste

Unless the project's `style.md` or the user says otherwise:

- Prefer sustained, flowing music (`rhythm: "flowing"`): long pads, slow strings, one long bass note per bar. Avoid busy, fragmented patterns, and anything struck or plucked: a piano only when the person asks for one (`lead: "piano"`).
- Avoid sharp, high, piercing sounds: no `sparkle`, `ticks` or `pop` hits, and no bell leads. Mark events with soft `whoosh`, `sweep`, `gather` and low `impact` hits instead.
- Use few hits, on the moments that change the story, and let the score breathe under reading holds.

## Workflow

1. **Storyboard first.** Write the cues after the shot plan (or after reading an existing scene), so every time comes from the actual animation. For a finished scene, read its source for the real transition and event times rather than the storyboard's approximations.
2. **Write `music-src/music.json`.** One section per shot or phase; choose its mood and energy from the shot's purpose. Add one hit for every on-screen event the audience should hear, at the scene's exact second, with a `note` naming the event. Put the main changes on bar starts where the scene allows it.
3. **Generate:** `python3 music-src/score.py music-src/music.json assets/music.mp3 --timeline storyboards/music-timeline.png`. The output is deterministic for the same cues and seed.
4. **Connect it** in `mografy.json` so the player, `ctx.beat(time)` and exports use it. Copy `bpm`, `offset` and `beatsPerBar` from the cues:

```json
"audio": { "path": "assets/music.mp3", "bpm": 120, "offset": 0, "beatsPerBar": 4, "gain": 1 }
```

5. **Check the timeline image.** Each section is a block whose colour is its mood and height its energy; white lines are hits; the waveform is underneath. Confirm that swells and impacts land on the hit lines and that the loudest passages match the film's climax. You cannot hear the result: say so, and ask the user to listen with the animation in the player.
6. **Iterate from the cues, never the audio file.** When the user says it is too busy, too dark or too loud, or when the scene's timing changes, edit `music.json` and regenerate. Keep the previous audio file under a new name if the user may want to compare.

## Grid

Anchor the bar line on the film's biggest moment, then pick the tempo so that the other key moments land on downbeats too: set `offset` so that a bar starts on the moment, try tempos around the mood's (90–125 for most films), and keep the one where the reveal, the moment and the logo all fall on a bar or its third beat. Give `bpm`, `offset` and `beatsPerBar` to `meta.tempo`, the cues and `mografy.json` alike, and build the shot ends from `tempoGrid` ([scene-authoring.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/scene-authoring.md#tempo-and-music)). A film planned on a pulse without music ([story.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/story.md)) already has its grid: 0.5 s is 120 BPM.

## Cue file

| Field | Meaning |
| --- | --- |
| `duration`, `bpm`, `beatsPerBar`, `offset` | Length and beat grid; keep them equal to the scene duration and `mografy.json` audio settings. |
| `key`, `mode` | `C` … `B`; `major` or `minor`. One chord per bar. |
| `mood` | Default mood for sections that do not set one. |
| `rhythm` | `flowing` (default): half notes on strings, one long bass note per bar, soft bells for ticks. `pulse`: beat pulses and eighth or sixteenth arpeggios, only when the person wants a driving beat. |
| `lead` | The instrument of the pattern: `strings`, `piano`, `pluck` or `bell`. Unset: strings in `flowing`, the mood's own in `pulse`. A section can set its own. Only a film-wide `piano` also strikes the bursts and the last chord; otherwise they are soft chords. |
| `beat` | 0–1: a soft low heartbeat on every beat, no click and nothing high. A launch film takes 0.35–0.8 and none under the question and the name. A section can set its own. |
| `texture` | `particles` adds a shimmer of tiny grains on the chord tones, denser with energy. A section can set its own. |
| `seed` | Fixes the random choices. |
| `sections[]` | `name`, `start`, `end`, `mood`, `energy`, `texture?`, `note`. |
| `hits[]` | `at`, `kind`, `strength?` (1 is normal), kind-specific fields, `note`. |

**Energy** is 0–1, or `[from, to]` for a ramp across the section. Below 0.3 there is only a pad and a sparse motif; from 0.3 bass and a quarter-note pattern enter; from 0.5 eighths and from 0.75 sixteenths in `pulse` with a plucked or struck lead (`flowing` and strings stay slow and grow louder and brighter).

**Moods:** `calm`, `warm`, `hopeful`, `playful`, `tech`, `tense` (minor harmony), `cosmic`, `epic`. Each sets register, pad brightness and reverb, and in `pulse` the lead (strings; pluck for `playful` and `tech`, bell for `cosmic`).

| Hit | Use for | Fields |
| --- | --- | --- |
| `pop` | Something appears | |
| `burst` | A burst or big transition; includes a riser | `build` (seconds, default 1.5) |
| `impact` | A collision or collapse | `build` (default 0) |
| `gather` | Scattered elements converge on `at` | `length` |
| `swirl` | Elements stream round or morph | `length` |
| `sweep` | A light or wipe crosses the frame | `length` |
| `whoosh` | A camera move or cut | `length` |
| `swell` | Air and the low chord drawn in, ending on `at`: the second before the moment | `length` |
| `fall` | Something drops | |
| `sparkle` | Highlights, small reveals | `count`, `every` |
| `ticks` | Typing, letters landing one by one | `count`, `every` |
| `resolve` | The final chord; only its ring-out follows | |

The rhythm drops out for half a second before each `burst` and `impact`, so they land with more weight. Use few hits: one per event the audience should notice, not one per moving element.
