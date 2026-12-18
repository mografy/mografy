# blueprint-statement

A launch film made by filling in the `STATEMENT` blueprint: 34.2 s, 15 shots, night and one morning, 16:9, silent, 30 fps. Nightdesk is people who answer a shop's letters at night; it does not exist.

```sh
npx mografy dev ./blueprint-statement
npx mografy check ./blueprint-statement --motion
npx mografy add projects/ blueprint-statement   # a copy to refill with your own product
```

- `scenes/content.ts` is the whole film: brand, colours, screens and lines. It is the only file to change.
- `scenes/main.ts` is one line: the blueprint and the shots come from Mografy (`@mografy/runtime/launch`), so its updates and checks reach this film.
- How to choose, fill and what may not change: the Skill's `launch-blueprints.md`.
- All names, people and figures are invented. The font is bundled in `assets/` with its SIL Open Font License.
