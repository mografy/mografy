// Video clips on the film's timeline (timeline.json `video`): probing and preparing imported videos, the thumbnails
// and waveforms the timeline shows, and the film-length picture and sound an export draws from.
import { spawn } from 'node:child_process';
import { stat } from 'node:fs/promises';
import { join } from 'node:path';
import { clipLength, musicMuted, soundingAudio, videoAt, videoRect, videoTracks } from '@mografy/core';
export { soundingAudio };
import type { Track, TrackLayout, VideoClip } from '@mografy/core';
import { ensureFfmpeg, ffmpegOutput, ffmpegPath, runFfmpeg } from './ffmpeg.js';

export interface VideoInfo { duration: number; width: number; height: number; fps: number; audio: boolean; codec: string }
/** File types the timeline takes as video. */
export const VIDEO_EXTENSIONS = ['.mp4', '.m4v', '.mov', '.webm', '.mkv', '.avi'] as const;
export const isVideoFile = (name: string) => VIDEO_EXTENSIONS.some(ext => name.toLowerCase().endsWith(ext));

/** Length, size, frame rate, codec and whether there is sound, from FFmpeg's own report (no ffprobe needed). */
async function ffmpegInfo(file: string) {
  await ensureFfmpeg();
  return new Promise<string>((resolve, reject) => {
    const child = spawn(ffmpegPath(), ['-hide_banner', '-nostdin', '-i', file], { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
    let err = '';
    child.stderr!.on('data', (c: Buffer) => { err += c.toString(); });
    child.once('error', reject);
    child.once('close', () => resolve(err));
  });
}
/** A media file's length in seconds (audio or video), or undefined when FFmpeg cannot read it. */
export async function mediaDuration(file: string): Promise<number | undefined> {
  const d = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(await ffmpegInfo(file).catch(() => ''));
  return d ? Number(d[1]) * 3600 + Number(d[2]) * 60 + Number(d[3]) : undefined;
}
/** FFmpeg turns one channel into two 3 dB quieter; the player does not. This filter keeps the level, and leaves any other sound as it is. */
export async function evenStereo(file: string) {
  return /Audio:.*\b(mono|1 channels)\b/.test(await ffmpegInfo(file).catch(() => '')) ? 'pan=stereo|c0=c0|c1=c0' : 'aformat=channel_layouts=stereo';
}
export async function probeVideo(file: string): Promise<VideoInfo> {
  const text = await ffmpegInfo(file);
  const d = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(text);
  const v = /Stream #[^\n]*Video:\s*(\w+)[^\n]*?(\d{2,5})x(\d{2,5})[^\n]*/.exec(text);
  if (!d || !v) throw new Error(`Not a video FFmpeg can read: ${file}`);
  const fps = Number(/(\d+(?:\.\d+)?) fps/.exec(v[0])?.[1] ?? /(\d+(?:\.\d+)?) tbr/.exec(v[0])?.[1] ?? 30);
  let [width, height] = [Number(v[2]), Number(v[3])];
  // Phone videos store their turn as metadata; prepared copies are upright, so report the upright size.
  const rotate = /rotate\s*:\s*(-?\d+)|rotation of (-?\d+(?:\.\d+)?)/.exec(text);
  if (rotate && Math.abs(Number(rotate[1] ?? rotate[2])) % 180 === 90) [width, height] = [height, width];
  return { duration: Number(d[1]) * 3600 + Number(d[2]) * 60 + Number(d[3]), width, height, fps, audio: /Stream #[^\n]*Audio:/.test(text), codec: v[1]!.toLowerCase() };
}

const durations = new Map<string, { key: string; seconds: number }>();
/**
 * A video's length in seconds, read with the built-in FFmpeg (downloaded on first use; no ffprobe needed). Cached
 * per file until its size or modification time changes. Shared by the editor's import, the server's media list and
 * the MCP's timeline ops, which check clip times against it.
 */
export async function videoDuration(file: string): Promise<number> {
  const info = await stat(file), key = `${info.size}:${info.mtimeMs}`, hit = durations.get(file);
  if (hit?.key === key) return hit.seconds;
  const seconds = (await probeVideo(file)).duration;
  durations.set(file, { key, seconds });
  return seconds;
}

/** Whether every browser plays it as is: H.264 video in an MP4 (or MOV/M4V) container. */
export const playsEverywhere = (name: string, info: VideoInfo) => info.codec === 'h264' && /\.(mp4|m4v|mov)$/i.test(name);

/**
 * Convert a video every browser plays and seeks quickly: H.264 + AAC in MP4, upright, a key frame every half second,
 * the long side at most `maxSide` pixels.
 */
export async function convertToH264(source: string, output: string, o: { maxSide?: number; signal?: AbortSignal } = {}) {
  const info = await probeVideo(source), max = o.maxSide ?? 1920;
  const scale = Math.max(info.width, info.height) > max ? (info.width >= info.height ? `scale=${max}:-2` : `scale=-2:${max}`) : 'scale=trunc(iw/2)*2:trunc(ih/2)*2';
  await runFfmpeg(['-i', source, '-map', '0:v:0', '-map', '0:a:0?', '-vf', `${scale},format=yuv420p`, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18',
    '-g', String(Math.max(1, Math.round(info.fps / 2))), '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2', '-movflags', '+faststart', '-y', output], o.signal);
  return probeVideo(output);
}

/** Loudness peaks (0–1) of a video's sound, `perSecond` per second of the source. Empty without sound. */
export async function videoPeaks(file: string, perSecond = 50): Promise<number[]> {
  await ensureFfmpeg();
  const rate = 8000, step = Math.max(1, Math.round(rate / perSecond));
  const raw = await ffmpegOutput(['-i', file, '-vn', '-ac', '1', '-ar', String(rate), '-f', 'f32le', 'pipe:1']).catch(() => Buffer.alloc(0));
  const samples = new Float32Array(raw.buffer, raw.byteOffset, Math.floor(raw.byteLength / 4)), out: number[] = [];
  for (let i = 0; i < samples.length; i += step) {
    let peak = 0;
    for (let j = i; j < Math.min(samples.length, i + step); j++) peak = Math.max(peak, Math.abs(samples[j]!));
    out.push(Math.round(Math.min(1, peak) * 1000) / 1000);
  }
  return out;
}

/** One JPEG strip of `count` frames of `file` between `from` and `to` seconds, each `height` pixels high. */
export async function videoThumbs(file: string, from: number, to: number, count: number, height: number): Promise<Buffer> {
  await ensureFfmpeg();
  const n = Math.max(1, Math.min(40, Math.round(count))), length = Math.max(0.04, to - from);
  return ffmpegOutput(['-ss', from.toFixed(3), '-t', length.toFixed(3), '-i', file, '-vf', `fps=${(n / length).toFixed(6)},scale=-2:${Math.round(height)},tile=${n}x1`,
    '-frames:v', '1', '-q:v', '5', '-f', 'image2', '-c:v', 'mjpeg', 'pipe:1']);
}

const ft = (n: number) => n.toFixed(4);
/** The clips of one drawn video track that are in the film. */
const inFilm = (clips: readonly VideoClip[] | undefined, track: string, duration: number) =>
  (clips ?? []).filter(c => c.track === track && c.start < duration && clipLength(c) > 0);

/** One video track as an export draws it: a film-length video at its rect's size, and which frames show a clip. */
export interface TrackPicture { id: string; layout: TrackLayout | undefined; above: boolean; video: string; width: number; height: number; shows(k: number): boolean }

/**
 * Write what an export draws from: every drawn video track (videoTracks) as one film-length video at the size of
 * its rect (videoRect: the full frame, or its picture-in-picture corner), clips covering it and black in the gaps
 * (where nothing is drawn), as intra-only MJPEG; and the clips whose sound plays (with sound, on a track that is not
 * muted, volume above 0) for timelineSound. Hidden tracks give neither picture nor sound.
 */
export async function timelineVideoTracks(projectDir: string, clips: readonly VideoClip[], tracks: readonly Track[] | undefined, work: string, width: number, height: number, fps: number, duration: number, signal?: AbortSignal) {
  const drawn = videoTracks(tracks).map(t => ({ ...t, clips: inFilm(clips, t.id, duration) })).filter(t => t.clips.length);
  if (!drawn.length) return undefined;
  const infos = new Map<string, VideoInfo>();
  for (const f of new Set(drawn.flatMap(t => t.clips.map(c => c.file)))) {
    await stat(join(projectDir, f)).catch(() => { throw new Error(`Video not found: ${f}`); });
    infos.set(f, await probeVideo(join(projectDir, f)));
  }
  const pictures: TrackPicture[] = [];
  for (const t of drawn) {
    const r = videoRect(t.layout, width, height), w = Math.max(2, Math.round(r.w / 2) * 2), h = Math.max(2, Math.round(r.h / 2) * 2);
    const fill = `scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h},setsar=1`;
    const graph = [`color=c=black:s=${w}x${h}:r=${fps}:d=${ft(duration)},format=yuv444p[b0]`];
    // Later starts cover earlier ones, as in the player.
    const order = [...t.clips].sort((a, b) => a.start - b.start);
    order.forEach((c, n) => {
      const len = Math.min(clipLength(c), duration - c.start);
      graph.push(`[${n}:v]trim=start=${ft(c.from)}:duration=${ft(len)},setpts=PTS-STARTPTS+${ft(c.start)}/TB,fps=${fps},${fill},format=yuv444p[c${n}]`);
      graph.push(`[b${n}][c${n}]overlay=eof_action=pass:enable='between(t,${ft(c.start)},${ft(c.start + len - 1e-4)})'[b${n + 1}]`);
    });
    graph.push(`[b${order.length}]format=yuvj444p[v]`);
    const video = join(work, `timeline-${t.id}.mkv`);
    await runFfmpeg([...order.flatMap(c => ['-i', join(projectDir, c.file)]), '-filter_complex', graph.join(';'), '-map', '[v]', '-c:v', 'mjpeg', '-q:v', '2', '-t', ft(duration), '-y', video], signal);
    pictures.push({ id: t.id, layout: t.layout, above: t.above, video, width: w, height: h, shows: k => !!videoAt(order, k / fps) });
  }
  const sounding = drawn.filter(t => !t.muted).flatMap(t => t.clips).filter(c => infos.get(c.file)!.audio && c.volume > 0);
  return { pictures, sounding };
}

/** One sound to mix: `from`–`to` of `file` (a video's sound or an audio clip) at `start`, at `volume`. */
export interface SoundPiece { file: string; from: number; to: number; start: number; volume: number }
/**
 * Mix the sound of the video clips that sound and the timeline's audio clips into one film-length WAV, each at its
 * volume, without normalising (the music is mixed in later, at its own gain). Undefined when nothing sounds.
 */
export async function timelineSound(projectDir: string, pieces: readonly SoundPiece[], work: string, duration: number, signal?: AbortSignal) {
  const sounding = pieces.filter(c => c.volume > 0 && c.start < duration - 1e-6 && c.to > c.from);
  if (!sounding.length) return undefined;
  for (const f of new Set(sounding.map(c => c.file))) await stat(join(projectDir, f)).catch(() => { throw new Error(`Sound not found: ${f}`); });
  const stereo = new Map(await Promise.all([...new Set(sounding.map(c => c.file))].map(async f => [f, await evenStereo(join(projectDir, f))] as const)));
  const graph = sounding.map((c, n) => {
    const len = Math.min(clipLength(c), duration - c.start), delay = Math.round(c.start * 1000);
    return `[${n}:a]atrim=start=${ft(c.from)}:duration=${ft(len)},asetpts=PTS-STARTPTS,aresample=48000,${stereo.get(c.file)},volume=${c.volume},adelay=${delay}|${delay}[a${n}]`;
  });
  graph.push(`${sounding.map((_, n) => `[a${n}]`).join('')}amix=inputs=${sounding.length}:duration=longest:normalize=0,apad,atrim=0:${ft(duration)}[a]`);
  const sound = join(work, 'timeline-sound.wav');
  await runFfmpeg([...sounding.flatMap(c => ['-i', join(projectDir, c.file)]), '-filter_complex', graph.join(';'), '-map', '[a]', '-c:a', 'pcm_s16le', '-ar', '48000', '-y', sound], signal);
  return sound;
}

/**
 * The picture of every drawn video track at film time `t`, for a single still (review sheets): one frame of the
 * clip each track plays then, at its rect's size, RGBA, bottom first. Tracks in a gap give none.
 */
export async function trackFramesAt(projectDir: string, clips: readonly VideoClip[] | undefined, tracks: readonly Track[] | undefined, t: number, width: number, height: number) {
  const out: { rgba: Buffer; width: number; height: number; layout: TrackLayout | undefined; above: boolean }[] = [];
  for (const track of videoTracks(tracks)) {
    const at = videoAt((clips ?? []).filter(c => c.track === track.id), t);
    if (!at) continue;
    const r = videoRect(track.layout, width, height), w = Math.max(2, Math.round(r.w)), h = Math.max(2, Math.round(r.h));
    const rgba = await ffmpegOutput(['-ss', Math.max(0, at.time).toFixed(4), '-i', join(projectDir, at.clip.file), '-frames:v', '1',
      '-vf', `scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h},setsar=1`, '-f', 'rawvideo', '-pix_fmt', 'rgba', 'pipe:1']);
    if (rgba.length === w * h * 4) out.push({ rgba, width: w, height: h, layout: track.layout, above: track.above });
  }
  return out;
}

/** Whether the project's music is muted on the timeline (its audio track's speaker). */
export { musicMuted };

/** Decode frames of a film-length video from output frame `start` on, as RGBA, one buffer per frame, in order. */
export function decodeFrames(video: string, width: number, height: number, fps: number, start: number) {
  const child = spawn(ffmpegPath(), ['-hide_banner', '-loglevel', 'error', '-nostdin', '-ss', (start / fps).toFixed(6), '-i', video,
    '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${width}x${height}`, 'pipe:1'], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  const size = width * height * 4;
  let pending: Buffer = Buffer.alloc(0), ended = false, failure: Error | undefined, err = '';
  const frames: Buffer[] = [], waiting: (() => void)[] = [];
  const wake = () => { for (const w of waiting.splice(0)) w(); };
  child.stdout!.on('data', (c: Buffer) => {
    pending = pending.length ? Buffer.concat([pending, c]) : c;
    while (pending.length >= size) { frames.push(Buffer.from(pending.subarray(0, size))); pending = pending.subarray(size); }
    if (frames.length > 4) child.stdout!.pause();
    wake();
  });
  child.stderr!.on('data', (c: Buffer) => { err = (err + c.toString()).slice(-4000); });
  child.once('close', code => { ended = true; if (code && code !== 255) failure = new Error(`FFmpeg could not decode the timeline video: ${err.trim()}`); wake(); });
  let last: Buffer | undefined;
  return {
    /** The next frame; past the end, the last frame again. */
    async next(): Promise<Buffer> {
      while (!frames.length && !ended) await new Promise<void>(r => waiting.push(r));
      if (failure) throw failure;
      const frame = frames.shift();
      if (frames.length <= 2) child.stdout!.resume();
      if (frame) last = frame;
      return last ?? Buffer.alloc(size);
    },
    close() { child.kill('SIGKILL'); },
  };
}

/**
 * FFmpeg arguments that mix a film's sound: its clips (timelineSound) and its music, each at its own volume, without
 * normalising, `length` seconds long. `first` is the number of the first input here. Undefined without sound.
 */
export async function soundMix(clips: string | undefined, music: { path: string; gain: number } | undefined, length: number, first = 0) {
  const inputs = [...clips ? ['-i', clips] : [], ...music ? ['-i', music.path] : []];
  if (clips && music) return { inputs, map: ['-filter_complex', `[${first}:a]apad,atrim=0:${length}[c];[${first + 1}:a]${await evenStereo(music.path)},volume=${music.gain},apad,atrim=0:${length}[m];[c][m]amix=inputs=2:duration=first:normalize=0[a]`, '-map', '[a]'] };
  if (clips || music) return { inputs, map: ['-map', `${first}:a:0`, '-af', `${music ? `volume=${music.gain},` : ''}apad,atrim=0:${length}`] };
  return undefined;
}
