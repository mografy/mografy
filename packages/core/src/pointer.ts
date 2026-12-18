// `mografy check --motion` on a launch film: is the pointer a hand that someone moves, and does everything that happens on a
// screen have a cause? The launch extra notes, on every frame, where its pointer, the controls and the lines of type are
// (`trace` in launch.ts). Coordinates are those of a frame 1920 × 1080.

export interface TracedPointer { x: number; y: number; size: number; alpha: number; press: number; held?: boolean; /** 'arrow' or 'hand' for a mouse, 'dot' for a fingertip on a phone. */ shape?: string }
export interface TracedSpot { name: string; /** Its corners, x and y in turn. */ box: readonly number[]; click: boolean; on: number }
export interface TracedLine { text: string; box: readonly [x: number, y: number, w: number, h: number] }
/** Type over a photograph, as the shot measured it on this frame: WCAG contrast against the worst tenth of what lies under the glyphs. */
export interface TracedContrast { text: string; ratio: number }
export interface FrameTrace { pointers: readonly TracedPointer[]; spots: readonly TracedSpot[]; lines: readonly TracedLine[]; contrast?: readonly TracedContrast[] }

/**
 * step: pixels a pointer moves in a thirtieth of a second at most. size: how much its size may change in a film. rest: frames
 * it stands on the control before it presses, where `still` is how far it may move on the control in a frame and yet stand. cause: seconds after a press in which what it does has to start. miss: pixels
 * beside a control that still hit it. cover: frames it may lie over a line of type. size: how much it may grow or shrink in
 * one frame, which only the camera does (a push-in). least: how small it may be when it presses, arrow and fingertip.
 */
export const POINTER = { step: 240, size: 1.12, rest: 3, still: 14, cause: .9, miss: 6, cover: 8, least: { arrow: 26, dot: 40 } } as const;
export type PointerFault = 'cursor-jumps' | 'cursor-appears' | 'cursor-size' | 'two-cursors' | 'cursor-misses' | 'cursor-rushed' | 'no-cause' | 'cursor-covers' | 'cursor-small';
export interface PointerProblem { fault: PointerFault; time: number; value: string }

/** Whether a point is in a convex four-cornered box, or at most `by` pixels beside it. */
export function within(box: readonly number[], x: number, y: number, by = 0): boolean {
  let side = 0; for (let i = 0; i < 4; i++) {
    const ax = box[i * 2]!, ay = box[i * 2 + 1]!, bx = box[(i * 2 + 2) % 8]!, by2 = box[(i * 2 + 3) % 8]!, long = Math.hypot(bx - ax, by2 - ay) || 1, d = ((bx - ax) * (y - ay) - (by2 - ay) * (x - ax)) / long;
    if (Math.abs(d) <= by) continue; if (side && Math.sign(d) !== side) return false; side = Math.sign(d);
  }
  const xs = box.filter((_, i) => i % 2 === 0), ys = box.filter((_, i) => i % 2); return x >= Math.min(...xs) - by && x <= Math.max(...xs) + by && y >= Math.min(...ys) - by && y <= Math.max(...ys) + by;
}
const inFrame = (p: TracedPointer) => p.x >= 0 && p.x <= 1920 && p.y >= 0 && p.y <= 1080;
const label = (name: string) => `“${name.replace(/^\d+ /, '')}”`;

/** Everything about the pointer and its effects that a viewer would not believe. */
export function pointerProblems(frames: readonly FrameTrace[], step: number): PointerProblem[] {
  const out: PointerProblem[] = [], add = (fault: PointerFault, i: number, value: string) => { if (!out.some(o => o.fault === fault && Math.abs(o.time - i * step) < .4)) out.push({ fault, time: Math.round(i * step * 100) / 100, value }); };
  const at = (i: number) => frames[i]?.pointers[0], last = frames.length - 1, known = frames.some(f => f.spots.length), causes: { i: number; box?: readonly number[]; name?: string; x: number; y: number }[] = []; let over = 0;
  for (let i = 0; i <= last; i++) {
    const f = frames[i]!, p = at(i), before = at(i - 1), next = at(i + 1);
    if (f.pointers.length > 1) add('two-cursors', i, `${f.pointers.length} pointers at once`);
    // A fingertip on a phone is put down where it presses and lifted again: it does not come in from the edge.
    const finger = p?.shape === 'dot', lifted = finger || before?.shape === 'dot';
    if (p && inFrame(p)) {
      if (!finger && i && !before) add('cursor-appears', i, `it is suddenly there, at ${Math.round(p.x)}, ${Math.round(p.y)}`);
      if (!finger && i < last && !next) add('cursor-appears', i, `it is suddenly gone, at ${Math.round(p.x)}, ${Math.round(p.y)}`);
      if (!finger && p.alpha < .95) add('cursor-appears', i, `it fades, at ${Math.round(p.x)}, ${Math.round(p.y)}`);
      if (before && inFrame(before) && !(lifted && (p.shape !== before.shape || Math.hypot(p.x - before.x, p.y - before.y) > p.size)) && Math.max(p.size, before.size) / Math.min(p.size, before.size) > POINTER.size) add('cursor-size', i, `it goes from ${Math.round(before.size)} to ${Math.round(p.size)} px high in one frame`);
      const line = f.lines.find(l => p.x - p.size * .28 < l.box[0] + l.box[2] && p.x + p.size * .34 > l.box[0] && p.y < l.box[1] + l.box[3] && p.y + p.size * .95 > l.box[1]); over = line ? over + 1 : 0; if (line && over === POINTER.cover + 1) add('cursor-covers', i, `it lies over “${line.text}”`);
    } else over = 0;
    if (p && before && !lifted && (inFrame(p) || inFrame(before))) { const d = Math.hypot(p.x - before.x, p.y - before.y) / (step * 30); if (d > POINTER.step) add('cursor-jumps', i, `it moves ${Math.round(d)} px in one frame`); }
    if (p && before && known) {
      const hit = (q: TracedPointer, n: number) => frames[n]!.spots.filter(s => within(s.box, q.x, q.y, POINTER.miss));
      if (!p.held && p.press >= .5 && before.press < .5) {
        const least = p.shape === 'dot' ? POINTER.least.dot : POINTER.least.arrow; if (p.size < least) add('cursor-small', i, `it is ${Math.round(p.size)} px high where it presses`);
        const on = hit(p, i).filter(s => s.click); if (!on.length) add('cursor-misses', i, `it presses at ${Math.round(p.x)}, ${Math.round(p.y)}, where nothing can be pressed`);
        else { let from = i; while (from > 0 && at(from - 1) && !at(from - 1)!.held && at(from - 1)!.press > .02) from--; const on0 = on[0]!, 
          // Where on the control it is, in pixels along its two edges: a control that moves or grows under a pointer that stands on it changes nothing.
          place = (m: number) => { const a = at(m), same = frames[m]?.spots.filter(s => s.name === on0.name) ?? [], b = ((a ? same.find(s => within(s.box, a.x, a.y, POINTER.miss)) : undefined) /* at a cut the same screen can be in the frame twice */ ?? same[0])?.box; if (!a || !b) return; const along = (x: number, y: number) => { const dx = x - b[0]!, dy = y - b[1]!, long = Math.hypot(dx, dy) || 1; return { k: ((a.x - b[0]!) * dx + (a.y - b[1]!) * dy) / long / long, long }; }; return [along(b[2]!, b[3]!), along(b[6]!, b[7]!)] as const; };
          const stands = (m: number) => { const a = at(m), c = place(m), d = place(m + 1); return !!a && !!c && !!d && Math.hypot((c[0].k - d[0].k) * d[0].long, (c[1].k - d[1].k) * d[1].long) <= POINTER.still && hit(a, m).some(s => s.name === on0.name); }; let n = 0; while (n < POINTER.rest && stands(from - 1 - n)) n++; if (n < POINTER.rest) add('cursor-rushed', i, `it stands on ${label(on[0]!.name)} for ${n} frame${n === 1 ? '' : 's'} before it presses`); }
        for (const s of on) causes.push({ i, box: s.box, name: s.name, x: p.x, y: p.y }); 
      }
      if (before.held && !p.held) { if (!hit(p, i).length) add('cursor-misses', i, `it lets go at ${Math.round(p.x)}, ${Math.round(p.y)}, where nothing takes it`); causes.push({ i, x: p.x, y: p.y }); }
    }
    for (const s of f.spots) {
      const was = frames[i - 1]?.spots.find(q => q.name === s.name); if (!s.click || !was || was.on > .02 || s.on <= .02) continue;
      if (!causes.some(c => (i - c.i) * step <= POINTER.cause && (c.name === undefined || c.name === s.name || within(s.box, c.x, c.y, POINTER.miss)))) add('no-cause', i, `${label(s.name)} changes before anything was pressed`);
    }
  }
  return out.sort((a, b) => a.time - b.time);
}
export const POINTER_LIMIT: Readonly<Record<PointerFault, string>> = {
  'cursor-jumps': `${POINTER.step} px a frame`, 'cursor-appears': 'it comes in from outside the frame and goes out of it, never faded', 'cursor-size': `${Math.round(POINTER.size * 100 - 100)} % a frame, and only with the camera`, 'cursor-small': `${POINTER.least.arrow} px for an arrow, ${POINTER.least.dot} px for a fingertip, where it presses`, 'two-cursors': 'one at a time',
  'cursor-misses': `on the control, or at most ${POINTER.miss} px beside it`, 'cursor-rushed': `${POINTER.rest} frames at least`, 'no-cause': 'move, arrive, rest, press, and only then the change', 'cursor-covers': `${POINTER.cover} frames at most`,
};
export const POINTER_FIX: Readonly<Record<PointerFault, string>> = {
  'cursor-jumps': 'give it more time for the way, or let it start closer', 'cursor-appears': 'let it come from outside the frame, and go on to the next control or out of the frame', 'cursor-size': 'let it take its size from the interface it points at (the shots do), so it grows only when the camera pushes in', 'cursor-small': 'push in before the press, or make the press a close shot: never draw the pointer larger than the interface would have it', 'two-cursors': 'draw the pointer once, over everything, not in each shot',
  'cursor-misses': 'aim at the spot of the screen, by its name, with the camera of that moment; a spot listed under `areas` cannot be pressed', 'cursor-rushed': 'let it arrive a third of a second before the press', 'no-cause': 'start the change at the press, not before; what nobody presses belongs under `areas`', 'cursor-covers': 'bring it in and out on the side where the line is not',
};
/** Warnings of `mografy check --motion`. */
export const pointerWarnings = (list: readonly PointerProblem[]) => list.map(p => `${p.fault} at ${p.time.toFixed(2)}s: ${p.value}; limit ${POINTER_LIMIT[p.fault]}. ${POINTER_FIX[p.fault][0]!.toUpperCase()}${POINTER_FIX[p.fault].slice(1)}.`);
