# Story: what each shot says sets its pace

Read before the shot table of any film. A film feels natural when its speed follows what it is saying. Decide what each shot tells before you decide its seconds; then the change of speed is the story, and a viewer knows where they are without reading. [taste.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/taste.md) says how one move and one hold are timed; this file says how the whole film breathes. A launch film has its own lengths and holds ([launch-film.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/launch-film.md)); the jobs, See and Done are the same.

## Every shot has a job, a sentence and a check

The shot table ([film.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/film.md#3-board-first)) has three columns for it:

- **Job**: its part in the story (below).
- **See**: the one sentence the viewer understands when the shot ends ("one sentence becomes an invoice"). No See, no shot: cut it.
- **Done**: what can be checked on its paused key pose: what is readable, how long it holds, what alone moves ("6.2 s: the total is readable, holds 1 s, only it moves"; "4.0 s: all 8 fields readable, hold 2 s, nothing moves"). The review ticks each one ([review.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/review.md)).

In the scene a beat carries the same two facts, so that `npx mografy check` can measure them: `job`, and `settle`, the film time at which the last part of the shot is in or its typed line ends (with `items`, how many parts there are to read). It then warns when the hold is too short (`short-hold`) or the moment is not the longest shot (`moment-not-longest`), and `check --motion` looks at the frames of the hold: something still arriving after `settle` (`not-settled`) or moving in it (`hold-moves`). A shot without them is skipped ([film.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/film.md#5-structure-one-world-one-camera-one-table)).

The whole film has one more check: muted, within 10 s a viewer can say in one sentence what the product does, and can point to the moment.

## Jobs and their speed

| Job | The viewer asks | Speed | In 30 s |
| --- | --- | --- | --- |
| `hook` | What is this? | Something moves within 0.3 s; one big detail; quick | 2–3 s |
| `problem` | Do I have this trouble too? | A little fast, a little crowded, shorter shots | 3–4 s |
| `pause` | (a breath) | Almost still, 0.3–0.5 s, before a turn | 0.5 s |
| `reveal` | What solves it? | Slower; the camera comes closer; the product grows out of the last object | 3–4 s |
| `demo` | How does it work? Is it hard? | A steady beat: one step per beat, cause then result | 8–10 s |
| `moment` | What do I get? | The slowest, closest and longest shot; a pause before it; the result holds ≥ 1 s | 4–6 s |
| `end` | Where do I find it? | Calm; the logo once; hold ≥ 1.5 s | 3–4 s |

A product loop or a how-to clip uses `demo` and `moment` only. A 15 s film drops `problem` or shortens `demo`, never the pauses. A `pause` is usually the still end of a shot, not a row of its own. An explainer or an essay film keeps the same jobs with other words: a question, the trouble, the turn, the steps, the answer.

## Three levels of rhythm

1. **Inside a move**: springs, `keys` and stagger (taste.md 14–16).
2. **Inside a shot**: move → hold → move. The hold is where it is read; how long a line or a result holds is in taste.md 1 and 2.
3. **Across the film**: the jobs above. Give each shot an energy of 1–5 on the board; it should rise to the moment and fall at the end, never stay flat. A score takes its section energies from it ([music.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/music.md)).

## Regularity: a pulse and a vocabulary

- **A pulse.** Pick one base unit for the film, 0.5 s by default (120 a minute), and build the beat table from it with `tempoGrid`, also when there is no music ([scene-authoring.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/scene-authoring.md#tempo-and-music)): key poses land on whole or half beats, holds last whole beats. It is felt, not seen, and music added later lines up with it. Name it in the plan; the person can turn it off.
- **One vocabulary.** The same role always gets the same duration and curve: every card arrives on `springs.pop`, every exit takes 0.4 s on `ease.inOutCubic`. Variety comes from different roles, not from each element being different. Three roles are enough: small parts, cards, big moves.
- **Three times.** A move or a layout may come twice; the third time something else happens (set, confirm, break). Repeating a fourth time reads as a template; never repeating reads as random. A list film's page turns are one vocabulary, not a repeat to avoid, but its last page still breaks the pattern.
- **Long and short.** Neighbouring shots differ in length (long, short, short, long). Equal shots all the way read as a slideshow; `npx mografy check` warns when four or more shots all last about the same.
- **Settle before you leave.** A group (rows, fields, cards, a list) is read only once its LAST part is in: from then hold at least 1 s, plus 0.2 s for each item beyond three (4 items 1.2 s, 8 fields 2 s). A typed or revealed line holds its reading time ([taste.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/taste.md) rule 1) after its last character, before the send, the click or whatever comes next. The exit, the camera's departure and the next cause never start while something is still arriving. No room? Show fewer items or make the shot longer; never cut the hold.
- **The moment is the longest shot of the film** (not in a launch film). No other shot, not even a typed line, outlasts it. When holds push another shot past it, shorten what is shown there (fewer words, fewer fields, a shorter sentence), never the hold, and never cut the moment.
- **To fit the length, cut content first.** To make room for holds: fewer items or a shorter line, then a whole shot. Never speed up actions, never shorten a hold below its minimum.
- **Stop before a turn.** A 0.3–0.5 s near-still before the reveal and before the moment. It is the strongest single reason a film feels natural.

## Bad and good

Bad: eight shots of 3.5 s, every card in 0.4 s, the logo arrives at the same speed as a list row. Every move works; nothing is said.
Good: a quick crowded problem (3 short shots), a half-second stop, the product grows slowly out of the last paper, four steady steps on the pulse, a stop, the result very close and still for 1.2 s, a calm logo.

Bad: the old invoice form's eight fields are all in at 4.0 s and fold away at 4.5 s; the sentence ends at 8.0 s and is sent at 8.5 s. Nobody read either.
Good: the eight fields are all in at 4.0 s, stand still until 6.0 s, then fold; the sentence "幫小島設計開一張四萬八的發票" ends at 9.0 s and is sent at 12.7 s (14 characters, 3.6 s).
