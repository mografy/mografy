// Liquid Glass: a shape that bends, frosts and tints what is behind it, with a lit rim.
// One WebGL2 program set, shared by the editor canvas and the video / GIF exporters, so both look the same.
//
// How it works, per glass layer:
//   mask      the shape, drawn white on a scratch canvas (optionally "melted": blurred and re-thresholded,
//             which makes separate parts of one shape flow into each other)
//   height    the mask blurred by the rim depth: 0.5 on the edge, 1 deep inside. Its slope is the surface
//             normal of a rounded glass bezel, so pixels near the rim look at the backdrop further inside
//   frost     the backdrop blurred (three levels when the blur is progressive)
//   compose   refract (per colour channel for dispersion), saturate, tint, add the rim light

import { parseColor } from '../model/color.ts';

type GL = WebGL2RenderingContext;
export interface GlassParams {
  /** All lengths in pixels of the textures passed in. */
  blur: number; refract: number; depth: number; melt: number;
  /** 0..1 */ disperse: number; light: number; prog: number;
  /** Degrees; 0 points right, -90 up. */ angle: number; progAngle: number;
  /** 1 = unchanged. */ sat: number;
  tint: string;
  /** The shape's extent along the progressive direction, as a share of the texture (centre, half-size in 0..1 units). */
  box: [number, number, number, number];
}

const VERT = `#version 300 es
in vec2 aPos; out vec2 vUv; uniform float uFlip;
void main() { vUv = aPos * 0.5 + 0.5; gl_Position = vec4(aPos.x, aPos.y * uFlip, 0.0, 1.0); }`;

const COPY = `#version 300 es
precision highp float; in vec2 vUv; out vec4 o; uniform sampler2D uTex;
void main() { o = texture(uTex, vUv); }`;

// A 49-tap Gaussian along one axis. Sources are down-scaled first so sigma never exceeds ~8 texels here.
const BLUR = `#version 300 es
precision highp float; in vec2 vUv; out vec4 o; uniform sampler2D uTex; uniform vec2 uStep; uniform float uSigma;
void main() {
  vec4 acc = vec4(0.0); float sum = 0.0;
  for (int i = -24; i <= 24; i++) {
    float x = float(i), w = exp(-0.5 * x * x / (uSigma * uSigma));
    acc += texture(uTex, vUv + uStep * x) * w; sum += w;
  }
  o = acc / sum;
}`;

// Melt: a blurred mask cut back to a crisp edge; shapes closer than the blur fuse.
const THRESH = `#version 300 es
precision highp float; in vec2 vUv; out vec4 o; uniform sampler2D uTex; uniform float uEdge;
// The edge is about one pixel wide everywhere, also where the slope is shallow (the neck between two melting parts).
void main() { float v = texture(uTex, vUv).a; float e = min(uEdge, max(fwidth(v) * 0.7, 1e-4)); float m = smoothstep(0.5 - e, 0.5 + e, v); o = vec4(m); }`;

const COMPOSE = `#version 300 es
precision highp float; in vec2 vUv; out vec4 o;
uniform sampler2D uBack, uBlur, uMid, uMask, uHeight;
uniform vec2 uPx; uniform float uRefract, uDisperse, uLight, uSat, uFrost, uProg, uGrad;
uniform vec2 uLightDir, uProgDir; uniform vec4 uTint, uBox;
vec4 look(vec2 uv, float level) {
  uv = clamp(uv, vec2(0.0), vec2(1.0));
  if (uFrost < 0.5) return texture(uBack, uv);
  if (uProg < 0.5) return texture(uBlur, uv);
  vec4 a = texture(uBack, uv), b = texture(uMid, uv), c = texture(uBlur, uv);
  return level < 0.5 ? mix(a, b, level * 2.0) : mix(b, c, level * 2.0 - 2.0 + 1.0);
}
void main() {
  float m = texture(uMask, vUv).a;
  if (m <= 0.002) { o = vec4(0.0); return; }
  float h = texture(uHeight, vUv).a;
  vec2 e = uPx * uGrad;
  vec2 g = vec2(texture(uHeight, vUv + vec2(e.x, 0.0)).a - texture(uHeight, vUv - vec2(e.x, 0.0)).a,
                texture(uHeight, vUv + vec2(0.0, e.y)).a - texture(uHeight, vUv - vec2(0.0, e.y)).a);
  float gl = length(g);
  vec2 inward = gl > 1e-4 ? g / gl : vec2(0.0);
  float t = clamp((h - 0.5) * 2.0, 0.0, 1.0);
  // A rounded bezel: steep at the very edge, flat once the rim ends.
  float bend = (1.0 - t) * (1.0 - t);
  vec2 d = inward * bend * uRefract * uPx;
  float level = 1.0;
  if (uProg > 0.5) {
    float along = dot((vUv - uBox.xy) / max(uBox.zw, vec2(1e-4)), uProgDir) * 0.5 + 0.5;
    level = mix(1.0, clamp(along, 0.0, 1.0), clamp(uProg - 1.0, 0.0, 1.0));
  }
  vec4 cg = look(vUv + d, level);
  vec4 c = cg;
  if (uDisperse > 0.001) {
    c.r = look(vUv + d * (1.0 + uDisperse), level).r;
    c.b = look(vUv + d * (1.0 - uDisperse), level).b;
  }
  float lum = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
  c.rgb = max(mix(vec3(lum), c.rgb, uSat), 0.0);
  c.rgb = min(c.rgb, vec3(c.a));
  // Tint lies over what shows through.
  vec3 rgb = c.rgb * (1.0 - uTint.a) + uTint.rgb * uTint.a;
  float a = c.a + (1.0 - c.a) * uTint.a;
  // Rim light: brightest where the rim faces the light, a softer echo on the far side, a hairline all round.
  vec2 outward = -inward;
  float rim = pow(1.0 - t, 3.0);
  float facing = dot(outward, uLightDir);
  float spec = rim * (pow(max(facing, 0.0), 2.0) + 0.45 * pow(max(-facing, 0.0), 2.0)) + 0.12 * pow(1.0 - t, 8.0);
  spec = clamp(spec * uLight, 0.0, 1.0);
  rgb = rgb + (vec3(1.0) - rgb) * spec;
  a = a + (1.0 - a) * spec;
  o = vec4(rgb, a) * m;
}`;

interface Target { fbo: WebGLFramebuffer; tex: WebGLTexture; w: number; h: number }
interface State {
  canvas: OffscreenCanvas | HTMLCanvasElement; gl: GL; float: boolean;
  progs: Record<'copy' | 'blur' | 'thresh' | 'compose', { p: WebGLProgram; u: Record<string, WebGLUniformLocation | null> }>;
  back: WebGLTexture; mask: WebGLTexture; targets: Map<string, Target>;
}
let state: State | null | undefined;

function program(gl: GL, frag: string, uniforms: string[]) {
  const sh = (type: number, src: string) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader');
    return s;
  };
  const p = gl.createProgram()!;
  gl.attachShader(p, sh(gl.VERTEX_SHADER, VERT)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, frag));
  gl.bindAttribLocation(p, 0, 'aPos');
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'link');
  const u: Record<string, WebGLUniformLocation | null> = {};
  for (const n of ['uFlip', ...uniforms]) u[n] = gl.getUniformLocation(p, n);
  return { p, u };
}

function init(): State | null {
  try {
    const canvas: OffscreenCanvas | HTMLCanvasElement = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(16, 16) : Object.assign(document.createElement('canvas'), { width: 16, height: 16 });
    const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: true }) as GL | null;
    if (!gl) return null;
    const float = !!gl.getExtension('EXT_color_buffer_float') || !!gl.getExtension('EXT_color_buffer_half_float');
    const progs = {
      copy: program(gl, COPY, ['uTex']),
      blur: program(gl, BLUR, ['uTex', 'uStep', 'uSigma']),
      thresh: program(gl, THRESH, ['uTex', 'uEdge']),
      compose: program(gl, COMPOSE, ['uBack', 'uBlur', 'uMid', 'uMask', 'uHeight', 'uPx', 'uRefract', 'uDisperse', 'uLight', 'uSat', 'uFrost', 'uProg', 'uGrad', 'uLightDir', 'uProgDir', 'uTint', 'uBox']),
    };
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST);
    const tex = () => {
      const t = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      return t;
    };
    return { canvas, gl, float, progs, back: tex(), mask: tex(), targets: new Map() };
  } catch { return null; }
}

/** True when this browser can draw real glass (WebGL2). Otherwise glass falls back to a plain frosted look. */
export function glassReady(): boolean {
  if (state === undefined) state = typeof window === 'undefined' && typeof OffscreenCanvas === 'undefined' ? null : init();
  if (state && state.gl.isContextLost()) state = init();
  return !!state;
}

function target(s: State, name: string, w: number, h: number, float: boolean): Target {
  const { gl } = s;
  w = Math.max(1, Math.round(w)); h = Math.max(1, Math.round(h));
  let t = s.targets.get(name);
  if (t && t.w === w && t.h === h) return t;
  if (t) { gl.deleteFramebuffer(t.fbo); gl.deleteTexture(t.tex); }
  const tex = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  const f = float && s.float;
  gl.texImage2D(gl.TEXTURE_2D, 0, f ? gl.RGBA16F : gl.RGBA8, w, h, 0, gl.RGBA, f ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  const fbo = gl.createFramebuffer()!;
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  t = { fbo, tex, w, h };
  s.targets.set(name, t);
  return t;
}

/**
 * Renders one glass shape. `backdrop` and `mask` are canvases of the same size (w × h); the result is the
 * top-left w × h pixels of the returned canvas, premultiplied. Returns null when WebGL2 is not available.
 */
export function renderGlass(backdrop: CanvasImageSource, mask: CanvasImageSource, w: number, h: number, g: GlassParams): OffscreenCanvas | HTMLCanvasElement | null {
  if (!glassReady() || !state) return null;
  const s = state, { gl, progs } = s;
  if (s.canvas.width < w || s.canvas.height < h) { s.canvas.width = Math.max(s.canvas.width, w); s.canvas.height = Math.max(s.canvas.height, h); }

  const bind = (unit: number, tex: WebGLTexture) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, tex); };
  const upload = (tex: WebGLTexture, src: CanvasImageSource) => {
    bind(0, tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src as TexImageSource);
    gl.generateMipmap(gl.TEXTURE_2D);
  };
  const run = (prog: keyof State['progs'], to: Target | null, set: (u: Record<string, WebGLUniformLocation | null>) => void) => {
    const { p, u } = progs[prog];
    gl.useProgram(p);
    gl.bindFramebuffer(gl.FRAMEBUFFER, to ? to.fbo : null);
    if (to) gl.viewport(0, 0, to.w, to.h); else gl.viewport(0, s.canvas.height - h, w, h);
    gl.uniform1f(u.uFlip!, to ? 1 : -1);
    set(u);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  };
  /** Gaussian blur of `src` by `sigma` source pixels, done at a reduced size. Returns the blurred texture. */
  const blur = (name: string, src: WebGLTexture, sigma: number, float: boolean): WebGLTexture => {
    const f = Math.max(1, Math.ceil(sigma / 7));
    const a = target(s, `${name}:a`, w / f, h / f, float), b = target(s, `${name}:b`, w / f, h / f, float);
    const sg = Math.max(0.5, sigma / f);
    run('copy', a, u => { bind(0, src); gl.uniform1i(u.uTex!, 0); });
    run('blur', b, u => { bind(0, a.tex); gl.uniform1i(u.uTex!, 0); gl.uniform2f(u.uStep!, 1 / a.w, 0); gl.uniform1f(u.uSigma!, sg); });
    run('blur', a, u => { bind(0, b.tex); gl.uniform1i(u.uTex!, 0); gl.uniform2f(u.uStep!, 0, 1 / a.h); gl.uniform1f(u.uSigma!, sg); });
    return a.tex;
  };

  upload(s.back, backdrop);
  upload(s.mask, mask);

  let maskTex = s.mask;
  if (g.melt > 0.5) {
    const soft = blur('melt', s.mask, g.melt, true);
    const crisp = target(s, 'crisp', w, h, false);
    run('thresh', crisp, u => { bind(0, soft); gl.uniform1i(u.uTex!, 0); gl.uniform1f(u.uEdge!, Math.min(0.2, 0.3 / Math.max(1, g.melt))); });
    bind(0, crisp.tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.generateMipmap(gl.TEXTURE_2D);
    maskTex = crisp.tex;
  }
  const depth = Math.max(1, g.depth);
  const height = blur('height', maskTex, depth / 2, true);
  const frost = g.blur > 0.3;
  const blurred = frost ? blur('frost', s.back, g.blur, false) : s.back;
  const mid = frost && g.prog > 0.01 ? blur('mid', s.back, g.blur * 0.35, false) : blurred;

  const rad = (deg: number) => (deg * Math.PI) / 180;
  const [tr, tg, tb, ta] = parseColor(g.tint);
  run('compose', null, u => {
    bind(0, s.back); bind(1, blurred); bind(2, mid); bind(3, maskTex); bind(4, height);
    gl.uniform1i(u.uBack!, 0); gl.uniform1i(u.uBlur!, 1); gl.uniform1i(u.uMid!, 2); gl.uniform1i(u.uMask!, 3); gl.uniform1i(u.uHeight!, 4);
    gl.uniform2f(u.uPx!, 1 / w, 1 / h);
    gl.uniform1f(u.uRefract!, g.refract); gl.uniform1f(u.uDisperse!, g.disperse * 0.35); gl.uniform1f(u.uLight!, g.light * 1.15);
    gl.uniform1f(u.uSat!, g.sat); gl.uniform1f(u.uFrost!, frost ? 1 : 0); gl.uniform1f(u.uProg!, g.prog > 0.01 ? 1 + g.prog : 0);
    gl.uniform1f(u.uGrad!, Math.max(1, depth * 0.12));
    gl.uniform2f(u.uLightDir!, Math.cos(rad(g.angle)), Math.sin(rad(g.angle)));
    gl.uniform2f(u.uProgDir!, Math.cos(rad(g.progAngle)), Math.sin(rad(g.progAngle)));
    gl.uniform4f(u.uTint!, tr, tg, tb, ta);
    gl.uniform4f(u.uBox!, g.box[0], g.box[1], g.box[2], g.box[3]);
  });
  return s.canvas;
}

/**
 * Melts a white shape mask: blurred, then cut back to a crisp edge, so separate parts flow into each other
 * where they come close. Returns a canvas whose top-left w × h pixels hold the melted mask, or null without WebGL2.
 */
export function renderMelt(mask: CanvasImageSource, w: number, h: number, melt: number): OffscreenCanvas | HTMLCanvasElement | null {
  if (!glassReady() || !state) return null;
  const s = state, { gl, progs } = s;
  if (s.canvas.width < w || s.canvas.height < h) { s.canvas.width = Math.max(s.canvas.width, w); s.canvas.height = Math.max(s.canvas.height, h); }
  const bind = (unit: number, tex: WebGLTexture) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, tex); };
  const run = (prog: keyof State['progs'], to: Target | null, set: (u: Record<string, WebGLUniformLocation | null>) => void) => {
    const { p, u } = progs[prog];
    gl.useProgram(p);
    gl.bindFramebuffer(gl.FRAMEBUFFER, to ? to.fbo : null);
    if (to) gl.viewport(0, 0, to.w, to.h); else gl.viewport(0, s.canvas.height - h, w, h);
    gl.uniform1f(u.uFlip!, to ? 1 : -1);
    set(u);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  };
  bind(0, s.mask);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, mask as TexImageSource);
  gl.generateMipmap(gl.TEXTURE_2D);
  const f = Math.max(1, Math.ceil(melt / 7));
  const a = target(s, 'melt:a', w / f, h / f, true), b = target(s, 'melt:b', w / f, h / f, true), sg = Math.max(0.5, melt / f);
  run('copy', a, u => { bind(0, s.mask); gl.uniform1i(u.uTex!, 0); });
  run('blur', b, u => { bind(0, a.tex); gl.uniform1i(u.uTex!, 0); gl.uniform2f(u.uStep!, 1 / a.w, 0); gl.uniform1f(u.uSigma!, sg); });
  run('blur', a, u => { bind(0, b.tex); gl.uniform1i(u.uTex!, 0); gl.uniform2f(u.uStep!, 0, 1 / a.h); gl.uniform1f(u.uSigma!, sg); });
  gl.clearColor(0, 0, 0, 0); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, s.canvas.width, s.canvas.height); gl.clear(gl.COLOR_BUFFER_BIT);
  run('thresh', null, u => { bind(0, a.tex); gl.uniform1i(u.uTex!, 0); gl.uniform1f(u.uEdge!, Math.min(0.2, 0.3 / Math.max(1, melt))); });
  return s.canvas;
}
