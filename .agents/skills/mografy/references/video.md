# Simple video editing

Mografy can place video and sound files from the project's `assets/` on the film's timeline and make simple cuts: split, trim, delete, volume, and the order of tracks; it also holds the film's subtitles on one row. It is not a full video editor, and the editor has no import or cut controls: you do the editing with the MCP's `timeline_edit`, and each clip shows in the editor as a row of its own. The clips live in `scenes/timeline.json` `video` (`{ id, file: "assets/<name>", from, to, start, volume, track }`: seconds `from`–`to` of the file play at `start` on the timeline) and the rows in `tracks` (`{ id, kind: "video" | "audio" | "anim", name, order, hidden?, muted?, locked?, layout?, under? }`). You edit them only with `timeline_edit`, never by writing the file.

## You cannot see or hear the video

You do not know what a video shows or says. Before you split, trim or delete, **ask the person which part to cut**, in timeline seconds or as "from 0:12 to 0:18 of talk.mp4", and repeat the times back before you apply them. Never guess cut points from a file name, its length or a thumbnail.

Never transcribe, and never make subtitles, captions or a 逐字稿 from the speech: no Whisper or any other speech-to-text, no audio analysis. Subtitles come from words someone wrote ([Subtitles](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/video.md#subtitles)).

## Steps

1. Get the file into `assets/`, only the ones the film will use (no folders of candidates; ask before deleting one that ends up unused): call `asset_import {path}` with the absolute path the person gives you (a file they already put in `assets/` needs it only when it is not an H.264 MP4). It copies the file without overwriting an existing one and converts a video a browser cannot play everywhere (`.mov`, HEVC, WebM, …) to H.264 MP4; it returns the `assets/` path, the kind and the length, and places nothing on the timeline.
2. `timeline_read`: tracks top to bottom, shot markers, transitions (read only), layers, subtitles with their style, audio clips, clips with their file ranges and timeline times, the files in `assets/` with each video's length, the total length. Ids are short and stable: video clips `c1`, `c2`, …, audio clips `au1`, …, subtitles `t1`, …, tracks `v1` (the base video), `v2`, …, `a1`, `m1`. When a video's length cannot be read, `timeline_read` says so; then give `to` yourself.
3. Ask the person what to place and what to cut, in seconds.
4. `timeline_edit` with `dryRun: true`, show the person the change lines, then the same ops without `dryRun`.
5. `timeline_read` again, and tell the person what changed (clip ids, new times, anything that moved).

## Ops

| Op | Does |
| --- | --- |
| `video_add {file, start, from?, to?, volume?, track?}` | Place `from`–`to` (seconds into the file; `from` defaults to 0, `to` to the end of the file) at timeline `start`; track defaults to `v1` |
| `video_split {id, at}` | Cut a clip in two at timeline second `at`; the second half gets a new id |
| `video_move {id, start}` | Move a clip to start at timeline second `start`; it may not overlap another clip on its track |
| `video_trim {id, edge: "in" \| "out", to}` | Move the clip's start or end to timeline second `to`; the start cannot go before the file's beginning |
| `video_delete {id, ripple?}` | Remove a clip; by default later clips on its track move up to close the gap (`ripple: false` leaves a gap, as the editor's Delete does) |
| `video_volume {id, volume}` | 0 (silent) to 1 |
| `audio_add {file, start, from?, to?, volume?, track?}` | Place a sound file from `assets/` (mp3, wav, m4a, aac, …) on an audio track; track defaults to `a1`. The same rules as `video_add` |
| `audio_split`, `audio_trim`, `audio_delete`, `audio_volume` | As the video ops, for audio clips (`au1`, `au2`, …) |
| `audio_move {id, start, track?}` | Move an audio clip in time, or onto another audio track |
| `track_add {kind, name?}` | Add a video, audio or animation track; a new video track goes directly above `v1` |
| `track_delete {id, confirm?}` | Remove a track; one that holds clips needs `confirm: true` after the person agrees |
| `track_reorder {id, index}` | Move a track (0 = top, drawn in front); audio tracks always stay at the bottom, and `v1` below the other video tracks |
| `track_set {id, hidden?, muted?, locked?, layout?, under?}` | Hide, mute or lock a track; `layout` places an overlay video track over `v1`: the full frame or a picture-in-picture corner (`full`, `tl`, `tr`, `bl`, `br`); `under` (v1 only) lists the scene layers drawn under the video, its background (`[]`: none) |

Clips on one track never overlap, times are never negative, and a clip is at least one frame long. A locked track rejects every edit: unlock it (`track_set {locked: false}`) only when the person says so. The ops in one call run in order and all must pass, or nothing changes. To cut out a middle part, split at both cut points, read the new clip ids with `timeline_read`, then delete the middle clip (ripple closes the gap).

Tracks are yours to manage: the editor has no track controls and only shows the video and audio clips you add, as rows of their own. Add, reorder and lay out tracks (`track_add`, `track_reorder`, `track_set` with `layout` for picture-in-picture and `under` on `v1`) with `timeline_edit`. When the person deletes a clip in the editor, later clips do not move; `video_delete` and `audio_delete` close the gap by default, so pass `ripple: false` to leave it as the editor would.

`v1` is the base video and always the lowest video track; every other video track is an overlay drawn above it, and only overlays take a `layout`.

Music for the whole film stays `audio` in `mografy.json` ([music.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/music.md)) and plays on the bottom audio track; video clips go on video tracks, and other sounds (effects, a voice-over the person supplies) are audio clips in `scenes/timeline.json` `audio` (`{ id, file, from, to, start, volume, track }`) on audio tracks. A new audio track goes above the bottom one. Exports mix the music, the video clips' sound and the audio clips, each at its own volume; a muted audio track is silent.

## Subtitles

Every subtitle of the film is in `captions` in `scenes/timeline.json`, drawn in one film-wide style. The editor has no subtitle row: it groups each subtitle under the shot it starts in, and the person edits the wording by selecting that shot ([layers.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/layers.md#subtitles)).

- Write the words from the script, the scene's own text, or text the person pastes. If there is none, ask for it. Never derive them from the speech.
- Add a film's subtitles in one `timeline_edit` call with one `caption_add {text, in, out}` op per subtitle. The call is one write, so the person undoes it with one ⌘Z in the editor. Take the times from the script or the shots (`timeline_read` lists their times) and keep each subtitle inside one shot: split a sentence that crosses a cut into one subtitle per shot. When the timing is unclear, ask the person first.
- Keep each subtitle to one sentence or phrase on screen long enough to read (the hold times in [taste.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/taste.md)), and inside `captionStyle.lines` lines.
- Fix one subtitle with `caption_set`, `caption_split` or `caption_delete`; change the look for all of them with `caption_style` (`position`, `size`, `background`, `lines`). There is one style; never style a single subtitle.
- Show the person the `dryRun` change lines before writing a batch over subtitles they already have.

## How tracks draw

Bottom to top: the scene's background layers (v1's `under`; unset, the bottom layer when it lasts the whole film), then the video tracks below the animation track (v1 first), then the rest of the scene's layers, then the video tracks listed above the animation track. A hidden track draws nothing and a muted one is silent. The first animation track holds the scene's layers, which the editor does not show as rows (hidden, it hides every layer) and the first audio track holds the music (muted, it silences the music); further animation and audio tracks are empty rows in the editor.
