// Mixes one output frame's samples on the graphics card, for pages whose canvas is drawn there: the samples are copied
// to textures (no trip through memory) and summed in one pass, so a frame is read back once instead of once a sample.
// Runs inside the headless page (host-page). The sums are whole numbers: sRGB mixing loses nothing against adding the
// samples' bytes; linear mixing is rounded to 16 bits, finer than the table finishFrame encodes it with.
import type { MixingSpace } from '@mografy/runtime';

/** Texture units every WebGL 2 fragment shader has: also the most samples a frame may have. */
const MOST = 16;
/**
 * Below this the copies and passes cost a busy graphics card more than the readbacks they save: whole exports of a
 * 1080p film took 7 % longer at 4 samples, 3 % less at 8 and 10 % less at 16 (M5, 3 segments).
 */
const LEAST = 8;
const TILE = 16;
const VERTEX = `#version 300 es
void main() { gl_Position = vec4(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1., 0., 1.); }`;
/** Per tile: whether any pixel's RGB differs between two samples, and the box of those that do, inside the tile. */
const DIFFER = `#version 300 es
precision highp float; precision highp int;
uniform sampler2D s0, s1; out vec4 o;
void main() {
  ivec2 from = ivec2(gl_FragCoord.xy) * ${TILE}, size = textureSize(s0, 0), lo = ivec2(${TILE}), hi = ivec2(-1);
  for (int y = 0; y < ${TILE}; y++) for (int x = 0; x < ${TILE}; x++) {
    ivec2 p = from + ivec2(x, y);
    if (p.x >= size.x || p.y >= size.y) continue;
    if (texelFetch(s0, p, 0).rgb != texelFetch(s1, p, 0).rgb) { lo = min(lo, ivec2(x, y)); hi = max(hi, ivec2(x, y)); }
  }
  o = hi.x < 0 ? vec4(0) : vec4(vec2(lo) / 255., vec2(hi) / 255.) + vec4(0, 0, 1, 0) / 255.;
}`;
/**
 * The sums of `count` samples as 16-bit numbers in an opaque picture twice as tall: their low bytes in the upper half,
 * their high bytes in the lower one (the first row of a canvas is the last of gl_FragCoord).
 */
const mixer = (count: number, space: MixingSpace) => `#version 300 es
precision highp float; precision highp int;
uniform sampler2D ${Array.from({ length: count }, (_, i) => `s${i}`).join(', ')}; uniform int height; out vec4 o;
vec3 value(vec3 c) { ${space === 'linear' ? 'return mix(pow((c + .055) / 1.055, vec3(2.4)), c / 12.92, lessThanEqual(c, vec3(.04045)));' : 'return floor(c * 255. + .5);'} }
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy); p.y = height * 2 - 1 - p.y; bool high = p.y >= height; if (high) p.y -= height;
  vec3 sum = ${Array.from({ length: count }, (_, i) => `value(texelFetch(s${i}, p, 0).rgb)`).join(' + ')};
  uvec3 n = uvec3(${space === 'linear' ? `sum / ${count}. * 65535. + .5` : 'sum + .5'});
  o = vec4(vec3(high ? n >> 8 : n & 255u) / 255., 1.);
}`;

/** The graphics card could not mix: the caller mixes that frame, and the rest, in memory. */
export class GpuMixError extends Error {}
export interface MixedSamples { data: ArrayBuffer; count: number }

export class GpuMixer {
  private programs = new Map<string, WebGLProgram>();
  private textures: WebGLTexture[] = [];
  private tiles: WebGLFramebuffer | undefined;
  /** The mixed frame passes through a 2D canvas: reading one back took 1.5 ms at 1080p where WebGL's readPixels took 27 (M5, Metal). */
  private out: OffscreenCanvasRenderingContext2D;
  private constructor(private gl: WebGL2RenderingContext, readonly width: number, readonly height: number) {
    this.out = new OffscreenCanvas(width, height * 2).getContext('2d', { alpha: false })!;
    gl.disable(gl.DITHER); gl.disable(gl.BLEND);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
  }
  /** Undefined where WebGL 2 or a texture of this size is not to be had: the caller mixes in memory instead. */
  static create(width: number, height: number): GpuMixer | undefined {
    const gl = new OffscreenCanvas(width, height * 2).getContext('webgl2', { antialias: false, depth: false, alpha: false });
    if (!gl || Math.max(width, height * 2) > gl.getParameter(gl.MAX_TEXTURE_SIZE)) return undefined;
    return new GpuMixer(gl, width, height);
  }
  static fits(samples: number) { return samples >= LEAST && samples <= MOST; }

  private texture(width: number, height: number) {
    const { gl } = this, texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, width, height);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    return texture;
  }
  /** Keep what the canvas shows now as sample `i`. */
  take(i: number, canvas: HTMLCanvasElement) {
    const { gl } = this;
    gl.activeTexture(gl.TEXTURE0);
    this.textures[i] ??= this.texture(this.width, this.height);
    gl.bindTexture(gl.TEXTURE_2D, this.textures[i]!);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
  }
  /** Run a shader over the samples named, into `target` (null: the WebGL canvas). */
  private pass(key: string, source: () => string, samples: readonly number[], target: WebGLFramebuffer | null, width: number, height: number) {
    const { gl } = this;
    let program = this.programs.get(key);
    if (!program) {
      program = gl.createProgram();
      for (const [type, text] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, source()]] as const) {
        const shader = gl.createShader(type)!;
        gl.shaderSource(shader, text); gl.compileShader(shader); gl.attachShader(program, shader);
      }
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new GpuMixError(`Sample mixing shader failed: ${gl.getProgramInfoLog(program)}`);
      this.programs.set(key, program);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, target); gl.viewport(0, 0, width, height); gl.useProgram(program);
    samples.forEach((sample, unit) => {
      gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, this.textures[sample]!);
      gl.uniform1i(gl.getUniformLocation(program, `s${unit}`), unit);
    });
    gl.uniform1i(gl.getUniformLocation(program, 'height'), this.height);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  /** A lost context reads back zeros: a black frame must never pass for a drawn one. */
  private check() {
    const error = this.gl.getError();
    if (this.gl.isContextLost() || error) throw new GpuMixError(`The graphics card stopped while mixing a frame (${error || 'context lost'})`);
  }
  /** Size of the box that holds every pixel whose RGB differs between two samples ([0, 0] when none does), as changedBox gives it. */
  changed(a: number, b: number): [number, number] {
    const w = Math.ceil(this.width / TILE), h = Math.ceil(this.height / TILE), { gl } = this, tiles = new Uint8Array(w * h * 4);
    if (!this.tiles) {
      this.tiles = gl.createFramebuffer();
      gl.activeTexture(gl.TEXTURE0); gl.bindFramebuffer(gl.FRAMEBUFFER, this.tiles);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.texture(w, h), 0);
    }
    this.pass('differ', () => DIFFER, [a, b], this.tiles, w, h);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, tiles);
    this.check();
    let left = Infinity, top = Infinity, right = -1, bottom = -1;
    for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 4) {
      if (!tiles[i + 2]) continue;
      left = Math.min(left, x * TILE + tiles[i]!); top = Math.min(top, y * TILE + tiles[i + 1]!);
      right = Math.max(right, x * TILE + tiles[i + 2]! - 1); bottom = Math.max(bottom, y * TILE + tiles[i + 3]!);
    }
    return right < 0 ? [0, 0] : [right - left + 1, bottom - top + 1];
  }
  mix(samples: readonly number[], space: MixingSpace): MixedSamples {
    const count = samples.length, { gl, out, width, height } = this;
    this.pass(`${space}${count}`, () => mixer(count, space), samples, null, width, height * 2);
    out.drawImage(gl.canvas, 0, 0);
    const data = out.getImageData(0, 0, width, height * 2).data.buffer;
    this.check();
    return { data, count };
  }
  dispose() { this.gl.getExtension('WEBGL_lose_context')?.loseContext(); }
}
