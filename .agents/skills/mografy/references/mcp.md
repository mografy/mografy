# The Mografy MCP tools

`npx mografy mcp` runs a local MCP server over stdio, so an agent can make and check films through tool calls instead of a shell. Connect it once:

```sh
claude mcp add mografy -- npx mografy mcp
codex mcp add mografy -- npx mografy mcp
```

Every tool takes `project`: an absolute folder, or a folder name from `list_projects`; it defaults to `MOGRAFY_PROJECT` or the current folder. While the player has the project open, the tools work through the player, so the user sees each change there; otherwise the server opens the project itself and rebuilds it from disk before each call.

## Tools

`list_projects` · `project_info` · `create_project` · `read_source` · `write_source` · `check` (`npx mografy check`) · `render_frame` · `review` (`npx mografy review`) · `open_player` (`npx mografy dev`) · `export` (`npx mografy export`) · `timeline_read` · `timeline_edit` · `read_guide`. Each tool's description in the client says what it takes; `read_guide` returns `SKILL.md` or any reference (`layers`, `video`, `scene-authoring`, …) when the Skill is not installed for the host.

- `timeline_read` lists tracks (with `v1`'s `under`), shot markers, layers with their times, segments (with label colours), rows folded out of the list, component parts (built-in components placed in the editor), video clips, the media in `assets/` (with video lengths) and the total length; `timeline_edit` applies segment (`segment_colour` for a label colour), shot marker (`shot_set`), fold out of the list (`shy_set`, 從清單收起; rows still draw), part (`part_delete`: a component and its own segment; ask first), video (`video_add`, `video_split`, `video_move`, `video_trim`, `video_delete`, `video_volume`), audio (`audio_add`, `audio_split`, `audio_move`, `audio_trim`, `audio_delete`, `audio_volume`) and track ops (`track_add`, `track_delete`, `track_reorder`, `track_set` with `hidden`, `muted`, `locked`, `layout`, and `under` on `v1`: the layers drawn under the video) to `scenes/timeline.json` all or nothing (`dryRun: true` to preview). See [layers.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/layers.md#segments) and [video.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/video.md).

## How to work with them

- Read the guide first: when the host has not installed this Skill, call `read_guide` (no topic) before writing a scene, then the references its table names.
- Change scenes with `write_source` even when you also have file access, when you want the change checked before it lands. Send each file whole.
- After every `write_source`, run `check` and fix its warnings; before delivery run `check` with `motion: true` and `review`, and look at every sheet it returns.
- Never send `scenes/timeline.json` through `write_source`: it holds the user's edits from the editor (see [layers.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/layers.md)); change it only with `timeline_edit`. `mografy.json` is settings, not source.
- `export` blocks until the file is written and reports progress; cancelling the call cancels the export.
