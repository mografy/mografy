// Deliver a film to a web page: one script that holds the film, its letters and its pictures, and plays it with
// <mografy-film>. A classic script, so the page also works when it is opened from disk by double-clicking.
import { createHash } from 'node:crypto';
import { basename, extname, join, resolve } from 'node:path';
import { mkdir, mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build as esbuild } from 'esbuild';
import subsetFont from 'subset-font';
import { outputFrameCount } from '@mografy/core';
import { familiesOf, fontKind, plainFamily } from '@mografy/runtime';
import type { DeliveryNote, DeliveryResult, SceneMeta, SceneProject } from '@mografy/core';
import type { SceneBuild } from './build.js';
import type { Page } from './cdp.js';
import { projectFile, SceneHost } from './host.js';
import type { FilmClips, FilmData } from './film-element.js';
import { ensureFfmpeg, ffmpegPath, listEncoders, runFfmpeg } from './ffmpeg.js';
import { freeFont, freeFonts } from './free-fonts.js';
import { projectPaths } from './fs-util.js';
import { musicMuted, soundMix, soundingAudio, timelineSound, timelineVideoTracks } from './timeline-video.js';
import { fontFacts } from './font-tables.js';

/** A delivery before it is written: the contents of its two files, and what the person is told. */
export interface Delivery extends Omit<DeliveryResult, 'folder' | 'path' | 'files' | 'size' | 'gzip'> { script: string; page: string }

const TYPES: Record<string, string> = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.wasm': 'application/wasm', '.ttf': 'font/ttf', '.otf': 'font/otf', '.woff': 'font/woff', '.woff2': 'font/woff2', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.avif': 'image/avif', '.gif': 'image/gif', '.svg': 'image/svg+xml', '.json': 'application/json', '.glb': 'model/gltf-binary', '.txt': 'text/plain' };
const FONT = /\.(ttf|otf|woff2?)$/i, TEXT = /\.(json|txt|csv|tsv|md|srt|vtt|svg)$/i;
/** Above this a phone waits noticeably for the film. */
const HEAVY = 4 * 1024 * 1024;

/**
 * A name that is safe in a URL, a file name and an attribute. Letters it cannot keep (a Chinese title) leave a short code
 * behind, so two such films still have names of their own and can share a page.
 */
export function deliveryName(projectDir: string) {
  const title = basename(projectDir).normalize('NFKD').toLowerCase();
  const plain = title.replace(/\p{M}/gu, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  if (plain && !/[^\x00-\x7f]/.test(title.replace(/[^\p{L}\p{N}]/gu, ''))) return plain;
  return `${plain || 'animation'}-${createHash('sha256').update(title).digest('hex').slice(0, 4)}`;
}
export const deliveryCode = (name: string) => `<script src="${name}.js" defer></script>\n<mografy-film name="${name}"></mografy-film>`;

/** Letters any film may make while it runs (numbers, dates, prices), whatever its source says. */
const ALWAYS = Array.from({ length: 0x7f - 0x20 }, (_, i) => String.fromCharCode(0x20 + i)).join('') + ' ©®°±·×–—‘’“”…€￥，。、：；！？「」『』（）％';
/** Every character the film can draw: those of its code (texts, subtitles, values) and of the text files it loads. */
export function filmCharacters(texts: readonly string[]) {
  const seen = new Set(ALWAYS);
  for (const text of texts) {
    // esbuild writes everything outside ASCII as \uXXXX, and accented Latin letters as \xXX.
    const plain = text.replace(/\\x([\da-f]{2})/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16))).replace(/\\u\{([\da-f]{1,6})\}|((?:\\u[\da-f]{4})+)/gi, (all, code: string | undefined, run: string | undefined) => {
      if (code) { const n = parseInt(code, 16); return n <= 0x10ffff ? String.fromCodePoint(n) : all; }
      return run!.replace(/\\u([\da-f]{4})/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));
    });
    // A letter and its accent written as two characters are drawn with the one glyph a font has for both.
    for (const ch of plain + plain.normalize('NFC')) {
      const n = ch.codePointAt(0)!;
      if (n < 0x20 || n >= 0xd800 && n < 0xe000 || seen.has(ch)) continue;
      seen.add(ch);
      // Scenes write text in capitals or small letters with toUpperCase and toLowerCase.
      for (const other of ch.toUpperCase() + ch.toLowerCase()) seen.add(other);
    }
  }
  return [...seen].sort((a, b) => a.codePointAt(0)! - b.codePointAt(0)!).join('');
}
/** CSS unicode-range of the characters. A page's own text then never borrows a packed font for a letter it lacks. */
export function unicodeRange(characters: string) {
  const codes = [...characters].map(c => c.codePointAt(0)!), parts: string[] = [];
  for (let i = 0; i < codes.length; i++) {
    const from = codes[i]!;
    while (codes[i + 1] === codes[i]! + 1) i++;
    parts.push(codes[i] === from ? `U+${from.toString(16)}` : `U+${from.toString(16)}-${codes[i]!.toString(16)}`);
  }
  return parts.join(',');
}

const escapeHtml = (text: string) => text.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
function examplePage(name: string, title: string, meta: SceneMeta) {
  const [script, tag] = deliveryCode(name).split('\n') as [string, string];
  return `<!doctype html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(title)}</title>
  <style>
    body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: ${meta.background}; }
    mografy-film { width: min(100vw, ${(100 * meta.width / meta.height).toFixed(2)}vh); }
  </style>
  <!-- 1. The film -->
  ${script}
</head>
<body>
  <!-- 2. Where it plays -->
  ${tag}
</body>
</html>
`;
}

/** The film's sound as one file and each video track of its timeline as one video, both as long as the film. */
async function filmMedia(projectDir: string, project: SceneProject, meta: SceneMeta): Promise<Pick<FilmData, 'sound' | 'clips'>> {
  const edits = meta.layers?.edits, settings = project.render, { fps } = settings;
  const music = project.audio && settings.includeAudio && !musicMuted(edits?.tracks) ? { path: resolve(projectDir, project.audio.path), gain: project.audio.gain } : undefined;
  if (music) await stat(music.path).catch(() => { throw new Error(`Audio not found: ${project.audio!.path}`); });
  if (!music && !edits?.video?.length && !edits?.audio?.length) return {};
  await ensureFfmpeg();
  const frames = outputFrameCount(meta.duration, fps), length = frames / fps;
  const temp = projectPaths(resolve(projectDir)).tmp;
  await mkdir(temp, { recursive: true });
  const work = await mkdtemp(join(temp, 'deliver-'));
  try {
    // No larger than the page draws them (see film-element), and even, as video needs.
    const even = (n: number) => Math.round(n / 2) * 2, fit = Math.min(1, 1920 / Math.max(meta.width, meta.height));
    const video = edits?.video?.length ? await timelineVideoTracks(projectDir, edits.video, edits.tracks, work, even(meta.width * fit), even(meta.height * fit), fps, length) : undefined;
    const clips = await Promise.all((video?.pictures ?? []).map(async (p): Promise<FilmClips> => {
      const file = join(work, `web-${p.id}.mp4`), spans: FilmClips['spans'] = [];
      // From the very pictures an export draws. The colours are named, so no browser has to guess them.
      await runFfmpeg(['-i', p.video, '-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-an',
        '-c:v', 'libx264', '-preset', 'slow', '-crf', '21', '-g', String(Math.max(1, Math.round(fps / 2))), '-movflags', '+faststart', '-y', file]);
      for (let k = 0; k < frames; k++) if (p.shows(k)) { const last = spans.at(-1); if (last && Math.abs(last[1] - k / fps) < 1e-6) last[1] = (k + 1) / fps; else spans.push([k / fps, (k + 1) / fps]); }
      return { base64: (await readFile(file)).toString('base64'), fps, spans, layout: p.layout, above: p.above };
    }));
    const pieces = settings.includeAudio ? await timelineSound(projectDir, [...video?.sounding ?? [], ...soundingAudio(edits?.audio, edits?.tracks, length)], work, length) : undefined;
    const mix = soundMix(pieces, music, length);
    if (!mix) return { clips };
    // Every browser reads both; MP3 also where a browser was built without AAC.
    const mp3 = (await listEncoders(ffmpegPath()))?.has('libmp3lame'), file = join(work, mp3 ? 'sound.mp3' : 'sound.m4a');
    await runFfmpeg([...mix.inputs, ...mix.map, '-vn', '-ac', '2', '-ar', '44100', '-c:a', mp3 ? 'libmp3lame' : 'aac', '-b:a', '160k', '-t', String(length), '-y', file]);
    return { clips, sound: { type: mp3 ? 'audio/mpeg' : 'audio/mp4', base64: (await readFile(file)).toString('base64') } };
  } finally { await rm(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }).catch(() => {}); }
}

/** The letters a film draws, by the CSS font list they are drawn with, and the families the page has loaded. */
interface DrawnText { loaded: string[]; text: Record<string, string> }
/** Watch the text of a few moments across the film. */
function drawnText(page: Page, duration: number): Promise<DrawnText> {
  return page.evaluate(async duration => {
    const text = new Map<string, Set<string>>(), undo: (() => void)[] = [];
    for (const { prototype } of [CanvasRenderingContext2D, OffscreenCanvasRenderingContext2D] as unknown as { prototype: Record<string, (...a: unknown[]) => unknown> & { font: string; globalAlpha: number } }[]) for (const name of ['fillText', 'strokeText']) {
      const draw = prototype[name]!;
      prototype[name] = function (this: typeof prototype, value: unknown, ...rest: unknown[]) {
        const seen = text.get(this.font) ?? new Set();
        text.set(this.font, seen);
        if (this.globalAlpha > 0) for (const ch of String(value)) seen.add(ch);
        return draw.call(this, value, ...rest);
      };
      undo.push(() => { prototype[name] = draw; });
    }
    const moments = 12;
    try { for (let i = 0; i < moments; i++) await window.mografyHost.rawHash(duration * (i + .5) / moments); } finally { for (const u of undo) u(); }
    return { loaded: [...document.fonts].map(f => f.family.replace(/^["']|["']$/g, '').toLowerCase()), text: Object.fromEntries([...text].map(([font, seen]) => [font, [...seen].join('')])) };
  }, duration);
}
const EMOJI = /\p{Emoji_Presentation}|\p{Emoji_Modifier}|\p{Regional_Indicator}/u;
const LETTER = /[\p{L}\p{N}\p{P}\p{S}]/u;
/**
 * Free fonts for what the film draws in fonts it does not hold: those stay on the computer it was made on. `left`: some
 * letters still come from the device of whoever watches (no connection, or no free font has them). Emoji always do.
 */
async function standInFonts(drawn: DrawnText, holds: ReadonlyMap<string, ReadonlySet<number>>, characters: string) {
  const own = [...new Set([...holds.keys(), ...drawn.loaded])];
  const held = (family: string) => own.includes(plainFamily(family));
  const wanted = new Map<ReturnType<typeof fontKind>, Set<string>>();
  let borrowed = false;
  for (const [font, text] of Object.entries(drawn.text)) {
    const all = familiesOf(font), mine = all.filter(held).map(plainFamily);
    // A font the scene loaded by itself: its file is packed, but nothing says which letters it holds.
    if (mine.some(f => !holds.has(f))) continue;
    const lacks = (ch: string) => LETTER.test(ch) && !EMOJI.test(ch) && !mine.some(f => holds.get(f)!.has(ch.codePointAt(0)!));
    const missing = [...text].filter(lacks);
    if (missing.length) borrowed = true;
    // Named first and not held: the maker's computer may have it, the visitor's not.
    if (!missing.length && !(all[0] && !held(all[0]) && !/^(?:sans-serif|serif|monospace|system-ui|ui-[a-z-]+)$/.test(plainFamily(all[0])))) continue;
    const kind = fontKind(all.find(f => !held(f)) ?? 'sans-serif'), letters = wanted.get(kind) ?? new Set<string>();
    wanted.set(kind, letters);
    // Only a part of the film was looked at: with the letters seen, every other of its code that these fonts lack.
    for (const ch of [...missing, ...[...characters].filter(lacks)]) letters.add(ch);
  }
  const standIns: NonNullable<FilmData['standIns']> = { own, files: [] };
  let left = false;
  for (const [kind, letters] of wanted) {
    const family = `Mografy ${kind}`, need = new Set(letters), seen = new Set(Object.values(drawn.text).join(''));
    for (const name of freeFonts(kind, [...letters])) {
      if (!need.size) break;
      const data = await freeFont(name).catch(() => undefined);
      if (!data) break;
      const small = await subsetFont(data, [...need].join(''), { targetFormat: 'sfnt' }), { characters } = fontFacts(small), has = [...need].filter(c => characters.has(c.codePointAt(0)!));
      if (!has.length) continue;
      for (const c of has) need.delete(c);
      // The space gives a font list its measures: it belongs to the first font.
      const text = [...new Set([...has, ...standIns.files.some(f => f.family === family) ? [] : [' ']])].sort((a, b) => a.codePointAt(0)! - b.codePointAt(0)!).join('');
      standIns.files.push({ family, weight: /Math|Symbols2/.test(name) ? '400' : '100 900', range: unicodeRange(text), base64: (await subsetFont(data, text, { targetFormat: 'woff2' })).toString('base64') });
    }
    if (standIns.files.some(f => f.family === family)) standIns[kind] = family;
    if ([...need].some(c => seen.has(c) && /[\p{L}\p{N}\p{P}\p{Sm}\p{Sc}]/u.test(c))) left = true;
  }
  return { standIns, borrowed, left };
}

export async function deliverFilm(projectDir: string, project: SceneProject, build: SceneBuild): Promise<Delivery> {
  // Set the film up once, as the page will, and note the files it asks for.
  const host = await SceneHost.start(projectDir);
  let meta: SceneMeta, paths: string[], drawn: DrawnText;
  try {
    const page = await host.open(build, project, { renderScale: .25 });
    try { await page.warm(); meta = page.scene.meta; drawn = await drawnText(page.page, meta.duration); } finally { await page.close(); }
    paths = [...host.loaded].sort();
  } finally { await host.close(); }

  const contents = new Map(await Promise.all(paths.map(async path => [path, await readFile(await projectFile(projectDir, path))] as const)));
  const source = build.code.replace(/\n\/\/# sourceMappingURL=data:[^\n]*\s*$/, '\n');
  const characters = filmCharacters([source, JSON.stringify(project.params), ...[...contents].filter(([path]) => TEXT.test(path)).map(([, data]) => data.toString('utf8'))]);
  const files: FilmData['files'] = {}, packed = new Set<string>(), lines: FilmData['lines'] = {}, holds = new Map<string, Set<number>>();
  // A library the scene imports goes into the script as code: smaller than as a file, and a page's security policy allows it.
  const library = (path: string) => {
    if (!/\.m?js$/i.test(path)) return false;
    const code = contents.get(path)!.toString('utf8');
    return /^\s*export\b|[;}]\s*export\s*[{*]|\bexport\s+(?:default|const|class|function)\b/m.test(code) && !/\b(?:from|import)\s*["']\./.test(code);
  };
  const libraries = /\bimport\((?!\s*["'`])/.test(source) ? [...contents.keys()].filter(library) : [];
  for (const [path, data] of contents) {
    if (libraries.includes(path)) continue;
    let type = TYPES[extname(path).toLowerCase()] ?? 'application/octet-stream', body: Buffer = data;
    if (FONT.test(path)) {
      const facts = await subsetFont(data, characters, { targetFormat: 'sfnt' }).then(fontFacts).catch(() => undefined);
      for (const font of project.fonts) if (facts && font.path === path) {
        const family = font.family.toLowerCase();
        if (facts.line !== undefined) lines[family] ??= Math.round(facts.line * 1e4) / 1e4;
        holds.set(family, new Set([...holds.get(family) ?? [], ...facts.characters]));
      }
      // Only the letters the film draws: a Chinese font is 4 to 5 MB whole. One that cannot be cut goes in whole.
      const small = await subsetFont(data, characters, { targetFormat: 'woff2' }).catch(() => undefined);
      if (small && small.length < data.length) { body = small; type = 'font/woff2'; packed.add(path); }
    }
    files[path] = { type, base64: body.toString('base64') };
  }
  const { standIns, borrowed, left } = await standInFonts(drawn, holds, characters);
  const media = await filmMedia(projectDir, project, meta), { render } = project;
  const name = deliveryName(projectDir), range = unicodeRange(characters);
  const film: FilmData = {
    name, title: project.name, width: meta.width, height: meta.height, duration: meta.duration, background: project.colors?.[meta.background.toLowerCase()] ?? meta.background,
    seed: project.seed, params: project.params, aspectRatio: project.aspectRatio, colors: project.colors,
    audio: project.audio ? { bpm: project.audio.bpm, offset: project.audio.offset, beatsPerBar: project.audio.beatsPerBar } : undefined,
    fonts: project.fonts.map(f => ({ family: f.family, weight: f.weight, path: f.path, range: packed.has(f.path) ? range : undefined })),
    lines, files, standIns, ...media,
    look: { fps: render.fps, samples: render.samples, mixing: render.mixing, shutter: render.shutter, centred: render.sampleWindow === 'centred', glow: render.glow, grain: render.grain, dither: render.dither, seed: project.seed },
  };
  const self = fileURLToPath(import.meta.url);
  const result = await esbuild({
    entryPoints: ['deliver:entry'], bundle: true, format: 'iife', platform: 'browser', target: 'es2022', minify: true, write: false, logLevel: 'silent', legalComments: 'inline',
    inject: [join(self, '..', `film-page${extname(self)}`)],
    plugins: [{
      name: 'mografy-deliver',
      setup(b) {
        b.onResolve({ filter: /^deliver:/ }, args => ({ path: args.path, namespace: 'deliver' }));
        b.onLoad({ filter: /.*/, namespace: 'deliver' }, args => args.path === 'deliver:scene' ? { contents: libraries.length ? source.replace(/\bimport\((?!\s*["'`])/g, 'filmImport(') : source, loader: 'js' }
          : args.path.startsWith('deliver:library/') ? { contents: contents.get(args.path.slice('deliver:library/'.length))!, loader: 'js' }
          : args.path === 'deliver:film' ? { contents: JSON.stringify(film), loader: 'json' }
          : { contents: `import { register } from ${JSON.stringify(join(self, '..', `film-element${extname(self)}`))};\nimport * as scene from 'deliver:scene';\nimport film from 'deliver:film';\nregister(film, scene, {${libraries.map(path => `${JSON.stringify(path)}: () => import(${JSON.stringify(`deliver:library/${path}`)})`).join(', ')}});`, loader: 'js', resolveDir: join(self, '..') });
      },
    }],
  });
  // Plain ASCII: a page that does not name its encoding would read Chinese wrong. esbuild escapes strings, not regular expressions.
  const script = `/* Made with Mografy, https://www.mografy.app */\n${result.outputFiles[0]!.text}`.replace(/[^\x00-\x7f]/g, c => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
  const notes: DeliveryNote[] = [];
  if (media.sound) notes.push('music');
  if (left) notes.push('fonts'); else if (borrowed) notes.push('standIns');
  if (Buffer.byteLength(script) > HEAVY) notes.push('heavy');
  return { name, script, page: examplePage(name, project.name, meta), code: deliveryCode(name), notes, width: meta.width, height: meta.height, duration: meta.duration };
}
