// Draws a .mografy file with Mografy Motion's own core (Rust, compiled to WebAssembly), the one its player on
// websites uses, so an animation placed in a film looks as it does in Motion.
import { Player, initSync } from './glue.ts';
import { CORE_WASM } from './wasm.ts';
import { writeOutPieces } from '../model/pieces.ts';

interface Text { content: string; font?: string; weight?: number; size: number; align?: string; lineHeight?: number; spacing?: number }
interface CoreLayer { id: string; kind: string; hidden?: boolean; op?: string; src?: string; text?: Text; fillImage?: { src: string }; base: Record<string, number | string> }
interface Body { width: number; height: number; mode?: string; layers: CoreLayer[]; timeline: { duration: number } }
interface Embed { fonts?: { family: string; weight: number; src: string }[]; assets?: Record<string, string> }
interface Core {
  font(family: string, weight: number, bytes: Uint8Array): boolean; covers(family: string, text: string): boolean;
  image(key: string, name: string, w: number, h: number, rgba: Uint8Array): boolean; update(json: string): void;
  draw(t: number, w: number, h: number): number; readonly duration: number;
}
export interface CoreHooks {
  image(src: string): Promise<CanvasImageSource & { width: number; height: number }>;
  /** Loads a font into the page, for letters the file brings no font for. */
  font?(family: string | undefined, weight: number, text: string): Promise<unknown>;
}
export interface CoreDrawing { width: number; height: number; draw(t: number, w: number, h: number): OffscreenCanvas }

const bodyOf = (raw: unknown): Body => { const f = raw as { motion?: Body }; return f.motion ?? (raw as Body); };
/** Whether the core draws everything in the file. Films, cut-out shapes and files of the states beta need the older renderer. */
export function coreCanDraw(raw: unknown): boolean {
  const b = bodyOf(raw);
  return Array.isArray(b?.layers) && !!b.timeline && (b.mode === undefined || b.mode === 'keyframes')
    && !b.layers.some(l => !l.hidden && (l.kind === 'film' || (l.op !== undefined && l.op !== 'union')));
}

const bytesOf = (base64: string) => Uint8Array.from(atob(base64), c => c.charCodeAt(0));
let memory: WebAssembly.Memory | undefined;
const STAND_IN = 'system-ui';
const SYSTEM = 'system-ui, -apple-system, "PingFang TC", "Noto Sans TC", "Microsoft JhengHei", sans-serif';

export async function openCore(raw: unknown, hooks: CoreHooks): Promise<CoreDrawing> {
  memory ??= (initSync({ module: bytesOf(CORE_WASM) }) as { memory: WebAssembly.Memory }).memory;
  const { embed, ...file } = structuredClone(writeOutPieces(raw)) as { embed?: Embed; motion?: Body };
  const body = bodyOf(file), real = (s: string) => (s.startsWith('asset:') ? embed?.assets?.[s.slice(6)] ?? '' : s);
  const core = new Player(JSON.stringify(file)) as unknown as Core;
  for (const f of embed?.fonts ?? []) if (f.src.startsWith('data:')) core.font(f.family, f.weight, bytesOf(f.src.slice(f.src.indexOf(',') + 1)));
  const put = (key: string, from: CanvasImageSource, w: number, h: number) => {
    const c = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true })!;
    c.drawImage(from, 0, 0);
    core.image(key, key, w, h, new Uint8Array(c.getImageData(0, 0, w, h).data.buffer));
  };
  for (const l of body.layers) {
    for (const [key, src] of [[l.id, l.kind === 'image' ? l.src : undefined], [`${l.id}:fill`, l.fillImage?.src]] as const) {
      if (!src) continue;
      // A picture that cannot be read is left out, as in Motion's player; the rest still plays.
      const image = await hooks.image(real(src)).catch(() => null);
      if (image) put(key, image, image.width, image.height);
    }
  }
  // Letters the file's fonts do not have (or a file without fonts): the browser writes that layer, as Motion's player does.
  const covers = (t: Text) => core.covers(t.font || STAND_IN, '') && [...t.content].every(c => core.covers(t.font || STAND_IN, c) || core.covers(STAND_IN, c));
  let changed = false;
  for (const l of body.layers) {
    if (l.kind !== 'text' || !l.text?.content.trim() || covers(l.text)) continue;
    await hooks.font?.(l.text.font, l.text.weight ?? 400, l.text.content);
    const written = write(l, l.text, body.width);
    put(l.id, written, written.width, written.height);
    l.kind = 'image'; l.base.radius = 0; delete l.text; changed = true;
  }
  if (changed) core.update(JSON.stringify(file));

  let canvas: OffscreenCanvas | undefined, c: OffscreenCanvasRenderingContext2D, last = '';
  return {
    width: body.width, height: body.height,
    draw(t, w, h) {
      if (!canvas || canvas.width !== w || canvas.height !== h) { canvas = new OffscreenCanvas(w, h); c = canvas.getContext('2d')!; last = ''; }
      const key = String(t);
      if (key !== last) {
        const at = core.draw(t, w, h);
        c.putImageData(new ImageData(new Uint8ClampedArray(memory!.buffer as ArrayBuffer, at, w * h * 4), w, h), 0, 0);
        last = key;
      }
      return canvas;
    },
  };
}

/** A text layer written by the browser, the size of the layer's box. */
function write(l: CoreLayer, t: Text, width: number): OffscreenCanvas {
  const w = Math.max(1, Number(l.base.w)), h = Math.max(1, Number(l.base.h)), k = Math.min(3, 4096 / Math.max(w, h), 2400 / width);
  const canvas = new OffscreenCanvas(Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))), c = canvas.getContext('2d')!;
  c.scale(k, k);
  const lines = t.content.split('\n'), step = t.size * (t.lineHeight || 1.3), align = (t.align ?? 'center') as CanvasTextAlign, x = align === 'left' ? 0 : align === 'right' ? w : w / 2;
  c.font = `${t.weight ?? 400} ${t.size}px ${t.font ? `"${t.font}", ` : ''}${SYSTEM}`;
  c.letterSpacing = `${t.spacing ?? 0}px`; c.textAlign = align; c.textBaseline = 'middle';
  c.fillStyle = /#[0-9a-f]{3,8}|rgba?\([^)]*\)/i.exec(String(l.base.fill))?.[0] ?? '#000';
  lines.forEach((s, i) => c.fillText(s, x, h / 2 + (i - (lines.length - 1) / 2) * step, w));
  return canvas;
}
