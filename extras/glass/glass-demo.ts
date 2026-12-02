// A ten-second tour of glass.ts: a clear glass button glides over a moving wallpaper (the bezel bends the waves
// under it), two lenses magnify a headline, melt into one drop and pull apart again, and a frosted tab bar's
// selection slides from tab to tab, stretching like liquid on the way.
import { beats, clamp, ease, lerp, pr, spring } from '@mografy/runtime';
import type { FrameContext, SetupContext } from '@mografy/runtime';
import { prepareGlass, glass, pill, circle, rect, LOOKS } from './glass.js';
import type { Glass } from './glass.js';

const B = beats([
  { title: 'S01 Glass button', end: 3.4 },
  { title: 'S02 Melting lenses', end: 6.6 },
  { title: 'S03 Tab bar', end: 10 },
]);
export const meta = { width: 1920, height: 1080, duration: B.duration, fps: 30, background: '#f4f4f6', shots: B.shots };
export const params = {
  accent: { name: 'Accent colour', type: 'color' as const, default: '#ff5a3c' },
};
type Values = { accent: string };

export function setup(ctx: SetupContext) {
  ctx.assets.glass = prepareGlass(ctx);
}

const W = 1920, H = 1080;
const SANS = '"SF Pro Display", "Helvetica Neue", Helvetica, Arial, sans-serif';
type C = CanvasRenderingContext2D;

function wave(c: C, y: number, amp: number, phase: number, fill: string | CanvasGradient) {
  c.fillStyle = fill; c.beginPath(); c.moveTo(0, H);
  for (let x = 0; x <= W; x += 24) c.lineTo(x, y + amp * Math.sin(x / 520 + phase) + amp * .45 * Math.sin(x / 260 - phase * 1.3));
  c.lineTo(W, H); c.closePath(); c.fill();
}

function shot1(c: C, ctx: FrameContext, g: Glass, t: number) {
  // A wallpaper of slow waves: colour edges for the bezel to bend.
  const bg = c.createLinearGradient(0, 0, W, H); bg.addColorStop(0, '#f6cfe8'); bg.addColorStop(.45, '#c455e6'); bg.addColorStop(1, '#6d1fd6');
  c.fillStyle = bg; c.fillRect(0, 0, W, H);
  const pink = c.createLinearGradient(0, 500, 0, H); pink.addColorStop(0, '#f08ad8'); pink.addColorStop(1, '#c43fd8');
  wave(c, 610, 70, t * .5, pink);
  wave(c, 760, 60, t * .4 + 2, '#8d2ae0');
  const cyan = c.createLinearGradient(0, 800, 600, H); cyan.addColorStop(0, '#3fe0f0'); cyan.addColorStop(1, '#1f8fe8');
  c.fillStyle = cyan; c.beginPath(); c.ellipse(120 + 40 * Math.sin(t * .6), 1060, 520, 200, -.2, 0, 7); c.fill();
  // The button rises in, then glides across the wave edges.
  const rise = spring(t, .15, .9, .12), glide = ease.inOutSine(pr(t, .6, 3.4));
  const w = 520 * lerp(.9, 1, rise), h = 140 * lerp(.9, 1, rise);
  const x = lerp(560, 960, glide) - w / 2, y = lerp(560, 720, glide) - h / 2 + 60 * (1 - rise);
  glass(ctx, g, [pill(x, y, w, h)], { ...LOOKS.clear, alpha: clamp(rise * 1.6) });
  c.globalAlpha = clamp(rise * 1.6); c.fillStyle = '#ffffff'; c.font = `600 ${64 * h / 140}px ${SANS}`;
  c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('Glass', x + w / 2, y + h / 2 + 2); c.globalAlpha = 1;
}

function shot2(c: C, ctx: FrameContext, g: Glass, t: number) {
  c.fillStyle = '#f4f4f6'; c.fillRect(0, 0, W, H);
  const tg = c.createLinearGradient(420, 0, 1500, 0); tg.addColorStop(0, '#f2a33a'); tg.addColorStop(.5, '#f05a3a'); tg.addColorStop(1, '#e0306a');
  c.fillStyle = tg; c.font = `700 300px ${SANS}`; c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillText('GLASS', W / 2, H / 2 + 10);
  // Apart → one drop → apart again, drifting across the word.
  const together = ease.inOutCubic(pr(t, .4, 1.5)) - ease.inOutCubic(pr(t, 2.1, 3.1));
  const appear = clamp(spring(t, 0, .8, .1));
  const r1 = 200 * lerp(.85, 1, appear), r2 = 150 * lerp(.85, 1, appear);
  const gap = lerp(250, -40, together), cx = W / 2 + 60 * Math.sin(t * .8);
  glass(ctx, g, [circle(cx - gap - r1 * .5, H / 2 - 10, r1), circle(cx + gap + r2 * .5, H / 2 + 40 - 30 * together, r2)],
    { ...LOOKS.lens, merge: 120, alpha: appear });
}

const ICONS: ((c: C, x: number, y: number) => void)[] = [
  (c, x, y) => { c.beginPath(); c.roundRect(x - 26, y - 22, 52, 44, 10); c.moveTo(x - 26, y + 2); c.lineTo(x - 10, y + 2); c.lineTo(x - 6, y + 10); c.lineTo(x + 6, y + 10); c.lineTo(x + 10, y + 2); c.lineTo(x + 26, y + 2); c.stroke(); },
  (c, x, y) => { c.beginPath(); c.moveTo(x, y + 22); c.bezierCurveTo(x - 40, y - 4, x - 22, y - 34, x, y - 14); c.bezierCurveTo(x + 22, y - 34, x + 40, y - 4, x, y + 22); c.stroke(); },
  (c, x, y) => { c.beginPath(); c.moveTo(x - 20, y + 12); c.quadraticCurveTo(x - 20, y - 26, x, y - 26); c.quadraticCurveTo(x + 20, y - 26, x + 20, y + 12); c.lineTo(x + 26, y + 16); c.lineTo(x - 26, y + 16); c.closePath(); c.moveTo(x - 8, y + 24); c.lineTo(x + 8, y + 24); c.stroke(); },
  (c, x, y) => { c.beginPath(); c.arc(x, y - 10, 12, 0, 7); c.moveTo(x - 24, y + 26); c.quadraticCurveTo(x, y - 6, x + 24, y + 26); c.stroke(); },
];
function shot3(c: C, ctx: FrameContext, g: Glass, t: number, accent: string) {
  // Diagonal pastel bands drifting under the bar.
  c.fillStyle = '#f4b4c0'; c.fillRect(0, 0, W, H);
  const bands = ['#bfe8d8', '#f6d9c4', '#f4c2c6', '#f0a8b8', '#f7c6cf', '#bfe8d8'], drift = t * 60;
  bands.forEach((col, i) => {
    const x = -500 + i * 420 + drift;
    c.fillStyle = col; c.beginPath(); c.moveTo(x, H); c.lineTo(x + 620, 0); c.lineTo(x + 1000, 0); c.lineTo(x + 380, H); c.fill();
  });
  // Bar and a selection that slides between tabs, stretching while it moves.
  const barW = 900, barH = 190, bx = (W - barW) / 2;
  const inn = spring(t, 0, .9, .12), by = H / 2 - barH / 2 + 80 * (1 - inn);
  let pos = 0, stretch = 0;
  for (const s of [1.1, 2.0, 2.9]) { const p = ease.inOutCubic(pr(t, s - .4, s + .15)); pos += p; if (p > 0 && p < 1) stretch = Math.sin(p * Math.PI); }
  const tabW = (barW - 44) / 4, selW = 150 + 70 * stretch, selH = 150 - 16 * stretch;
  const sx = bx + 22 + tabW * (pos + .5) - selW / 2, sy = by + (barH - selH) / 2;
  glass(ctx, g, [pill(bx, by, barW, barH)], { ...LOOKS.regular, alpha: clamp(inn * 1.5) });
  glass(ctx, g, [rect(sx, sy, selW, selH, 40)], { ...LOOKS.clear, tint: 'rgba(255,255,255,0.32)', shadow: { opacity: 0, blur: 0, x: 0, y: 0 }, alpha: clamp(inn * 1.5) });
  c.lineWidth = 5.5; c.lineCap = 'round'; c.lineJoin = 'round';
  ICONS.forEach((draw, i) => {
    const on = clamp(1 - Math.abs(pos - i));
    c.globalAlpha = clamp(inn * 1.5); c.strokeStyle = on > .5 ? accent : '#ffffff';
    draw(c, bx + 22 + tabW * (i + .5), by + barH / 2);
  });
  c.globalAlpha = 1;
}

export function renderFrame(ctx: FrameContext, time: number, input: Readonly<Record<string, unknown>>) {
  const p = input as Values, g = ctx.assets.glass as Glass;
  const { beat, local } = B.at(time);
  ctx.withCanvas(c => {
    if (beat.index === 0) shot1(c, ctx, g, local);
    else if (beat.index === 1) shot2(c, ctx, g, local);
    else shot3(c, ctx, g, local, p.accent);
  });
}
