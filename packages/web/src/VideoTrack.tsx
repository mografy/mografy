// The timeline's video track: the media list (videos in assets/, import), and a clip's thumbnails and waveform.
import { useEffect, useRef, useState } from 'react';
import type { VideoClip } from '@mografy/core';
import { apiPath, projectHeaders, readApiResponse } from './api.js';
import { basename } from './format.js';
import { useT } from './i18n.js';

export interface AssetVideo { path: string; duration: number; width: number; height: number; audio: boolean; size: number }
/** The drag type a media item carries onto the video track. */
export const VIDEO_DRAG = 'application/x-mografy-video';
const isVideoName = (name: string) => /\.(mp4|m4v|mov|webm|mkv|avi)$/i.test(name);
export const videoFiles = (list: FileList | File[]) => [...list].filter(f => isVideoName(f.name));

/** The project's videos, refreshed on demand; `upload` imports a file (converted to H.264 by the server when needed). */
export function useAssetVideos(dir: string | undefined, enabled: boolean) {
  const [videos, setVideos] = useState<AssetVideo[]>([]);
  const refresh = () => fetch(apiPath('videos'), { headers: projectHeaders(dir) }).then(r => readApiResponse<{ videos: AssetVideo[] }>(r)).then(v => setVideos(v.videos)).catch(() => {});
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (enabled) void refresh(); else setVideos([]); }, [dir, enabled]);
  const upload = async (file: File) => {
    const response = await fetch(apiPath(`videos?name=${encodeURIComponent(file.name)}`), { method: 'POST', headers: { 'content-type': 'application/octet-stream', ...projectHeaders(dir) }, body: file });
    const result = await readApiResponse<{ path: string; videos: AssetVideo[] }>(response);
    setVideos(result.videos);
    return result.videos.find(v => v.path === result.path) ?? { path: result.path, duration: 5, width: 0, height: 0, audio: false, size: file.size };
  };
  return { videos, refresh, upload };
}

/** The media popover: every video in assets/, draggable onto the video track, and an import button. */
export function MediaBin({ videos, onImport, onPlace, onClose, busy }: { videos: AssetVideo[]; onImport(files: File[]): void; onPlace(v: AssetVideo): void; onClose(): void; busy: string | null }) {
  const t = useT(), input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const close = (e: PointerEvent) => { if (!(e.target as HTMLElement).closest('.media-bin, .tl-media')) onClose(); };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [onClose]);
  return <div className="media-bin" role="dialog" aria-label={t.videoMediaTitle}>
    <header><b>{t.videoMediaTitle}</b><button className="text-button" onClick={() => input.current?.click()} disabled={!!busy}>{t.videoImport}</button>
      <input ref={input} type="file" accept="video/*,.mp4,.mov,.m4v,.webm,.mkv,.avi" multiple hidden onChange={e => { const files = videoFiles(e.target.files ?? []); e.target.value = ''; if (files.length) onImport(files); }} /></header>
    {busy ? <p className="media-busy">{busy}</p> : null}
    {videos.length ? <ul>{videos.map(v => <li key={v.path} draggable title={`${v.path} · ${t.videoDragHint}`}
      onDragStart={e => { e.dataTransfer.setData(VIDEO_DRAG, JSON.stringify(v)); e.dataTransfer.effectAllowed = 'copy'; }}
      onDoubleClick={() => onPlace(v)}>
      <img src={apiPath(`video/thumbs?file=${encodeURIComponent(v.path)}&from=0&to=${Math.min(v.duration, 1).toFixed(2)}&n=1&h=54`)} alt="" draggable={false} />
      <span><b>{basename(v.path)}</b><small>{v.duration.toFixed(1)}s{v.width ? ` · ${v.width}×${v.height}` : ''}</small></span>
    </li>)}</ul> : <p className="media-empty">{t.videoNone}</p>}
  </div>;
}

/** A clip's look: a strip of thumbnails of what it plays, with its waveform along the bottom. */
export function ClipPicture({ clip, widthPx, dir }: { clip: VideoClip; widthPx: number; dir: string | undefined }) {
  const h = 40, n = Math.max(1, Math.min(40, Math.round(widthPx / (h * 16 / 9))));
  const src = apiPath(`video/thumbs?file=${encodeURIComponent(clip.file)}&from=${clip.from.toFixed(2)}&to=${clip.to.toFixed(2)}&n=${n}&h=${h}`);
  return <>
    <img className="clip-thumbs" src={src} alt="" draggable={false} />
    <ClipWave clip={clip} dir={dir} />
  </>;
}

const peakCache = new Map<string, Promise<{ perSecond: number; peaks: number[] }>>();
/** A clip's waveform (a video's sound, or an audio clip's). */
export function ClipWave({ clip, dir }: { clip: Pick<VideoClip, 'file' | 'from' | 'to' | 'volume'>; dir: string | undefined }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [data, setData] = useState<{ perSecond: number; peaks: number[] } | null>(null);
  useEffect(() => {
    let live = true, hit = peakCache.get(`${dir}|${clip.file}`);
    if (!hit) { hit = fetch(apiPath(`video/peaks?file=${encodeURIComponent(clip.file)}`), { headers: projectHeaders(dir) }).then(r => readApiResponse<{ perSecond: number; peaks: number[] }>(r)); peakCache.set(`${dir}|${clip.file}`, hit); hit.catch(() => peakCache.delete(`${dir}|${clip.file}`)); }
    hit.then(d => { if (live) setData(d); }, () => {});
    return () => { live = false; };
  }, [clip.file, dir]);
  useEffect(() => {
    const el = canvas.current; if (!el || !data?.peaks.length) return;
    const draw = () => {
      const width = el.width = Math.max(1, Math.round(el.clientWidth * devicePixelRatio)), height = el.height = Math.max(1, Math.round(el.clientHeight * devicePixelRatio));
      const c = el.getContext('2d')!; c.clearRect(0, 0, width, height); c.fillStyle = 'rgba(255,255,255,.85)';
      const a = clip.from * data.perSecond, b = clip.to * data.perSecond;
      for (let x = 0; x < width; x++) {
        const i0 = Math.floor(a + (b - a) * x / width), i1 = Math.max(i0 + 1, Math.floor(a + (b - a) * (x + 1) / width));
        let p = 0; for (let i = i0; i < i1 && i < data.peaks.length; i++) p = Math.max(p, data.peaks[i]!);
        const bar = Math.max(1, Math.min(1, p * 1.4 * clip.volume) * height);
        c.fillRect(x, height - bar, 1, bar);
      }
    };
    draw();
    const observer = new ResizeObserver(draw); observer.observe(el);
    return () => observer.disconnect();
  }, [data, clip.from, clip.to, clip.volume]);
  return <canvas className="clip-wave" ref={canvas} aria-hidden="true" />;
}
