# The Mografy MCP tools

`npx mografy mcp` runs a local MCP server over stdio, so an agent can make and check films through tool calls instead of a shell. Connect it once:

```sh
claude mcp add mografy -- npx mografy mcp
codex mcp add mografy -- npx mografy mcp
```

Every tool takes `project`: an absolute folder, or a folder name from `list_projects`; it defaults to `MOGRAFY_PROJECT` or the current folder. While the player has the project open, the tools work through the player, so the user sees each change there; otherwise the server opens the project itself and rebuilds it from disk before each call.

## Tools

`list_projects` · `project_info` · `create_project` · `read_source` · `write_source` · `check` (`npx mografy check`) · `render_frame` · `review` (`npx mografy review`) · `open_player` (`npx mografy dev`) · `export` (`npx mografy export`) · `asset_import` · `timeline_read` · `timeline_edit` · `read_guide`: fourteen tools. Each tool's description in the client says what it takes; `read_guide` returns `SKILL.md` or any reference (`layers`, `editing`, `scene-authoring`, …) when the Skill is not installed for the host.

- `asset_import {path, name?}` copies a local video or sound into `assets/` (videos a browser cannot play everywhere become H.264 MP4) and returns its path, kind and length; it places nothing on the timeline.
- `timeline_read` lists what the editor does not show as well as what it does: the tracks, shots (shot layers in a film without its own layers), transitions (read only), layers, subtitles and their style, component parts, video and audio clips, the media in `assets/` and the total length.
- `timeline_edit` changes `scenes/timeline.json` in one all-or-nothing write (`dryRun: true` to preview): subtitles (`caption_*`; a film's subtitles are many `caption_add` ops in one call), video and audio clips (`video_*`, `audio_*`), tracks (`track_*`), shot ends and parts. The editor has no import, cut, track or layer controls (its rows are shots, the clips you add and the music; subtitles are listed on their shot), so video, audio and tracks are managed this way: `asset_import` → `timeline_read` → ask the person → `timeline_edit`. Its description lists every op; [layers.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/layers.md#shots-and-parts) and [editing.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/editing.md) say when to use them.

## How to work with them

- Read the guide first: when the host has not installed this Skill, call `read_guide` (no topic) before writing a scene, then the references its table names (`topic`: `taste`, `film`, `review`, `editing`, …). Read each once and remember it; when a detail slips, pass `section` (a heading's words) to get only that part.
- Change scenes with `write_source` even when you also have file access, when you want the change checked before it lands. Send each file whole.
- After every `write_source`, run `check` and fix its warnings; before delivery run `check` with `motion: true` and `review`, and look at every sheet it returns.
- Never send `scenes/timeline.json` through `write_source`: it holds the user's edits (see [layers.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/layers.md)); change it only with `timeline_edit`. `mografy.json` is settings, not source.
- `export` blocks until the file is written and reports progress; cancelling the call cancels the export. A launch film that fails a gate is not exported ([launch-blueprints.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/launch-blueprints.md#what-the-checks-do-not-see)): fix what it names.
