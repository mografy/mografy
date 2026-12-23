// Runs the compiled mixer (post-core, Rust). It has no allocator: the buffers of one frame size are laid out here.
import { POST_WASM } from './post-wasm.js';
import type { PostSettings } from './post.js';

interface Exports {
  memory: WebAssembly.Memory;
  heap(): number;
  add(sum: number, rgba: number, pixels: number, table: number): void;
  add_mixed(sum: number, data: number, pixels: number, unit: number): void;
  mean(sum: number, image: number, values: number, count: number): void;
  glow(image: number, scratch: number, w: number, h: number, strength: number, linear: boolean, lut: number): void;
  finish(image: number, out: number, w: number, h: number, linear: boolean, lut: number, bayer: number, amount: number, seed: number, frame: number): void;
}
export interface PostTables { unit: Float64Array; encode: Float32Array; bayer: Float32Array }

/** Compiled once per page or worker; null where WebAssembly (or its SIMD) is missing or not allowed. */
let compiled: WebAssembly.Module | null | undefined;
function module() {
  if (compiled !== undefined) return compiled;
  try { compiled = new WebAssembly.Module(Uint8Array.from(atob(POST_WASM), c => c.charCodeAt(0))); } catch { compiled = null; }
  return compiled;
}

const PAGE = 65536;

export class PostCore {
  /** Undefined where the mixer cannot run (or its memory is not to be had): the caller uses the JavaScript code. */
  static create(width: number, height: number, tables: PostTables): PostCore | undefined {
    const code = module();
    if (!code || !(width > 0 && height > 0)) return undefined;
    try { return new PostCore(new WebAssembly.Instance(code).exports as unknown as Exports, width, height, tables); } catch { return undefined; }
  }

  private readonly at: Record<'unit' | 'encode' | 'bayer' | 'sum' | 'input' | 'image' | 'glow' | 'out', number>;
  /** Views of the whole memory, which never grows after the constructor. */
  private readonly bytes: Uint8Array;
  private constructor(private readonly core: Exports, private readonly width: number, private readonly height: number, tables: PostTables) {
    const pixels = width * height;
    let end = core.heap();
    const take = (bytes: number) => { const at = Math.ceil(end / 16) * 16; end = at + bytes; return at; };
    this.at = {
      unit: take(tables.unit.byteLength), encode: take(tables.encode.byteLength), bayer: take(tables.bayer.byteLength),
      sum: take(pixels * 12), input: take(pixels * 8), image: take(pixels * 12),
      glow: take(Math.ceil(width / 4) * Math.ceil(height / 4) * 36), out: take(pixels * 4),
    };
    const missing = Math.ceil((end - core.memory.buffer.byteLength) / PAGE);
    if (missing > 0) core.memory.grow(missing);
    this.bytes = new Uint8Array(core.memory.buffer);
    for (const name of ['unit', 'encode', 'bayer'] as const) {
      const table = tables[name];
      this.bytes.set(new Uint8Array(table.buffer, table.byteOffset, table.byteLength), this.at[name]);
    }
  }
  add(rgba: ArrayLike<number>) {
    this.bytes.set(rgba, this.at.input);
    this.core.add(this.at.sum, this.at.input, this.width * this.height, this.at.unit);
  }
  addMixed(data: Uint8Array, unit: number) {
    this.bytes.set(data, this.at.input);
    this.core.add_mixed(this.at.sum, this.at.input, this.width * this.height, unit);
  }
  reset() { this.bytes.fill(0, this.at.sum, this.at.sum + this.width * this.height * 12); }
  finish(count: number, linear: boolean, settings: PostSettings): Uint8ClampedArray {
    const { core, at, width: w, height: h } = this;
    core.mean(at.sum, at.image, w * h * 3, count);
    if (settings.glow > 0) core.glow(at.image, at.glow, w, h, settings.glow, linear, at.encode);
    core.finish(at.image, at.out, w, h, linear, at.encode, settings.dither ? at.bayer : 0, settings.grain * 2, settings.seed >>> 0, settings.frame);
    return new Uint8ClampedArray(this.bytes.slice(at.out, at.out + w * h * 4).buffer);
  }
}
