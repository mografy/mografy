// Mografy Launch: what a product launch film needs on top of the runtime. Interface drawn on tilted slabs in real
// perspective with depth of field and a light behind the window, type that arrives big and soft and keeps settling,
// shapes that flood the frame, shots that pass through one another, and a hand that presses.
//
// Everything is a pure function of its arguments. The slab pass keeps GPU textures between frames only for parts with a
// `key`, whose pixels do not depend on time, so frames may be drawn in any order.
import { at, blurLayer, blurText, clamp, colorLerp, deviceTransform, ease, filmFrame, layer, lerp, measure, outputScale, roundRect, steady } from '../scene.js';
import type { Context2D, Curve, FrameContext, Paint, SetupContext, TextStyle } from '../index.js';

type Target2D = FrameContext | Context2D;
const native = (t: Target2D) => ('withCanvas' in t ? t.canvas : t) as Context2D;

/** Slow to leave, for what rushes out of the frame. */
export const inCubic: Curve = p => p * p * p;
/**
 * How a heavy thing arrives: it gathers speed over the first quarter, then lands long and soft. `ease.outCubic` starts
 * at full speed, which reads as a jerk on anything big; use this for windows, cards, pictures and the camera.
 */
export const arrive: Curve = p => 1 - (1 - p) ** 4 * (1 + 4 * p);

// ---------------------------------------------------------------- poses

/** Where a slab stands. Angles are degrees; `x`, `y` are its centre on the frame, `z` pushes it away. */
export interface Pose { x: number; y: number; z?: number; scale?: number; rx?: number; ry?: number; rz?: number }
/** The distance of the eye from the frame, in film units: smaller is a wider lens. */
export const LENS = 2000;
const full = (p: Pose) => ({ x: p.x, y: p.y, z: p.z ?? 0, scale: p.scale ?? 1, rx: p.rx ?? 0, ry: p.ry ?? 0, rz: p.rz ?? 0 });
type FullPose = ReturnType<typeof full>;

/** The same pose between two others; scale moves in log space so a push feels even. */
export function mixPose(a: Pose, b: Pose, k: number): Pose {
  const p = full(a), q = full(b), m = (n: keyof FullPose) => lerp(p[n], q[n], k);
  return { x: m('x'), y: m('y'), z: m('z'), scale: Math.exp(lerp(Math.log(p.scale), Math.log(q.scale), k)), rx: m('rx'), ry: m('ry'), rz: m('rz') };
}
/**
 * A pose over time from `[time, pose, curve?]` keys: one camera move through all of them. Without a curve the speed is
 * carried through each key (a fast move runs out into a slow one, a slow one gathers into the next), so nothing stops
 * and nothing jerks. A key that names a curve gets just that curve from the key before, and starts and ends on its own.
 * Keep the keys of a hold a little apart, or use `drift` after the last one, so the picture never dies.
 */
export function poses(list: readonly (readonly [time: number, pose: Pose, curve?: Curve])[]): (time: number) => Pose {
  const keys = list.map(k => full(k[1])).map(p => ({ ...p, scale: Math.log(p.scale) })), n = list.length, names = Object.keys(full({ x: 0, y: 0 })) as (keyof FullPose)[];
  const step = (i: number, c: keyof FullPose) => i < 0 || i >= n - 1 || list[i + 1]![2] ? 0 : (keys[i + 1]![c] - keys[i]![c]) / Math.max(1e-6, list[i + 1]![0] - list[i]![0]);
  // the speed at a key, per channel: between the two slopes when both run the same way (never past a key), else zero
  const speed = keys.map((_, i) => Object.fromEntries(names.map(c => {
    const a = step(i - 1, c), b = step(i, c); if (a * b <= 0) return [c, 0];
    const ha = list[i]![0] - list[i - 1]![0], hb = list[i + 1]![0] - list[i]![0], wa = 2 * hb + ha, wb = hb + 2 * ha;
    return [c, (wa + wb) / (wa / a + wb / b)];
  })) as unknown as FullPose);
  return time => {
    if (time <= list[0]![0]) return full(list[0]![1]);
    if (time >= list[n - 1]![0]) return full(list[n - 1]![1]);
    let i = 0; while (time > list[i + 1]![0]) i++;
    const [t0] = list[i]!, [t1, to, curve] = list[i + 1]!;
    if (curve) return mixPose(list[i]![1], to, at(time, t0, t1, curve));
    const h = t1 - t0, p = (time - t0) / h, q = 1 - p, a = keys[i]!, b = keys[i + 1]!, u = speed[i]!, v = speed[i + 1]!;
    const m = (c: keyof FullPose) => a[c] * (1 + 2 * p) * q * q + b[c] * p * p * (3 - 2 * p) + h * (u[c] * p * q * q - v[c] * p * p * q);
    return { x: m('x'), y: m('y'), z: m('z'), scale: Math.exp(m('scale')), rx: m('rx'), ry: m('ry'), rz: m('rz') };
  };
}
/** A slow continuous push (or turn) added to a pose, per second since `start`. The default is a 1.5 % push. */
export function drift(p: Pose, time: number, start: number, per: { scale?: number; x?: number; y?: number; rx?: number; ry?: number; rz?: number } = { scale: .015 }): Pose {
  const q = full(p), s = time - start;
  return { ...q, scale: q.scale * Math.exp((per.scale ?? 0) * s), x: q.x + (per.x ?? 0) * s, y: q.y + (per.y ?? 0) * s, rx: q.rx + (per.rx ?? 0) * s, ry: q.ry + (per.ry ?? 0) * s, rz: q.rz + (per.rz ?? 0) * s };
}

/**
 * The softness a fast slab needs on top of its motion blur, in film units. A frame is mixed from 16 moments, so past
 * about 60 units a frame thin lines and small type come out as combs, one copy per moment. Add it to the slab's `blur`:
 * `blur: own + swift(way, t, size)`. It is zero at reading speed.
 */
export function swift(way: (time: number) => Pose, time: number, size: readonly [number, number]): number {
  const d = 1 / 240, a = way(time - d), b = way(time + d); let far = 0;
  for (const u of [0, .25, .5, .75, 1]) for (const v of [0, .25, .5, .75, 1]) {
    const p = project(a, size, [size[0] * u, size[1] * v]), q = project(b, size, [size[0] * u, size[1] * v]);
    if (q.x > -60 && q.x < 1980 && q.y > -60 && q.y < 1140) far = Math.max(far, Math.hypot(q.x - p.x, q.y - p.y));
  }
  return clamp(far / (2 * d) / 960 * .6 - .7, 0, 6);
}

function axes(p: FullPose) {
  const r = Math.PI / 180, [sx, cx] = [Math.sin(p.rx * r), Math.cos(p.rx * r)], [sy, cy] = [Math.sin(p.ry * r), Math.cos(p.ry * r)], [sz, cz] = [Math.sin(p.rz * r), Math.cos(p.rz * r)];
  // roll in the plane, then pitch (positive rx: the top leans away), then yaw (positive ry: the right side goes away)
  const turn = (x: number, y: number): [number, number, number] => {
    const x1 = x * cz - y * sz, y1 = x * sz + y * cz, y2 = y1 * cx, z2 = -y1 * sx;
    return [x1 * cy - z2 * sy, y2, x1 * sy + z2 * cy];
  };
  return { u: turn(p.scale, 0), v: turn(0, p.scale) };
}
/** Where a point of a slab (its own pixels from the top left) lands on the frame, and how big one of its pixels is there. */
export function project(pose: Pose, size: readonly [number, number], point: readonly [number, number], frame: readonly [number, number] = [1920, 1080]) {
  const p = full(pose), { u, v } = axes(p), a = point[0] - size[0] / 2, b = point[1] - size[1] / 2;
  const X = p.x - frame[0] / 2 + u[0] * a + v[0] * b, Y = p.y - frame[1] / 2 + u[1] * a + v[1] * b, z = p.z + u[2] * a + v[2] * b, k = LENS / (LENS + z);
  return { x: frame[0] / 2 + X * k, y: frame[1] / 2 + Y * k, scale: p.scale * k, z };
}
/** A pose that puts `point` of the slab at `to` on the frame with the given scale and angles: aim, then read the pose. */
export function aim(size: readonly [number, number], point: readonly [number, number], to: readonly [number, number], p: Omit<Pose, 'x' | 'y'> = {}): Pose {
  let pose: Pose = { ...p, x: to[0], y: to[1] };
  for (let i = 0; i < 12; i++) { const q = project(pose, size, point); pose = { ...pose, x: pose.x + (to[0] - q.x) * .9, y: pose.y + (to[1] - q.y) * .9 }; }
  return pose;
}

/**
 * A slab standing on a ring round a point, its top towards the middle and leaning away, like the petals of a flower seen
 * from above. `angle` in degrees, 0 below the middle, 90 left of it; turn them all together and the ring spins. `gap` is the space on
 * the frame between the middle and the slab's near edge: what the words inside need.
 */
export function petal(size: readonly [number, number], middle: readonly [number, number], angle: number, gap: number, p: { tilt?: number; scale?: number; z?: number } = {}): Pose {
  const r = Math.PI / 180, a = angle * r, t = (p.tilt ?? 50) * r, u = [Math.cos(a), Math.sin(a), 0], v = [-Math.sin(a) * Math.cos(t), Math.cos(a) * Math.cos(t), -Math.sin(t)];
  const n = [u[1]! * v[2]!, -u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
  return aim(size, [size[0] / 2, 0], [middle[0] - Math.sin(a) * gap, middle[1] + Math.cos(a) * gap], { z: p.z ?? 0, scale: p.scale ?? 1, rz: Math.atan2(u[1]!, v[1]!) / r, rx: Math.atan2(n[1]!, Math.hypot(u[1]!, v[1]!)) / r, ry: Math.atan2(-n[0]!, n[2]!) / r });
}

// ---------------------------------------------------------------- the slab pass (WebGL 2)

const VS = `#version 300 es
in vec2 aAt; uniform vec2 uHalf; uniform float uPad; uniform vec3 uU, uV, uO; uniform vec4 uM; uniform vec2 uE, uOut; uniform vec2 uMid; uniform float uLens;
out vec2 vP; out float vZ;
void main() {
  vP = aAt * (uHalf + uPad); vec3 p = uO + uU * vP.x + uV * vP.y; vZ = p.z;
  float w = (uLens + p.z) / uLens; vec2 s = p.xy + uMid * w;
  vec2 d = vec2(uM.x * s.x + uM.z * s.y + uE.x * w, uM.y * s.x + uM.w * s.y + uE.y * w);
  gl_Position = vec4(d.x / uOut.x * 2. - w, w - d.y / uOut.y * 2., 0., w);
}`;
const FS = `#version 300 es
precision highp float;
in vec2 vP; in float vZ; out vec4 o;
uniform sampler2D uTex; uniform vec2 uHalf, uTexSize; uniform float uRadius, uBlur, uLensBlur, uFocus, uLens, uPx, uMaxBlur, uAlpha;
uniform vec4 uRimA, uRimB, uShadow; uniform vec3 uShadowAt, uFog; uniform float uRimW, uGlow, uGlowAt, uSheen, uSheenAt, uFogBy, uBody, uShadeBy; uniform vec4 uShade; uniform vec2 uShadeTo;
float box(vec2 p, vec2 h, float r) { vec2 q = abs(p) - h + r; return min(max(q.x, q.y), 0.) + length(max(q, 0.)) - r; }
void main() {
  vec2 dx = dFdx(vP), dy = dFdy(vP);
  float unit = max(1e-5, max(length(dx), length(dy)));               // slab pixels per device pixel
  float depth = max(0., abs(vZ - uFocus) - 24.);
  float coc = min(uMaxBlur, uBlur + uLensBlur * depth / (uLens + vZ)) * uPx;
  float d = box(vP, uHalf, uRadius), soft = unit * (.75 + coc * .8);
  float body = uBody * (1. - smoothstep(-soft, soft, d));
  vec4 c = vec4(0.);
  if (body > .002) {
    vec2 uv = (vP + uHalf) / (2. * uHalf);
    vec4 sharp = textureGrad(uTex, uv, dx / (2. * uHalf), dy / (2. * uHalf));
    if (coc < .35) c = sharp;
    else {
      vec2 tx = dx * uTexSize / (2. * uHalf), ty = dy * uTexSize / (2. * uHalf);
      float per = max(length(tx), length(ty)); float n = clamp(ceil(coc * 4.), 12., 56.);
      float lod = max(0., log2(per * max(1., coc * 2. / sqrt(n))));
      float sum = 0.;
      for (float i = 0.; i < 56.; i++) {
        if (i >= n) break;
        float r = sqrt((i + .5) / n) * coc * 1.25, a = i * 2.39996323;
        float w = 1. - .55 * (i + .5) / n;
        c += textureLod(uTex, uv + (dx * cos(a) + dy * sin(a)) * r / (2. * uHalf), lod) * w; sum += w;
      }
      c = mix(sharp, c / sum, smoothstep(.35, .9, coc));
    }
    float s = dot(vP / uHalf, normalize(vec2(.8, -.6))) * .5 + .5;
    float band = exp(-pow((s - uSheenAt) / .22, 2.));
    c.rgb += uSheen * band * c.a;
    float dim = smoothstep(uShade.w, 1., dot(vP / uHalf, uShadeTo) * .5 + .5) * uShadeBy;
    c.rgb = mix(c.rgb, uShade.rgb * c.a, dim);
    float fog = clamp(uFogBy * depth / 1000., 0., 1.);
    c.rgb = mix(c.rgb, uFog * c.a, fog);
  }
  // the light behind: two colours that swap round the window, strongest towards uGlowAt
  float ang = atan(vP.y / uHalf.y, vP.x / uHalf.x), face = .5 + .5 * cos(ang - uGlowAt);
  vec4 rim = mix(uRimB, uRimA, smoothstep(.15, .95, face));
  float edge = exp(-pow(d / (max(uRimW, 1.1 * unit) + soft * .6), 2.)) * rim.a;
  float away = max(0., d);
  float glow = uGlow > 0. ? rim.a * (.62 * exp(-away / (uGlow * .22)) + .38 * exp(-away / uGlow)) * mix(.25, 1., face) * smoothstep(0., 1., (uGlow * 4. - away) / uGlow) : 0.;
  vec2 q = vP - uShadowAt.xy; float sb = uShadowAt.z;
  float sh = sb > 0. ? uShadow.a * (1. - smoothstep(-sb, sb, box(q, uHalf * .96, uRadius + sb * .3))) : 0.;
  vec4 under = vec4(uShadow.rgb * sh, sh);
  under = vec4(rim.rgb * glow, glow * .7) + under * (1. - glow * .7);
  vec4 col = c * body + under * (1. - body);
  col.rgb = mix(col.rgb, rim.rgb, edge * .92) + rim.rgb * edge * .25 * (1. - body); col.a = max(col.a, edge * .92);
  o = col * uAlpha; o.rgb = min(o.rgb, vec3(1.)); o.a = min(1., max(o.a, max(o.r, max(o.g, o.b))));
}`;

export interface Rim { /** Colour where the light comes from. */ color: string; /** Colour on the far side. */ color2?: string; /** Degrees, 0 right, -90 top. */ at?: number; /** How far the glow reaches behind the window, in slab pixels. */ glow?: number; /** Line width. */ width?: number; alpha?: number }
export interface SlabOptions {
  /** The drawing's own size in pixels: draw the interface at the size you would design it. */
  size: readonly [width: number, height: number];
  pose: Pose;
  radius?: number;
  /** Names pixels that do not change with time: the texture is drawn once per key. Leave it out for a live drawing. */
  key?: string;
  /** Depth of field: how fast things out of the plane of focus soften (0 off, 60 gentle, 140 strong). */
  lens?: number;
  /** The point of the slab that is sharp, in its own pixels. Default: its centre. */
  focus?: readonly [number, number];
  /** Blur of the whole slab in film units: a focus pull. */
  blur?: number;
  rim?: Rim;
  shadow?: { color?: string; alpha?: number; y?: number; blur?: number };
  /** A soft band of light over the surface, 0–1, and where it is (0–1 across; move it with time). */
  sheen?: number; sheenAt?: number;
  /** Depth fades into this colour. */
  fog?: { color: string; by: number };
  /**
   * Light falling off across the surface: it darkens into the ground's colour towards `to` (degrees, 0 right, 90 down),
   * starting `from` (0–1 of the way). A white window in a dark film needs it, or it looks pasted on. `by` .5–.9.
   */
  shade?: { color: string; by: number; to?: number; from?: number };
  alpha?: number;
  /** Texture pixels per slab pixel. Default: what the pose needs, from 1 to 3. */
  res?: number;
}
interface Texture { tex: WebGLTexture; w: number; h: number; used: number }

/** A prepared launch renderer. Make one in setup with `prepareLaunch` and keep it in ctx.assets. */
export interface Launch { slab: SlabPass }
/** In setup: create the WebGL 2 pass (never in renderFrame). */
export function prepareLaunch(_ctx: SetupContext): Launch { return { slab: new SlabPass() }; }

class SlabPass {
  readonly canvas = new OffscreenCanvas(16, 16);
  readonly paper = new OffscreenCanvas(16, 16);
  private gl: WebGL2RenderingContext;
  private program: WebGLProgram;
  private u = new Map<string, WebGLUniformLocation | null>();
  private kept = new Map<string, Texture>();
  private live: WebGLTexture;
  private tick = 0;
  private aniso: EXT_texture_filter_anisotropic | null;
  constructor() {
    const gl = this.canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, preserveDrawingBuffer: true, antialias: false });
    if (!gl) throw new Error('launch.ts needs WebGL 2');
    this.gl = gl; this.aniso = gl.getExtension('EXT_texture_filter_anisotropic');
    const shader = (type: number, source: string) => {
      const s = gl.createShader(type)!; gl.shaderSource(s, source); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(`launch shader: ${gl.getShaderInfoLog(s)}`);
      return s;
    };
    const p = this.program = gl.createProgram()!;
    gl.attachShader(p, shader(gl.VERTEX_SHADER, VS)); gl.attachShader(p, shader(gl.FRAGMENT_SHADER, FS)); gl.bindAttribLocation(p, 0, 'aAt'); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`launch program: ${gl.getProgramInfoLog(p)}`);
    gl.useProgram(p);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    this.live = this.texture();
  }
  private texture() {
    const gl = this.gl, t = gl.createTexture()!; gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    if (this.aniso) gl.texParameterf(gl.TEXTURE_2D, this.aniso.TEXTURE_MAX_ANISOTROPY_EXT, 8);
    return t;
  }
  private loc(name: string) { if (!this.u.has(name)) this.u.set(name, this.gl.getUniformLocation(this.program, name)); return this.u.get(name)!; }
  /** Bind the drawing as the texture, drawn now or kept from an earlier frame. */
  source(size: readonly [number, number], res: number, key: string | undefined, draw: (c: Context2D) => void): [number, number] {
    const gl = this.gl, w = Math.max(1, Math.round(size[0] * res)), h = Math.max(1, Math.round(size[1] * res)), id = key === undefined ? '' : `${key}|${w}×${h}`;
    gl.activeTexture(gl.TEXTURE0);
    const old = id ? this.kept.get(id) : undefined;
    if (old) { old.used = ++this.tick; gl.bindTexture(gl.TEXTURE_2D, old.tex); return [w, h]; }
    if (this.paper.width !== w || this.paper.height !== h) { this.paper.width = w; this.paper.height = h; }
    const c = this.paper.getContext('2d')!; c.reset(); c.setTransform(w / size[0], 0, 0, h / size[1], 0, 0);
    filmFrame(c, size[0], size[1]); c.save(); draw(c); c.restore();
    let tex = this.live;
    if (id) {
      tex = this.texture(); this.kept.set(id, { tex, w, h, used: ++this.tick });
      if (this.kept.size > 40) { const [k, v] = [...this.kept].sort((a, b) => a[1].used - b[1].used)[0]!; gl.deleteTexture(v.tex); this.kept.delete(k); }
    }
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.paper); gl.generateMipmap(gl.TEXTURE_2D);
    return [w, h];
  }
  render(t: Target2D, o: SlabOptions, draw: (c: Context2D) => void) {
    const c = native(t), gl = this.gl, W = c.canvas.width, H = c.canvas.height, m = deviceTransform(t), p = full(o.pose), out = outputScale(t);
    const film: [number, number] = [W / out, H / out];
    if (this.canvas.width !== W || this.canvas.height !== H) { this.canvas.width = W; this.canvas.height = H; }
    const zoom = Math.sqrt(Math.abs(m.a * m.d - m.b * m.c));
    const near = Math.max(...[[0, 0], [1, 0], [0, 1], [1, 1]].map(([a, b]) => { const q = project(p, o.size, [a! * o.size[0], b! * o.size[1]], film); return q.z > -LENS * .8 ? q.scale : p.scale * 2; }));
    const want = (o.res ?? 1) * near * zoom, cap = Math.min(3, 4096 / Math.max(...o.size));
    const res = o.res !== undefined ? Math.min(cap, o.res * out) : Math.min(cap, Math.max(.5, Math.ceil(want * 2) / 2));   // steps of a half: a kept texture is not redrawn on every frame of a push
    gl.useProgram(this.program);
    const [tw, th] = this.source(o.size, res, o.key, draw);
    const f1 = (n: string, v: number) => gl.uniform1f(this.loc(n), v), f2 = (n: string, a: number, b: number) => gl.uniform2f(this.loc(n), a, b);
    const { u, v } = axes(p), rim = o.rim, glow = rim?.glow ?? 0, sh = o.shadow;
    const focus = o.focus ? project(p, o.size, o.focus, film).z : p.z;
    const blurBy = sh ? sh.blur ?? 90 : 0;
    const rgb = (value: string) => paint(c, value);
    f2('uHalf', o.size[0] / 2, o.size[1] / 2); f1('uPad', Math.max(24 + 40 * (o.blur ?? 0) / p.scale, (o.lens ?? 0) * .4 / p.scale, glow * 4, sh ? blurBy + Math.abs(sh.y ?? 50) + 10 : 0));
    gl.uniform3f(this.loc('uU'), ...u); gl.uniform3f(this.loc('uV'), ...v); gl.uniform3f(this.loc('uO'), p.x - film[0] / 2, p.y - film[1] / 2, p.z);
    f2('uMid', film[0] / 2, film[1] / 2); gl.uniform4f(this.loc('uM'), m.a, m.b, m.c, m.d); f2('uE', m.e, m.f); f2('uOut', W, H); f1('uLens', LENS);
    gl.uniform1i(this.loc('uTex'), 0); f2('uTexSize', tw, th); f1('uRadius', Math.min(o.radius ?? 24, o.size[0] / 2, o.size[1] / 2));
    f1('uBlur', Math.max(0, o.blur ?? 0)); f1('uLensBlur', Math.max(0, o.lens ?? 0)); f1('uFocus', focus); f1('uPx', zoom); f1('uMaxBlur', 60);
    const a = rim ? rgb(rim.color) : [0, 0, 0, 0] as const, b = rim ? rgb(rim.color2 ?? rim.color) : a, ra = rim?.alpha ?? 1;
    gl.uniform4f(this.loc('uRimA'), a[0], a[1], a[2], a[3] * ra); gl.uniform4f(this.loc('uRimB'), b[0], b[1], b[2], b[3] * ra);
    f1('uRimW', rim?.width ?? 1.6); f1('uGlow', glow); f1('uGlowAt', (rim?.at ?? -90) * Math.PI / 180);
    const sc = rgb(sh?.color ?? '#000'); gl.uniform4f(this.loc('uShadow'), sc[0], sc[1], sc[2], sh ? sh.alpha ?? .4 : 0); gl.uniform3f(this.loc('uShadowAt'), 0, sh?.y ?? 50, blurBy);
    f1('uSheen', o.sheen ?? 0); f1('uSheenAt', o.sheenAt ?? .5); const fog = rgb(o.fog?.color ?? '#000'); gl.uniform3f(this.loc('uFog'), fog[0], fog[1], fog[2]); f1('uFogBy', o.fog?.by ?? 0);
    const dim = rgb(o.shade?.color ?? '#000'), to = (o.shade?.to ?? 30) * Math.PI / 180, far = Math.abs(Math.cos(to)) + Math.abs(Math.sin(to));
    gl.uniform4f(this.loc('uShade'), dim[0], dim[1], dim[2], o.shade?.from ?? .45); f2('uShadeTo', Math.cos(to) / far, Math.sin(to) / far); f1('uShadeBy', o.shade?.by ?? 0);
    f1('uBody', 1); f1('uAlpha', 1);
    gl.viewport(0, 0, W, H); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); gl.disable(gl.BLEND);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    return this.canvas;
  }
}
const seen = new Map<string, readonly [number, number, number, number]>();
function paint(c: Context2D, value: string): readonly [number, number, number, number] {
  const old = seen.get(value); if (old) return old;
  c.save(); c.fillStyle = '#000000'; c.fillStyle = value; const v = String(c.fillStyle); c.restore();
  const n = v.startsWith('#') ? [1, 3, 5, 7].map(i => i < v.length ? parseInt(v.slice(i, i + 2), 16) / 255 : 1) : (v.match(/[\d.]+/g) ?? ['0', '0', '0', '0']).map((x, i) => i < 3 ? Number(x) / 255 : Number(x));
  const out = [n[0] ?? 0, n[1] ?? 0, n[2] ?? 0, n[3] ?? 1] as const; seen.set(value, out); return out;
}

/**
 * Draw an interface on a slab: `draw` paints it flat at its own size, the slab puts it in perspective with depth of
 * field, a lit edge, a light behind it and a coloured shadow. Fill the whole size in `draw`; the corners are cut for you.
 */
export function slab(t: Target2D, g: Launch, o: SlabOptions, draw: (c: Context2D) => void) {
  const alpha = clamp(o.alpha ?? 1); if (alpha <= .002) return;
  const c = native(t), canvas = g.slab.render(t, o, draw);
  c.save();
  try {
    c.globalAlpha *= alpha; c.filter = 'none'; c.shadowColor = 'transparent'; c.imageSmoothingEnabled = false;
    const d = deviceTransform(t), undo = d.inverse(); c.transform(undo.a, undo.b, undo.c, undo.d, undo.e, undo.f);
    c.drawImage(canvas, 0, 0);
  } finally { c.restore(); }
}

// ---------------------------------------------------------------- type

export interface KineticOptions {
  /** Seconds between characters (CJK) or words. Default 0.045. */
  step?: number;
  /** Seconds one part takes. Default 0.5. */
  duration?: number;
  /** Split on '' (characters, the default) or ' ' (words). */
  by?: '' | ' ';
  /** The line's size when it starts, against its settled size. Default 1.28. */
  from?: number;
  /** How much the line keeps shrinking, per second, for as long as it is on. Default 0.02; the end card 0.012. */
  settle?: number;
  /** The light the parts arrive in, before they take the style's own colour. */
  light?: string;
  /** Film time at which the line leaves, and how. */
  out?: number; leave?: 'up' | 'blur' | 'through' | 'shrink'; outDuration?: number;
}
/** The scale of a line that arrives big and goes on settling: fast in the first second, then a slow breath. */
export const settling = (time: number, start: number, from = 1.28, rate = .02) => { const s = Math.max(0, time - start); return 1 + (from - 1) * Math.exp(-4.2 * s) - rate * s; };
/**
 * One line of big type, centred on (x, y) unless the style says otherwise: parts arrive large, soft and faint from left
 * to right, the light passes over them, the whole line settles and keeps settling. Returns its width and scale.
 */
export function kinetic(t: Target2D, value: string, x: number, y: number, s: TextStyle, time: number, start: number, o: KineticOptions = {}) {
  const c = native(t), step = o.step ?? .045, duration = o.duration ?? .5, parts = (o.by ?? '') === '' ? [...value] : value.split(/(?<= )/);
  const width = measure(c, value, s), scale = settling(time, start, o.from ?? 1.28, o.settle ?? .02);
  const k = o.out === undefined ? 0 : at(time, o.out, o.out + (o.outDuration ?? .35), o.leave === 'through' ? inCubic : ease.inOutCubic), leave = o.leave ?? 'blur';
  if (time < start || k >= 1) return { width, scale };
  const zoom = scale * (leave === 'through' ? 1 + 1.6 * k : leave === 'shrink' ? 1 - .35 * k : 1), blurOut = k * s.size * (leave === 'through' ? .12 : .1);
  const left = s.align === 'left' || s.align === undefined ? 0 : s.align === 'right' ? -width : -width / 2, base = s.size * .36;
  c.save();
  try {
    c.translate(x, y - (leave === 'up' ? k * s.size * .5 : 0)); c.scale(zoom, zoom);
    let before = '';
    steady(c, 'kinetic', [left - s.size, -s.size * 1.3, width + s.size * 2, s.size * 2.6], c => parts.forEach((part, i) => {
      const from = start + i * step, p = at(time, from, from + duration, ease.outCubic), px = left + measure(c, before, s); before += part;
      if (p <= 0 || !part.trim()) return;
      const w = measure(c, part, s), grow = 1 + .35 * (1 - p);
      const color: Paint = o.light && typeof s.color === 'string' ? colorLerp(o.light, s.color, at(time, from + .12, from + duration + .25, ease.inOutCubic)) : s.color;
      c.save(); c.translate(px + w / 2, 0); c.scale(grow, grow);
      blurText(c, part, 0, base, { ...s, align: 'center', color, alpha: (s.alpha ?? 1) * p * (1 - k) }, s.size * .14 * (1 - p) + blurOut);
      c.restore();
    }));
  } finally { c.restore(); }
  return { width, scale };
}

export interface PhraseOptions {
  /** When each word (or character) can be read: a time for each, or seconds between them. It starts to move a little before. Default 0.09. */
  step?: number | readonly number[];
  /** What arrives at once: ' ' words (the default) or '' characters. */
  by?: '' | ' ';
  duration?: number;
  /** The hue the end of the line stands in. It stays there, so a finished line still has light in it. */
  tail?: string;
  /** How much of the line's end is in that light, in ems. Default 3. */
  reach?: number;
  /** A caret at the head of the line; for a line that is being written. */
  caret?: string;
  /** The head of the line never passes this x: a line wider than the frame runs past it, as if a camera followed. */
  stop?: number;
  /** Keep the head's light fading out, for a word that is still arriving: 0–1. Default 0. */
  fade?: number;
  alpha?: number; blur?: number;
}
/**
 * One line said as it is read: each word comes in from the right, soft, and the line keeps itself centred while it
 * grows, so it is always moving and always balanced. The end of the line stays in the film's hue. Returns the left edge,
 * the width so far and `at(i)`, the x of character i, for an object that lives inside the line.
 */
export function phrase(t: Target2D, value: string, x: number, y: number, s: TextStyle, time: number, start: number, o: PhraseOptions = {}) {
  const c = native(t), chars = [...value], duration = o.duration ?? .42, em = s.size, by = o.by ?? ' ';
  const edge: number[] = [0]; let before = ''; for (const ch of chars) { before += ch; edge.push(measure(c, before, s)); }
  let word = 0; const unit = chars.map((ch, i) => { if (by === '') return i; if (i && chars[i - 1] === ' ' && ch !== ' ') word++; return word; });
  const go = (u: number) => typeof o.step === 'object' ? o.step[u] ?? Infinity : start + u * (o.step ?? .09);
  const open = unit.map(u => at(time, go(u) - duration * .4, go(u) + duration * .6, arrive)), width = chars.reduce((w, _, i) => w + (edge[i + 1]! - edge[i]!) * open[i]!, 0);
  const left = Math.min(s.align === 'left' ? x : s.align === 'right' ? x - edge[chars.length]! : x - width / 2, (o.stop ?? Infinity) - width), reach = (o.reach ?? 3) * em, spot = (i: number) => left + chars.slice(0, i).reduce((w, _, n) => w + (edge[n + 1]! - edge[n]!) * open[n]!, 0);
  let cx = left;
  steady(c, 'phrase', [left - em, y - em * 1.2, width + em * 2.5, em * 2.4], c => { chars.forEach((ch, i) => {
    const k = open[i]!, w = edge[i + 1]! - edge[i]!; if (k > .004 && ch !== ' ') {
      const tail = clamp(1 - (left + width - cx - w / 2) / reach), color = o.tail && typeof s.color === 'string' ? colorLerp(s.color, o.tail, tail) : s.color;
      blurText(c, ch, cx + w - measure(c, ch, s) + (1 - k) * em * .55, y + em * .35, { ...s, align: 'left', color, alpha: (s.alpha ?? 1) * (o.alpha ?? 1) * clamp(k * 1.25) * (1 - (o.fade ?? 0) * tail) }, (1 - k) * em * .16 + (o.blur ?? 0));
    }
    cx += w * k;
  });
  if (o.caret) { c.save(); c.globalAlpha *= o.alpha ?? 1; c.fillStyle = o.caret; c.fillRect(left + width + em * .07, y - em * .46, Math.max(2, em * .03), em * .96); c.restore(); } });
  return { left, width, at: spot };
}

// ---------------------------------------------------------------- how one shot becomes the next

/** A shot under a focus pull, a push or a fade: one transform, one blur, one alpha for everything in it. */
export interface View { scale?: number; x?: number; y?: number; blur?: number; alpha?: number; /** The point it grows around. */ at?: readonly [number, number] }
export function view(t: Target2D, name: string, v: View, draw: (c: Context2D) => void) {
  const c = native(t), [px, py] = v.at ?? [960, 540], s = v.scale ?? 1;
  if ((v.alpha ?? 1) <= .002) return;
  const body = (b: Context2D) => { b.save(); try { b.translate(px + (v.x ?? 0), py + (v.y ?? 0)); b.scale(s, s); b.translate(-px, -py); draw(b); } finally { b.restore(); } };
  if ((v.blur ?? 0) > .3) blurLayer(c, name, v.blur!, body, { alpha: v.alpha ?? 1 }); else layer(c, name, v.alpha ?? 1, body);
}
/**
 * Two shots on one strip: while the camera goes from the first to the second, both are there and both move by the same way
 * at the same speed. `by` is how far the first one travels (its whole size, so that it is gone at the end); `span` seconds,
 * the cut in the middle. Draw the first at `out` and the second at `in`, opaque: nothing fades.
 */
export function pan(t: number, cut: number, by: readonly [number, number], span = .8): { k: number; out: readonly [number, number]; in: readonly [number, number] } {
  const u = at(t, cut - span / 2, cut + span / 2, ease.linear), k = u * u * u * (u * (u * 6 - 15) + 10); return { k, out: [by[0] * k, by[1] * k], in: [-by[0] * (1 - k), -by[1] * (1 - k)] };
}
/** Where something stands that is pushed up by an edge coming from below: at `rest` until the edge comes within `gap`, then ahead of it. */
export const pushed = (rest: number, edge: number, gap = 150, soft = 46) => { const d = (rest + gap - edge) / soft; return rest - soft * (d > 30 ? d : Math.log1p(Math.exp(d))); };
/** Pass through: the old shot rushes past the eye while the new one comes up from behind it. `k` 0–1, linear. */
export function through(k: number, at0: readonly [number, number] = [960, 540]): { out: View; in: View } {
  const a = inCubic(clamp(k / .62)), b = arrive(clamp((k - .3) / .7));
  return { out: { scale: 1 + 2.4 * a, blur: 26 * a, alpha: 1 - clamp((a - .35) / .6), at: at0 }, in: { scale: .62 + .38 * b, blur: 18 * (1 - b), alpha: clamp(b * 1.4), at: at0 } };
}
/** Lift: what is behind the pressed thing falls out of focus and back while the thing itself comes forward. */
export const lift = (k: number): View => ({ scale: 1 - .07 * k, blur: 22 * k, alpha: 1 - inCubic(clamp(k)) });
export type Box = readonly [x: number, y: number, width: number, height: number, radius?: number];
/**
 * A shape that grows until it is the new ground (and, with `k` running back, contracts into a mark). It opens sideways
 * first, so it reads as a thing that opens and not as a wipe. `fill` is a colour, or the next ground's own drawing.
 */
export function flood(t: Target2D, from: Box, k: number, fill: Paint | ((c: Context2D) => void), o: { frame?: readonly [number, number]; rim?: string; /** Both ways at once: for a ground that closes into a mark. */ even?: boolean } = {}) {
  const c = native(t), frame = o.frame ?? [1920, 1080], rim = o.rim; if (k <= 0) return;
  const b = ease.inOutCubic(clamp(k)), [x, y, w, h, r = 24] = from, narrow = clamp((1400 - w) / 800), a = o.even ? b : lerp(ease.outCubic(clamp(k * 1.25)), ease.inOutCubic(clamp(k * 1.12)), narrow) /* a narrow thing has far to go: it gathers speed first */, grow = 60;
  const X = lerp(x, -grow, a), Y = lerp(y, -grow, b), W = lerp(w, frame[0] + grow * 2, a), H = lerp(h, frame[1] + grow * 2, b);
  const p = roundRect(X, Y, W, H, lerp(r, Math.max(r, 120), Math.sin(Math.PI * clamp(k))) * (k >= 1 ? 0 : 1));
  c.save();
  if (rim && k < 1) { c.save(); if (o.even) c.globalAlpha *= clamp(k / .3); c.shadowColor = rim; c.shadowBlur = 90 * (c.canvas.width / frame[0]); c.fillStyle = rim; c.fill(p); c.restore(); }
  if (typeof fill === 'function') { c.clip(p); fill(c); } else { c.fillStyle = fill; c.fill(p); }
  c.restore();
}

/** A ring of light that opens from a point until the next ground fills the frame; `k` 0–1, linear. For a press that changes everything. */
export function iris(t: Target2D, x: number, y: number, k: number, next: (c: Context2D) => void, o: { colors?: readonly [string, string]; frame?: readonly [number, number] } = {}) {
  const c = native(t), [W, H] = o.frame ?? [1920, 1080], far = Math.hypot(Math.max(x, W - x), Math.max(y, H - y)) + 260; if (k <= 0) return;
  const r = far * ease.inOutCubic(clamp(k)), hole = new Path2D(); hole.arc(x, y, r, 0, Math.PI * 2);
  c.save(); c.clip(hole); next(c); c.restore(); if (k >= 1) return;
  const [a, b] = o.colors ?? ['#ffffff', '#ffffff'], g = c.createLinearGradient(x - r, y - r, x + r, y + r); g.addColorStop(0, a); g.addColorStop(1, b);
  c.save(); c.strokeStyle = g;
  for (const [by, w, al] of [[0, 14, 1], [-46, 60, .28], [-150, 170, .12]] as const) if (r + by > 2) { c.globalAlpha = al * clamp((1 - k) * 5); c.lineWidth = w * clamp(r / 300); c.beginPath(); c.arc(x, y, Math.max(1, r + by), 0, Math.PI * 2); c.stroke(); }
  c.restore();
}
/** A picture drawn into the top of the frame as if by suction: its waist narrows, then the leading edge spreads as it passes. `box` is where it stands, `k` 0–1. */
export function funnel(t: Target2D, box: Box, k: number, draw: (c: Context2D) => void, strips = 36) {
  const c = native(t), [x, y, w, h] = box, e = clamp(k), mid = x + w / 2, map = (v: number) => y + h * v - (y + h * 1.25) * inCubic(clamp(e * 1.15 - .15 * v)), wide = (v: number) => 1 - .16 * Math.sin(Math.PI * v) * Math.sin(Math.PI * clamp(e * 1.7)) - .1 * v * e + 1.1 * inCubic(e) * (1 - v);
  if (e <= 0) { draw(c); return; } if (e >= 1) return;
  for (let i = 0; i < strips; i++) {
    const a = i / strips, b = (i + 1) / strips, ya = map(a), yb = map(b), s = wide((a + b) / 2); if (yb < -4) continue;
    c.save(); c.beginPath(); c.rect(mid - w, ya, w * 2, yb - ya + 1); c.clip(); c.translate(mid, ya); c.scale(s, (yb - ya) / (h / strips)); c.translate(-mid, -(y + h * a)); draw(c); c.restore();
  }
}

// ---------------------------------------------------------------- light and the hand

export interface Glow { x: number; y: number; rx: number; ry: number; color: string; alpha?: number }
/** A big soft light on the ground (no filter, no banding when the film has a little grain). Move it slowly with time. */
export function light(t: Target2D, g: Glow) {
  const c = native(t), [r, gr, b] = paint(c, g.color).map(v => Math.round(v * 255)) as [number, number, number], a = g.alpha ?? 1;
  if (a <= .002) return;
  c.save(); c.translate(g.x, g.y); c.scale(g.rx, g.ry);
  const p = c.createRadialGradient(0, 0, 0, 0, 0, 1);
  for (let i = 0; i <= 12; i++) { const s = i / 12; p.addColorStop(s, `rgba(${r}, ${gr}, ${b}, ${(a * (1 - s) ** 2 * (1 + 2 * s)).toFixed(4)})`); }
  c.fillStyle = p; c.fillRect(-1, -1, 2, 2); c.restore();
}
const HAND = 'M-5 2 C-5 -2 5 -2 5 2 L5 30 C6 25 15 25 15.5 30 L16 34 C17 29 26 29.500 26 35 L26.500 38 C28 34 36 35 36 41 L36 58 C36 72 29 82 14 82 C3 82 -4 77 -10 67 L-23 45 C-26 39 -19 35 -14.500 39 L-5 49 Z';
const ARROW = 'M0 0 L0 72 L16.500 57 L28 84 L41 78.500 L29.500 52.500 L52 52.500 Z';
/** What `mografy check --motion` follows on every frame (nothing unless it is looking): the pointer, the controls and the lines of type. */
export interface Trace { pointers: { x: number; y: number; size: number; alpha: number; press: number; held?: boolean; shape?: string }[]; spots: { name: string; box: readonly number[]; click: boolean; on: number }[]; lines: { box: readonly [x: number, y: number, w: number, h: number]; text: string }[]; /** Type set over a photograph: its contrast against the worst of what lies under it. */ contrast?: { text: string; ratio: number }[] }
export const trace = (): Trace | undefined => (globalThis as { mografyTrace?: Trace }).mografyTrace;
/**
 * A pointer whose tip is at (x, y): a pointing hand, or with `shape: 'arrow'` an arrow. `size` is its height (about a tenth of
 * the frame, the same in the whole film); `press` 0–1 dips it; `held` while it carries something. It comes from outside the
 * frame and goes out of it: it is never faded in or out on the picture.
 */
export function hand(t: Target2D, x: number, y: number, o: { size?: number; press?: number; alpha?: number; fill?: string; line?: string; tilt?: number; shape?: 'hand' | 'arrow' | 'dot'; held?: boolean; /** Leave it out of the trace: a caller drawing one pointer in two shapes traces it once. */ trace?: boolean } = {}) {
  const c = native(t), a = o.alpha ?? 1; if (a <= .002) return; const shape = o.shape ?? 'hand', arrow = shape === 'arrow', size = o.size ?? 104, press = o.press ?? 0, line = o.line ?? '#17131d';
  if (o.trace !== false) trace()?.pointers.push({ x, y, size, alpha: a, press, shape, ...(o.held ? { held: true } : {}) });
  c.save(); c.globalAlpha *= a; c.translate(x, y);
  if (shape === 'dot') {
    // A fingertip on glass: a soft disc that presses in, and a ring that goes out from it.
    const r = size / 2;
    if (press > 0) { c.save(); c.globalAlpha *= .55 * press; c.strokeStyle = o.fill ?? '#fff'; c.lineWidth = r * .14; c.beginPath(); c.arc(0, 0, r * (1.05 + .7 * press), 0, Math.PI * 2); c.stroke(); c.restore(); }
    c.save(); c.shadowColor = 'rgba(0, 0, 0, .3)'; c.shadowBlur = r * .5; c.shadowOffsetY = r * .12; c.fillStyle = 'rgba(255, 255, 255, .5)';   /* what it presses still reads through it */ c.beginPath(); c.arc(0, 0, r * (1 - .14 * press), 0, Math.PI * 2); c.fill(); c.restore();
    c.strokeStyle = 'rgba(20, 20, 28, .34)'; c.lineWidth = Math.max(1, r * .06); c.beginPath(); c.arc(0, 0, r * (1 - .14 * press), 0, Math.PI * 2); c.stroke();
    c.restore(); return;
  }
  const s = size / 84 * (1 - .12 * press), p = new Path2D(arrow ? ARROW : HAND), w = Math.max(.7, 84 / Math.max(24, size));
  c.rotate((o.tilt ?? (arrow ? 0 : -8)) * Math.PI / 180); c.scale(s, s); c.lineJoin = c.lineCap = 'round';
  c.save(); c.shadowColor = 'rgba(0, 0, 0, .35)'; c.shadowBlur = 18; c.shadowOffsetY = 8; c.fillStyle = line; c.strokeStyle = line; c.lineWidth = 7 * Math.min(1, w * .6); c.stroke(p); c.restore();
  c.fillStyle = o.fill ?? '#fff'; c.strokeStyle = line; c.lineWidth = 4 * Math.min(1.6, w * .7); c.fill(p); c.stroke(p);
  if (!arrow) { c.lineWidth = 3.2; c.beginPath(); for (const [lx, y0, y1] of [[5, 30, 46], [15.700, 34, 48], [26.200, 38, 50]] as const) { c.moveTo(lx, y0); c.lineTo(lx, y1); } c.stroke(); }
  c.restore();
}
/** Position of the hand between stops `[time, x, y]`: it leaves slowly, arrives softly and bends a little on the way. */
export function handPath(stops: readonly (readonly [number, number, number])[]): (time: number) => { x: number; y: number } {
  return time => {
    const last = stops[stops.length - 1]!; if (time <= stops[0]![0]) return { x: stops[0]![1], y: stops[0]![2] };
    if (time >= last[0]) return { x: last[1], y: last[2] };
    let i = 0; while (time > stops[i + 1]![0]) i++;
    const a = stops[i]!, b = stops[i + 1]!, k = at(time, a[0], b[0], ease.inOutCubic), bend = Math.sin(Math.PI * k) * .08, dx = b[1] - a[1], dy = b[2] - a[2];
    return { x: a[1] + dx * k - dy * bend, y: a[2] + dy * k + dx * bend };
  };
}
/** The pose of a rectangle of a slab as a slab of its own, so a button or a row can leave the window it belongs to. */
export function part(pose: Pose, size: readonly [number, number], rect: readonly [number, number, number, number], frame: readonly [number, number] = [1920, 1080]): Pose {
  const q = project(pose, size, [rect[0] + rect[2] / 2, rect[1] + rect[3] / 2], frame), k = (LENS + q.z) / LENS;
  return { ...full(pose), x: frame[0] / 2 + (q.x - frame[0] / 2) * k, y: frame[1] / 2 + (q.y - frame[1] / 2) * k, z: q.z };
}
