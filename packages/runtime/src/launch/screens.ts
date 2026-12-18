// Screens for launch films, drawn from data: a window with a table, a form, a document, a phone, a note, or your own
// screenshot. A screen is a size, a drawing and named spots (a button, a row) that a shot can aim at, press or lift out.
import { clamp, colorLerp, roundRect, text } from '../scene.js';
import type { Context2D, Paint } from '../index.js';

export type Rect = readonly [x: number, y: number, width: number, height: number];
/** The film's colours and faces. Night and day are the two grounds; paper is what windows are made of. */
export interface Look {
  night: string; day: string;
  /** Type on night and on day. */
  snow: string; ink: string;
  /** The one accent, the light tint of it that type glows in at night, and the second hue of the light. */
  accent: string; tint: string; warm: string;
  /** Windows: ground, words, quiet words, hairlines, quiet fills. */
  paper: string; text: string; soft: string; line: string; fill: string;
  head: string; body: string; weight: number; radius: number;
}
/** What has happened on a screen: how far each spot is switched on or pressed, 0–1, and the one that has been lifted out. */
export interface State { on?: Readonly<Record<string, number>>; press?: Readonly<Record<string, number>>; hide?: string; /** Rows that are not there yet, 1 to 0 while they come in. */ gone?: Readonly<Record<string, number>> }
export interface Screen {
  size: readonly [width: number, height: number];
  radius?: number;
  spots: Readonly<Record<string, Rect>>;
  /** The largest it may be shown, when it is a picture that would go soft. */
  sharp?: number;
  /** Whether the interface itself is dark. */
  dark?(): boolean;
  /** Spots that cannot be pressed: places to drop on, lines that are read. Every other spot is a control. */
  areas?: readonly string[];
  /** The picture each spot brings, for a screenshot. */
  after?: Readonly<Record<string, string>>;
  /** What it says about whom: [who, what, value]. The same who and what must read the same on every screen of a film. */
  cells?: readonly (readonly [who: string, what: string, value: string])[];
  /** The picture it is, for a photograph: what lies under type set over it can be measured (`lightness`). */
  picture?: string;
  draw(c: Context2D, look: Look, s: State): void;
}
/** The film's fields as they stand at the moment being drawn: `{name}` in any text of a screen is one of them. */
let fields: Readonly<Record<string, string | number>> = {};
export const setFields = (f: typeof fields) => { fields = f; };
/** Put the fields into a text. */
export const told = (value: string, f: typeof fields = fields) => value.includes('{') ? value.replace(/\{(\w+)\}/g, (_, n: string) => { const v = f[n]; if (v === undefined) throw new Error(`"${value}" names the field {${n}}, which \`state.fields\` in the content does not have.`); return typeof v === 'number' ? v.toLocaleString('en-US') : v; }) : value;
/** Pictures named in the content, loaded in setup. */
export const pictures = new Map<string, CanvasImageSource & { width: number; height: number }>();
const darkOnes = new Set<string>();
/** Keep a loaded picture and note whether it is a dark one. */
export function keep(name: string, p: CanvasImageSource & { width: number; height: number }) {
  pictures.set(name, p); const c = new OffscreenCanvas(16, 16).getContext('2d', { willReadFrequently: true }); if (!c) return; c.drawImage(p, 0, 0, 16, 16); const d = c.getImageData(0, 0, 16, 16).data; let sum = 0, seen = 0;
  for (let i = 0; i < d.length; i += 4) { sum += (d[i]! * .3 + d[i + 1]! * .59 + d[i + 2]! * .11) * d[i + 3]! / 255; seen += d[i + 3]! / 255; } if (seen && sum / seen < 90) darkOnes.add(name); else darkOnes.delete(name);
}

const fill = (c: Context2D, r: Rect, radius: number, color: Paint) => { c.fillStyle = color; c.fill(roundRect(r[0], r[1], r[2], r[3], Math.min(radius, r[2] / 2, r[3] / 2))); };
const line = (c: Context2D, r: Rect, radius: number, color: string, width = 2) => { c.strokeStyle = color; c.lineWidth = width; c.stroke(roundRect(r[0], r[1], r[2], r[3], Math.min(radius, r[2] / 2, r[3] / 2))); };
const say = (c: Context2D, l: Look, value: string, x: number, y: number, size: number, color: string, weight = 500, align: 'left' | 'center' | 'right' = 'left', maxWidth?: number) =>
  text(c, told(value), x, y + size * .36, { family: l.body, size, color, weight, align, tracking: -size * .012, ...(maxWidth ? { maxWidth } : {}) });
const tick = (c: Context2D, x: number, y: number, s: number, color: string, k: number, width = s * .22) => { if (k <= 0) return; c.save(); c.strokeStyle = color; c.lineWidth = width; c.lineCap = c.lineJoin = 'round'; c.setLineDash([s * 2.2 * k, s * 4]); c.beginPath(); c.moveTo(x - s * .5, y); c.lineTo(x - s * .12, y + s * .38); c.lineTo(x + s * .55, y - s * .42); c.stroke(); c.restore(); };
/** Eight quiet fills made from the accent and the second hue, for faces, tiles and drawn pictures. */
export const hue = (l: Look, i: number) => colorLerp(colorLerp(l.accent, l.warm, (i * 3 % 8) / 7), l.paper, .25 + .4 * ((i * 5 % 8) / 8));
/** A picture that covers its box, cut at the middle. */
function cover(c: Context2D, p: CanvasImageSource & { width: number; height: number }, x: number, y: number, w: number, h: number) { const k = Math.max(w / p.width, h / p.height), sw = w / k, sh = h / k; c.drawImage(p, (p.width - sw) / 2, (p.height - sh) / 2, sw, sh, x, y, w, h); }
const initials = (s: string) => s.split(/\s+/).slice(0, 2).map(w => w[0] ?? '').join('').toUpperCase();
function face(c: Context2D, l: Look, name: string, i: number, x: number, y: number, r: number) {
  const p = pictures.get(name); c.save(); c.beginPath(); c.arc(x, y, r, 0, 7); c.clip();
  if (p) cover(c, p, x - r, y - r, r * 2, r * 2); else { c.fillStyle = hue(l, i); c.fillRect(x - r, y - r, r * 2, r * 2); say(c, l, initials(name), x, y, r * .78, l.text, 700, 'center'); }
  c.restore();
}
/** A picture from the content, or a drawn one in the film's hues when there is none. */
export function picture(c: Context2D, l: Look, name: string | undefined, r: Rect, radius: number, i = 0) {
  const [x, y, w, h] = r, p = name ? pictures.get(name) : undefined; c.save(); c.clip(roundRect(x, y, w, h, radius));
  if (p) cover(c, p, x, y, w, h);
  else {
    const g = c.createLinearGradient(x, y, x + w, y + h); g.addColorStop(0, hue(l, i)); g.addColorStop(1, hue(l, i + 3)); c.fillStyle = g; c.fillRect(x, y, w, h);
    for (let n = 0; n < 3; n++) { const a = c.createRadialGradient(x + w * (.2 + .34 * n), y + h * (1.05 - .18 * (n % 2)), 0, x + w * (.2 + .34 * n), y + h * (1.05 - .18 * (n % 2)), w * .46); a.addColorStop(0, hue(l, i + n + 1)); a.addColorStop(.98, hue(l, i + n + 1)); a.addColorStop(1, 'rgba(0, 0, 0, 0)'); c.globalAlpha = .55; c.fillStyle = a; c.fillRect(x, y, w, h); }
  }
  c.restore();
}
function button(c: Context2D, l: Look, r: Rect, label: string, o: { press?: number | undefined; on?: number | undefined; quiet?: boolean; size?: number } = {}) {
  const k = 1 - .05 * (o.press ?? 0), on = clamp(o.on ?? 0), size = o.size ?? r[3] * .36; c.save(); c.translate(r[0] + r[2] / 2, r[1] + r[3] / 2); c.scale(k, k);
  fill(c, [-r[2] / 2, -r[3] / 2, r[2], r[3]], l.radius * .6, o.quiet ? colorLerp(l.fill, l.accent, on) : colorLerp(l.accent, l.text, .22 * (o.press ?? 0)));
  say(c, l, label, 0, 0, size, o.quiet ? colorLerp(l.text, l.paper, on) : l.paper, 650, 'center', r[2] - 30); c.restore();
}

export interface WindowContent {
  /** The name on the side bar, its entries (5–7) and which one is open. */
  app: string; nav: readonly string[]; open?: number;
  /** Who is signed in, at the foot of the side bar. */
  user?: string;
  title: string; sub?: string;
  /** The one button, top right: spot `button`. */
  button: string;
  /** Three numbers over the table: [label, value, change]. */
  stats?: readonly (readonly [label: string, value: string, change?: string])[];
  columns: readonly [string, string, string, string];
  /** 6–9 rows: [name, detail, amount or date, state]. Spots `row0`, `row1`, … and their state as `chip0`, … */
  rows: readonly (readonly [string, string, string, string])[];
  /** What a row's state becomes when the film switches it on. */
  after?: string;
}
/** A whole desktop window, 1640 × 1040: side bar, title, numbers, a full table. Spots: `button`, `row0`…, `chip0`…, `drop` (the table's place). */
export function windowScreen(w: WindowContent): Screen {
  const W = 1640, H = 1040, side = 290, X = side + 56, top = w.stats ? 372 : 232, rh = Math.min(86, (H - top - 66) / w.rows.length), spots: Record<string, Rect> = { button: [W - 56 - 268, 50, 268, 72], drop: [X, top, W - X - 56, H - top - 40] };
  w.rows.forEach((_, i) => { const y = top + 54 + i * rh; spots[`row${i}`] = [X, y, W - X - 56, rh - 8]; spots[`chip${i}`] = [W - 56 - 194, y + rh / 2 - 26, 170, 44]; });
  const row = (c: Context2D, l: Look, i: number, s: State) => {
    const r = w.rows[i]!, [x, y, rw, h] = spots[`row${i}`]!, on = clamp(s.on?.[`row${i}`] ?? 0), down = s.press?.[`row${i}`] ?? 0, m = y + h / 2; fill(c, [x, y, rw, h], l.radius * .6, on || down ? colorLerp(l.paper, l.accent, Math.max(.1 * on, .12 * down)) : l.paper);
    face(c, l, r[0], i, x + 44, m, 24); say(c, l, r[0], x + 86, m, 25, l.text, 620); say(c, l, r[1], x + 430, m, 23, l.soft); say(c, l, r[2], x + rw - 260, m, 25, l.text, 620, 'right');
    const [cx, cy, cw, ch] = spots[`chip${i}`]!, done = on > .5 && w.after ? w.after : r[3]; fill(c, [cx, cy, cw, ch], 22, colorLerp(l.fill, l.accent, on)); say(c, l, done, cx + cw / 2, cy + ch / 2, 21, colorLerp(l.text, l.paper, on), 620, 'center');
  };
  const cells = [...w.rows.flatMap(r => [[r[0], w.columns[1], r[1]], [r[0], w.columns[2], r[2]]] as const), ...(w.stats ?? []).map(([label, value]) => [w.app, label, value] as const)];
  return { size: [W, H], spots, areas: ['drop'], cells, draw(c, l, s) {
    fill(c, [0, 0, W, H], 0, l.paper); fill(c, [0, 0, side, H], 0, l.fill);
    fill(c, [34, 44, 40, 40], 12, l.accent); say(c, l, w.app, 92, 64, 29, l.text, 700);
    w.nav.forEach((n, i) => { const y = 136 + i * 62, at = i === (w.open ?? 1); if (at) fill(c, [22, y, side - 44, 52], l.radius * .5, l.paper); fill(c, [44, y + 16, 20, 20], 6, at ? l.accent : colorLerp(l.soft, l.fill, .45)); say(c, l, n, 84, y + 26, 23, at ? l.text : l.soft, at ? 640 : 520); });
    if (w.user) { face(c, l, w.user, 5, 60, H - 62, 24); say(c, l, w.user, 98, H - 62, 22, l.text, 600); }
    say(c, l, w.title, X, 76, 46, l.text, 700); if (w.sub) say(c, l, w.sub, X, 122, 24, l.soft);
    button(c, l, spots.button!, w.button, { press: s.press?.button });
    w.stats?.slice(0, 3).forEach(([label, value, change], i) => { const bw = (W - X - 56 - 48) / 3, x = X + i * (bw + 24); line(c, [x, 170, bw, 150], l.radius * .8, l.line); say(c, l, label, x + 28, 208, 22, l.soft); say(c, l, value, x + 28, 262, 46, l.text, 680); if (change) say(c, l, change, x + bw - 28, 264, 22, l.accent, 640, 'right'); for (let n = 0; n < 9; n++) { const h = 12 + 26 * Math.abs(Math.sin(n * 1.7 + i * 2)); fill(c, [x + bw - 130 + n * 12, 232 - h, 7, h], 3, n === 8 ? l.accent : colorLerp(l.accent, l.paper, .65)); } });
    w.columns.forEach((n, i) => say(c, l, n, [X + 86, X + 430, W - 56 - 260, W - 56 - 24][i]!, top + 22, 20, l.soft, 520, i > 1 ? 'right' : 'left'));
    let up = 0; w.rows.forEach((_, i) => { const gone = clamp(s.gone?.[`row${i}`] ?? 0); c.save(); c.translate(0, -up * rh); up += gone; if (gone < 1) { c.globalAlpha *= clamp((.5 - gone) / .38); c.fillStyle = l.line; c.fillRect(X, spots[`row${i}`]![1] - 5, W - X - 56, 2); if (s.hide !== `row${i}`) row(c, l, i, s); } c.restore(); });
    const drop = clamp(s.on?.drop ?? 0); if (drop > 0) { c.save(); c.globalAlpha *= drop; fill(c, spots.drop!, l.radius, colorLerp(l.paper, l.accent, .12)); c.setLineDash([18, 14]); line(c, spots.drop!, l.radius, l.accent, 4); c.restore(); }
  } };
}

export interface FormContent { title: string; sub?: string; /** Two questions, each with two to four answers. Spots `a0`, `a1`, …, `b0`, … */ a: readonly [string, readonly string[]]; b: readonly [string, readonly string[]]; button: string }
/** A form, 900 × 1180: two questions and a button. */
export function formScreen(f: FormContent): Screen {
  const W = 900, H = 1180, spots: Record<string, Rect> = { button: [60, H - 152, W - 120, 96] }, at = (list: readonly string[], id: string, y: number) => list.forEach((_, i) => { const bw = (W - 120 - 24) / 2; spots[`${id}${i}`] = [60 + i % 2 * (bw + 24), y + Math.floor(i / 2) * 132, bw, 112]; });
  at(f.a[1], 'a', 300); at(f.b[1], 'b', 690);
  return { size: [W, H], spots, radius: 36, draw(c, l, s) {
    fill(c, [0, 0, W, H], 0, l.paper); say(c, l, f.title, 60, 88, 52, l.text, 700); if (f.sub) say(c, l, f.sub, 60, 148, 27, l.soft); c.fillStyle = l.line; c.fillRect(60, 200, W - 120, 2);
    ([['a', f.a, 248], ['b', f.b, 638]] as const).forEach(([id, [q, list], y]) => { say(c, l, q, 60, y, 30, l.text, 640); list.forEach((n, i) => { const r = spots[`${id}${i}`]!, on = clamp(s.on?.[`${id}${i}`] ?? 0), m = r[1] + r[3] / 2; fill(c, r, l.radius * .9, colorLerp(l.paper, l.accent, Math.max(.1 * on, .14 * (s.press?.[`${id}${i}`] ?? 0)))); line(c, r, l.radius * .9, colorLerp(l.line, l.accent, on), 2 + 2 * on); c.lineWidth = 3; c.strokeStyle = colorLerp(l.line, l.accent, on); c.fillStyle = colorLerp(l.paper, l.accent, on); c.beginPath(); c.arc(r[0] + 46, m, 18, 0, 7); c.fill(); c.stroke(); tick(c, r[0] + 46, m, 15, l.paper, on); say(c, l, n, r[0] + 84, m, 29, l.text, 600, 'left', r[2] - 100); }); });
    button(c, l, spots.button!, f.button, { press: s.press?.button });
  } };
}

export interface PaperContent { kind: string; title: string; sub?: string; /** 5–7 lines: [label, value]. Spots `line0`, … */ lines: readonly (readonly [string, string])[]; total: readonly [string, string]; picture?: string }
/** A document, 800 × 1080: what gets dropped in, read or sent. */
export function paperScreen(p: PaperContent): Screen {
  const W = 800, H = 1080, top = p.picture ? 430 : 350, rh = Math.min(84, (H - top - 170) / p.lines.length), spots: Record<string, Rect> = { total: [50, H - 150, W - 100, 100] }; p.lines.forEach((_, i) => { spots[`line${i}`] = [50, top + i * rh, W - 100, rh - 10]; });
  return { size: [W, H], spots, radius: 18, areas: Object.keys(spots), cells: [...p.lines, p.total].map(([a, b]) => [p.title, a, b] as const), draw(c, l, s) {
    fill(c, [0, 0, W, H], 0, l.paper); fill(c, [0, 0, W, 14], 0, l.accent);
    if (p.picture) picture(c, l, p.picture, [50, 60, W - 100, 190], l.radius); else { fill(c, [60, 66, 64, 64], 18, l.accent); say(c, l, p.kind, W - 60, 98, 27, l.soft, 560, 'right'); for (let i = 0; i < 2; i++) fill(c, [60, 164 + i * 22, 250 - 70 * i, 9], 4, l.line); }
    say(c, l, p.title, 60, p.picture ? 308 : 240, 48, l.text, 700, 'left', W - 120); if (p.sub) say(c, l, p.sub, 60, p.picture ? 360 : 292, 26, l.soft);
    p.lines.forEach(([a, b], i) => { const r = spots[`line${i}`]!, on = clamp(s.on?.[`line${i}`] ?? 0), m = r[1] + r[3] / 2; c.fillStyle = l.line; c.fillRect(60, r[1] - 6, W - 120, 2); if (on) fill(c, r, 14, colorLerp(l.paper, l.accent, .16 * on)); say(c, l, a, 70, m, 27, l.soft); say(c, l, b, W - 70 - 34 * on, m, 28, l.text, 620, 'right'); tick(c, W - 80, m, 14, l.accent, on); });
    const r = spots.total!, on = clamp(s.on?.total ?? 0); fill(c, r, l.radius, colorLerp(l.fill, l.accent, on)); say(c, l, p.total[0], 84, r[1] + 50, 30, colorLerp(l.text, l.paper, on), 620); say(c, l, p.total[1], W - 84, r[1] + 50, 40, colorLerp(l.text, l.paper, on), 720, 'right');
  } };
}

export interface PhoneContent { title: string; sub?: string; picture?: string; /** A number that matters, with its label. */ big?: readonly [string, string]; /** 3–6 rows: [name, detail, right]. Spots `row0`, … */ rows: readonly (readonly [string, string, string?])[]; button?: string; tabs?: readonly string[] }
/** A phone, 660 × 1400. Spots: `button`, `row0`, … */
export function phoneScreen(p: PhoneContent): Screen {
  const W = 660, H = 1400, head = 250, hero = p.picture ? 330 : p.big ? 220 : 0, top = head + hero + (hero ? 34 : 0), bottom = p.button ? 290 : 160, rh = Math.min(132, (H - top - bottom) / p.rows.length), spots: Record<string, Rect> = { button: [40, H - 252, W - 80, 104] }; p.rows.forEach((_, i) => { spots[`row${i}`] = [40, top + i * rh, W - 80, rh - 14]; });
  spots.drop = [40, top, W - 80, rh * p.rows.length - 14];
  return { size: [W, H], spots, radius: 92, areas: ['drop'], cells: p.rows.map(r => [`${p.title} ${r[0]}`, 'detail', r[1]] as const), draw(c, l, s) {
    fill(c, [0, 0, W, H], 0, l.paper); say(c, l, '9:41', 78, 54, 27, l.text, 680); fill(c, [W / 2 - 84, 28, 168, 48], 24, '#0b0b0d'); fill(c, [W - 112, 44, 46, 20], 7, l.text);
    say(c, l, p.title, 44, 150, 54, l.text, 720, 'left', W - 88); if (p.sub) say(c, l, p.sub, 44, 208, 27, l.soft);
    if (p.picture) picture(c, l, p.picture, [40, head, W - 80, hero], l.radius * 1.4, 2); else if (p.big) { fill(c, [40, head, W - 80, hero], l.radius * 1.4, l.accent); say(c, l, p.big[0], 76, head + 92, 92, l.paper, 720); say(c, l, p.big[1], 78, head + 168, 27, l.paper); }
    let up = 0; p.rows.forEach(([a, b, r], i) => { const gone = clamp(s.gone?.[`row${i}`] ?? 0), shift = up; up += gone; if (s.hide === `row${i}` || gone >= 1) return; c.save(); c.translate(0, -shift * rh); c.globalAlpha *= clamp((.5 - gone) / .38); const q = spots[`row${i}`]!, on = clamp(s.on?.[`row${i}`] ?? 0), m = q[1] + q[3] / 2; fill(c, q, l.radius, colorLerp(l.fill, l.accent, Math.max(.2 * on, .16 * (s.press?.[`row${i}`] ?? 0)))); const u = q[3] - 32; if (pictures.has(a)) picture(c, l, a, [q[0] + 16, q[1] + 16, u, u], l.radius * .7, i); else face(c, l, a, i, q[0] + 16 + u / 2, m, u / 2); say(c, l, a, q[0] + u + 40, m - 17, 29, l.text, 660); say(c, l, b, q[0] + u + 40, m + 21, 23, l.soft); if (r && on < .5) say(c, l, r, q[0] + q[2] - 26, m, 25, l.accent, 640, 'right'); if (on > 0) { c.save(); c.globalAlpha *= on; c.fillStyle = l.accent; c.beginPath(); c.arc(q[0] + q[2] - 46, m, 24, 0, 7); c.fill(); tick(c, q[0] + q[2] - 46, m, 18, l.paper, on); c.restore(); } c.restore(); });
    const drop = clamp(s.on?.drop ?? 0); if (drop > 0) { c.save(); c.globalAlpha *= drop; fill(c, spots.drop!, l.radius, colorLerp(l.paper, l.accent, .12)); c.setLineDash([18, 14]); line(c, spots.drop!, l.radius, l.accent, 4); c.restore(); }
    if (p.button) button(c, l, spots.button!, p.button, { press: s.press?.button, size: 34 });
    (p.tabs ?? ['Home', 'Find', 'You']).forEach((n, i, all) => say(c, l, n, W * (i + .5) / all.length, H - 78, 22, i ? l.soft : l.accent, 620, 'center')); fill(c, [W / 2 - 110, H - 28, 220, 8], 4, l.text);
  } };
}

export interface NoteContent { name: string; role?: string; /** One to three short lines. */ lines: readonly string[]; picture?: string; /** A word in a pill, top right. */ tag?: string }
/** A note or a small card, 560 wide: a message, a review, a thing that asks for attention. */
export function noteScreen(n: NoteContent): Screen {
  const W = 560, top = n.picture ? 250 : 30, H = top + 108 + n.lines.length * 46 + 26;
  return { size: [W, H], spots: {}, radius: 30, draw(c, l) {
    fill(c, [0, 0, W, H], 0, l.paper); if (n.picture) picture(c, l, n.picture, [18, 18, W - 36, 220], l.radius, n.name.length);
    face(c, l, n.name, n.name.length, 66, top + 46, 30); say(c, l, n.name, 112, top + (n.role ? 32 : 46), 28, l.text, 680); if (n.role) say(c, l, n.role, 112, top + 66, 22, l.soft);
    if (n.tag) { const w = 34 + n.tag.length * 13; fill(c, [W - 30 - w, top + 26, w, 40], 20, colorLerp(l.paper, l.accent, .16)); say(c, l, n.tag, W - 30 - w / 2, top + 46, 21, l.accent, 660, 'center'); }
    n.lines.forEach((s, i) => say(c, l, s, 36, top + 120 + i * 46, 31, l.text, 520, 'left', W - 72));
  } };
}
export interface ShotOptions {
  radius?: number;
  /** Other screenshots of the same window, by the spot that brings them: switched on, the new picture opens out of that spot. */
  after?: Readonly<Record<string, string>>;
  /** Spots that cannot be pressed: a place to drop on, a line that is read. */
  areas?: readonly string[];
  /** The largest it may be shown, in its own pixels. Default 2: what a screenshot bears before it goes soft. */
  sharp?: number;
}
/** Your own screenshot: a picture named in the content, its size, and where its parts are in its own pixels. */
export function shotScreen(name: string, size: readonly [number, number], spots: Readonly<Record<string, Rect>> = {}, options: number | ShotOptions = {}): Screen {
  const o = typeof options === 'number' ? { radius: options } : options, dark = () => darkOnes.has(name);
  return { size, spots, radius: o.radius ?? 26, sharp: o.sharp ?? 2, dark, ...(o.areas ? { areas: o.areas } : {}), ...(o.after ? { after: o.after } : {}), draw(c, l, s) {
    const p = pictures.get(name); fill(c, [0, 0, ...size], 0, l.paper); if (p) c.drawImage(p, 0, 0, ...size);
    for (const [k, v] of Object.entries(s.on ?? {})) {
      const r = spots[k], next = o.after?.[k] ? pictures.get(o.after[k]!) : undefined; if (!r || v <= 0) continue;
      if (next) { const x = r[0] + r[2] / 2, y = r[1] + r[3] / 2, far = Math.hypot(Math.max(x, size[0] - x), Math.max(y, size[1] - y)) + 10; c.save(); if (v < 1) { c.beginPath(); c.arc(x, y, far * v, 0, 7); c.clip(); } c.drawImage(next, 0, 0, ...size); c.restore(); if (v < 1) { c.save(); c.globalAlpha *= 1 - v; c.strokeStyle = l.accent; c.lineWidth = 14; c.beginPath(); c.arc(x, y, far * v, 0, 7); c.stroke(); c.restore(); } continue; }
      c.save(); c.globalAlpha *= clamp(v); line(c, r, 14, l.accent, 5); c.restore();
    }
    for (const [k, v] of Object.entries(s.press ?? {})) { const r = spots[k]; if (r && v > 0) { c.save(); c.globalAlpha *= .22 * v; fill(c, r, 14, dark() ? '#ffffff' : l.text); c.restore(); } }
    if (s.hide && spots[s.hide]) fill(c, spots[s.hide]!, 10, dark() ? '#141416' : l.fill);
  } };
}

/**
 * A photograph as a screen: a picture named in the content, covering `size` and cut at the middle. Nothing on it can be
 * pressed; its one spot, `all`, is the whole picture, so a shot can hand it on, lift it or open from it.
 */
export function photoScreen(name: string, size: readonly [number, number] = [1920, 1080], o: { radius?: number } = {}): Screen {
  return { size, radius: o.radius ?? 34, picture: name, spots: { all: [0, 0, size[0], size[1]] }, areas: ['all'], sharp: 2.4, dark: () => darkOnes.has(name), draw(c, l) {
    const p = pictures.get(name); if (!p) { fill(c, [0, 0, ...size], 0, l.fill); return; } cover(c, p, 0, 0, size[0], size[1]);
  } };
}
const lights = new Map<string, { w: number; h: number; d: Uint8ClampedArray }>();
/**
 * How light a part of a picture is where it covers a box of `box` proportions: `part` is [x, y, w, h] in 0–1 of that box.
 * `mean`, and `low` and `high`, the darkest and lightest tenth: type must stand against the worst of them, not the mean.
 * Read once per picture from a 64-wide copy.
 */
export function lightness(name: string, part: readonly [number, number, number, number], box: readonly [number, number] = [16, 9]): { mean: number; low: number; high: number } {
  const key = `${name}|${(box[0] / box[1]).toFixed(3)}`, p = pictures.get(name); let g = lights.get(key);
  if (!g) { if (!p) return { mean: 128, low: 128, high: 128 }; const w = 64, h = Math.max(1, Math.round(64 * box[1] / box[0])), c = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true }); if (!c) return { mean: 128, low: 128, high: 128 }; cover(c as unknown as Context2D, p, 0, 0, w, h); g = { w, h, d: c.getImageData(0, 0, w, h).data }; lights.set(key, g); }
  const { w, h, d } = g, x0 = clamp(Math.floor(part[0] * w), 0, w - 1), y0 = clamp(Math.floor(part[1] * h), 0, h - 1), x1 = clamp(Math.ceil((part[0] + part[2]) * w), x0 + 1, w), y1 = clamp(Math.ceil((part[1] + part[3]) * h), y0 + 1, h), all: number[] = [];
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const i = (y * w + x) * 4; all.push(d[i]! * .2126 + d[i + 1]! * .7152 + d[i + 2]! * .0722); }
  all.sort((a, b) => a - b); const at = (q: number) => all[Math.min(all.length - 1, Math.floor(q * all.length))]!;
  return { mean: all.reduce((a, b) => a + b, 0) / all.length, low: at(.1), high: at(.9) };
}
/** WCAG contrast of two grey levels, 0–255 (sRGB). */
export function contrast(a: number, b: number) { const L = (v: number) => { const c = v / 255; return c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4; }, x = L(a), y = L(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); }
/** The grey level of a colour, 0–255. */
export function grey(color: string) { const m = /^#?([\da-f]{2})([\da-f]{2})([\da-f]{2})/i.exec(color); if (!m) return 128; return parseInt(m[1]!, 16) * .2126 + parseInt(m[2]!, 16) * .7152 + parseInt(m[3]!, 16) * .0722; }
