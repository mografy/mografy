// The keyframe version of one shot: the shot plays frame by frame in Chromium while its drawing is recorded, and what
// was drawn becomes a .mografy animation of layers and keyframes, as long as the shot. What cannot be followed
// (pictures, pixel filters, particles, 3D) stays a "film layer" that the shot's own compiled code draws.
import { readFile, stat } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import type { SceneMeta, SceneProject } from '@mografy/core';
import { buildScene, SHOT_INDEX } from './build.js';
import type { SceneHost } from './host.js';

const runtimeEntry = fileURLToPath(import.meta.resolve('@mografy/runtime'));

/**
 * `code` is a scene build (see buildScene). The result exports `scene` (the module) and `createSceneRuntime`, minified,
 * with no imports left, so a page can load it from a blob URL and draw any frame. The line with the shot's number stays
 * first and outside the rest, which is the same for every shot (see LocalFilms in @mografy/motion/scene).
 */
async function bundleFilm(code: string): Promise<string> {
  let shot = '';
  const scene = code.replace(/\n\/\/# sourceMappingURL=data:[^\n]*\s*$/, '\n').replace(new RegExp(`^const ${SHOT_INDEX} = \\d+;\\n`), line => { shot = line; return ''; });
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
  return shot + result.outputFiles[0]!.text;
}

/** Turning a model by a full circle takes 12 s of its film; at 60 s it faces front (extras/three/models/scene.js). */
const MODEL = { width: 960, height: 1200, duration: 120, fps: 60, background: '#ffffff' };
/** A Three.js model as a film for a keyframe document's film layer. `dir` holds scene.js and the models (extras/three/models). */
export async function modelFilm(dir: string, model: string, name: string) {
  const result = await build({
    entryPoints: [join(dir, 'scene.js')], bundle: true, format: 'esm', platform: 'browser', target: 'es2022', write: false, logLevel: 'silent', legalComments: 'none',
    alias: { 'mografy:model': join(dir, `${model}.js`) },
  });
  return { name, ...MODEL, code: await bundleFilm(result.outputFiles[0]!.text), assets: {} };
}

const MIME: Record<string, string> = {
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.otf': 'font/otf',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.svg': 'image/svg+xml', '.avif': 'image/avif',
  '.json': 'application/json', '.csv': 'text/csv', '.tsv': 'text/tab-separated-values', '.txt': 'text/plain', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json',
};
/** The longest shot that is turned into keyframes, in seconds (the longest animation Mografy Motion plays). */
const MAX_SECONDS = 120;
/** One project file may add this much to a shot; the whole file stays under what Mografy Motion opens. */
const MAX_ASSET = 24 * 1024 * 1024, MAX_FILE = 60 * 1024 * 1024;

/** Every movement stays keyframes: the editor cannot edit a shake kept as a wave, and it is less exact. */
const PLAIN = { NOWIGGLE: '1' };

/** Project-relative files the compiled scene names as string literals (`'assets/logo.png'`). */
function namedAssets(code: string): string[] {
  const out = new Set<string>();
  for (const m of code.matchAll(/["'`]((?:assets|data)\/[^"'`\n\\]{1,200})["'`]/g)) out.add(m[1]!);
  return [...out].filter(p => !p.split('/').includes('..'));
}
/** Sample times for the layer check: spread over the shot, plus moments inside every layer's own window. */
function checkTimes(meta: SceneMeta): number[] {
  const d = meta.duration, out = new Set<number>();
  for (let i = 0; i < 8; i++) out.add(Number(((i + .5) * d / 8).toFixed(3)));
  for (const l of meta.layers?.layers ?? []) for (const f of [.15, .5, .85]) out.add(Number(Math.min(d, Math.max(0, l.in + (Math.min(l.out, d) - l.in) * f)).toFixed(3)));
  return [...out].sort((a, b) => a - b).slice(0, 60);
}

export interface ShotKeyframes {
  /** The .mografy file, as text. */
  text: string;
  /** Layers and keyframes in it, and the names of the layers the shot's code still draws. */
  layers: number; keys: number; kept: string[];
}

/** `shot` is a shot's id (see shotSpans). */
export async function shotKeyframes(host: SceneHost, project: SceneProject, shot: string, title: string): Promise<ShotKeyframes> {
  if (project.motion) throw new Error('This project is already made of layers and keyframes.');
  const scene = await buildScene(host.projectDir, project, {}, { shot }), { meta } = await host.describe(scene, project);
  if (meta.duration > MAX_SECONDS) throw new Error(`This shot lasts ${Math.round(meta.duration)} s. Shots up to ${MAX_SECONDS} s can be turned into keyframes.`);
  const code = await bundleFilm(scene.code), assets: Record<string, string> = {};
  for (const path of new Set([...project.fonts.map(f => f.path), ...namedAssets(code)])) {
    const file = join(host.projectDir, path), info = await stat(file).catch(() => undefined);
    if (!info?.isFile() || path === project.audio?.path) continue;
    if (info.size > MAX_ASSET) throw new Error(`${path} is too large to go into a keyframe file (${Math.round(info.size / 1024 / 1024)} MB). Use a smaller file.`);
    assets[path] = `data:${MIME[extname(path).toLowerCase()] ?? 'application/octet-stream'};base64,${(await readFile(file)).toString('base64')}`;
  }
  // One layer per timeline layer when each can be drawn by itself; otherwise the whole shot is recorded as one.
  const declared = meta.layers?.layers.filter(l => !l.hidden) ?? [];
  const check = declared.length > 1 ? await host.layerCheck(scene, project, checkTimes(meta)) : undefined;
  const split = check && !check.stray && check.layers.length === declared.length ? check.layers : undefined;
  const box = { x: 0, y: 0, w: meta.width, h: meta.height }, nameOf = (id: string) => declared.find(l => l.id === id)!.name;
  const fps = [24, 30, 60].includes(meta.fps) ? meta.fps : 60;
  const film = {
    name: title, width: meta.width, height: meta.height, duration: meta.duration, fps: meta.fps, background: meta.background,
    seed: project.seed, params: project.params, fonts: project.fonts, ...(project.colors ? { colors: project.colors } : {}),
    ...(project.audio ? { beat: { bpm: project.audio.bpm, offset: project.audio.offset, beatsPerBar: project.audio.beatsPerBar } } : {}),
    ...(project.aspectRatio ? { aspectRatio: project.aspectRatio } : {}),
    ...(split ? { layers: split.map(c => { const l = declared.find(x => x.id === c.id)!; return { id: l.id, name: l.name, in: l.in, out: Math.min(l.out, meta.duration) }; }) } : {}),
    code, assets,
  };
  const file = {
    version: 1, name: title,
    motion: {
      v: 4, width: meta.width, height: meta.height, background: meta.background, mode: 'keyframes',
      layers: split
        ? split.map(c => ({ id: `film-${c.id}`, name: nameOf(c.id), kind: 'film', film: { id: 'main', layers: [c.id], ...(c.blend === 'source-over' ? {} : { blend: c.blend }) }, base: box }))
        : [{ id: 'film', name: title, kind: 'film', film: { id: 'main' }, base: box }],
      timeline: { duration: meta.duration, fps, loop: 'once', tracks: {} }, films: { main: film },
    },
  };
  const capture = await host.captureFilm(film, fps);
  const { filmToEditable } = await import('@mografy/motion/convert/editable.ts');
  // Around what cannot be followed: the drawings before it, the part the shot's code goes on drawing, those after it.
  const cut = structuredClone(file);
  cut.motion.layers = file.motion.layers.flatMap(l => {
    const own = 'layers' in l.film ? l.film.layers[0]! : 'film', parts = capture.split?.[own];
    if (!parts) return [l];
    const base = { ...l.base, rtl: 0, rtr: 0, rbr: 0, rbl: 0 };
    return [
      ...(parts.below ? [{ ...l, id: `${l.id}-below`, name: `${l.name} (back)`, film: { ...l.film, layers: [parts.below] } }] : []),
      // Its own corners (all 0) keep Mografy Motion from drawing it in one go with its neighbours.
      { ...l, name: `${l.name} (code)`, corners: 'each', film: { ...l.film, layers: [parts.with, ...(own === 'film' ? [] : [own])] }, base },
      ...(parts.above ? [{ ...l, id: `${l.id}-above`, name: `${l.name} (front)`, film: { ...l.film, layers: [parts.above] } }] : []),
    ];
  });
  if (cut.motion.layers.length > file.motion.layers.length && !split) Object.assign(cut.motion.films.main, { layers: [{ id: 'mografy:pixels', name: title, in: 0, out: meta.duration }] });
  let made = filmToEditable(capture, structuredClone(cut), PLAIN);
  // A part that could not be followed after all: that shot stays as it was before the cut.
  if (made.filmLayersKept.length && (made.file as typeof file).motion.layers.some(l => l.kind === 'film' && /~(below|above)$/.test(String((l.film as { layers?: string[] }).layers?.[0])))) made = filmToEditable(capture, file, PLAIN);
  const motion = (made.file as { motion: { layers: { kind: string }[]; films?: unknown } }).motion;
  // Without a film layer the shot's code is only needed for its fonts, which Mografy Motion reads from there.
  if (!motion.layers.some(l => l.kind === 'film') && !project.fonts.length) delete motion.films;
  const text = JSON.stringify(made.file) + '\n';
  if (text.length > MAX_FILE) throw new Error(`The keyframe file would be ${Math.round(text.length / 1024 / 1024)} MB. Use smaller pictures in this shot.`);
  return { text, layers: made.layers, keys: made.keys, kept: made.filmLayersKept };
}
