# UX: interface motion that helps someone use it

Read for any film that shows an interface. For buttons, lists, sheets, app screens and phone flows. An interface passes only if, paused at any frame, it could be a shipped app, and every move helps a person understand what happened. These rules are industry consensus; each names its source. How to draw the interface is in [ui-stage.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/ui-stage.md) (a short loop) and [product-walkthrough.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/product-walkthrough.md) (a tour through several screens).

## 1. Every move has a purpose

Motion in an interface has one of five purposes; one with none is decoration and goes (Apple HIG Motion: "Add motion purposefully"; UX in Motion manifesto: expectation, continuity, narrative, relationship).

| Purpose | Example |
|---|---|
| Feedback: it heard me | the pressed button dips 0.96 on the frame of the tap |
| Orientation: where it came from, where it went | the card grows into the detail screen |
| Relationship: this belongs to that | the badge flies into the cart icon, which bumps |
| State change: A became B | Send → Sending → Sent in the same button |
| Attention: look here, once | one new row slides in; nothing else moves |

The more often a move is seen, the shorter and quieter it is (Apple HIG; NN/g Animation Duration).

## 2. Directions mean something

Use the relationship between two screens to pick the transition (Material Components, Motion: container transform, shared axis, fade through, fade):

- **Container transform**: a card, row or button grows into what it opens. Default for "open this".
- **Shared axis**: steps on one level (onboarding page 1 → 2, tabs): forward moves left (x) or up (y); back moves the other way.
- **Fade through**: two screens with no relationship (switching tabs to another section).
- **Fade**: something that appears inside the screen (a dialog in the centre, a toast).
- What came from below (a sheet) leaves downwards; what slid in from the right leaves to the right. Never dismiss sideways what came down from the top (Apple HIG Motion).

## 3. Durations for interfaces

Most interface motion is 100–400 ms; 500 ms or more feels slow (NN/g Animation Duration). Toggles and checks about 100 ms; a sheet or modal 200–300 ms; a large move across a big screen up to 400 ms. Entrances slightly longer than exits (300 ms in, 200–250 ms out). IBM Carbon's tokens are a good ladder: 70, 110, 150, 240, 400, 700 ms (the last only for dimming a background).

Interface motion is productive: quick and quiet. Expressive motion is for the few important moments (IBM Carbon Motion); in a film that is the `moment` in [story.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/story.md). A film may run slower where the eye has to follow ([taste.md](https://github.com/mografy/mografy/blob/main/.agents/skills/mografy/references/taste.md) 15); an interface shown by itself, as a loop or a feature clip, may not. So: a toast, menu or sheet leaves in 0.2–0.28 s; a film's own cards and headlines leave in 0.4 s; only a container growing into a whole screen, or a part flying across it, takes up to 0.6 s.

## 4. Show the whole state, not only success

A real interface goes default → pressed → waiting → result, and sometimes empty, error or disabled. Show what the product really does. The kits have the parts: `kit.skeleton`, `kit.toast`, and `kit.button` with `pressAt` in the walkthrough kit; `ui.toast`, `ui.button` with `press`, and `s.on(key)` for a state that comes and goes in the stage kit.

- Waiting under 0.1 s: show the result directly; up to 1 s: the button's own feedback is enough; over 1 s: a progress bar, a spinner in the button, or a skeleton (NN/g Response Times: 0.1 s feels instant, 1 s keeps the flow of thought, 10 s is the limit of attention).
- An error shakes the field once (about 6 px, 0.3 s) and says what to do; nothing turns only red (WCAG: colour is not the only signal).
- Undo appears as a toast, and the removed row closes up the list.

## 5. Things a person can actually use

- Tap targets at least 44 × 44 pt on iPhone and 48 × 48 on Android, the visual and the tappable area (Deque, iOS touch target size; Material widgets enforce 48); WCAG asks 44 × 44 CSS px. On a 1080-wide portrait film that is about 120 px.
- The main action sits where a thumb reaches: the lower half on a phone.
- Things that move together are seen as one group (Gestalt common fate): move a card with its text and button as one `layer`, never part by part.
- One platform's chrome and behaviour per phone; never iOS and Android mixed.

**Pointer.** The computer's own, not a big drawn one: about 1.3–1.5 × the interface text beside it; to show it better, bring the camera closer. An arrow by default, a hand only over a link or button, a text beam over a field. It glides in from an edge or is there from the start, rests 0.15–0.3 s on the control beside its words, and the control dips on the frame of the click: no rings. It then moves off what is read, and hides while somebody types. On a phone there is none: a soft 44 pt disc only while the finger touches.

## 6. Accessibility

- Text contrast at least 4.5:1, large text (≥ 24 px, or ≥ 18.5 px bold) 3:1 (WCAG 2.x, 1.4.3). Films too: a phone in sunlight needs it.
- Nothing flashes more than three times in any second (WCAG 2.3.1). Films too.
- Meaning never depends on motion alone; a still frame still says it (Apple HIG: "Make motion optional").
- Prefer a fade to a big move for things that do not need to travel; avoid parallax and long sustained oscillation (NN/g; Apple HIG).

## 7. Plan an interaction like this

For each interaction in the shot table: **trigger** (what the person does) → **response** (what changes, where) → **feedback** (how they know it worked) → **settle** (the new state holds). If one of the four is missing, the interaction is not designed yet.

Sources: [Apple HIG, Motion](https://developer.apple.com/design/human-interface-guidelines/motion) · [NN/g, Animation Duration](https://www.nngroup.com/articles/animation-duration/) · [NN/g, Response Times](https://www.nngroup.com/alertbox/response-times.html) · [IBM Carbon, Motion](https://carbondesignsystem.com/elements/motion/overview/) · [UX in Motion manifesto](https://uxmag.com/articles/creating-usability-with-motion-the-ux-in-motion-manifesto) · [Material Components, Motion](https://github.com/material-components/material-components-android/tree/master/docs/theming) · [WCAG 1.4.3](https://www.w3.org/WAI/WCAG21/Understanding/contrast-minimum) · [WCAG 2.3.1](https://www.w3.org/WAI/WCAG22/Understanding/three-flashes-or-below-threshold.html) · [WCAG target size](https://w3c.github.io/wcag21/understanding/target-size.html) · [Deque, iOS touch target size](https://docs.deque.com/devtools-mobile/2025.7.2/en/ios-touch-target-size)
