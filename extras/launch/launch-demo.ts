// A tour of launch.ts in 9 s: a question, a window that rises in perspective, a focus pull on its button, the ground
// that opens out of it, and a name. Replace the copy and the window; keep the beats.
import { at, beats, clamp, ease, pulse, roundRect, springs, text } from '@mografy/runtime';
import type { Context2D, FrameContext, SetupContext, TextStyle } from '@mografy/runtime';
import { aim, drift, flood, hand, handPath, kinetic, lift, light, part, poses, prepareLaunch, project, slab } from './launch.js';
import type { Launch } from './launch.js';

export const BEATS = beats([
  { title: 'S01 A question', end: 1.8, handoff: .6, job: 'hook', via: 'rise' },
  { title: 'S02 The window', end: 4, handoff: .6, job: 'demo', via: 'push' },
  { title: 'S03 One press', end: 5.8, handoff: .5, job: 'demo', via: 'flood' },
  { title: 'S04 The name', end: 9, job: 'end' },
]);
export const meta = { width: 1920, height: 1080, duration: BEATS.duration, fps: 60, background: '#0e1218', shots: BEATS.shots, pace: 'launch' as const };
export const params = {};
export async function setup(ctx: SetupContext) { ctx.assets.launch = prepareLaunch(ctx); }

const C = { night: '#0e1218', day: '#f3f8f4', ink: '#132019', soft: '#6f8078', mint: '#4fd6a0', deep: '#12805a', sky: '#5aa9ff' };
const BIG: TextStyle = { size: 170, weight: 700, color: '#f2fbf6', align: 'center', family: 'system-ui, sans-serif' };
const UI = (size: number, color: string, weight = 500): TextStyle => ({ size, color, weight, family: 'system-ui, sans-serif' });
const WIN = [1600, 960] as const, SEND = [1230, 820, 310, 92] as const;
const RIM = { color: C.mint, color2: C.sky, at: -60, glow: 70, width: 2 };

const pose = poses([
  [1.3, { x: 1000, y: 1700, z: 300, scale: .95, rx: 56, rz: 7 }],
  [2.4, { x: 980, y: 620, z: 60, scale: .92, rx: 20, ry: -19, rz: 4 }, ease.outCubic],
  [3.6, { x: 970, y: 610, z: 20, scale: .95, rx: 17, ry: -14, rz: 3 }, ease.linear],
  [4.5, aim(WIN, [1280, 800], [960, 540], { scale: 1.7, rx: 8, ry: -8 }), ease.inOutCubic],
  [5.6, aim(WIN, [1320, 820], [960, 540], { scale: 1.78, rx: 6, ry: -4 }), ease.linear],
]);

function windowUi(c: Context2D, button: boolean) {
  const box = (x: number, y: number, w: number, h: number, r: number, color: string) => { c.fillStyle = color; c.fill(roundRect(x, y, w, h, r)); };
  box(0, 0, ...WIN, 0, '#fbfdfb'); box(0, 0, 280, WIN[1], 0, C.ink);
  ['Today', 'Clients', 'Plans', 'Photos', 'Messages'].forEach((s, i) => { if (!i) box(20, 110, 240, 56, 16, '#21362b'); box(40, 126 + i * 66, 24, 24, 8, i ? '#4c6458' : C.mint); text(c, s, 82, 146 + i * 66, UI(24, i ? '#a9bcb2' : '#ffffff')); });
  text(c, 'Thursday', 330, 88, UI(44, C.ink, 700)); text(c, '6 visits, 2 still to confirm', 330, 130, UI(23, C.soft));
  for (let i = 0; i < 6; i++) {
    const x = 330 + i % 3 * 410, y = 170 + Math.floor(i / 3) * 310, g = c.createLinearGradient(x, y, x + 380, y + 170);
    box(x, y, 386, 286, 22, '#ffffff'); c.strokeStyle = '#e0eae4'; c.lineWidth = 2; c.stroke(roundRect(x, y, 386, 286, 22));
    g.addColorStop(0, ['#b9ecd2', '#bfe0ff', '#ffe2b8', '#d8d2ff', '#ffd0cb', '#cdeeb8'][i]!); g.addColorStop(1, ['#4fa98a', '#4f86c9', '#d99a4a', '#7d6fd0', '#d0736d', '#6fa957'][i]!);
    c.fillStyle = g; c.fill(roundRect(x + 12, y + 12, 362, 160, 16)); c.fillStyle = 'rgba(255, 255, 255, .35)'; for (let n = 0; n < 3; n++) { c.beginPath(); c.arc(x + 80 + n * 110, y + 172 - n * 18, 50 + n * 12, Math.PI, 0); c.fill(); }
    text(c, ['Hill House', 'Roof garden', 'Court 12', 'Old mill', 'Corner plot', 'Long yard'][i]!, x + 22, y + 214, UI(27, C.ink, 700)); text(c, `${9 + i}:30  ·  ${40 + i * 12} m²`, x + 22, y + 252, UI(21, C.soft)); box(x + 296, y + 226, 68, 32, 16, i % 3 === 1 ? '#fff0d6' : '#dcf5ea'); text(c, i % 3 === 1 ? 'Ask' : 'Set', x + 330, y + 249, { ...UI(19, i % 3 === 1 ? '#a06410' : C.deep), align: 'center' });
  }
  text(c, 'Send the day to everyone', 330, 878, UI(32, C.ink, 700)); if (button) send(c, SEND[0], SEND[1]);
}
function send(c: Context2D, x: number, y: number) { const g = c.createLinearGradient(x, y, x + SEND[2], y + SEND[3]); g.addColorStop(0, '#1c9a6d'); g.addColorStop(1, C.deep); c.fillStyle = g; c.fill(roundRect(x, y, SEND[2], SEND[3], 46)); text(c, 'Send', x + SEND[2] / 2, y + 60, { ...UI(40, '#ffffff', 700), align: 'center' }); }

const PRESS = 4.95, way = handPath([[4.1, 1900, 1180], [4.8, 1205, 610]]);
function night(c: Context2D, t: number) {
  c.fillStyle = C.night; c.fillRect(0, 0, 1920, 1080);
  light(c, { x: 960 + 180 * Math.sin(t * .6), y: 1240, rx: 1400, ry: 700, color: C.deep, alpha: .75 }); light(c, { x: 300 + 120 * Math.cos(t * .5), y: -60, rx: 1000, ry: 620, color: '#244a86', alpha: .5 });
}
function day(c: Context2D, t: number) {
  c.fillStyle = C.day; c.fillRect(0, 0, 1920, 1080);
  light(c, { x: 400 + 160 * Math.sin(t * .7), y: 1140, rx: 1300, ry: 760, color: '#9fe8c8', alpha: .7 }); light(c, { x: 1600, y: -40, rx: 1000, ry: 600, color: '#c2ddff', alpha: .6 });
}

export function renderFrame(ctx: FrameContext, t: number) {
  const g = ctx.assets.launch as Launch;
  ctx.withCanvas(c => {
    const open = clamp((t - 5.45) / .65);
    if (open < 1) {
      night(c, t);
      if (t < 2.2) kinetic(c, 'Who comes when?', 960, 540, BIG, t, .05, { by: ' ', step: .12, light: C.mint, out: 1.5, leave: 'up', settle: .03 });
      if (t > 1.3) {
        const p = pose(t), pull = at(t, 4, 4.6, ease.inOutCubic), gone = lift(at(t, PRESS, PRESS + .5, ease.inOutCubic)), dip = pulse(t, PRESS, .07);
        slab(c, g, { size: WIN, pose: { ...p, scale: p.scale! * gone.scale! }, key: pull > 0 ? 'rest' : 'window', radius: 30, lens: 50, focus: [1000, 640], blur: 9 * pull + gone.blur!, rim: RIM, shadow: { color: '#000', alpha: .45, y: 70, blur: 120 }, sheen: .1, sheenAt: (t - 1.4) * .6, alpha: gone.alpha! }, l => windowUi(l, pull <= 0));
        if (pull > 0 && open <= .02) slab(c, g, { size: [SEND[2], SEND[3]], key: 'send', pose: { ...part(p, WIN, SEND), scale: p.scale! * (1 + .06 * pull) * (1 - .08 * dip) }, radius: 46, rim: { ...RIM, glow: 34 * pull }, shadow: { color: '#000', alpha: .4 * pull, y: 20, blur: 40 } }, l => send(l, 0, 0));
        const h = way(t), away = at(t, 5.15, 5.5, ease.inOutCubic); hand(c, h.x, h.y + 500 * away, { press: dip, alpha: 1 - away });
        const at0 = project(p, WIN, [SEND[0] + SEND[2] / 2, SEND[1] + SEND[3] / 2]);
        flood(c, [at0.x - 270, at0.y - 80, 540, 160, 80], open, l => day(l, t), { rim: C.mint });
      }
    } else day(c, t);
    const s = drift({ x: 0, y: 0 }, t, 6, { scale: -.012 }).scale!, k = at(t, 6.05, 6.6, springs.pop);
    if (k > 0) { c.save(); c.translate(960, 540); c.scale(s, s); c.fillStyle = C.deep; c.fill(roundRect(-390, -70 * k, 140 * k, 140 * k, 44 * k)); c.fillStyle = C.mint; c.beginPath(); c.arc(-390 + 70 * k, 0, 30 * k, 0, 7); c.fill(); c.restore(); }
    kinetic(c, 'Plotwise', 1110, 540, { ...BIG, size: 190, color: C.ink }, t, 6.25, { light: C.mint, settle: .012 });
  });
}
