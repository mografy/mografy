// Runs the compiled search of continuity.ts (join-core, Rust). It has no allocator: its three pictures are laid out here.
import { JOIN_WASM } from './join-wasm.js';

interface Exports {
  memory: WebAssembly.Memory;
  heap(): number;
  carried(a: number, b: number, detail: number, w: number, h: number, out: number): void;
}
export interface Carried { share: number; x: number; y: number }

const PAGE = 65536;

/** The search for frames of this size, or undefined where WebAssembly (or its SIMD) is missing: the caller uses the JavaScript code. */
export function joinCore(width: number, height: number): ((a: Uint8Array, b: Uint8Array, detail: Float32Array) => Carried) | undefined {
  try {
    const core = new WebAssembly.Instance(new WebAssembly.Module(Uint8Array.from(atob(JOIN_WASM), c => c.charCodeAt(0)))).exports as unknown as Exports;
    const size = width * height, out = Math.ceil(core.heap() / 16) * 16, detail = out + 32, a = detail + size * 4, b = a + size;
    const missing = Math.ceil((b + size - core.memory.buffer.byteLength) / PAGE);
    if (missing > 0) core.memory.grow(missing);
    const bytes = new Uint8Array(core.memory.buffer), floats = new Float32Array(core.memory.buffer, detail, size), result = new Float64Array(core.memory.buffer, out, 3);
    return (first, second, d) => {
      bytes.set(first, a); bytes.set(second, b); floats.set(d);
      core.carried(a, b, detail, width, height, out);
      return { share: result[0]!, x: result[1]!, y: result[2]! };
    };
  } catch { return undefined; }
}
