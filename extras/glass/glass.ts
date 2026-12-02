// Liquid Glass for Mografy scenes: shapes that refract, split light, frost and light up what is already drawn
// behind them, and melt into each other when they come close.
//
// One WebGL 2 pass per glass() call, drawn from signed distance fields, so edges stay exact at any output size
// and there is no state between frames: the same shapes over the same backdrop give the same pixels.
// prepareGlass() in setup creates the GL context and scratch canvases; glass() in renderFrame reads the frame
// drawn so far, renders the glass over that patch and puts it back. See liquid-glass.md.
//
// The part above "Mografy wrapper" is plain WebGL 2 with no Mografy imports, so other tools can reuse it.
import { deviceTransform } from '@mografy/runtime';
import type { FrameContext, SetupContext } from '@mografy/runtime';

// ---------------------------------------------------------------- shapes and looks

/** One glass shape in the current coordinate system (camera and local transforms apply). */
export interface GlassShape {
  /** Top-left corner and size, like roundRect. */
  x: number; y: number; width: number; height: number;
  /** Corner radius. Clamped to half the short side, so a large value gives a pill or a circle. */
  radius?: number;
  /** Corner smoothing 0..1 (Figma's "corner smoothing"): 0 is a plain arc, 0.6 is Apple's continuous corner. Default 0.6. */
  smoothing?: number;
  /** Rotation in radians about the shape's centre. */
  rotation?: number;
}

/** A pill: corners fully round. */
export const pill = (x: number, y: number, width: number, height: number, rotation = 0): GlassShape => ({ x, y, width, height, radius: Math.min(width, height) / 2, smoothing: 0, rotation });
/** A circle (or lens) of radius r centred on (cx, cy). */
export const circle = (cx: number, cy: number, r: number): GlassShape => ({ x: cx - r, y: cy - r, width: 2 * r, height: 2 * r, radius: r, smoothing: 0 });
/** A rounded rectangle with Apple's continuous corners. */
export const rect = (x: number, y: number, width: number, height: number, radius: number, o: { smoothing?: number; rotation?: number } = {}): GlassShape => ({ x, y, width, height, radius, smoothing: o.smoothing ?? 0.6, rotation: o.rotation ?? 0 });

export interface GlassLook {
  /** Frost: Gaussian blur of what shows through, in scene units. 0 is clear glass. */
  blur: number;
  /** Width of the curved rim, in scene units. Inside it the glass is flat and shows the backdrop undistorted; 'auto' is 45 % of the short half-side, at most 40. */
  bezel: number | 'auto';
  /** Glass thickness in scene units: how far the rim bends the backdrop. 'auto' is 30 for a squircle and 45 % of the short half-side for a dome, so a lens magnifies the same at any size. */
  thickness: number | 'auto';
  /** Index of refraction. 1 is no bending; 1.5 is glass; higher bends more. */
  ior: number;
  /** Chromatic dispersion 0..1: colour fringes along the rim, sampled across the spectrum. */
  dispersion: number;
  /** Melt distance in scene units: shapes closer than this flow into one body. 0 keeps them apart. */
  merge: number;
  /** Colour laid over what shows through, with its alpha as the amount (any CSS colour). */
  tint: string;
  /** Saturation of what shows through: 1 unchanged, Apple's glass is about 1.4. */
  saturation: number;
  /** Brightness of what shows through: 1 unchanged. */
  brightness: number;
  /** Direction the light comes from, in degrees: 0 from the right, -90 from above. */
  lightAngle: number;
  /** Small specular bloom on the rim corner that faces the light (a weaker one opposite), 0..1. */
  specular: number;
  /** Hairline edge light all round, 0..1: brightest where it faces the light and on the opposite corner. */
  rim: number;
  /** Milky glow just inside the rim, 0..1. */
  glow: number;
  /** Width of the bright hairline on the edge, in scene units. */
  rimWidth: number;
  /** Extra blur on the curved rim, in scene units: the bezel smears what it bends. */
  edgeBlur: number;
  /** Rim shape: 'squircle' (a bezel round a flat middle, for bars, buttons and cards) or 'dome' (curved all over, magnifies like a lens). */
  profile: 'squircle' | 'dome';
  /** Soft drop shadow under the glass; opacity 0 removes it. Lengths in scene units. */
  shadow: { opacity: number; blur: number; x: number; y: number };
  /** Opacity of the whole glass layer, for fades. */
  alpha: number;
}

// Tuned frame by frame against Apple's Liquid Glass: nearly colourless, lightly frosted, a crisp hairline rim,
// a narrow refracting bezel that smears what it bends, a milky glow inside the edge and an almost invisible shadow.
const BASE: GlassLook = {
  blur: 0, bezel: 'auto', thickness: 'auto', ior: 1.5, dispersion: 0, merge: 0, profile: 'squircle',
  tint: 'rgba(255,255,255,0.06)', saturation: 1.08, brightness: 1.03, lightAngle: -120,
  specular: 0.35, rim: 0.75, rimWidth: 1.2, glow: 0.22, edgeBlur: 3,
  shadow: { opacity: 0.08, blur: 36, x: 0, y: 10 }, alpha: 1,
};
/** Starting points. Spread one and change what the shot needs: `{ ...LOOKS.regular, tint: '#ff7a1a22' }`. */
export const LOOKS = Object.freeze({
  /** Apple's "clear" variant: no frost, the bezel bends the backdrop. Over photos, video and bright colour fields. */
  clear: { ...BASE },
  /** Apple's "regular" variant: lightly frosted and milky, the default for bars, buttons, cards and lists. */
  regular: { ...BASE, blur: 9, tint: 'rgba(255,255,255,0.12)', brightness: 1.04 },
  /** A magnifying lens: a round dome over the whole shape, enlarging what is under it and smearing it at the edge. */
  lens: { ...BASE, profile: 'dome', bezel: 1e6, thickness: 'auto', ior: 1.5, edgeBlur: 4, tint: 'rgba(255,255,255,0.04)', glow: 0.18, shadow: { opacity: 0.1, blur: 40, x: 0, y: 14 } },
  /** Dark tinted frost for light text on top. */
  dark: { ...BASE, blur: 16, brightness: 0.8, saturation: 1.1, tint: 'rgba(20,20,26,0.3)', glow: 0.12, rim: 0.5 },
} satisfies Record<string, GlassLook>);

// ---------------------------------------------------------------- WebGL core (no Mografy imports)

const MAX_SHAPES = 16;

const VERT = `#version 300 es
in vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }`;

// Downsample by averaging f × f texels of the patch (exact, whatever size the patch texture has grown to).
const COPY = `#version 300 es
precision highp float; out vec4 o; uniform sampler2D uTex; uniform int uF;
void main() {
  ivec2 base = ivec2(gl_FragCoord.xy) * uF;
  vec4 acc = vec4(0.0);
  for (int y = 0; y < 8; y++) { if (y >= uF) break; for (int x = 0; x < 8; x++) { if (x >= uF) break; acc += texelFetch(uTex, base + ivec2(x, y), 0); } }
  o = acc / float(uF * uF);
}`;

// One axis of a Gaussian. Sigma is at most ~6 texels here; larger blurs run on a smaller target.
const BLUR = `#version 300 es
precision highp float; out vec4 o; uniform sampler2D uTex; uniform vec2 uSize; uniform vec2 uDir; uniform float uSigma;
void main() {
  vec2 uv = gl_FragCoord.xy / uSize;
  int r = int(ceil(uSigma * 3.0));
  vec4 acc = texture(uTex, uv); float sum = 1.0;
  for (int i = 1; i <= 24; i++) {
    if (i > r) break;
    float x = float(i), w = exp(-0.5 * x * x / (uSigma * uSigma));
    acc += (texture(uTex, uv + uDir * x / uSize) + texture(uTex, uv - uDir * x / uSize)) * w; sum += 2.0 * w;
  }
  o = acc / sum;
}`;

const GLASS = `#version 300 es
precision highp float;
out vec4 o;
uniform sampler2D uBack, uFrost;
uniform float uFrostOn;
uniform vec2 uOrigin; uniform float uCanvasH;
uniform vec4 uRegion;                 // backdrop patch: device x, y of its corner, texture w, h
uniform vec2 uValid;                  // the part of the texture that holds the patch, in uv
uniform vec2 uFrostSize;              // device px the frost texture covers, from the patch corner
uniform sampler2D uEdgeTex; uniform vec2 uEdgeSize; uniform float uEdgeOn; // softer copy for the rim
uniform float uProf;                  // rim profile exponent: 2 a round dome (magnifies), 4 a squircle bezel (flat middle)
uniform float uLineW;                 // rim line width, device px
uniform vec4 uInv; uniform vec2 uInvE; // device px -> shape units
uniform vec4 uFwd;                    // shape-unit vectors -> device px (linear part)
uniform float uScale;                 // device px per shape unit
uniform int uCount;
uniform vec4 uA[${MAX_SHAPES}];       // centre x, y, half width, half height
uniform vec4 uB[${MAX_SHAPES}];       // radius, corner exponent, cos, sin
uniform float uMerge, uBezel, uThick, uIor, uDisp, uSat, uBright, uSpec, uRim, uFres, uAlpha;
uniform vec2 uLight;                  // unit vector towards the light, device space
uniform vec4 uTint;                   // straight rgb, amount
uniform vec4 uShadow;                 // opacity, blur, x, y (shape units)

float box(vec2 p, int i) {
  vec4 A = uA[i], B = uB[i];
  vec2 q = p - A.xy;
  q = vec2(B.z * q.x + B.w * q.y, -B.w * q.x + B.z * q.y);
  float r = B.x, n = B.y;
  vec2 d = abs(q) - A.zw + r;
  vec2 m = max(d, 0.0);
  float c = n < 2.01 ? length(m) : pow(pow(m.x, n) + pow(m.y, n), 1.0 / n);
  return c + min(max(d.x, d.y), 0.0) - r;
}
float smin(float a, float b, float k) {
  if (k <= 0.0) return min(a, b);
  float h = max(k - abs(a - b), 0.0) / k;
  return min(a, b) - h * h * h * k / 6.0;
}
float field(vec2 p) {
  float d = 1e9;
  for (int i = 0; i < ${MAX_SHAPES}; i++) { if (i >= uCount) break; d = smin(d, box(p, i), uMerge); }
  return d;
}
vec2 toShape(vec2 p) { return vec2(uInv.x * p.x + uInv.z * p.y, uInv.y * p.x + uInv.w * p.y) + uInvE; }
vec2 toDevice(vec2 v) { return vec2(uFwd.x * v.x + uFwd.z * v.y, uFwd.y * v.x + uFwd.w * v.y); }
vec3 unpm(vec4 c) { return c.a > 0.0 ? c.rgb / c.a : vec3(0.0); }
vec3 look(vec2 dev) {
  vec2 rel = dev - uRegion.xy;
  return unpm(uFrostOn > 0.5
    ? texture(uFrost, clamp(rel / uFrostSize, vec2(0.0), uValid * uRegion.zw / uFrostSize))
    : texture(uBack, clamp(rel / uRegion.zw, 0.5 / uRegion.zw, uValid)));
}
// The rim reads a softer copy: Apple's bezel smears what it bends.
vec3 lookEdge(vec2 dev) {
  if (uEdgeOn < 0.5) return look(dev);
  vec2 rel = dev - uRegion.xy;
  return unpm(texture(uEdgeTex, clamp(rel / uEdgeSize, vec2(0.0), uValid * uRegion.zw / uEdgeSize)));
}
// Convex profile (1 - u^n)^(1/n), u = 1 - x: height 0 at the edge rising to 1 where the rim ends. Its slope is the
// surface normal. n = 4 is a squircle bezel with a flat middle; n = 2 is a round dome that magnifies all over.
float slope(float x) {
  x = clamp(x, 0.0, 1.0);
  float u = 1.0 - x, un = pow(u, uProf);
  return pow(u, uProf - 1.0) * pow(max(1.0 - un, 1e-4), 1.0 / uProf - 1.0);
}
float profile(float x) { x = clamp(x, 0.0, 1.0); return pow(max(1.0 - pow(1.0 - x, uProf), 0.0), 1.0 / uProf); }

void main() {
  vec2 dev = uOrigin + vec2(gl_FragCoord.x, uCanvasH - gl_FragCoord.y);
  vec2 p = toShape(dev);
  float d = field(p);
  float px = 1.0 / uScale;

  // Drop shadow, behind the glass.
  float sh = 0.0;
  if (uShadow.x > 0.0) {
    float ds = field(p - uShadow.zw);
    float s = max(uShadow.y, px);
    sh = uShadow.x * (1.0 - smoothstep(-s * 0.6, s, ds));
  }
  float cover = clamp(0.5 - d * uScale, 0.0, 1.0);
  if (cover <= 0.0) { o = vec4(0.0, 0.0, 0.0, sh * uAlpha); return; }

  // Surface normal from the distance field and the rim profile.
  float e = px;
  vec2 g = vec2(field(p + vec2(e, 0.0)) - field(p - vec2(e, 0.0)), field(p + vec2(0.0, e)) - field(p - vec2(0.0, e)));
  float gl = length(g);
  vec2 outward = gl > 1e-6 ? g / gl : vec2(0.0);
  float inside = max(-d, 0.0);
  float x = inside / uBezel;
  float k = min(slope(x) * uThick / uBezel, 40.0);
  vec3 N = normalize(vec3(outward * k, 1.0));
  float depth = uThick * (0.6 + 0.4 * profile(x));
  float tilt = 1.0 - N.z;
  // The smear stays on the outer band of the rim, also on a dome whose curve reaches the middle.
  float smear = smoothstep(0.02, 0.5, tilt) * (1.0 - smoothstep(0.0, min(uBezel, 22.0), inside));

  // Refraction through the curved top, once per wavelength band when the light is split.
  vec3 I = vec3(0.0, 0.0, -1.0);
  vec3 col;
  if (uDisp > 0.001) {
    vec3 acc = vec3(0.0), wsum = vec3(0.0);
    for (int j = 0; j < 7; j++) {
      float f = float(j) / 6.0;                                     // 0 = red end, 1 = violet end
      float ior = uIor + uDisp * 0.09 * (f - 0.5) * 2.0;
      vec3 T = refract(I, N, 1.0 / ior);
      vec2 off = T.xy / max(-T.z, 0.15) * depth;
      vec2 q = dev + toDevice(off);
      vec3 c = mix(look(q), lookEdge(q), smear);
      vec3 w = vec3(clamp(1.5 - abs(f - 0.05) * 3.2, 0.0, 1.0), clamp(1.0 - abs(f - 0.5) * 3.2, 0.0, 1.0), clamp(1.5 - abs(f - 0.95) * 3.2, 0.0, 1.0));
      acc += c * w; wsum += w;
    }
    col = acc / wsum;
  } else {
    vec3 T = refract(I, N, 1.0 / uIor);
    vec2 q = dev + toDevice(T.xy / max(-T.z, 0.15) * depth);
    col = mix(look(q), lookEdge(q), smear);
  }

  // Vibrancy, brightness and tint.
  float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = max(mix(vec3(lum), col, uSat), 0.0) * uBright;
  col = mix(col, uTint.rgb, uTint.a);

  // Light, as Apple draws it: a crisp hairline on the edge (brightest where it faces the light and on the opposite
  // corner), a soft milky glow just inside the rim, and a small specular bloom on the lit corner.
  vec2 od = toDevice(outward); od = length(od) > 1e-6 ? normalize(od) : vec2(0.0);
  float facing = dot(od, uLight);
  float af = abs(facing);
  float line = clamp(uLineW + 0.5 - inside * uScale, 0.0, 1.0) * uRim * (0.35 + 0.65 * af * af);
  float glow = pow(tilt, 1.4) * uFres * (0.6 + 0.4 * af);
  float spec = smoothstep(0.15, 0.85, tilt) * (pow(max(facing, 0.0), 6.0) + 0.45 * pow(max(-facing, 0.0), 6.0)) * uSpec;
  col = col + (vec3(1.0) - col) * clamp(glow + spec, 0.0, 1.0);
  col = mix(col, vec3(1.0), clamp(line, 0.0, 1.0));

  vec4 glass = vec4(clamp(col, 0.0, 1.0), 1.0) * cover;
  o = (glass + vec4(0.0, 0.0, 0.0, sh) * (1.0 - cover)) * uAlpha;
}`;

type GL = WebGL2RenderingContext;
type Program = { p: WebGLProgram; u: Record<string, WebGLUniformLocation | null> };
interface Target { fbo: WebGLFramebuffer; tex: WebGLTexture; w: number; h: number }

/** Everything the core needs for one glass layer, in device pixels of the backdrop canvas. */
export interface GlassPass {
  /** The canvas whose pixels the glass bends. Its patch around the glass is copied, so it may be the canvas drawn on next. */
  backdrop: CanvasImageSource & { width: number; height: number };
  shapes: readonly GlassShape[];
  look: Omit<GlassLook, 'tint'> & { tint: [number, number, number, number] };
  /** Shape units -> device px, as a 2D affine matrix (a, b, c, d, e, f). Identity when shapes are in device px. */
  transform: [number, number, number, number, number, number];
}
/** The rendered patch: draw `canvas`'s (0, 0, width, height) at (x, y) in device px of the backdrop. */
export interface GlassResult { canvas: OffscreenCanvas; x: number; y: number; width: number; height: number }

export class GlassRenderer {
  readonly canvas: OffscreenCanvas;
  private gl: GL; private copy: Program; private blur: Program; private glass: Program;
  private back: WebGLTexture; private targets = new Map<string, Target>();
  private patch: OffscreenCanvas; private patch2d: OffscreenCanvasRenderingContext2D;

  constructor() {
    this.canvas = new OffscreenCanvas(64, 64);
    const gl = this.canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: true });
    if (!gl) throw new Error('WebGL 2 is unavailable in this browser, so Liquid Glass cannot render.');
    this.gl = gl;
    this.copy = this.program(COPY, ['uTex', 'uF']);
    this.blur = this.program(BLUR, ['uTex', 'uSize', 'uDir', 'uSigma']);
    this.glass = this.program(GLASS, ['uBack', 'uFrost', 'uFrostOn', 'uOrigin', 'uCanvasH', 'uRegion', 'uValid', 'uFrostSize', 'uInv', 'uInvE', 'uFwd', 'uScale', 'uCount', 'uA', 'uB',
      'uMerge', 'uBezel', 'uThick', 'uIor', 'uDisp', 'uSat', 'uBright', 'uSpec', 'uRim', 'uFres', 'uAlpha', 'uLight', 'uTint', 'uShadow', 'uEdgeTex', 'uEdgeSize', 'uEdgeOn', 'uProf', 'uLineW']);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST);
    this.back = this.texture(false);
    this.patch = new OffscreenCanvas(64, 64);
    this.patch2d = this.patch.getContext('2d')!;
  }

  private program(frag: string, uniforms: string[]): Program {
    const gl = this.gl;
    const shader = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(`Liquid Glass shader: ${gl.getShaderInfoLog(s)}`);
      return s;
    };
    const p = gl.createProgram()!;
    gl.attachShader(p, shader(gl.VERTEX_SHADER, VERT)); gl.attachShader(p, shader(gl.FRAGMENT_SHADER, frag));
    gl.bindAttribLocation(p, 0, 'aPos'); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`Liquid Glass program: ${gl.getProgramInfoLog(p)}`);
    const u: Record<string, WebGLUniformLocation | null> = {};
    for (const n of uniforms) u[n] = gl.getUniformLocation(p, n) ?? gl.getUniformLocation(p, `${n}[0]`);
    return { p, u };
  }
  private texture(mips: boolean) {
    const gl = this.gl, t = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    return t;
  }
  private target(name: string, w: number, h: number): Target {
    const gl = this.gl;
    w = Math.max(1, Math.round(w)); h = Math.max(1, Math.round(h));
    let t = this.targets.get(name);
    if (t && t.w === w && t.h === h) return t;
    if (t) { gl.deleteFramebuffer(t.fbo); gl.deleteTexture(t.tex); }
    const tex = this.texture(false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    const fbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    t = { fbo, tex, w, h };
    this.targets.set(name, t);
    return t;
  }
  private run(prog: Program, to: Target, set: (u: Program['u']) => void) {
    const gl = this.gl;
    gl.useProgram(prog.p);
    gl.bindFramebuffer(gl.FRAMEBUFFER, to.fbo);
    gl.viewport(0, 0, to.w, to.h);
    set(prog.u);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
  private bind(unit: number, tex: WebGLTexture) { const gl = this.gl; gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, tex); }

  /** Blur the patch's top-left w × h texels by sigma texels into the named targets; returns the texture and the device px it covers. */
  private frost(name: string, w: number, h: number, sigma: number): { tex: WebGLTexture; size: [number, number] } {
    const gl = this.gl;
    const f = Math.min(8, Math.max(1, Math.floor(sigma / 3)));
    const tw = Math.max(1, Math.ceil(w / f)), th = Math.max(1, Math.ceil(h / f)), s = Math.max(0.5, sigma / f);
    const a = this.target(`${name}:a`, tw, th), b = this.target(`${name}:b`, tw, th);
    this.run(this.copy, a, u => { this.bind(0, this.back); gl.uniform1i(u.uTex!, 0); gl.uniform1i(u.uF!, f); });
    this.run(this.blur, b, u => { this.bind(0, a.tex); gl.uniform1i(u.uTex!, 0); gl.uniform2f(u.uSize!, tw, th); gl.uniform2f(u.uDir!, 1, 0); gl.uniform1f(u.uSigma!, s); });
    this.run(this.blur, a, u => { this.bind(0, b.tex); gl.uniform1i(u.uTex!, 0); gl.uniform2f(u.uSize!, tw, th); gl.uniform2f(u.uDir!, 0, 1); gl.uniform1f(u.uSigma!, s); });
    return { tex: a.tex, size: [tw * f, th * f] };
  }

  /** Render one glass layer. Returns null when nothing of it falls on the backdrop. */
  render(pass: GlassPass): GlassResult | null {
    const gl = this.gl, L = pass.look, [ta, tb, tc, td, te, tf] = pass.transform;
    const scale = Math.sqrt(Math.abs(ta * td - tb * tc)) || 1;
    const shapes = pass.shapes.slice(0, MAX_SHAPES);
    if (!shapes.length || L.alpha <= 0) return null;

    // Bounds of the glass and its shadow in device px.
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const grow = L.merge * 0.5 + (L.shadow.opacity > 0 ? L.shadow.blur * 1.2 + Math.hypot(L.shadow.x, L.shadow.y) : 0) + 2 / scale;
    for (const s of shapes) {
      const cx = s.x + s.width / 2, cy = s.y + s.height / 2, rot = s.rotation ?? 0;
      const hw = Math.abs(s.width / 2 * Math.cos(rot)) + Math.abs(s.height / 2 * Math.sin(rot)) + grow;
      const hh = Math.abs(s.width / 2 * Math.sin(rot)) + Math.abs(s.height / 2 * Math.cos(rot)) + grow;
      for (const [px, py] of [[cx - hw, cy - hh], [cx + hw, cy - hh], [cx - hw, cy + hh], [cx + hw, cy + hh]] as const) {
        const dx = ta * px + tc * py + te, dy = tb * px + td * py + tf;
        x0 = Math.min(x0, dx); y0 = Math.min(y0, dy); x1 = Math.max(x1, dx); y1 = Math.max(y1, dy);
      }
    }
    const BW = pass.backdrop.width, BH = pass.backdrop.height;
    x0 = Math.max(0, Math.floor(x0)); y0 = Math.max(0, Math.floor(y0)); x1 = Math.min(BW, Math.ceil(x1)); y1 = Math.min(BH, Math.ceil(y1));
    const w = x1 - x0, h = y1 - y0;
    if (w <= 0 || h <= 0) return null;

    // The backdrop patch the glass can see: its bounds plus the reach of refraction and frost.
    const thick = L.thickness === 'auto' ? Math.max(30, ...shapes.map(s => Math.min(Math.abs(s.width), Math.abs(s.height)) * 0.25)) : L.thickness;
    const reach = (thick * 2.5 + Math.max(L.blur, L.edgeBlur) * 3) * scale + 4;
    const rx0 = Math.max(0, Math.floor(x0 - reach)), ry0 = Math.max(0, Math.floor(y0 - reach));
    const rx1 = Math.min(BW, Math.ceil(x1 + reach)), ry1 = Math.min(BH, Math.ceil(y1 + reach));
    const rw = rx1 - rx0, rh = ry1 - ry0;
    // Both scratch canvases take the backdrop's size, so the pixels never depend on what was drawn before.
    if (this.patch.width !== BW || this.patch.height !== BH) { this.patch.width = BW; this.patch.height = BH; }
    if (this.canvas.width !== BW || this.canvas.height !== BH) { this.canvas.width = BW; this.canvas.height = BH; }
    const pc = this.patch2d, PW = this.patch.width, PH = this.patch.height;
    pc.setTransform(1, 0, 0, 1, 0, 0); pc.globalAlpha = 1; pc.globalCompositeOperation = 'source-over';
    pc.clearRect(0, 0, PW, PH);
    pc.drawImage(pass.backdrop, rx0, ry0, rw, rh, 0, 0, rw, rh);

    // The whole patch canvas is uploaded; the shader reads its top-left rw × rh.
    this.bind(0, this.back);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.patch);
    const body = L.blur * scale > 0.3 ? this.frost('frost', rw, rh, L.blur * scale) : null;
    const edgeSigma = Math.max(L.blur, L.edgeBlur) * scale;
    const edge = L.edgeBlur * scale > 0.3 && L.edgeBlur > L.blur + 0.5 ? this.frost('edge', rw, rh, edgeSigma) : body;

    const CH = this.canvas.height;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, CH);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.viewport(0, CH - h, w, h);
    const P = this.glass, u = P.u;
    gl.useProgram(P.p);
    this.bind(0, this.back); this.bind(1, body?.tex ?? this.back); this.bind(2, edge?.tex ?? this.back);
    gl.uniform1i(u.uBack!, 0); gl.uniform1i(u.uFrost!, 1); gl.uniform1f(u.uFrostOn!, body ? 1 : 0);
    gl.uniform1i(u.uEdgeTex!, 2); gl.uniform1f(u.uEdgeOn!, edge ? 1 : 0);
    gl.uniform2f(u.uEdgeSize!, ...(edge?.size ?? [1, 1]));
    gl.uniform1f(u.uProf!, L.profile === 'dome' ? 2 : 4); gl.uniform1f(u.uLineW!, Math.max(0, L.rimWidth * scale));
    gl.uniform2f(u.uOrigin!, x0, y0); gl.uniform1f(u.uCanvasH!, CH);
    gl.uniform4f(u.uRegion!, rx0, ry0, PW, PH); gl.uniform2f(u.uValid!, (rw - 0.5) / PW, (rh - 0.5) / PH);
    gl.uniform2f(u.uFrostSize!, ...(body?.size ?? [1, 1]));
    const det = ta * td - tb * tc || 1;
    const ia = td / det, ib = -tb / det, ic = -tc / det, id = ta / det;
    gl.uniform4f(u.uInv!, ia, ib, ic, id); gl.uniform2f(u.uInvE!, -(ia * te + ic * tf), -(ib * te + id * tf));
    gl.uniform4f(u.uFwd!, ta, tb, tc, td); gl.uniform1f(u.uScale!, scale);
    gl.uniform1i(u.uCount!, shapes.length);
    const A = new Float32Array(MAX_SHAPES * 4), B = new Float32Array(MAX_SHAPES * 4);
    let minHalf = Infinity;
    shapes.forEach((s, i) => {
      const hw = Math.abs(s.width) / 2, hh = Math.abs(s.height) / 2, short = Math.min(hw, hh);
      const smooth = Math.min(1, Math.max(0, s.smoothing ?? 0.6));
      // Continuous corners: a superellipse corner, enlarged so it reads as the same radius as an arc.
      const r = Math.min(short, Math.max(0, s.radius ?? 0) * (1 + 0.32 * smooth));
      const rot = s.rotation ?? 0;
      A.set([s.x + hw, s.y + hh, hw, hh], i * 4); B.set([r, 2 + 2.2 * smooth, Math.cos(rot), Math.sin(rot)], i * 4);
      minHalf = Math.min(minHalf, short);
    });
    gl.uniform4fv(u.uA!, A); gl.uniform4fv(u.uB!, B);
    const bezel = L.bezel === 'auto' ? Math.min(40, minHalf * 0.45) : Math.min(L.bezel, minHalf + L.merge);
    gl.uniform1f(u.uMerge!, Math.max(0, L.merge)); gl.uniform1f(u.uBezel!, Math.max(1e-3, bezel)); gl.uniform1f(u.uThick!, Math.max(0, L.thickness === 'auto' ? (L.profile === 'dome' ? minHalf * 0.45 : 30) : L.thickness));
    gl.uniform1f(u.uIor!, Math.max(1, L.ior)); gl.uniform1f(u.uDisp!, Math.max(0, L.dispersion));
    gl.uniform1f(u.uSat!, L.saturation); gl.uniform1f(u.uBright!, L.brightness);
    gl.uniform1f(u.uSpec!, L.specular); gl.uniform1f(u.uRim!, L.rim); gl.uniform1f(u.uFres!, L.glow); gl.uniform1f(u.uAlpha!, Math.min(1, Math.max(0, L.alpha)));
    // The light direction is given on screen, so it stays put when the camera rolls.
    const la = L.lightAngle * Math.PI / 180;
    gl.uniform2f(u.uLight!, -Math.cos(la), -Math.sin(la));
    gl.uniform4f(u.uTint!, ...L.tint);
    gl.uniform4f(u.uShadow!, Math.max(0, L.shadow.opacity), L.shadow.blur, L.shadow.x, L.shadow.y);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    return { canvas: this.canvas, x: x0, y: y0, width: w, height: h };
  }
}

// ---------------------------------------------------------------- Mografy wrapper

type Context2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
type Target2D = FrameContext | Context2D;

/** A prepared glass renderer. Make one in setup with prepareGlass and keep it in ctx.assets. */
export interface Glass { renderer: GlassRenderer }

/** In setup: create the WebGL 2 renderer and its scratch canvases (never in renderFrame). */
export function prepareGlass(_ctx: SetupContext): Glass {
  return { renderer: new GlassRenderer() };
}

const COLOR = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+%?))?\s*\)$/;
function parseColor(c: Context2D, color: string): [number, number, number, number] {
  // Let the canvas normalise any CSS colour (and apply the project's colour swaps on the runtime's context).
  c.save(); c.fillStyle = '#000000'; c.fillStyle = color; const v = String(c.fillStyle); c.restore();
  if (v.startsWith('#')) {
    const n = parseInt(v.slice(1, 7), 16), a = v.length >= 9 ? parseInt(v.slice(7, 9), 16) / 255 : 1;
    return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255, a];
  }
  const m = COLOR.exec(v);
  if (!m) return [1, 1, 1, 0];
  const a = m[4] === undefined ? 1 : m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
  return [Number(m[1]) / 255, Number(m[2]) / 255, Number(m[3]) / 255, a];
}

/**
 * In renderFrame: draw Liquid Glass shapes over everything drawn so far on this context. Shapes use the current
 * coordinate system, so the camera (withCamera) and local transforms move and scale them like any other draw.
 * Shapes in one call share a look and melt together within `look.merge`; use separate calls for separate looks.
 * Draw what the glass should bend first, glass next, then labels and icons that sit on the glass.
 */
export function glass(t: Target2D, g: Glass, shapes: readonly GlassShape[], look: Partial<GlassLook> = {}) {
  const c = ('withCanvas' in t ? t.canvas : t) as Context2D;
  const L = { ...LOOKS.regular, ...look, shadow: { ...LOOKS.regular.shadow, ...look.shadow } };
  const m = deviceTransform(t);
  const out = g.renderer.render({
    backdrop: c.canvas as GlassPass['backdrop'],
    shapes, look: { ...L, tint: parseColor(c, L.tint) },
    transform: [m.a, m.b, m.c, m.d, m.e, m.f],
  });
  if (!out) return;
  // Put the patch back in device pixels, untouched by the current transform, filters or shadows.
  const raw = (c.canvas as OffscreenCanvas).getContext('2d') as Context2D;
  raw.save();
  try {
    raw.setTransform(1, 0, 0, 1, 0, 0);
    raw.globalAlpha = 1; raw.globalCompositeOperation = 'source-over'; raw.filter = 'none';
    raw.shadowColor = 'transparent'; raw.shadowBlur = 0; raw.imageSmoothingEnabled = false;
    // The glass already contains the backdrop it bends, so the patch replaces what is under the shape.
    raw.drawImage(out.canvas, 0, 0, out.width, out.height, out.x, out.y, out.width, out.height);
  } finally { raw.restore(); }
}
