// Deliver a film to a web page: one script that holds the film, its letters and its pictures, and plays it with
// <mografy-film>. A classic script, so the page also works when it is opened from disk by double-clicking.
import { createHash } from 'node:crypto';
import { basename, extname, join } from 'node:path';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build as esbuild } from 'esbuild';
import subsetFont from 'subset-font';
import type { DeliveryNote, DeliveryResult, SceneMeta, SceneProject } from '@mografy/core';
import type { SceneBuild } from './build.js';
import type { Page } from './cdp.js';
import { projectFile, SceneHost } from './host.js';
import type { FilmData } from './film-element.js';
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

/** Timeline clips a page cannot play: their files are decoded by FFmpeg for exports and by the player's own elements. */
async function timelineMedia(projectDir: string) {
  try {
    const raw = JSON.parse(await readFile(join(projectDir, 'scenes', 'timeline.json'), 'utf8')) as { video?: unknown; audio?: unknown };
    return { video: Array.isArray(raw.video) && raw.video.length > 0, audio: Array.isArray(raw.audio) && raw.audio.length > 0 };
  } catch { return { video: false, audio: false }; }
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
/** Some letters or signs are in none of the film's own fonts: they come from the device of whoever watches. */
function borrowsLetters(drawn: DrawnText, holds: ReadonlyMap<string, ReadonlySet<number>>) {
  return Object.entries(drawn.text).some(([font, text]) => {
    const families = font.replace(/^.*?[\d.]+px(?:\/\S+)?\s+/, '').split(',').map(f => f.trim().replace(/^["']|["']$/g, '').toLowerCase());
    // A font the scene loaded by itself: its file is packed, but nothing says which letters it is meant for.
    if (families.some(f => drawn.loaded.includes(f) && !holds.has(f))) return false;
    // Emoji and drawn symbols are left out: hardly any font has them, and scenes know it.
    return [...text].some(ch => /[\p{L}\p{N}\p{P}\p{Sm}\p{Sc}]/u.test(ch) && !families.some(f => holds.get(f)?.has(ch.codePointAt(0)!)));
  });
}

export async function deliverFilm(projectDir: string, project: SceneProject, build: SceneBuild): Promise<Delivery> {
  const media = project.motion ? { video: false, audio: false } : await timelineMedia(projectDir);
  if (media.video) throw new Error('This film has video clips on its timeline, which a web page cannot play from the film itself. Export it as MP4 instead: npx mografy export --preset share');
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
  const name = deliveryName(projectDir), range = unicodeRange(characters);
  const film: FilmData = {
    name, title: project.name, width: meta.width, height: meta.height, duration: meta.duration, background: project.colors?.[meta.background.toLowerCase()] ?? meta.background,
    seed: project.seed, params: project.params, aspectRatio: project.aspectRatio, colors: project.colors,
    audio: project.audio ? { bpm: project.audio.bpm, offset: project.audio.offset, beatsPerBar: project.audio.beatsPerBar } : undefined,
    fonts: project.fonts.map(f => ({ family: f.family, weight: f.weight, path: f.path, range: packed.has(f.path) ? range : undefined })),
    lines, files,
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
  if (project.audio || media.audio) notes.push('music');
  if (project.render.glow > 0 || project.render.grain > 0) notes.push('effects');
  if (borrowsLetters(drawn, holds)) notes.push('fonts');
  if (Buffer.byteLength(script) > HEAVY) notes.push('heavy');
  return { name, script, page: examplePage(name, project.name, meta), code: deliveryCode(name), notes, width: meta.width, height: meta.height, duration: meta.duration };
}
