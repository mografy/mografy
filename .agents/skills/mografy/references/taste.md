# Taste

The look and motion of a Mografy film, read before the board and before delivery. Defaults: the person's request and `style.md` win. Apply each rule's reason to cases it does not name. Sizes for 1920 × 1080 unless stated.

## Rhythm

1. **Caption hold.** A line stays fully readable, after its reveal settles, for at least 0.5 s + CJK characters ÷ 4.5, or 0.5 s + English words ÷ 3 (6 characters ≥ 1.8 s, 12 characters ≥ 3.2 s, 9 words ≥ 3.5 s). When it does not fit, cut copy, never the hold.
   Good: a 12-character line sits still for 3.2 s, then leaves. Bad: the line finishes typing and is pushed out 1 s later.
2. **Result hold.** After a state changes (a number lands, a check draws, a card arrives), hold 0.6–1.0 s before the next move inside the shot, and at least 1 s before the shot leaves ([story.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/story.md)). A short loop holds its one payoff 1.5–2.5 s, because no next shot carries it.
   Good: the total lands on 128, nothing moves for 0.8 s, then the camera travels. Bad: the camera starts on the frame the number lands.
3. **One action per shot.** Each shot has one lead action; everything else waits or supports it. 2.5–4 s per shot for UI and explanation, longer for a reading hold.
   Good: the button is pressed and only the card opens. Bad: the press, a headline swap and a background colour change happen together, and nothing reads.
4. **Length comes from holds.** To hit a length, change holds; never speed up an action or the whole film (it looks like a glitch). Something meaningful is on screen within the first 0.3 s.
5. **Jobs set the speed.** Each shot's job in the story sets its pace, on one pulse, with a near-still of 0.3–0.5 s before the reveal and before the moment ([story.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/story.md)).

## Type and layout

6. **Big type, few words.** Headlines 96–160 px (portrait ≥ 110 px), body ≥ 40 px (portrait captions ≥ 44 px), nothing meant to be read under 24 px at output size, UI inside a phone or window included: scale the device up or show fewer rows, never shrink the text. At most about 12 English words or 20 CJK characters on screen outside the product UI.
   Good: one 8-character headline with air around it. Bad: three lines of body copy inside a card, unreadable on a phone.
7. **Safe margins, no overlap.** Copy and logos stay ≥ 96 px from the sides and ≥ 72 px from top and bottom in 16:9 (portrait margins in [output.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/output.md)). Text never overlaps other text or UI, and never cross-dissolves over UI.
8. **Redrawn UI is larger than the app.** UI type at 1.3–1.6× the app's own size, 3–4 rows per list, the window cropped by the frame rather than floating whole.

## Design system

Decide these once, before the first shot, as tokens at the top of the scene (`const C = {…}`, one object per type role) and in `style.md`; draw every shot from them.

9. **Four type roles, two faces.** Kicker, headline, item name, descriptor; a display face for headlines and names, a text face for the rest. Sizes jump: in portrait kicker 40–48 px (text 500, accent, tracking 8–12), headline 120–150 px (display 700), item name 100–120 px, descriptor 48–56 px (text 500, muted); 16:9 about 0.8× these. Lists get a numbered kicker (`No.01`, `No.02`). In a product shot the UI is the subject: a headline is optional and never shrinks it ([ui-stage.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/ui-stage.md#the-product-is-the-hero)).
   Good: a small, wide-tracked `No.02` over a big headline. Bad: 52, 56, 60 and 64 px side by side, which reads as a document.
10. **Five palette roles, one accent.** Background with a soft lighter centre (never flat grey), ink tinted toward the background (never #000 on cream or #FFF on navy), a muted colour, one accent (kicker, highlights, logo), subject colours from the accent's family.
    Good: cream ground, deep brown ink, one orange accent. Bad: pure black on cream, plus a second blue accent fighting the orange. On a light ground keep `render` `glow` and `grain` at 0 in `mografy.json` (new projects start there).
11. **One layout for repeated shots, 40 % empty.** Shots that do the same job share one composition (portrait: copy centred in the top third, subject around 55–60 % height, same size); only the content changes. One card style: one radius, one shadow, ≥ 48 px padding. Leave about 40 % of the frame empty.
    Good: each product shot is a page turn of the same layout. Bad: a dark floor across the bottom third and a panel behind every line.
12. **Simple drawings, one motif.** Few geometric shapes, a flat fill or one gentle gradient, one soft contact shadow, one recurring motif (a leaf, a spark, a dot) that can travel between shots; detail only on the subject's identifying feature. No dot grids or textures behind type.

## Motion

13. **Every motion has a cause and ends.** Something visible causes each change (a click, a line arriving, a beat), and every move settles. Nothing drifts, bobs, breathes or slowly zooms during a hold (a launch film is the exception: it never stands still, [launch-film.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/launch-film.md#2-what-the-good-ones-do-in-numbers)).
    Good: the card pops because the cursor clicked, settles in 0.5 s and is perfectly still. Bad: particles float and the headline creeps larger while the viewer reads.
14. **One motion vocabulary.** Entrances `springs.out`, cards and buttons `springs.pop`, any move through several poses one `keys` curve, the camera `cameraPath`, a single short exit `ease.inOutCubic`, a text stagger 0.05–0.08 s. Related parts share a curve.
    Good: every card enters on the same spring; a long move flows through its poses on one curve. Bad: three separately eased segments chained, so the object stops at each join (`check --motion` reports a hard stop).
15. **Smooth, not fast.** A move across more than half the frame takes ≥ 0.6 s, an exit ≥ 0.4 s; a few-frame whip reads as a stutter.
16. **Weight follows material.** Pick the pivot, contact, overshoot and follow-through for the material: rigid type and logos settle with at most a small overshoot and never squash; soft objects squash around their contact (sx = s, sy = 1/s); a trailing part (a ribbon, a tail) settles after the body (`settle`). Add a small anticipation before a big move, or an arc instead of a straight path, only where it makes the action readable.
    Good: the logo lands with a 4 % overshoot; the ribbon finishes swinging 0.2 s later. Bad: everything uses the same bounce and the type squashes.
17. **Lead the eye.** One dominant moving focus at a time; decide what is discovered first (a shape, a word, a number, a result) and keep the rest quiet. A simple fade is right for a quiet reveal.
    Bad: every element slides in with equal weight, so nothing leads.

## Continuity

18. **Hand something over at every cut.** The object a shot ends on is what the next starts from: grow it (the underline extends into the next card's top edge) or morph it (same point count, corresponding order). The film's idea is usually this travelling object.
    Good: the dot that closes S02 becomes the centre of S03's chart. Bad: the headline fades out and an unrelated card fades in at the same spot.
19. **Overlap 0.2–0.5 s, no empty frame.** The incoming action starts before the outgoing exit ends. A group (a card with its rows, a whole outgoing shot) fades as one through `layer`, so overlaps do not flash.
    Check: every frame of each transition strip shows the handed-over object; a frame of bare background fails.

## Camera

20. **One camera, moved for a reason.** One `cameraPath` for the whole film, keyed to story beats. Start a move up to 0.5 s before the action it serves; never move during a click or a reading hold. Cards and phones get local transforms, never a second camera. A cursor takes up to 1.1 s per move on a gentle arc and rests before clicking.
    Good: 0.4 s before the click the camera pushes toward the button and is still when it is pressed. Bad: every shot pushes in again from the centre, like a stack of slides.
## Transitions

21. **Every in-between frame is clean.** The outgoing group is gone, or plainly fading under the incoming one, before new type rises; no half-grown word over a ghost of the old layout. A logo forms completely before the tagline appears. A rolling number stays inside its slot: two digits never show stacked or touch a label.
    Check: pause the transition strip on each frame; each should read as a picture.
22. **A break must read as a break.** A hard cut, a dip or a wipe only where the story changes register (a new act, a music drop), on the beat or matched on shape or colour. Never use one to hide a jump between unrelated layouts.
    Good: on the drop, a hard cut to a full colour field. Bad: a wipe covering two layouts that have nothing in common.

## Ending

23. **The ending is the biggest type, and the logo appears once.** The wordmark at 1.2–1.4× the headline, wide tracking, the tagline in the accent, held still ≥ 1.5 s; a list film may add a small row of its items. The mark does not open the film or sit in every corner.
    Bad: a corner logo in every shot and a final logo smaller than the headlines.

## Sound and language

24. **Warm, sustained music**: long pads, slow strings, few hits on story changes; no piano unless asked, no plucks, bells, sparkles, ticks or pops ([music.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/music.md)). Copy follows the brief's language; plans, labels and prompts stay in English; keep supplied copy unless asked to translate.
