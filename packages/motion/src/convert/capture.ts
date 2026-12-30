// Plays a packed film frame by frame through the recorder (record.ts): the raw material for editable Motion layers.
/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * Runs inside the page that plays the film (a blank page in Mografy's Chromium). It is sent there as source text,
 * so it must not use anything outside its own body. `recorder` is `makeRecorder.toString()`.
 */
export async function captureInPage({ film, fps, recorder }: { film: any; fps: number; recorder: string }): Promise<any> {
  // The recorder first: Path2D objects the film makes while its module loads are followed too.
  const rec = (0, eval)('(' + recorder + ')')();
  // 3D is only noted, never looked at: without this every frame waits in line at the graphics card, for minutes.
  for (const gl of [WebGLRenderingContext, WebGL2RenderingContext]) for (const k of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'drawRangeElements']) if (k in gl.prototype) (gl.prototype as any)[k] = () => {};
  const canvas = document.createElement('canvas');
  // Not a plain import(): compilers rewrite those with helpers that do not travel with this function's source text.
  const mod = await new Function('u', 'return import(u)')(URL.createObjectURL(new Blob([film.code], { type: 'text/javascript' })));
  rec.attach(canvas);
  const rt = await mod.createSceneRuntime(canvas, mod.scene, {
    seed: film.seed, params: film.params ?? {}, fonts: film.fonts ?? [], assetUrls: film.assets ?? {}, colors: film.colors,
    aspectRatio: film.aspectRatio, audio: film.beat, renderScale: 1, guard: false, canvas: 'cpu',
  });
  const dur: number = rt.meta.duration, n = Math.round(dur * fps), out: Record<string, unknown[]> = {};
  const layers: (string | null)[] = film.layers && film.layers.length ? film.layers.map((l: any) => l.id) : [null];
  // Parts with drawings that have no outline (pictures, 3D, filters) are cut in three: what is drawn before them, the
  // part itself, which the film's code goes on drawing (`with`, a layer id the runtime knows), and what is drawn after.
  const split: Record<string, { below?: string; with: string; above?: string }> = {};
  for (const L of layers) {
    const frames: any[] = [], name = L ?? 'film';
    for (let i = 0; i <= n; i++) {
      rec.start();
      rt.render(Math.min(dur, i / fps), undefined, L ? { layers: [L], background: false } : undefined);
      const r = rec.finish();
      frames.push({ items: r.items, defs: r.defs, clipKeys: r.clipKeys, skipped: { ...r.skipped } });
    }
    out[name] = frames;
    const mark = (it: any) => it.xml === '<image/>';
    if (!frames.some(f => f.items.some(mark))) continue;
    let between = false;
    const side = new Map<string, number>(), parts: any[][] = [[], []];
    const at = frames.map(f => { const m = f.items.flatMap((it: any, i: number) => (mark(it) ? [i] : [])); return m.length ? [m[0], m[m.length - 1]] : null; });
    frames.forEach((f, i) => { const m = at[i]; if (m) f.items.forEach((it: any, q: number) => { if (q < m[0]) side.set(it.k, 0); else if (q > m[1]) side.set(it.k, 1); else if (!mark(it)) between = true; }); });
    frames.forEach((f, i) => { const m = at[i]; for (const w of [0, 1]) parts[w]!.push({ ...f, items: f.items.filter((it: any, q: number) => (m ? (w ? q > m[1] : q < m[0]) : (side.get(it.k) ?? 0) === w)) }); });
    const cut: { below?: string; with: string; above?: string } = { with: between ? 'mografy:span' : 'mografy:pixels' };
    if (parts[0]!.some(f => f.items.length)) out[(cut.below = name + '~below')] = parts[0]!;
    if (parts[1]!.some(f => f.items.length)) out[(cut.above = name + '~above')] = parts[1]!;
    if (cut.below || cut.above) split[name] = cut;
  }
  return { out, split, w: canvas.width, h: canvas.height, fps };
}
