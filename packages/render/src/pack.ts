// A code film as one .mografy file that Mografy Motion opens (`mografy export --format mografy`). The film becomes a
// single "film layer" drawn by the compiled scene itself, so it looks exactly as it does here; fonts and the assets
// the scene names travel inside the file, and the music becomes Motion's soundtrack. Nothing is executed here.
import { readFile, stat } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import type { SceneMeta, SceneProject } from '@mografy/core';
import type { SceneBuild } from './build.js';
import type { FilmCapture } from '@mografy/motion/convert/editable.ts';

const runtimeEntry = fileURLToPath(import.meta.resolve('@mografy/runtime'));

/**
 * `code` is a scene build (see buildScene). The result exports `scene` (the module) and `createSceneRuntime`, minified,
 * with no imports left, so a page can load it from a blob URL and draw any frame.
 */
export async function bundleFilm(code: string): Promise<string> {
  const scene = code.replace(/\n\/\/# sourceMappingURL=data:[^\n]*\s*$/, '\n');
  const result = await build({
    stdin: { contents: `import * as scene from 'mografy:film-scene';\nexport { scene };\nexport { createSceneRuntime } from ${JSON.stringify(runtimeEntry)};\n`, loader: 'js', resolveDir: process.cwd() },
    bundle: true, format: 'esm', platform: 'browser', target: 'es2022', minify: true, write: false, logLevel: 'silent', legalComments: 'none',
    plugins: [{
      name: 'mografy-film',
      setup(b) {
        b.onResolve({ filter: /^mografy:film-scene$/ }, () => ({ path: 'scene', namespace: 'mografy-film' }));
        b.onLoad({ filter: /.*/, namespace: 'mografy-film' }, () => ({ contents: scene, loader: 'js' }));
      },
    }],
  });
  return result.outputFiles[0]!.text;
}

const MIME: Record<string, string> = {
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.otf': 'font/otf',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.svg': 'image/svg+xml', '.avif': 'image/avif',
  '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.wav': 'audio/wav', '.ogg': 'audio/ogg',
  '.json': 'application/json', '.csv': 'text/csv', '.tsv': 'text/tab-separated-values', '.txt': 'text/plain', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json',
};
const dataUrl = (path: string, bytes: Buffer) => `data:${MIME[extname(path).toLowerCase()] ?? 'application/octet-stream'};base64,${bytes.toString('base64')}`;
/** One file may add this much; the whole pack must stay under what Mografy Motion opens. */
export const PACK_MAX_ASSET = 24 * 1024 * 1024, PACK_MAX_FILE = 60 * 1024 * 1024;
/** The longest animation Mografy Motion plays, in seconds. */
export const MOTION_MAX_DURATION = 120;

/** Project-relative files the compiled scene names as string literals (`'assets/logo.png'`). */
function namedAssets(code: string): string[] {
  const out = new Set<string>();
  for (const m of code.matchAll(/["'`]((?:assets|data)\/[^"'`\n\\]{1,200})["'`]/g)) out.add(m[1]!);
  return [...out].filter(p => !p.split('/').includes('..'));
}

export interface FilmPack {
  /** Motion layers the film became (1 when it could not be split). */
  layers: number;
  /** The .mografy file. */
  data: Buffer;
  /** Project files inside it (fonts and what the scene names), and whether the music came along. */
  assets: string[]; music: boolean;
  /** What was left out or will differ in Motion, as sentences for the user. */
  notes: string[];
}

/** How one timeline layer lays over the ones below, from SceneHost.layerCheck (bottom layer first). */
export interface LayerCheck { stray: boolean; layers: { id: string; blend: string; off: number }[] }
/** Sample times for the layer check: spread over the film, plus a moment inside every layer's own window. */
export function layerCheckTimes(meta: SceneMeta): number[] {
  const d = meta.duration, out = new Set<number>();
  for (let i = 0; i < 12; i++) out.add(Number(((i + 0.5) * d / 12).toFixed(3)));
  for (const l of meta.layers?.layers ?? []) for (const f of [0.15, 0.5, 0.85]) out.add(Number(Math.min(d, Math.max(0, l.in + (Math.min(l.out, d) - l.in) * f)).toFixed(3)));
  return [...out].sort((a, b) => a - b).slice(0, 60);
}
/** Canvas blend names → Motion's (its 'normal' is the canvas's 'source-over'). */
const motionBlend = (op: string) => (op === 'source-over' ? undefined : op);

export async function packFilm({ projectDir, project, meta, build: sceneBuild, check }: { projectDir: string; project: SceneProject; meta: SceneMeta; build: SceneBuild; check?: LayerCheck | undefined }): Promise<FilmPack> {
  if (project.motion) throw new Error('This is already a Mografy Motion file: open it in Motion as it is.');
  const code = await bundleFilm(sceneBuild.code);
  const mb = (n: number) => n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`;
  const assets: Record<string, string> = {}, notes: string[] = [];
  const audioPath = project.audio?.path;
  for (const path of new Set([...project.fonts.map(f => f.path), ...namedAssets(code)])) {
    if (path === audioPath) continue;
    const file = join(projectDir, path), info = await stat(file).catch(() => undefined);
    if (!info?.isFile()) continue;
    if (info.size > PACK_MAX_ASSET) { notes.push(`Left out, larger than ${mb(PACK_MAX_ASSET)}: ${path} (${mb(info.size)})`); continue; }
    assets[path] = dataUrl(path, await readFile(file));
  }
  let audio: { src: string; name: string; volume?: number } | undefined;
  if (audioPath) {
    const bytes = await readFile(join(projectDir, audioPath)).catch(() => undefined);
    if (bytes && bytes.length <= PACK_MAX_ASSET) audio = { src: dataUrl(audioPath, bytes), name: audioPath.split('/').pop()!, ...(project.audio!.gain !== 1 ? { volume: Math.min(1, project.audio!.gain) } : {}) };
    else notes.push(`The music was left out (${audioPath}).`);
  }
  if (meta.duration > MOTION_MAX_DURATION) notes.push(`Mografy Motion plays up to ${MOTION_MAX_DURATION} s; the film is ${meta.duration} s, so Motion stops there.`);

  const { scene: _scene, version: _version, name, motion: _motion, fonts: _fonts, audio: _audio, ...rest } = project;
  const fps = [24, 30, 60].includes(meta.fps) ? meta.fps : 60;
  // One Motion layer per timeline layer when each can be drawn by itself; otherwise the film is one layer.
  const declared = meta.layers && !meta.layers.sequence ? meta.layers.layers.filter(l => !l.hidden) : [];
  const split = declared.length > 1 && !!check && !check.stray && check.layers.length === declared.length;
  if (declared.length > 1 && check?.stray) notes.push('The scene draws something outside its timeline layers, so the film stays one layer in Motion.');
  if (declared.length <= 1) notes.push('The scene declares no timeline layers, so the film is one layer in Motion.');
  const box = { x: 0, y: 0, w: meta.width, h: meta.height };
  const filmLayers = split
    ? check!.layers.map(c => {
        const l = declared.find(x => x.id === c.id)!, blend = motionBlend(c.blend);
        if (c.off > 0.01) notes.push(`"${l.name}" mixes with the layers under it in a way Motion cannot repeat exactly once it is moved or restacked (${(c.off * 100).toFixed(1)}% of the picture differs at most).`);
        return { id: `film-${c.id}`, name: l.name, kind: 'film', film: { id: 'main', layers: [c.id], ...(blend ? { blend } : {}) }, base: box };
      })
    : [{ id: 'film', name, kind: 'film', film: { id: 'main' }, base: box }];
  // Fonts and audio are project files: inside the pack they live with the film, so the paths are not kept beside it.
  const file = {
    version: 1, name, ...rest,
    motion: {
      v: 4, width: meta.width, height: meta.height, background: meta.background, mode: 'keyframes',
      layers: filmLayers,
      timeline: { duration: Math.min(MOTION_MAX_DURATION, meta.duration), fps, loop: meta.loop ? 'loop' : 'once', tracks: {} },
      ...(audio ? { audio } : {}),
      films: {
        main: {
          name, width: meta.width, height: meta.height, duration: meta.duration, fps: meta.fps, background: meta.background,
          seed: project.seed, params: project.params, fonts: project.fonts, ...(project.colors ? { colors: project.colors } : {}),
          ...(project.audio ? { beat: { bpm: project.audio.bpm, offset: project.audio.offset, beatsPerBar: project.audio.beatsPerBar } } : {}),
          ...(project.aspectRatio ? { aspectRatio: project.aspectRatio } : {}),
          // The film's own timeline layers, bottom first: what each Motion film layer draws.
          ...(split ? { layers: check!.layers.map(c => { const l = declared.find(x => x.id === c.id)!; return { id: l.id, name: l.name, in: l.in, out: Math.min(l.out, meta.duration) }; }) } : {}),
          code, assets,
        },
      },
    },
  };
  const data = Buffer.from(JSON.stringify(file) + '\n');
  if (data.length > PACK_MAX_FILE) throw new Error(`The packed film is ${mb(data.length)}; Mografy Motion opens files up to ${mb(PACK_MAX_FILE)}. Use smaller pictures or shorter music.`);
  return { data, layers: filmLayers.length, assets: Object.keys(assets), music: !!audio, notes };
}

/**
 * A packed film → the same file with its film layers turned into editable Motion layers and keyframes, where the
 * drawing can be followed (see @mografy/motion convert/editable.ts). `capture` plays the packed film frame by frame
 * (SceneHost.captureFilm). Layers with pictures, pixel filters or particles stay film layers.
 */
export async function editablePack(pack: FilmPack, capture: (film: object, fps: number) => Promise<FilmCapture>): Promise<FilmPack> {
  const file = JSON.parse(pack.data.toString('utf8')) as { motion: { timeline: { fps: number }; films: { main: object } } };
  const cap = await capture(file.motion.films.main, file.motion.timeline.fps);
  const { filmToEditable } = await import('@mografy/motion/convert/editable.ts');
  const res = filmToEditable(cap, file);
  const data = Buffer.from(JSON.stringify(res.file) + '\n');
  const made = res.layers - res.filmLayersKept.length;
  const notes = [...pack.notes, `Editable: ${made} layers with ${res.keys} keyframes.${res.filmLayersKept.length ? ` ${res.filmLayersKept.length} layer${res.filmLayersKept.length === 1 ? ' stays' : 's stay'} film (pictures, filters or particles): ${res.filmLayersKept.join(', ')}.` : ''}`];
  return { ...pack, data, layers: res.layers, notes };
}
