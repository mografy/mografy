# blueprint-tool

A launch film made by filling in the `TOOL` blueprint: 44.9 s, 18 shots, night and day, 16:9, silent, 30 fps. Rotamo is a rota tool for cafés; it does not exist.

```sh
npx mografy dev ./blueprint-tool
npx mografy check ./blueprint-tool --motion
npx mografy add projects/ blueprint-tool   # a copy to refill with your own product
```

- `scenes/content.ts` is the whole film: brand, colours, screens and lines. It is the only file to change.
- `scenes/blueprints.ts` (the shot tables), `shots.ts`, `screens.ts` and `launch.ts` are copies of `extras/launch/`.
- How to choose, fill and what may not change: the Skill's `launch-blueprints.md`.
- All names, people and figures are invented. The font is bundled in `assets/` with its SIL Open Font License.
