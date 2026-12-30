// Compile a scene entry (TS/JS) into one browser ES module. Nothing is executed here.
import { PROJECT_STATE_DIR } from './fs-util.js';
import { createHash } from 'node:crypto';
import { readFile, readdir, realpath, stat } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, stop } from 'esbuild';
import type { BuildOptions, Plugin } from 'esbuild';
import { checkSceneSource, clipSchema, extraForImport, keyframeFile, KEYFRAMES_FILE, normalizeKeyframes, normalizeTimeline, PART_DIR } from '@mografy/core';
import type { Keyframes, Part } from '@mografy/core';
import type { Clip, SceneProject } from '@mografy/core';

/** Where a build keeps the timeline's subtitles: a global set on the bundle's first line, read by the timeline file. */
const CAPTIONS = 'mografy.captions', KEYFRAMES = 'mografy.keyframes', CAPTION_SLOT = '/* mografy:captions */';

/** The number (from 0) of the shot a shot's own build draws, declared on its first line. */
export const SHOT_INDEX = 'MOGRAFY_SHOT';

export interface SceneBuild {
  /** Covers the compiled code (scene + imported modules) and every asset file. */
  version: string;
  /** The timeline file's subtitles as written (not validated), for the motion check. */
  subtitles?: { captions?: unknown; captionStyle?: unknown } | undefined;
  /** The shots that have a keyframe version, and whether the film plays them. */
  keyframes?: Keyframes | undefined;
  /**
   * The version without the editor's subtitles (timeline `captions` and `captionStyle`) and without what the keyframe
   * versions of its shots hold: two builds that differ only in those share it, so the player keeps the loaded scene
   * and draws the new subtitles and keyframes itself.
   */
  look: string;
  code: string;
  /** Project-relative source files that went into the build. */
  sources: string[];
}
export class SceneBuildError extends Error {
  constructor(message: string, readonly details: string[] = []) { super(details.length ? `${message}\n${details.join('\n')}` : message); this.name = 'SceneBuildError'; }
}

/**
 * When a scene imports a Mografy extra the project does not have yet (`./cinema.js` before `mografy add cinema`),
 * the command that adds it; undefined for any other error.
 */
export function missingExtraHint(error: string, root: string, cwd = process.cwd()): string | undefined {
  const specifier = /^Could not resolve "([^"]+)"/.exec(error)?.[1];
  const extra = specifier && extraForImport(specifier);
  if (!extra) return undefined;
  const local = relative(cwd, root).split('\\').join('/');
  const project = local === '' ? '' : local.startsWith('..') || isAbsolute(local) ? ` ${JSON.stringify(root)}` : ` ${local}`;
  return `"${specifier}" is the Mografy extra ${extra}, which isn't in this project yet. Add it with: npx mografy add ${extra}${project}`;
}

const runtimeHelpers = fileURLToPath(import.meta.resolve('@mografy/runtime/scene'));
/** A Mografy Motion animation (mografy.json `motion`) is drawn by @mografy/motion's scene; its files are Mografy's code. */
const motionEntry = fileURLToPath(import.meta.resolve('@mografy/motion/scene'));
/** The timeline file's segments, video and tracks; the runtime reads them with it. A module without imports. */
const coreTimeline = fileURLToPath(import.meta.resolve('@mografy/core/timeline'));
const motionDir = dirname(dirname(motionEntry));
const isMotion = (file: string) => !relative(motionDir, file).startsWith('..') && !isAbsolute(relative(motionDir, file));
/** The helper entry imports its siblings (math, motion, layers); they are Mografy's code, not the project's. */
const runtimeDir = dirname(runtimeHelpers);
/** Launch films' shots and blueprints: the one other entry of the runtime a scene may import. */
const launchEntry = fileURLToPath(import.meta.resolve('@mografy/runtime/launch'));
const isRuntime = (file: string) => dirname(file) === runtimeDir || dirname(file) === dirname(launchEntry);
const SOURCE = /\.[cm]?[jt]sx?$/;
/** The timeline editor's file; with `shots` in it, the scene is retimed without changing its code. */
export const TIMELINE_FILE = 'scenes/timeline.json';
const EXCLUDED = new Set([PROJECT_STATE_DIR, 'renders', 'node_modules', '.git']);

async function hashAssets(root: string, project: SceneProject) {
  const hash = createHash('sha256');
  const files = new Set<string>([...project.fonts.map(f => f.path), ...(project.audio ? [project.audio.path] : [])]);
  const walk = async (dir: string): Promise<void> => {
    const entries = await readdir(join(root, dir), { withFileTypes: true }).catch(() => []);
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (entry.name.startsWith('.')) continue;
      const path = dir ? `${dir}/${entry.name}` : entry.name;
      if (entry.isDirectory()) await walk(path); else if (entry.isFile()) files.add(path);
    }
  };
  await walk('assets');
  for (const path of [...files].sort()) hash.update(path).update('\0').update(await assetDigest(join(root, path), path)).update('\0');
  return hash.digest('hex');
}

/**
 * Per-file content digests, reused while size, mtime, ctime and inode are unchanged. Large fonts,
 * images and audio are then read once per process instead of on every scene save. ctime cannot be
 * set by tools that restore mtimes (tar, rsync), and an atomic replacement changes the inode.
 */
const digests = new Map<string, { stamp: string; digest: Buffer }>();
async function assetDigest(file: string, path: string) {
  const missing = (): never => { digests.delete(file); throw new SceneBuildError(`Missing asset: ${path}`); };
  const info = await stat(file).catch(missing);
  if (!info.isFile()) missing();
  const stamp = `${info.size}:${info.mtimeMs}:${info.ctimeMs}:${info.ino}`;
  const cached = digests.get(file);
  if (cached?.stamp === stamp) return cached.digest;
  const digest = createHash('sha256').update(await readFile(file).catch(missing)).digest();
  digests.set(file, { stamp, digest });
  return digest;
}

/** The clips in the timeline file, checked; a broken file has none (the scene itself reports its problems). */
/** Built-in components placed on the film; each component's module must be in scenes/parts/. */
async function timelineParts(file: string, overrides: Map<string, string>, root: string): Promise<Part[]> {
  let parts: Part[];
  try { parts = normalizeTimeline(JSON.parse(overrides.get(file) ?? await readFile(file, 'utf8'))).parts ?? []; } catch { return []; }
  for (const component of new Set(parts.map(p => p.component))) {
    const abs = resolve(root, PART_DIR, `${component}.ts`);
    if (!overrides.has(abs) && !await stat(abs).then(x => x.isFile(), () => false)) throw new SceneBuildError(`Missing component: ${PART_DIR}/${component}.ts (add it again from the editor's components)`);
  }
  return parts;
}
async function timelineClips(file: string, overrides: Map<string, string>, root: string): Promise<Clip[]> {
  try {
    const raw = JSON.parse(overrides.get(file) ?? await readFile(file, 'utf8')) as { clips?: unknown };
    const out: Clip[] = [];
    const list = Array.isArray(raw.clips) ? raw.clips.flatMap(c => { const r = clipSchema.safeParse(c); return r.success && !r.data.file.includes('..') ? [r.data] : []; }) : [];
    for (const c of list.slice(0, 32)) {
      const abs = resolve(root, c.file);
      if (overrides.has(abs) || await stat(abs).then(x => x.isFile(), () => false)) out.push(c);
      else throw new SceneBuildError(`Missing clip: ${c.file}`);
    }
    return out;
  } catch (error) {
    if (error instanceof SceneBuildError) throw error;
    return [];
  }
}

/** A clip's own sound is on the film's sound row (or its music): the scene does not carry it a second time. */
function withoutSound(text: string): string {
  if (!text.includes('"audio"')) return text;
  try {
    const file = JSON.parse(text) as { motion?: Record<string, unknown>; audio?: unknown };
    delete (file.motion ?? file).audio;
    return JSON.stringify(file);
  } catch { return text; /* esbuild reports it as JSON */ }
}

/** The keyframe versions of the film's shots, checked; a file named in the list must exist. */
async function keyframeDocs(root: string, overrides: Map<string, string>, sources: string[]) {
  const read = (path: string) => { const file = resolve(root, path); return overrides.has(file) ? Promise.resolve(overrides.get(file)!) : readFile(file, 'utf8'); };
  const text = await read(KEYFRAMES_FILE).catch(() => undefined);
  if (text === undefined) return undefined;
  let list;
  try { list = normalizeKeyframes(JSON.parse(text)); } catch { throw new SceneBuildError(`${KEYFRAMES_FILE} is not valid JSON`); }
  sources.push(KEYFRAMES_FILE);
  const docs: Record<string, unknown> = {};
  for (const shot of list.shots) {
    const path = keyframeFile(shot), doc = await read(path).catch(() => { throw new SceneBuildError(`Missing keyframes: ${path} (make them again from the editor's keyframes tab)`); });
    let file: { motion?: { layers?: { kind?: string }[]; films?: unknown } };
    try { file = JSON.parse(doc) as typeof file; } catch { throw new SceneBuildError(`${path} is not valid JSON`); }
    if (!Array.isArray(file?.motion?.layers)) throw new SceneBuildError(`${path} holds no layers`);
    // The shot's own code travels in the file; the film only needs it for the layers that code still draws.
    if (!file.motion.layers.some(l => l.kind === 'film')) delete file.motion.films;
    docs[shot] = file;
    sources.push(path);
  }
  return list.shots.length ? { on: list.on, docs } : undefined;
}

/** Shots an older project kept in mografy.json (the former Present mode's guess), used when the scene marks none. */
function legacyShots(project: SceneProject): unknown[] {
  const shots = (project.slides as { shots?: unknown } | undefined)?.shots;
  return Array.isArray(shots) ? shots : [];
}

/**
 * `overrides` maps project-relative paths to source text, so submitted code is
 * compiled and validated before anything is written to disk. `shot` (an index) builds that shot alone, as the film's
 * code draws it: a film as long as the shot, without what the editor laid over it. Its keyframe version is made from it.
 */
export async function buildScene(projectDir: string, project: SceneProject, overrides: Record<string, string> = {}, { shot }: { shot?: string } = {}): Promise<SceneBuild> {
  const root = await realpath(projectDir);
  const inside = (file: string) => { const local = relative(root, file); return !!local && !local.startsWith('..') && !isAbsolute(local) && !EXCLUDED.has(local.split(/[\\/]/)[0]!); };
  const overrideFiles = new Map(Object.entries(overrides).map(([path, text]) => [resolve(root, path), text]));
  const problems: string[] = [];
  const sources: string[] = [];
  let captionData: { captions: unknown; captionStyle: unknown } | undefined;
  const guard: Plugin = {
    name: 'mografy-scene',
    setup(b) {
      b.onResolve({ filter: /^mografy:entry$/ }, () => ({ path: 'entry', namespace: 'mografy-entry' }));
      b.onLoad({ filter: /.*/, namespace: 'mografy-entry' }, () => ({ contents: wrapper, loader: 'js', resolveDir: root }));
      b.onResolve({ filter: /.*/ }, args => {
        if (args.kind === 'entry-point') return undefined;
        if (args.path === '@mografy/motion/scene') return { path: motionEntry };
        if (args.importer && isMotion(args.importer) && args.path.startsWith('.')) return undefined;
        if (args.path === '@mografy/runtime' || args.path === '@mografy/runtime/math') return { path: runtimeHelpers };
        if (args.path === '@mografy/runtime/launch') return { path: launchEntry };
        if (args.path === '@mografy/core/timeline' && isRuntime(args.importer)) return { path: coreTimeline };
        if (args.path.startsWith('.') || isAbsolute(args.path)) {
          if (args.namespace !== 'mografy-entry' && isRuntime(args.importer)) return undefined;
          let file = resolve(dirname(args.importer), args.path);
          // TS-style imports name the .js output; map back to an existing source.
          for (const candidate of [file, file.replace(/\.js$/, '.ts'), file.replace(/\.mjs$/, '.mts'), `${file}.ts`, `${file}.js`]) {
            if (overrideFiles.has(candidate)) { file = candidate; break; }
          }
          if (!inside(file)) return { errors: [{ text: `Scenes can only import modules inside the project folder: ${args.path}` }] };
          return overrideFiles.has(file) ? { path: file } : undefined;
        }
        return { errors: [{ text: `Scenes can only import project files, @mografy/runtime and @mografy/runtime/launch: ${args.path}` }] };
      });
      b.onLoad({ filter: SOURCE }, async args => {
        if (isRuntime(args.path) || isMotion(args.path) || args.path === coreTimeline) return undefined;
        if (!inside(args.path)) return { errors: [{ text: `Outside project: ${args.path}` }] };
        const text = overrideFiles.get(args.path) ?? await readFile(args.path, 'utf8');
        const local = relative(root, args.path).split('\\').join('/');
        sources.push(local);
        for (const issue of checkSceneSource(text)) problems.push(`${local}:${issue.line} ${issue.message}`);
        return { contents: text, loader: /\.[cm]?tsx?$/.test(args.path) ? 'ts' : 'js', resolveDir: dirname(args.path) };
      });
      // Motion animations placed on the timeline (clips): a .mografy file is JSON.
      b.onLoad({ filter: /\.mografy$/ }, async args => {
        if (!inside(args.path)) return { errors: [{ text: `Outside project: ${args.path}` }] };
        sources.push(relative(root, args.path).split('\\').join('/'));
        return { contents: withoutSound(overrideFiles.get(args.path) ?? await readFile(args.path, 'utf8')), loader: 'json' };
      });
      // Data files a scene imports, such as the timeline editor's scenes/timeline.json; submitted text wins over disk.
      b.onLoad({ filter: /\.json$/ }, async args => {
        if (!inside(args.path)) return { errors: [{ text: `Outside project: ${args.path}` }] };
        sources.push(relative(root, args.path).split('\\').join('/'));
        const text = overrideFiles.get(args.path) ?? await readFile(args.path, 'utf8');
        // The timeline file's subtitles go to the bundle's first line (CAPTIONS), so the rest of the code stays the
        // same when only they change; the file reads them back from there.
        if (args.path === timelineFile) {
          try {
            const { captions: lines, captionStyle, ...rest } = JSON.parse(text) as Record<string, unknown>;
            captionData = { captions: lines, captionStyle };
            return { contents: `export default { ...${JSON.stringify(rest)}, ...globalThis[Symbol.for(${JSON.stringify(CAPTIONS)})] };`, loader: 'js' };
          } catch { /* not an object: esbuild reports it as JSON */ }
        }
        return { contents: text, loader: 'json' };
      });
    },
  };
  const motion = project.motion;
  const entry = resolve(root, project.scene);
  if (!motion && !overrideFiles.has(entry)) await readFile(entry).catch(() => { throw new SceneBuildError(`Scene entry not found: ${project.scene}`); });
  // Every scene is wrapped: one that declares no layers gets one layer per shot (shotSequence), so the timeline can
  // edit any film without touching its code. The editor's file is imported when it exists, so edits compile with it.
  const timelineFile = resolve(root, TIMELINE_FILE);
  const hasTimeline = overrideFiles.has(timelineFile) || await readFile(timelineFile).then(() => true, () => false);
  // Clips: Motion animations the timeline placed over the film. They are imported as data and drawn on top.
  const clips = motion || !hasTimeline ? [] : await timelineClips(timelineFile, overrideFiles, root);
  const clipLines = clips.length ? [
    `import { motionClip } from '@mografy/motion/scene';`,
    ...clips.map((c, i) => `import clip${i} from ${JSON.stringify(resolve(root, c.file))};`),
    `const clips = [${clips.map((c, i) => `motionClip(clip${i}, ${JSON.stringify({ start: c.start, x: c.x, y: c.y, w: c.w, h: c.h, loop: c.loop, hidden: c.hidden })})`).join(', ')}];`,
    'const setupClips = async ctx => { for (const c of clips) await c.setup(ctx); };',
    'const drawClips = (ctx, time) => { const native = ctx.canvas.canvas.getContext(\'2d\'); for (const c of clips) c.draw(native, time, ctx.output); };',
  ] : ['const drawClips = () => {};', 'const setupClips = async () => {};'];
  // Parts: built-in components placed on the film, one layer each, drawn over the scene (under Motion clips).
  const parts = motion || !hasTimeline ? [] : await timelineParts(timelineFile, overrideFiles, root);
  const components = [...new Set(parts.map(p => p.component))];
  const partLines = parts.length ? [
    `import { timeline as partTimeline } from '@mografy/runtime';`,
    ...components.map((c, i) => `import * as part${i} from ${JSON.stringify(resolve(root, PART_DIR, `${c}.ts`))};`),
    `const partModules = { ${components.map((c, i) => `${JSON.stringify(c)}: part${i}`).join(', ')} };`,
    `const partList = ${JSON.stringify(parts)};`,
    `const partOf = new Map(partList.map(p => [p.id, p]));`,
    `const parts = partTimeline(partList.map(p => ({ id: p.id, name: p.name, in: p.in, out: p.out, colour: '#c58a3e' })), edits, { file: ${JSON.stringify(TIMELINE_FILE)} });`,
    // A component reads its accent and speed, plus its own params; the defaults are what it shows in the library.
    `const partParams = new Map(Object.entries(partModules).map(([k, m]) => [k, { accent: '#12b5a5', speed: 1, ...Object.fromEntries(Object.entries(m.params ?? {}).map(([n, v]) => [n, v && typeof v === 'object' ? v.default : v])) }]));`,
    'const drawParts = (ctx, time) => {',
    '  for (const { layer, look } of [...parts.visible(time)].reverse()) {',
    '    const p = partOf.get(layer.base), m = p && partModules[p.component]; if (!m) continue;',
    '    ctx.canvas.save(); ctx.canvas.globalAlpha *= look.opacity;',
    '    m.renderFrame(ctx, look.local, partParams.get(p.component));',
    '    ctx.canvas.restore();',
    '  }',
    '};',
    'const withParts = m => m.layers ? { ...m, layers: { ...m.layers, layers: [...parts.meta.layers, ...m.layers.layers] } } : { ...m, layers: parts.meta };',
    'const setupParts = async ctx => { for (const m of Object.values(partModules)) if (m.setup) await m.setup(ctx); };',
  ] : ['const drawParts = () => {};', 'const withParts = m => m;', 'const setupParts = async () => {};'];
  const keyframes = motion || shot !== undefined ? undefined : await keyframeDocs(root, overrideFiles, sources);
  const keyLines = keyframes ? [
    `import { keyframeShots } from '@mografy/motion/scene';`,
    // Exported for the player, which draws the editor's changes at once.
    `export const keyframes = keyframeShots(globalThis[Symbol.for(${JSON.stringify(KEYFRAMES)})], ${JSON.stringify(project.fonts.map(f => ({ family: f.family, path: f.path, weight: f.weight })))});`,
  ] : [];
  const wrapper = shot !== undefined ? [
    `import * as scene from ${JSON.stringify(entry)};`,
    hasTimeline ? `import edits from ${JSON.stringify(timelineFile)};` : 'const edits = {};',
    `import { shotEnds } from '@mografy/runtime';`,
    `export * from ${JSON.stringify(entry)};`,
    `const { shots: own, layers, loop, choices, reasoning, pace, ...base } = scene.meta;`,
    `const shots = layers ? own ? shotEnds(own, edits.shots) : [] : own ?? ${JSON.stringify(legacyShots(project))};`,
    // The shot's number stands on the first line and nowhere else: every shot of a film has the same code after it, so a
    // player with many of them loads it once and draws them all from `wholeFilm` (one 3D context, not one per shot).
    `const span = i => ({ start: i ? shots[i - 1].end : 0, end: Math.min(shots[i]?.end ?? scene.meta.duration, scene.meta.duration) });`,
    `const { start, end } = span(${SHOT_INDEX});`,
    'export const wholeFilm = { ...scene, meta: { ...base, duration: scene.meta.duration, ...(layers ? { layers } : {}) } };',
    'export const shotTime = (i, time) => { const s = span(i); return Math.max(0, Math.min(s.start + time, s.end - 1e-6)); };',
    'const inside = layers?.layers.filter(l => l.in < end && l.out > start).map(l => ({ ...l, in: Math.max(0, l.in - start), out: Math.min(end, l.out) - start }));',
    'export const meta = { ...base, duration: end - start, ...(inside?.length ? { layers: { ...layers, layers: inside } } : {}) };',
    `export const renderFrame = (ctx, time, params) => scene.renderFrame(ctx, shotTime(${SHOT_INDEX}, time), params);`,
  ].join('\n') : motion ? [
    // The document is mografy.json itself: Motion's renderer draws it, Google fonts of text layers load in setup.
    `import { motionScene, readMotion } from '@mografy/motion/scene';`,
    `const scene = motionScene(readMotion(${JSON.stringify({ version: 1, name: project.name, motion })}), { fonts: true });`,
    'export const meta = scene.meta, params = scene.params, setup = scene.setup, renderFrame = scene.renderFrame;',
  ].join('\n') : [
    `import * as scene from ${JSON.stringify(entry)};`,
    hasTimeline ? `import edits from ${JSON.stringify(timelineFile)};` : 'const edits = {};',
    `import { shotSequence, drawShot, shotEnds, drawCaptions${keyframes ? ', shotSpans' : ''} } from '@mografy/runtime';`,
    `export * from ${JSON.stringify(entry)};`,
    `const shots = scene.meta.layers ? [] : scene.meta.shots ?? ${JSON.stringify(legacyShots(project))};`,
    `const seq = shotSequence(shots, scene.meta.duration, edits, { file: ${JSON.stringify(TIMELINE_FILE)} });`,
    ...clipLines,
    ...partLines,
    ...keyLines,
    // A scene with its own layers keeps them where they are; the editor's shot markers only move meta.shots.
    'export const meta = withParts(seq ? { ...scene.meta, duration: seq.duration, shots: seq.shots, layers: seq.layers } : scene.meta.shots ? { ...scene.meta, shots: shotEnds(scene.meta.shots, edits.shots) } : scene.meta);',
    ...(clips.length || parts.length || keyframes ? [`export async function setup(ctx) { if (scene.setup) await scene.setup(ctx); await setupParts(ctx); await setupClips(ctx);${keyframes ? ' await keyframes.setup(ctx);' : ''} }`] : []),
    ...(keyframes ? [
      'const spans = shotSpans(meta);',
      'const spanAt = time => spans.find(s => time < s.end) ?? spans.at(-1);',
      'const drawKeys = (ctx, id, start, end, time) => keyframes.draw(ctx, id, (time - start) / (end - start));',
    ] : ['const spanAt = () => ({}), drawKeys = () => false;']),
    'export function renderFrame(ctx, time, params) {',
    '  if (!seq) { const s = spanAt(time); if (!drawKeys(ctx, s.id, s.start, s.end, time)) scene.renderFrame(ctx, time, params); drawParts(ctx, time); drawClips(ctx, time); drawCaptions(ctx, edits.captions, edits.captionStyle, time); return; }',
    '  const f = seq.at(time);',
    '  if (!f) { ctx.canvas.fillStyle = scene.meta.background; ctx.canvas.fillRect(0, 0, ctx.width, ctx.height); drawParts(ctx, time); drawClips(ctx, time); drawCaptions(ctx, edits.captions, edits.captionStyle, time); return; }',
    '  drawShot(ctx, scene.meta.background, f.look, () => { if (!drawKeys(ctx, f.layer.base, f.layer.in, f.layer.out, time)) scene.renderFrame(ctx, f.sceneTime, params); });',
    '  drawParts(ctx, time);',
    '  drawClips(ctx, time);',
    // Subtitles from the editor's subtitle row go over everything, in the film's one caption style.
    '  drawCaptions(ctx, edits.captions, edits.captionStyle, time);',
    '}',
  ].join('\n');
  let code: string;
  try {
    const options = {
      entryPoints: ['mografy:entry'], bundle: true, format: 'esm', platform: 'browser', target: 'es2022',
      write: false, logLevel: 'silent', plugins: [guard], sourcemap: 'inline', sourcesContent: false,
      // One line kept for the subtitles (see CAPTIONS), so they never shift the source map.
      banner: { js: shot === undefined ? CAPTION_SLOT : `const ${SHOT_INDEX} = ${Number(shot.slice(5)) - 1};` },
      absWorkingDir: root,
    } satisfies BuildOptions;
    const result = await build(options).catch(async (error: unknown) => {
      // esbuild keeps one child process; once it exits, every later build fails until it is restarted.
      if (!String((error as Error | undefined)?.message).includes('service is no longer running')) throw error;
      await stop();
      sources.length = 0; problems.length = 0;
      return build(options);
    });
    code = result.outputFiles[0]!.text;
  } catch (error) {
    const errors = (error as { errors?: { text: string; location?: { file: string; line: number } | null }[] }).errors;
    throw new SceneBuildError('The scene did not compile', errors?.flatMap(e => {
      const line = e.location ? `${e.location.file}:${e.location.line} ${e.text}` : e.text;
      const hint = missingExtraHint(e.text, root);
      return hint ? [line, hint] : [line];
    }) ?? [String(error)]);
  }
  if (problems.length) throw new SceneBuildError('The scene uses something that breaks time-based rendering', problems);
  const assets = await hashAssets(root, project);
  const look = createHash('sha256').update(code).update(assets).digest('hex').slice(0, 16);
  code = code.replace(CAPTION_SLOT, () => `globalThis[Symbol.for(${JSON.stringify(CAPTIONS)})] = ${JSON.stringify(captionData ?? {})};${keyframes ? ` globalThis[Symbol.for(${JSON.stringify(KEYFRAMES)})] = ${JSON.stringify(keyframes)};` : ''}`);
  const version = createHash('sha256').update(code).update(assets).digest('hex').slice(0, 16);
  return { version, look, code, sources: [...new Set(sources)].sort(), subtitles: captionData ?? {}, ...(keyframes ? { keyframes: { on: keyframes.on, shots: Object.keys(keyframes.docs) } } : {}) };
}
