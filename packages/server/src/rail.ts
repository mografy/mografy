// The editor's left rail: the project's assets (videos, images, music) with what uses them, built-in components
// placed on the film as parts, and a new project that starts from a video. Every write goes through the project's
// write queue (files.ts) and atomicWrite.
import { readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { DEFAULT_VIDEO_TRACK, PART_DIR, normalizeTimeline } from '@mografy/core';
import { isVideoFile, mediaDuration, probeVideo } from '@mografy/render';
import { ApiError } from './errors.js';
import { atomicWrite, queueProjectWrite, saveAsset } from './files.js';
import { TEMPLATE_DIR } from './installation.js';
import { COMPONENT_PRESETS } from './components.js';
import { createInLibrary } from './workspace.js';
import { listVideos, prepareVideoUpload } from './videos.js';

const IMAGE = /\.(png|jpe?g|webp|gif|svg)$/i, AUDIO = /\.(mp3|wav|m4a|aac|ogg|oga|flac)$/i;
export interface AssetItem { path: string; kind: 'video' | 'image' | 'audio'; size: number; duration?: number | undefined; width?: number | undefined; height?: number | undefined; used: boolean }

async function sceneText(dir: string) {
  const out: string[] = [];
  const walk = async (folder: string, depth: number) => {
    for (const e of await readdir(join(dir, folder), { withFileTypes: true }).catch(() => [])) {
      if (e.name.startsWith('.')) continue;
      if (e.isDirectory() && depth < 2) await walk(`${folder}/${e.name}`, depth + 1);
      else if (e.isFile() && /\.(ts|js|json)$/.test(e.name)) out.push(await readFile(join(dir, folder, e.name), 'utf8').catch(() => ''));
    }
  };
  await walk('scenes', 0);
  return out.join('\n');
}

/** Videos, images and audio in assets/ (one level of folders); `used` when the film, its timeline or its music names it. */
export async function listAssets(dir: string): Promise<AssetItem[]> {
  const [videos, text, manifest] = await Promise.all([listVideos(dir), sceneText(dir), readFile(join(dir, 'mografy.json'), 'utf8').catch(() => '{}')]);
  let music = '';
  try { music = (JSON.parse(manifest) as { audio?: { path?: string } }).audio?.path ?? ''; } catch { /* unreadable manifest */ }
  const named = (path: string) => path === music || text.includes(path) || text.includes(path.slice(path.lastIndexOf('/') + 1));
  const out: AssetItem[] = videos.map(v => ({ path: v.path, kind: 'video', size: v.size, duration: v.duration, width: v.width, height: v.height, used: named(v.path) }));
  const walk = async (folder: string, depth: number) => {
    for (const e of await readdir(join(dir, folder), { withFileTypes: true }).catch(() => [])) {
      if (e.name.startsWith('.')) continue;
      const path = `${folder}/${e.name}`;
      if (e.isDirectory() && depth < 1) { await walk(path, depth + 1); continue; }
      if (!e.isFile() || isVideoFile(e.name)) continue;
      const kind = IMAGE.test(e.name) ? 'image' : AUDIO.test(e.name) ? 'audio' : null;
      if (!kind) continue;
      const size = (await stat(join(dir, path))).size;
      const duration = kind === 'audio' ? await mediaDuration(join(dir, path)) : undefined;
      out.push({ path, kind, size, duration, used: named(path) });
    }
  };
  await walk('assets', 0);
  return out.sort((a, b) => a.kind.localeCompare(b.kind) || a.path.localeCompare(b.path));
}

/** The helper modules every built-in component imports. */
const COMPONENT_HELPERS = ['component-frame.ts', 'components.ts', 'social-components.ts', 'brand-logo.ts'];
/** Copy a built-in component's scene module (and its helpers) into scenes/parts/, keeping files already there. */
export async function addComponentFiles(dir: string, component: string) {
  const preset = COMPONENT_PRESETS.find(p => p.id === component);
  if (!preset) throw new ApiError(400, 'INVALID', `No built-in component "${component}"`);
  await queueProjectWrite(dir, async () => {
    for (const file of [...COMPONENT_HELPERS, `${component}.ts`]) {
      const target = join(dir, PART_DIR, file);
      if (await stat(target).then(() => true, () => false)) continue;
      await atomicWrite(target, await readFile(join(TEMPLATE_DIR, 'scenes', file)));
    }
  });
  return { component, name: preset.name };
}

const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
/** A scene for a film that starts from a video: the video's size and length, and one title layer over it. */
function videoScene(title: string, width: number, height: number, duration: number) {
  return `// Started from a video: it plays on the timeline's video track (v1) under this scene's layers.
import { timeline } from '@mografy/runtime';
import type { FrameContext } from '@mografy/runtime';
import edits from './timeline.json';

const tl = timeline([
  { id: 'title', name: 'Title', in: 0, out: ${Math.min(3, duration).toFixed(2)}, enter: 'fade', exit: 'fade', colour: '#e5484d' },
], edits);
export const meta = { width: ${width}, height: ${height}, duration: ${duration.toFixed(2)}, fps: 30, background: '#000000', layers: tl.meta };
export const params = { title: { name: 'Title', type: 'string' as const, default: ${JSON.stringify(title)} } };

export function renderFrame(ctx: FrameContext, time: number, p: { title: string }) {
  const c = ctx.canvas, size = Math.round(Math.min(ctx.width, ctx.height) * 0.06);
  for (const { look } of tl.visible(time)) {
    c.save(); c.globalAlpha = look.opacity;
    c.font = \`700 \${size}px -apple-system, "PingFang TC", sans-serif\`; c.textAlign = 'left'; c.textBaseline = 'alphabetic';
    c.fillStyle = 'rgba(0, 0, 0, .45)'; c.fillRect(0, ctx.height - size * 3, ctx.width, size * 3);
    c.fillStyle = '#ffffff'; c.fillText(p.title, size, ctx.height - size * 1.2 + look.y);
    c.restore();
  }
}
`;
}

/** A new library project from a video: the video in assets/, on v1 from 0, and a film as long and as large as it. */
export async function projectFromVideo(fileName: string, data: Buffer) {
  const prepared = await prepareVideoUpload(fileName, data);
  const title = prepared.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim() || 'Video';
  const dir = await createInLibrary(title);
  const path = await queueProjectWrite(dir, () => saveAsset(dir, prepared.name, prepared.data));
  const info = await probeVideo(join(dir, path));
  const scale = Math.min(1, 1920 / Math.max(info.width, info.height));
  const width = even(info.width * scale), height = even(info.height * scale), duration = Math.min(3600, Math.max(0.5, Math.floor(info.duration * 100) / 100));
  const edits = normalizeTimeline({ video: [{ id: 'c1', file: path, from: 0, to: duration, start: 0, volume: 1, track: DEFAULT_VIDEO_TRACK }] });
  await queueProjectWrite(dir, async () => {
    await atomicWrite(join(dir, 'scenes', 'timeline.json'), JSON.stringify(edits, null, 2) + '\n');
    await atomicWrite(join(dir, 'scenes', 'main.ts'), videoScene(title, width, height, duration));
    const manifestFile = join(dir, 'mografy.json'), manifest = JSON.parse(await readFile(manifestFile, 'utf8')) as Record<string, unknown>;
    delete manifest.aspectRatio;
    manifest.review = { times: [0, duration / 3, (duration * 2) / 3].map(t => Math.round(t * 100) / 100), transitions: [] };
    await atomicWrite(manifestFile, JSON.stringify(manifest, null, 2) + '\n');
  });
  return dir;
}
