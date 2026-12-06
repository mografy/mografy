// Video clips for the timeline: the videos in the project's assets/, importing one (converted to H.264 when a
// browser could not play it), and the thumbnails and waveform the timeline draws for a clip.
import { lstat, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, isAbsolute, join } from 'node:path';
import { isAssetPath } from '@mografy/core';
import { convertToH264, isVideoFile, mediaDuration, playsEverywhere, probeVideo, projectFile, videoDuration, videoPeaks, videoThumbs } from '@mografy/render';
import type { VideoInfo } from '@mografy/render';
import { ApiError } from './errors.js';
import { queueProjectWrite, saveAsset } from './files.js';

export interface AssetVideo extends VideoInfo { path: string; size: number }

// Probes, peaks and thumbnails are kept in memory per file version (path, size and time), never written to the project.
const probes = new Map<string, Promise<VideoInfo>>(), peaks = new Map<string, Promise<number[]>>(), thumbs = new Map<string, Promise<Buffer>>();
const remember = <T>(cache: Map<string, Promise<T>>, key: string, make: () => Promise<T>) => {
  let hit = cache.get(key);
  if (!hit) { hit = make(); cache.set(key, hit); hit.catch(() => cache.delete(key)); if (cache.size > 300) cache.delete(cache.keys().next().value!); }
  return hit;
};
const SOUND = /\.(mp3|wav|m4a|aac|ogg|oga|flac)$/i;
async function versioned(dir: string, path: string, sound = false) {
  if (!isAssetPath(path) || !(isVideoFile(path) || (sound && SOUND.test(path)))) throw new ApiError(400, 'INVALID', `Not a video in assets/: ${path}`);
  const file = await projectFile(dir, path).catch(() => { throw new ApiError(404, 'NOT_FOUND', `No such video: ${path}`); });
  const s = await stat(file);
  return { file, key: `${file}|${s.size}|${s.mtimeMs}`, size: s.size };
}

/** Every video in assets/ (one level of folders), with its length, size and sound. */
export async function listVideos(dir: string): Promise<AssetVideo[]> {
  const out: AssetVideo[] = [];
  const walk = async (folder: string, depth: number) => {
    const entries = await readdir(join(dir, folder), { withFileTypes: true }).catch(() => []);
    for (const e of entries) {
      if (e.name.startsWith('.')) continue;
      const path = `${folder}/${e.name}`;
      if (e.isDirectory() && depth < 1) await walk(path, depth + 1);
      else if (e.isFile() && isVideoFile(e.name)) {
        try { const v = await versioned(dir, path); out.push({ path, size: v.size, ...await remember(probes, v.key, () => probeVideo(v.file)) }); }
        catch { /* not a readable video */ }
      }
    }
  };
  await walk('assets', 0);
  return out.sort((a, b) => a.path.localeCompare(b.path));
}

/**
 * An uploaded video, ready for assets/: kept as it is when every browser plays it (H.264 in MP4), otherwise
 * converted to H.264 MP4. Returns the bytes and the name to save them under; the caller writes them.
 */
export async function prepareVideoUpload(name: string, data: Buffer): Promise<{ name: string; data: Buffer }> {
  const clean = name.split(/[\\/]/).pop()!.normalize('NFC');
  if (!isVideoFile(clean)) throw new ApiError(400, 'INVALID', 'Use a video file (mp4, mov, m4v, webm, mkv, avi)');
  if (!data.length) throw new ApiError(400, 'INVALID', 'The file is empty');
  const work = await mkdtemp(join(tmpdir(), 'mografy-video-'));
  try {
    const source = join(work, `source${clean.slice(clean.lastIndexOf('.'))}`);
    await writeFile(source, data);
    const info = await probeVideo(source).catch(() => { throw new ApiError(422, 'NOT_VIDEO', `Not a video FFmpeg can read: ${clean}`); });
    if (playsEverywhere(clean, info) && /\.mp4$/i.test(clean)) return { name: clean, data };
    const output = join(work, 'converted.mp4');
    await convertToH264(source, output);
    return { name: clean.replace(/\.[^.]+$/, '') + '.mp4', data: await readFile(output) };
  } finally { await rm(work, { recursive: true, force: true }).catch(() => {}); }
}

/**
 * A local file into the project's assets/ (the MCP's asset_import): a video goes through prepareVideoUpload, as the
 * editor's import did (H.264 MP4 kept, anything else converted); a sound is copied as it is. saveAsset never
 * overwrites: the same content keeps its file, another file of that name gets -2, -3…. Nothing goes on the timeline.
 */
export async function importAsset(dir: string, source: string, name?: string): Promise<{ path: string; kind: 'video' | 'audio'; duration: number | undefined }> {
  if (!isAbsolute(source)) throw new ApiError(400, 'INVALID', `Give an absolute path: ${source}`);
  const info = await lstat(source).catch(() => { throw new ApiError(404, 'NOT_FOUND', `No such file: ${source}`); });
  if (!info.isFile()) throw new ApiError(400, 'INVALID', `Not a regular file: ${source}`);
  if (info.size > 1024 * 1024 * 1024) throw new ApiError(413, 'TOO_LARGE', 'Files over 1 GB cannot be imported');
  const ext = basename(source).match(/\.[^.]+$/)?.[0] ?? '';
  // A new name keeps the source's type: its extension is the source's unless it gives the same one.
  const wanted = name?.trim() ? (/\.[^.]+$/.test(name.trim()) && name.trim().toLowerCase().endsWith(ext.toLowerCase()) ? name.trim() : `${name.trim().replace(/\.[^.]+$/, '')}${ext}`) : basename(source);
  const video = isVideoFile(wanted);
  if (!video && !SOUND.test(wanted)) throw new ApiError(400, 'INVALID', 'Import a video (mp4, mov, m4v, webm, mkv, avi) or a sound (mp3, wav, m4a, aac, ogg, oga, flac)');
  const data = await readFile(source);
  const prepared = video ? await prepareVideoUpload(wanted, data) : { name: wanted, data };
  if (!prepared.data.length) throw new ApiError(400, 'INVALID', 'The file is empty');
  const path = await queueProjectWrite(dir, () => saveAsset(dir, prepared.name, prepared.data))
    .catch(error => { throw error instanceof ApiError ? error : new ApiError(400, 'INVALID', error instanceof Error ? error.message : String(error)); });
  const file = join(dir, path);
  return { path, kind: video ? 'video' : 'audio', duration: video ? await videoDuration(file).catch(() => undefined) : await mediaDuration(file) };
}

export async function clipPeaks(dir: string, path: string) {
  // Audio clips on the timeline's audio tracks draw their waveform from the same peaks.
  const v = await versioned(dir, path, true);
  return { perSecond: 50, peaks: await remember(peaks, v.key, () => videoPeaks(v.file, 50)) };
}
export async function clipThumbs(dir: string, path: string, from: number, to: number, count: number, height: number) {
  const v = await versioned(dir, path);
  if (!(to > from) || from < 0) throw new ApiError(400, 'INVALID', 'Invalid range');
  const n = Math.max(1, Math.min(40, Math.round(count))), h = Math.max(16, Math.min(160, Math.round(height)));
  return remember(thumbs, `${v.key}|${from.toFixed(2)}|${to.toFixed(2)}|${n}|${h}`, () => videoThumbs(v.file, from, to, n, h));
}
