# Editing and compositing

Footage, sound and subtitles on the film's timeline: what to cut, how footage and animation share the frame, and when to stop and ask. Mografy places video and sound from `assets/`, makes simple cuts (split, trim, delete, volume, track order) and holds the film's subtitles. It is not a full video editor: the editor has no import, cut or track controls, so you do the editing with the MCP's `timeline_edit`, and each clip shows in the editor as a row of its own. Never write `scenes/timeline.json` by hand.

## You cannot see or hear the footage

You do not know what a video shows or says. Never guess a cut point from a file name, its length or a thumbnail; get the times from the person and repeat them back. Never transcribe, and never make subtitles or a 逐字稿 from the speech: no Whisper or other speech-to-text, no audio analysis. Subtitles come from words someone wrote.

## Confirm points

Stop and wait for the person's yes at these four points only. One yes can cover several: what they approved at ① needs no second question at ②, only the change lines.

| # | When | Show |
| --- | --- | --- |
| ① | After the idea and board, before building (SKILL.md step 4) | The idea, the shot table, which footage and sound go where, in what order, and how footage and animation share the frame |
| ② | Before any cut of footage or sound: split, trim, delete, move, reorder tracks | The `timeline_edit` `dryRun` change lines, with the times in seconds repeated back |
| ③ | Before a compositing choice that changes the look: switching layout, a picture-in-picture position, text over footage, covering part of the picture | One `render_frame` still and a sentence on why |
| ④ | Before deleting a file in `assets/`, or moving subtitles a scene draws itself into `captions` | The list of what will be deleted or moved |

No question needed for: timing inside what was approved, scene code, fixes from review, and adding subtitles from text the person gave you (one call, undone with one ⌘Z).

## Cutting

- **Cut on a reason**: on an action, on a beat, or at a sentence end the person names.
- **Let footage breathe**: a clip that carries speech or a demo runs as long as its content; trim heads and tails, not the middle, unless the person names the cut.
- **One rhythm**: shot lengths follow the music's bars or the speech; within a section they stay similar, and a change of length marks a new section.
- **Still ends**: keep about 0.3–0.5 s of steady picture where a clip meets animation, so the handoff does not start mid-motion.
- **Music**: cuts land on bars (`tempoGrid`); a cut between bars needs a reason in the picture.

## Footage and animation in one frame

Pick one layout per section and keep it:

1. **Animation over footage**: footage on `v1`, full frame; the scene draws above it and leaves the subject's face or the product clear.
2. **Picture-in-picture**: footage on an overlay track with `layout` (`tl`, `tr`, `bl`, `br`), the same corner and size for the whole section, inside the safe margins.
3. **Footage framed by the scene**: the scene's background layers drawn under `v1` (`under`), so the scene frames the footage like a screen.

Text over footage sits on a band, a dimmed or blurred region, or a calm part of the picture; never over faces, moving detail or busy texture. Bad: the picture-in-picture box changes corner and size every shot.

## Steps

1. Get the file into `assets/`, only the ones the film will use: `asset_import {path}` with the absolute path the person gives you (a file already in `assets/` needs it only when it is not an H.264 MP4). It copies without overwriting, converts what a browser cannot play everywhere (`.mov`, HEVC, WebM, …) to H.264 MP4, returns the path, kind and length, and places nothing.
2. `timeline_read`: tracks top to bottom, shots, transitions (read only), layers, subtitles and their style, audio and video clips with file ranges and timeline times, the media in `assets/` with each video's length, the total length. Ids: video clips `c1`, …, audio clips `au1`, …, subtitles `t1`, …, tracks `v1` (base video), `v2`, …, `a1`, `m1`. When a video's length cannot be read, give `to` yourself.
3. Propose what to place and cut (confirm ①, or ask for the times).
4. `timeline_edit` with `dryRun: true`, show the change lines (confirm ②), then the same ops without `dryRun`.
5. `timeline_read` again and tell the person what changed: clip ids, new times, anything that moved.

## Ops

| Op | Does |
| --- | --- |
| `video_add {file, start, from?, to?, volume?, track?}` | Place `from`–`to` (seconds into the file; default the whole file) at timeline `start`; track defaults to `v1` |
| `video_split {id, at}` | Cut a clip in two at timeline second `at`; the second half gets a new id |
| `video_move {id, start}` | Move a clip; it may not overlap another clip on its track |
| `video_trim {id, edge: "in" \| "out", to}` | Move the clip's start or end to timeline second `to`, never before the file's beginning |
| `video_delete {id, ripple?}` | Remove a clip; later clips on its track close the gap unless `ripple: false` (the editor's Delete leaves the gap) |
| `video_volume {id, volume}` | 0 (silent) to 1 |
| `audio_add {file, start, from?, to?, volume?, track?}` | A sound from `assets/` (mp3, wav, m4a, aac, …) on an audio track, default `a1`; same rules as `video_add` |
| `audio_split`, `audio_trim`, `audio_delete`, `audio_volume` | As the video ops, for `au1`, `au2`, … |
| `audio_move {id, start, track?}` | Move an audio clip in time or onto another audio track |
| `track_add {kind, name?}` | Add a video, audio or animation track; a new video track goes directly above `v1` |
| `track_delete {id, confirm?}` | Remove a track; one holding clips needs `confirm: true` after the person agrees |
| `track_reorder {id, index}` | 0 = top, drawn in front; audio tracks stay at the bottom, `v1` below the other video tracks |
| `track_set {id, hidden?, muted?, locked?, layout?, under?}` | Hide, mute, lock; `layout` (`full`, `tl`, `tr`, `bl`, `br`) for an overlay track; `under` (v1 only) lists the scene layers drawn under the video (`[]`: none) |
| `caption_add {text, in, out}` · `caption_set {id, text?, in?, out?}` · `caption_split {id, at, text?}` · `caption_delete {id}` · `caption_style {position?, background?, lines?}` | Subtitles, below |

Clips on one track never overlap, times are never negative, a clip lasts at least one frame. A locked track rejects every edit; unlock it only when the person says so. The ops in one call run in order and all must pass, or nothing changes. To cut out a middle part: split at both points, `timeline_read` for the new ids, delete the middle clip.

## Tracks

Tracks are yours to manage. `v1` is the base video and always the lowest video track; every other video track is an overlay above it, and only overlays take a `layout`. Drawing order, bottom to top: the scene's background layers (`under`; unset, the bottom layer when it lasts the whole film), the video tracks below the animation track (v1 first), the rest of the scene, then the video tracks above the animation track. The first animation track holds the scene (hidden, it hides the scene); hidden tracks draw nothing.

Music for the whole film is `audio` in `mografy.json` ([music.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/music.md)) on the bottom audio track (muted, it silences the music). Other sounds (effects, a voice-over the person supplies) are audio clips; a new audio track goes above the bottom one. Exports mix the music, the clips' sound and the audio clips, each at its volume.

## Subtitles

Every subtitle is in `captions` in `scenes/timeline.json` (`{ id, text, in, out }`), drawn over everything in one film-wide `captionStyle` (`position` bottom or top, `background` band or outline, `lines` 1 or 2; every film uses one type size, scaled to the frame, and an old `size` is ignored), the same in the player and every export. The editor has no subtitle row: each subtitle belongs to the shot its `in` falls in, and each shot marker counts its subtitles. The shot's panel lists them, where the person edits the text in place, deletes a line or types a new one (＋ 加字幕 or T types one into the shot at the playhead); a film without shots lists them on its own panel. Their times change only through `timeline_edit`, and the one style sits under each shot's list, applying to every shot (on the film's panel when the film has no shots).

- **You add them, where they say something**: once the film is built, go through the shots and add a subtitle with `caption_add`, without waiting to be asked, to each shot whose point is not already in words on screen. Skip a shot whose headline, typed line or interface says it (a subtitle that repeats it makes the viewer read twice), a shot of 1 s or less, and the logo. Footage with speech is the exception: every sentence the person gives you gets one. Say which shots you left without.
- Write them from the script, the scene's own text or text the person pastes; with none, ask. Once the person edits them, they are the person's words.
- Add a film's subtitles in one `timeline_edit` call, one `caption_add` per subtitle. Take the times from the script or the shots, and **keep each subtitle inside one shot**: a sentence that crosses a cut becomes two subtitles. When you move a shot's end, check the subtitles around it.
- One sentence or phrase each, held long enough to read ([taste.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/taste.md) rule 1), within `captionStyle.lines`. A subtitle fades in and out over 0.15 s inside its own times by itself, and gives way to the next at once when they touch: draw no fade for it. `check --motion` does not count subtitles as movement in a hold.
- Fix one with `caption_set`, `caption_split` or `caption_delete`; change the look of all with `caption_style`; never style one alone. Show the `dryRun` lines before writing a batch over subtitles the person already has.
- Scenes never draw subtitles and declare no `role: 'subtitle'` params. An older film that does shows both once `captions` exist: move them only with the person's yes (confirm ④), by reading each text and time from the scene, adding them in one call, then removing the scene's own drawing with `write_source` and checking that each shows once.
