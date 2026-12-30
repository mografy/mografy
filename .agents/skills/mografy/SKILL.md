---
name: mografy
description: Make, edit, review and export Mografy Canvas animations (projects with mografy.json), plan their storyboards and scores, and compress exported videos with the bundled Python helper; also develop the Mografy repository. Use when a folder has mografy.json, the Mografy MCP tools are connected, or the user asks for a motion graphic, product demo from screenshots, how-to or tutorial clips, teaser, logo reveal, explainer, paper theatre (紙劇場、紙偶、定格), or social video, or says 做動畫、動態影片、宣傳片、產品示範、操作教學動畫、分鏡、配樂、剪輯、合成、字幕、時間軸、設計系統、匯出 MP4、壓縮影片.
---

# Mografy

Mografy films are TypeScript scene modules drawn on a Canvas as a pure function of time, previewed in the Mografy player and exported to video, Lottie or SVGA. The person shapes a film by talking to you; the editor shows shots (with their subtitles), the clips you place and the music, never the scene's layers. The Keyframes panel in its left rail holds a second version of a shot, made of layers and keyframes the person edits by hand ([layers.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/layers.md#the-keyframes-panel)).

**Read once, remember.** Read each reference the route table names once per conversation and keep it in mind; never re-read it, and read nothing the job does not name. When a detail slips, fetch only its section (`read_guide` with `section`). The film's memory is the **Status** at the top of `storyboards/storyboard.md` ([film.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/film.md#4-status-and-stylemd-where-the-work-is-remembered)): update it at each confirm and after each build step; after a context reset read it and `style.md` first.

Precedence: the person's request, then the project's `style.md`, then a local skill ending in `-ref` under `.agents/skills/` (read its `SKILL.md` after this one), then [taste.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/taste.md). Nothing overrides **Never**.

Terms: **shot** `S01`, `S02`, … one idea per row of the shot table; **beat table** `beats([...])`, the one source of shot times; **handoff** the object one shot ends on and the next starts from; **hold** time when nothing moves.

## Steps for a new film

1. **Read the project**: `mografy.json`, the scene and its imports, `scenes/timeline.json`, `style.md`, `assets/`, the Status.
2. **Idea**: one sentence naming the visual thing that travels through every shot and causes each change ([film.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/film.md)). Start from the closest reference film ([examples.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/examples.md); for a product UI the `stage-*` table in ui-stage.md replaces it): add it with `npx mografy add <name>`, read only its `scenes/main.ts` and `style.md`, and keep its kit (use a kit through its documented API, not its source).
3. **Board first**: write the idea and tokens to `style.md` now (not after the build), then the shot table (each shot with its job, what the viewer sees and its Done check, [story.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/story.md)), `storyboard.html` and one PNG per shot's key frame ([film.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/film.md#3-board-first)), checked against [taste.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/taste.md). A launch film's board is the one its route row names instead (no HTML or PNGs).
4. **Confirm ①**: show the board (PNGs and HTML, or a launch film's reasoning and shots) and the idea, with any editing or compositing choice (which footage, its order, what sits over what). Revise the board until the person is satisfied. Nothing outside `storyboards/` is made before their yes; a board-only request ends here.
5. **Build**: one world, one `cameraPath`, one beat table ([film.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/film.md#5-structure-one-world-one-camera-one-table), [scene-authoring.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/scene-authoring.md)). Bring in only what the film uses. Then add subtitles yourself to the shots whose point is not already in words on screen ([editing.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/editing.md#subtitles)).
6. **Review**: `check --motion`, then `review`, then look at every PNG ([review.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/review.md)). Fix and look again.
7. **Deliver**: say what you checked and what you could not. Export only when asked.

A fix or tweak skips 2–4: change the scene, then step 6. Footage, sound and subtitles follow [editing.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/editing.md) and its confirm points ②–④.

## Route

| Job | Read |
| --- | --- |
| New film or redesign | taste, [story](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/story.md), film, review; scene-authoring's sections as you need them |
| Launch film, product ad, concept or brand film, 15–70 s (發表片、產品廣告、概念片、品牌形象片) | [launch-blueprints.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/launch-blueprints.md), then only the one to three blueprints you study (one line each there); the craft of any shot: [launch-film.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/launch-film.md). Its board is the reasoning, the sections and the chosen shots (no PNGs) |
| Fix or tweak: copy, one timing, an asset | scene-authoring, review |
| Product promo, UI loop or hero: 4–12 s, one to three actions (產品宣傳片、假介面、UI 動畫) | New film's row + [ui-stage.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/ui-stage.md), [ux.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/ux.md); start from the closest `stage-*` film |
| Demo, what's new or mobile preview through several screens (產品示範) | New film's row + [product-walkthrough.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/product-walkthrough.md), [ux.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/ux.md) |
| How-to or tutorial clips (操作教學、新手引導) | the above + [how-to-film.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/how-to-film.md) |
| Social video from standard beats (hook, end card) | [templates.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/templates.md) |
| Video, sound, subtitles, cuts, tracks (剪輯、合成、字幕、音訊) | [editing.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/editing.md) |
| Adjust a part (圖層), colours the person swapped, `timeline.json` | [layers.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/layers.md) |
| An extra: camera on stills, CJK, 3D, data, p5, glass, music, components | [extras.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/extras.md), then the file it names |
| Paper theatre (紙劇場), logo sting, intro | [examples.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/examples.md), [intro.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/intro.md) |
| Aspect ratio, export, file too large, put the film on a web page (交付、放進網頁) | [output.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/output.md), [video-compression.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/video-compression.md) |
| Choppy or slow (卡、掉幀) | [performance.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/performance.md) |
| Install, folders, environment | [configuration.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/configuration.md) |
| Changing Mografy itself | [project.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/project.md) |

Tools: the `mografy` command, or the Mografy MCP tools when connected ([mcp.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/mcp.md)); both act on the same project and show changes in an open player.

## Never

- Put animation in `mografy.json`, or write `scenes/timeline.json` or `colors` by hand (`timeline_edit` only), or touch `scenes/keyframes.json` and `scenes/keyframes/` unasked; rename or remove a layer id that has edits.
- Read a clock, keep state between frames, use unseeded randomness, GSAP, SVG scene layers or resvg.
- Set `ctx.filter` around many draws or create a canvas per frame; use `blurLayer`, `blurText`, `bloom`, `layer`, `buffer`.
- Bring in media, extras, components or files the film does not use; delete a person's asset without asking.
- Model a real object in 3D yourself: find a CC0 or CC-BY model on the web, convert it and list its credit ([three-d.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/three-d.md#models-come-from-the-web-not-from-you)); if none fits, ask the person.
- Transcribe speech or derive subtitles from audio; draw subtitles in the scene; let a subtitle cross a cut.
- Cut footage, reorder clips or change what sits over what without the person's yes.
- Operate the person's site or account unless they asked and gave a test account ([how-to-film.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/how-to-film.md)); show real customer data or a working private link.
- Copy another brand's copy, marks or music, or edit the films in `examples/` (copy one into `projects/` with `npx mografy add`).
- Fit a landscape scene into 9:16: a portrait film is authored natively at 1080 × 1920; orientation icons and Fit belong only to export.
- Export or overwrite `renders/` unless asked; use `--despite-gates` or the editor's "Export it as it is" unless the person asked for the file as it is.
