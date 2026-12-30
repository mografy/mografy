// The look an exported video gets (motion blur, glow and grain) on the page, drawn by the graphics card while the film
// plays. The arithmetic is that of finishFrame in @mografy/runtime, so a still of the page is the video's frame.
import type { SceneRuntime } from '@mografy/runtime';

export interface FilmLook {
  fps: number; samples: number; mixing: 'srgb' | 'linear'; shutter: number; centred: boolean;
  glow: number; grain: number; dither: boolean; seed: number;
}

/** Times whose pictures, mixed, make the frame at `t`: those of the video's frame when t is k/fps, and the same width of time around any other t. */
export function lookTimes(t: number, look: FilmLook, samples: number, duration: number) {
  const span = look.shutter / 360 / look.fps, centre = t + (look.centred ? 0 : .5 / look.fps);
  return Array.from({ length: samples }, (_, j) => Math.min(duration, Math.max(0, centre + ((j + .5) / samples - .5) * span)));
}
/**
 * Fewer and fewer samples for a device that is too slow for all of them. Under four a moving edge shows as separate
 * copies, which is worse than no blur, so then there is one. A video made with two keeps them.
 */
export function lookSteps(samples: number) {
  const steps: number[] = [];
  for (let n = samples; n >= Math.min(4, samples) && n > 1; n = Math.floor(n / 2)) steps.push(n);
  return [...steps, 1];
}

const VERTEX = `#version 300 es
void main() { gl_Position = vec4(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1., 0., 1.); }`;
const HEAD = '#version 300 es\nprecision highp float; precision highp int; uniform sampler2D a, b, c; out vec4 o;\n';
const SHADERS = {
  add: `uniform float share; uniform bool linear;
vec3 value(vec3 v) { return linear ? mix(pow((v + .055) / 1.055, vec3(2.4)), v / 12.92, lessThanEqual(v, vec3(.04045))) : v; }
void main() { o = vec4(value(texelFetch(a, ivec2(gl_FragCoord.xy), 0).rgb) * share, 1.); }`,
  bright: `uniform bool linear; uniform ivec2 size;
float encode(float v) { return v <= .0031308 ? v * 12.92 : 1.055 * pow(v, 1. / 2.4) - .055; }
void main() {
  ivec2 from = ivec2(gl_FragCoord.xy) * 4; vec3 sum = vec3(0); float n = 0.;
  for (int y = 0; y < 4; y++) for (int x = 0; x < 4; x++) {
    ivec2 p = from + ivec2(x, y);
    if (p.x >= size.x || p.y >= size.y) continue;
    vec3 v = texelFetch(a, p, 0).rgb; float peak = max(v.r, max(v.g, v.b));
    sum += v * max(0., ((linear ? encode(peak) : peak) - .5) / .5); n += 1.;
  }
  o = vec4(sum / n, 1.);
}`,
  blur: `uniform ivec2 along, size; uniform int reach;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy); vec3 sum = vec3(0);
  for (int i = -reach; i <= reach; i++) sum += texelFetch(a, clamp(p + along * i, ivec2(0), size - 1), 0).rgb;
  o = vec4(sum / float(2 * reach + 1), 1.);
}`,
  // a: the mixed picture, b: the tight glow, c: the wide one.
  finish: `uniform bool linear, dither; uniform ivec2 size; uniform float glow, grain; uniform uint seed, frame;
uint shift(uint h, int n) { return h ^ (h >> n); }
float noise(uvec2 p) {
  uint h = seed ^ (p.x * 0x27d4eb2du) ^ (p.y * 0x165667b1u) ^ ((frame + 1u) * 0x9e3779b1u);
  h = shift(shift(shift(h, 15) * 0x2c1b3c6du, 12) * 0x297a2d39u, 15);
  return float(h >> 8) / 16777216.;
}
float bayer(ivec2 p) {
  int v = 0, x = p.x ^ p.y, y = p.y;
  for (int bit = 0; bit < 3; bit++) v |= (((x >> bit) & 1) << (5 - 2 * bit)) | (((y >> bit) & 1) << (4 - 2 * bit));
  return ((float(v) + .5) / 64. - .5) / 255.;
}
void main() {
  // The first row of a canvas is the last of gl_FragCoord.
  ivec2 p = ivec2(gl_FragCoord.xy); p.y = size.y - 1 - p.y;
  vec3 v = texelFetch(a, p, 0).rgb;
  if (glow > 0.) { vec2 at = (vec2(p) + .5) / 4. / vec2(textureSize(b, 0)); v += glow * (texture(b, at).rgb * 2. + texture(c, at).rgb); }
  if (linear) v = mix(1.055 * pow(max(v, vec3(0)), vec3(1. / 2.4)) - .055, v * 12.92, lessThanEqual(v, vec3(.0031308)));
  if (grain > 0.) v += (noise(uvec2(p)) - .5) * grain * 2.;
  if (dither) v += bayer(p);
  o = vec4(v, 1.);
}`,
};
type Shader = keyof typeof SHADERS;
interface Plate { texture: WebGLTexture; buffer: WebGLFramebuffer; width: number; height: number }
interface Plates { sample: WebGLTexture; sum: Plate; soft?: [Plate, Plate, Plate] }
type Uniforms = Record<string, number | boolean | readonly [number, number]>;

/** One for the page: browsers give a page few WebGL contexts. */
export class LookPainter {
  private programs = new Map<Shader, { program: WebGLProgram; at: Map<string, WebGLUniformLocation | null> }>();
  /** By size, last used last. */
  private plates = new Map<string, Plates>();
  private constructor(private gl: WebGL2RenderingContext, private canvas: HTMLCanvasElement) {
    gl.disable(gl.DITHER); gl.blendFunc(gl.ONE, gl.ONE);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
  }
  /** Undefined where the graphics card cannot do it: the film then plays without the look. */
  static create(): LookPainter | undefined {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2', { antialias: false, depth: false, alpha: false });
    if (!gl || !(gl.getExtension('EXT_color_buffer_float') ?? gl.getExtension('EXT_color_buffer_half_float'))) return undefined;
    const painter = new LookPainter(gl, canvas);
    try { painter.sizes(4, 4); return gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE ? painter : undefined; } catch { return undefined; }
  }
  get lost() { return this.gl.isContextLost(); }

  private plate(width: number, height: number): Plate {
    const { gl } = this, texture = this.texture(width, height, gl.RGBA16F, gl.LINEAR), buffer = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, buffer); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    return { texture, buffer, width, height };
  }
  private texture(width: number, height: number, format: number, filter: number) {
    const { gl } = this, texture = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, texture); gl.texStorage2D(gl.TEXTURE_2D, 1, format, width, height);
    for (const [key, value] of [[gl.TEXTURE_MIN_FILTER, filter], [gl.TEXTURE_MAG_FILTER, filter], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]] as const) gl.texParameteri(gl.TEXTURE_2D, key, value);
    return texture;
  }
  private sizes(width: number, height: number): Plates {
    const key = `${width}×${height}`, { gl, plates } = this;
    let p = plates.get(key);
    if (p) { plates.delete(key); plates.set(key, p); return p; }
    p = { sample: this.texture(width, height, gl.RGBA8, gl.NEAREST), sum: this.plate(width, height) };
    plates.set(key, p);
    for (const [old, { sample, sum, soft }] of plates) {
      if (plates.size <= 4) break;
      gl.deleteTexture(sample);
      for (const plate of [sum, ...soft ?? []]) { gl.deleteTexture(plate.texture); gl.deleteFramebuffer(plate.buffer); }
      plates.delete(old);
    }
    if (this.canvas.width < width) this.canvas.width = width;
    if (this.canvas.height < height) this.canvas.height = height;
    return p;
  }
  private run(name: Shader, target: Plate | null, width: number, height: number, textures: WebGLTexture[], uniforms: Uniforms) {
    const { gl } = this;
    let entry = this.programs.get(name);
    if (!entry) {
      const program = gl.createProgram();
      for (const [type, text] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, HEAD + SHADERS[name]]] as const) {
        const shader = gl.createShader(type)!;
        gl.shaderSource(shader, text); gl.compileShader(shader); gl.attachShader(program, shader);
      }
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(`Film look (${name}): ${gl.getProgramInfoLog(program)}`);
      entry = { program, at: new Map() }; this.programs.set(name, entry);
      gl.useProgram(program);
      ['a', 'b', 'c'].forEach((s, unit) => gl.uniform1i(gl.getUniformLocation(program, s), unit));
    }
    const { program, at } = entry;
    gl.useProgram(program); gl.bindFramebuffer(gl.FRAMEBUFFER, target?.buffer ?? null); gl.viewport(0, 0, width, height);
    textures.forEach((t, unit) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); });
    for (const [key, value] of Object.entries(uniforms)) {
      if (!at.has(key)) at.set(key, gl.getUniformLocation(program, key));
      const where = at.get(key)!;
      if (typeof value === 'object') gl.uniform2i(where, value[0], value[1]);
      else if (typeof value === 'boolean') gl.uniform1i(where, value ? 1 : 0);
      else if (key === 'seed' || key === 'frame') gl.uniform1ui(where, value);
      else if (key === 'reach') gl.uniform1i(where, value);
      else gl.uniform1f(where, value);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /** The film at time `t` with its look, drawn over `out`. `film` is the canvas the runtime draws on. */
  paint(runtime: SceneRuntime, film: HTMLCanvasElement, t: number, look: FilmLook, samples: number, out: CanvasRenderingContext2D) {
    const { gl } = this, { width, height } = film, plates = this.sizes(width, height), { duration } = runtime.meta;
    const linear = look.mixing === 'linear', size = [width, height] as const, times = lookTimes(t, look, samples, duration);
    gl.bindFramebuffer(gl.FRAMEBUFFER, plates.sum.buffer); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    for (const time of times) {
      runtime.render(time);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, plates.sample);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, film);
      gl.enable(gl.BLEND);
      this.run('add', plates.sum, width, height, [plates.sample], { share: 1 / samples, linear });
      gl.disable(gl.BLEND);
    }
    const textures = [plates.sum.texture];
    if (look.glow > 0) {
      const w = Math.ceil(width / 4), h = Math.ceil(height / 4), small = [w, h] as const;
      const [core, halo, spare] = plates.soft ??= [this.plate(w, h), this.plate(w, h), this.plate(w, h)];
      for (const [plate, share] of [[core, .006], [halo, .025]] as const) {
        const reach = Math.max(1, Math.round(h * share));
        this.run('bright', plate, w, h, [plates.sum.texture], { linear, size });
        for (let pass = 0; pass < 3; pass++) {
          this.run('blur', spare, w, h, [plate.texture], { along: [1, 0], size: small, reach });
          this.run('blur', plate, w, h, [spare.texture], { along: [0, 1], size: small, reach });
        }
      }
      textures.push(core.texture, halo.texture);
    }
    this.run('finish', null, width, height, textures, {
      // A film drawn smaller is a video shown smaller: its grain evens out by as much.
      linear, size, glow: look.glow, grain: look.grain * Math.min(1, runtime.renderScale), dither: look.dither, seed: look.seed >>> 0,
      frame: Math.min(Math.max(0, Math.ceil(duration * look.fps - 1e-9) - 1), Math.floor(t * look.fps + 1e-6)),
    });
    out.globalCompositeOperation = 'copy';
    out.drawImage(this.canvas, 0, this.canvas.height - height, width, height, 0, 0, width, height);
  }
  /** Wait for the graphics card, to time what it does. */
  settle() { this.gl.readPixels(0, 0, 1, 1, this.gl.RGBA, this.gl.UNSIGNED_BYTE, new Uint8Array(4)); }
}
