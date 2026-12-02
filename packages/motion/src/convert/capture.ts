// Plays a packed film frame by frame through the recorder (record.ts): the raw material for editable Motion layers.
/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * Runs inside the page that plays the film (a blank page in Mografy's Chromium). It is sent there as source text,
 * so it must not use anything outside its own body. `recorder` is `makeRecorder.toString()`.
 */
export async function captureInPage({ film, fps, recorder }: { film: any; fps: number; recorder: string }): Promise<any> {
  // The recorder first: Path2D objects the film makes while its module loads are followed too.
  const rec = (0, eval)('(' + recorder + ')')();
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
  for (const L of layers) {
    const frames: unknown[] = [];
    for (let i = 0; i <= n; i++) {
      rec.start();
      rt.render(Math.min(dur, i / fps), undefined, L ? { layers: [L], background: false } : undefined);
      const r = rec.finish();
      frames.push({ items: r.items, defs: r.defs, clipKeys: r.clipKeys, skipped: r.skipped });
    }
    out[L ?? 'film'] = frames;
  }
  return { out, w: canvas.width, h: canvas.height, fps };
}
