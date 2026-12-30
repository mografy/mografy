// Playback engine, independent of React: owns the scene frame, the scene runtime and the clock.
// The scene only ever receives t. While music plays, the audio clock advances t;
// otherwise the browser clock does.
import { apiPath } from './api.js';
import { createSceneRuntime, renderOutputFrame } from '@mografy/runtime';
import { musicMuted, sceneRuntimeKey, videoAt, videoTracks } from '@mografy/core/browser';
import type { CaptionOverride, SceneRuntime, TrackVideo } from '@mografy/runtime';
import type { AudioClip, ParameterValues, SceneProject, Track, VideoClip } from '@mografy/core';
import { AudioTrack } from './audio.js';
import { openSceneFrame } from './scene-frame.js';
import type { SceneFrame } from './scene-frame.js';
import type { SoundState } from './audio.js';

export interface PlayerView { t: number; playing: boolean; loop: boolean; version: string | null; duration: number; fps: number; finished: boolean; sound: SoundState; error?: string }
type Listener = (view: PlayerView) => void;
const SETUP_TIMEOUT = 30_000;
/** Projects kept loaded after switching away (each keeps its iframe and, for 3D scenes, a WebGL context). */
const KEEP_LOADED = 2;
interface Loaded { runtime: SceneRuntime; canvas: HTMLCanvasElement; stage: SceneFrame; version: string; project: SceneProject; key: string; dir: string }
/** Where scene builds and project files come from (the live server). */
export interface PlayerSources {
  sceneUrl(version: string): string;
  assetBase: string;
  assetUrls?: Record<string, string> | undefined;
}
/** A short, stable tag for a project folder (keeps audio URLs and error messages readable). */
function projectTag(dir: string) { let h = 5381; for (let i = 0; i < dir.length; i++) h = (h * 33) ^ dir.charCodeAt(i); return (h >>> 0).toString(36); }
const SERVER: PlayerSources = { sceneUrl: version => apiPath(`scene/${version}.js`), assetBase: apiPath('files/') };

export class ScenePlayer {
  /** The version on screen. Its iframe holds the version's module: removing it frees that module. */
  private current: Loaded | null = null;
  private get runtime() { return this.current?.runtime ?? null; }
  private get canvas() { return this.current?.canvas ?? null; }
  private get project() { return this.current?.project ?? null; }
  private get loadedKey() { return this.current?.key ?? ''; }
  get version() { return this.current?.version ?? null; }
  private params: ParameterValues = {};
  private effects = { glow: 0, grain: 0 };
  private previewEffects = false;
  private draftCaptions: CaptionOverride | undefined;
  private listeners = new Set<Listener>();
  private frame = 0;
  private startedAt = 0;
  private startT = 0;
  private loading: Promise<void> = Promise.resolve();
  t = 0;
  playing = false;
  loop = true;
  readonly audio = new AudioTrack();
  /** The open project's folder; tags its audio URL so projects never share a decoded track. */
  private projectDir = '';
  /** Recently shown projects, hidden but still set up, newest last: switching back to one skips its whole setup. */
  private kept = new Map<string, Loaded>();
  /** The saved thumbnail of the project being opened, over the stage until its film appears. */
  private poster: HTMLImageElement | null = null;
  private loadRequest = 0;
  private disposed = false;
  /** Playback stopped because renderFrame threw; resume once a working version loads. */
  private resumeAfterError = false;
  error = '';
  /** The timeline's video clips (the editor's live state), played by hidden video elements, one per file. */
  private clips: { list: readonly VideoClip[]; tracks: readonly Track[] | undefined } = { list: [], tracks: undefined };
  private videos = new Map<string, HTMLVideoElement>();
  /** The timeline's audio clips, played by hidden audio elements, one per track and file. */
  private sounds: readonly AudioClip[] = [];
  private soundEls = new Map<string, HTMLAudioElement>();
  private muted = false;

  constructor(private container: HTMLElement, private sources: PlayerSources = SERVER) {
    this.audio.onChange = () => {
      // Sound became available mid-play (unlocked or decoded): join in at the current time.
      if (this.playing && this.audio.now() === undefined && this.audio.start(this.t)) this.restartClock();
      this.notify();
    };
  }

  get duration() { return this.runtime?.meta.duration ?? 0; }
  get fps() { return this.runtime?.meta.fps ?? 30; }
  view(): PlayerView { return { t: this.t, playing: this.playing, loop: this.loop, version: this.version, duration: this.duration, fps: this.fps, finished: !this.loop && this.t >= this.duration, sound: this.audio.state, error: this.error }; }
  subscribe(listener: Listener) { this.listeners.add(listener); listener(this.view()); return () => { this.listeners.delete(listener); }; }
  private notify() { const v = this.view(); for (const l of this.listeners) l(v); }

  /**
   * Load a published version into a fresh canvas; swap only once setup is done,
   * so the old version keeps playing until the new one is ready. t is kept.
   */
  load(version: string, project: SceneProject, params: ParameterValues, projectDir = '', look?: string) {
    this.params = params; this.projectDir = projectDir;
    const request = ++this.loadRequest;
    const task = async () => {
      if (this.disposed || request !== this.loadRequest) return;
      // Version, seed, fonts and the beat grid feed the runtime; anything else (volume, render settings) is applied in place.
      // A build that differs only in subtitles (same look) keeps the loaded scene: the editor's subtitles are drawn live.
      const key = sceneRuntimeKey(look ?? version, project);
      if (key === this.loadedKey) {
        this.current!.project = project; this.current!.version = version; this.syncAudio(project); this.hidePoster();
        this.runtime?.setColors(project.colors); if (!this.playing) this.draw();
        this.notify();
        return;
      }
      const keptKey = `${projectDir}\n${key}`, kept = this.kept.get(keptKey);
      if (kept) { this.kept.delete(keptKey); kept.runtime.setColors(project.colors); this.adopt({ ...kept, version, project }, true); return; }
      for (const [k, old] of this.kept) if (old.dir === projectDir) { this.kept.delete(k); old.runtime.dispose(); old.stage.remove(); }
      const stage = await openSceneFrame(this.container, this.sources.sceneUrl(version), 'stage-frame');
      if (this.disposed || request !== this.loadRequest) { stage.remove(); return; }
      const { scene, canvas } = stage;
      const width = project.aspectRatio === '9:16' ? Math.min(scene.meta.width, scene.meta.height) : scene.meta.width;
      const scale = this.stageScale(width);
      const creating = createSceneRuntime(canvas, scene, {
        seed: project.seed, renderScale: scale, params, assetBase: this.sources.assetBase, assetUrls: this.sources.assetUrls, fonts: project.fonts, audio: project.audio,
        aspectRatio: project.aspectRatio, colors: project.colors,
        // The player never reads pixels back, so draw on the GPU: blurs, shadows and 3D layers stay smooth while playing.
        // Exports keep the default CPU canvas for identical output on every machine.
        canvas: 'gpu',
      });
      // A setup that never settles must not hold the load chain: later versions would never appear.
      let timer: ReturnType<typeof setTimeout> | undefined;
      const runtime = await Promise.race([creating, new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          void creating.then(late => late.dispose(), () => {});
          reject(new Error(`Scene setup did not finish within ${SETUP_TIMEOUT / 1000}s in the player. Check setup() for an await that never resolves.`));
        }, SETUP_TIMEOUT);
      })]).finally(() => clearTimeout(timer)).catch(error => { stage.remove(); throw error; });
      if (this.disposed || request !== this.loadRequest) { runtime.dispose(); stage.remove(); return; }
      this.adopt({ runtime, canvas, stage, version, project, key, dir: projectDir }, false);
    };
    const run = this.loading.then(task, task);
    this.loading = run.catch(() => {});
    // A failure of a load that a newer one replaced (a project switched mid-load) is not reported.
    return run.catch(error => { if (request === this.loadRequest) throw error; });
  }

  /** How much of the film's resolution the stage needs at its present size, in quarter steps. */
  private stageScale(filmWidth: number) {
    return Math.min(1, Math.max(0.25, Math.ceil(((this.container.clientWidth || 960) * Math.min(2, window.devicePixelRatio || 1)) / filmWidth * 4) / 4));
  }

  /** The stage grew (zoom, full screen) past what the film was drawn for: load it again with more pixels. Never fewer. */
  sharpen() {
    const { current } = this;
    if (!current) return;
    const { runtime, canvas, version, project } = current;
    const width = project.aspectRatio === '9:16' ? Math.min(runtime.meta.width, runtime.meta.height) : runtime.meta.width;
    if (this.stageScale(width) * width <= canvas.width + 1) return;
    current.key = '';
    void this.load(version, project, this.params, this.projectDir).catch(() => {});
  }

  /**
   * Set the current version up again in a fresh frame. Edit mode runs its own scene runtimes; a heavy (3D) scene can
   * lose its WebGL context meanwhile, so coming back to Scene mode rebuilds the picture instead of trusting the old one.
   */
  reload() {
    const { current } = this;
    if (!current) return;
    current.key = '';
    void this.load(current.version, current.project, this.params, this.projectDir).catch(() => {});
  }

  /**
   * Make a loaded runtime current. The previous one is kept (hidden) when it belongs to another project, so
   * switching back is instant; a previous version of the same project is disposed as before.
   */
  private adopt(next: Loaded, restored: boolean) {
    const previous = this.current;
    const keep = !!previous && !!previous.dir && previous.dir !== next.dir;
    // The previous version stops drawing now; its last frame stays under the new one until the fade ends.
    if (previous && !keep) previous.runtime.dispose();
    this.current = next;
    next.runtime.setCaptions(this.draftCaptions);
    // A kept frame sits under newer ones in the DOM (moving an iframe would reload it), so hide what covers it first.
    if (restored) for (const frame of this.container.querySelectorAll<HTMLIFrameElement>('iframe.stage-frame')) if (frame !== next.stage.frame) frame.style.visibility = 'hidden';
    this.hidePoster();
    void next.stage.show().then(() => {
      if (!previous) return;
      if (keep) { previous.stage.frame.style.visibility = 'hidden'; this.keepLoaded(previous); }
      else previous.stage.remove();
    });
    this.t = Math.min(this.t, next.runtime.meta.duration);
    this.syncAudio(next.project);
    if (this.playing) this.restartClock();
    this.error = '';
    this.draw();
    void this.applyKeys();
    if (this.resumeAfterError && !this.error) { this.resumeAfterError = false; this.play(); }
    this.notify();
  }
  private keepLoaded(loaded: Loaded) {
    if (this.disposed) { loaded.runtime.dispose(); loaded.stage.remove(); return; }
    this.kept.set(`${loaded.dir}\n${loaded.key}`, loaded);
    while (this.kept.size > KEEP_LOADED) {
      const [k, old] = this.kept.entries().next().value!;
      this.kept.delete(k); old.runtime.dispose(); old.stage.remove();
    }
  }

  /** While a project opens, show its saved thumbnail over the stage instead of the previous film. */
  showPoster(url: string) {
    this.hidePoster(true);
    const img = document.createElement('img');
    img.className = 'stage-poster'; img.alt = ''; img.decoding = 'async';
    img.onerror = () => img.removeAttribute('src');   // no thumbnail yet: the poster stays a plain background
    img.src = url;
    this.container.append(img); this.poster = img;
  }
  hidePoster(now = false) {
    const img = this.poster; if (!img) return;
    this.poster = null;
    if (now || matchMedia('(prefers-reduced-motion: reduce)').matches) { img.remove(); return; }
    void img.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 180, easing: 'ease-out' }).finished.catch(() => {}).then(() => img.remove());
  }

  /**
   * The film at `share` of its length, `width` pixels wide, as the project list shows it: saved values and colours, no
   * timeline video. Drawn and put back within one task, so the stage never shows it. Null while playing or trying things out.
   */
  async thumbnail(version: string, width = 480, share = .45): Promise<Blob | null> {
    const { runtime, canvas, project, current } = this;
    if (!runtime || !canvas || !project || this.playing || this.error || current?.version !== version) return null;
    const small = document.createElement('canvas');
    small.width = width; small.height = Math.round(width * runtime.meta.height / runtime.meta.width);
    const c = small.getContext('2d')!;
    c.imageSmoothingQuality = 'high';
    try { runtime.setVideo(undefined); runtime.render(runtime.meta.duration * share, project.params); c.drawImage(canvas, 0, 0, small.width, small.height); }
    catch { return null; }
    finally { this.draw(); }
    return new Promise(done => small.toBlob(done, 'image/png'));
  }

  /** The keyframe versions as the editor has them now (saved a moment later), and whether they play. */
  private keys: { dir: string; on?: boolean | undefined; docs: Record<string, unknown> } | null = null;
  private keysBusy = false;
  private keysAgain = false;
  setKeyframes(dir: string, next: { on?: boolean; docs?: Record<string, unknown> }) {
    const known = this.keys?.dir === dir ? this.keys : { dir, docs: {} };
    this.keys = { ...known, ...(next.on === undefined ? {} : { on: next.on }), docs: { ...known.docs, ...next.docs } };
    void this.applyKeys();
  }
  /** Hands them to the scene on screen, one at a time: while one is being taken in, only the latest waits. */
  private async applyKeys() {
    if (this.keysBusy) { this.keysAgain = true; return; }
    const { keys, current } = this;
    const live = (current?.stage.scene as { keyframes?: { set(next: { on?: boolean; docs?: Record<string, unknown> }): Promise<void> } } | undefined)?.keyframes;
    if (!keys || !live || current?.dir !== keys.dir) return;
    this.keysBusy = true;
    try { await live.set({ ...(keys.on === undefined ? {} : { on: keys.on }), docs: keys.docs }); if (!this.playing && !this.disposed) this.draw(); }
    catch (error) { this.error = error instanceof Error ? error.message : String(error); this.notify(); }
    this.keysBusy = false;
    if (this.keysAgain) { this.keysAgain = false; void this.applyKeys(); }
  }

  /** The editor's subtitles and style, drawn in place of the build's own so an edit shows at once; undefined: the build's. */
  setCaptions(captions: CaptionOverride | undefined) {
    if (JSON.stringify(captions) === JSON.stringify(this.draftCaptions)) return;
    this.draftCaptions = captions;
    this.runtime?.setCaptions(captions);
    if (!this.playing) this.draw();
  }

  setParams(params: ParameterValues) {
    this.params = params;
    if (!this.playing) { this.draw(); this.notify(); }
  }

  /** Effects use the export pipeline on paused frames; playback keeps its responsive scene preview. */
  setEffects(effects: { glow: number; grain: number }, preview: boolean) {
    const changed = effects.glow !== this.effects.glow || effects.grain !== this.effects.grain || preview !== this.previewEffects;
    this.effects = effects; this.previewEffects = preview;
    if (changed && !this.playing) { this.draw(); this.notify(); }
  }

  private syncAudio(project: SceneProject) {
    const path = project.audio?.path;
    // Every project's files come from the same /__mografy/files/ route, so two projects with the same audio path
    // (assets/narration.mp3) would share one URL and the track would keep the first project's decoded sound.
    // Tag server URLs with the project; the server reads only the path, so the file it sends is unchanged.
    const mapped = path ? this.sources.assetUrls?.[path] : undefined;
    const tag = this.projectDir ? `?project=${projectTag(this.projectDir)}` : '';
    const src = !path ? '' : mapped ?? `${this.sources.assetBase}${path.split('/').map(encodeURIComponent).join('/')}${tag}`;
    void this.audio.load(src, project.audio?.gain ?? 1);
  }
  /** Browsers allow sound only after a click or key press; call this from one. */
  async enableSound() { await this.audio.unlock(); }
  setMuted(muted: boolean) { this.muted = muted; this.syncMusic(); if (!this.playing) this.syncVideo(); }
  /** The music plays unless the player is muted or its audio track on the timeline is. */
  private syncMusic() { this.audio.setMuted(this.muted || musicMuted(this.clips.tracks)); }

  /** The video clips to play under the film (timeline.json `video`, as the editor shows them now); none when off. */
  setVideoClips(list: readonly VideoClip[] | undefined, tracks?: readonly Track[]) {
    this.clips = { list: list ?? [], tracks };
    this.syncMusic();
    for (const [key, video] of this.videos) if (!this.clips.list.some(c => `${c.track}|${c.file}` === key)) { video.pause(); video.removeAttribute('src'); video.load(); video.remove(); this.videos.delete(key); }
    if (!this.playing) this.draw();
  }
  /** The audio clips to play with the film (timeline.json `audio`, as the editor shows them now). */
  setAudioClips(list: readonly AudioClip[] | undefined) {
    this.sounds = list ?? [];
    for (const [key, el] of this.soundEls) if (!this.sounds.some(c => `${c.track}|${c.file}` === key)) { el.pause(); el.removeAttribute('src'); el.load(); this.soundEls.delete(key); }
    if (!this.playing) this.syncSound();
  }
  /** Each audio clip under the playhead plays at its source time with its volume; silent when its track is muted. */
  private syncSound() {
    const active = new Set<HTMLAudioElement>(), tracks = this.clips.tracks ?? [];
    for (const c of this.sounds) {
      if (this.t < c.start || this.t >= c.start + (c.to - c.from)) continue;
      const key = `${c.track}|${c.file}`;
      let el = this.soundEls.get(key);
      if (!el) {
        el = new Audio(); el.preload = 'auto';
        const tag = this.projectDir ? `?project=${projectTag(this.projectDir)}` : '';
        el.src = this.sources.assetUrls?.[c.file] ?? `${this.sources.assetBase}${c.file.split('/').map(encodeURIComponent).join('/')}${tag}`;
        this.soundEls.set(key, el);
      }
      active.add(el);
      const time = c.from + (this.t - c.start), track = tracks.find(x => x.id === c.track);
      el.volume = Math.min(1, Math.max(0, c.volume)); el.muted = this.muted || !!track?.muted || !!track?.hidden;
      if (this.playing) {
        if (el.paused) { el.currentTime = time; void el.play().catch(() => {}); }
        else if (Math.abs(el.currentTime - time) > 0.2) el.currentTime = time;
      } else { if (!el.paused) el.pause(); if (Math.abs(el.currentTime - time) > 0.05) el.currentTime = time; }
    }
    for (const el of this.soundEls.values()) if (!active.has(el) && !el.paused) el.pause();
  }
  /** One element per track and file, so two tracks can play the same file at different times. */
  private videoElement(track: string, file: string) {
    const key = `${track}|${file}`;
    let video = this.videos.get(key);
    if (video) return video;
    video = document.createElement('video');
    video.className = 'stage-video'; video.preload = 'auto'; video.playsInline = true;
    video.style.cssText = 'position:absolute;width:1px;height:1px;opacity:0;pointer-events:none;left:0;top:0';
    const tag = this.projectDir ? `?project=${projectTag(this.projectDir)}` : '';
    video.src = this.sources.assetUrls?.[file] ?? `${this.sources.assetBase}${file.split('/').map(encodeURIComponent).join('/')}${tag}`;
    // Each seek lands later: draw again when the picture is there (while paused; playing draws every frame).
    const redraw = () => { if (!this.playing) this.draw(); };
    video.addEventListener('seeked', redraw); video.addEventListener('loadeddata', redraw);
    this.container.append(video); this.videos.set(key, video);
    return video;
  }
  /**
   * Put each video track's clip under the playhead on screen (videoTracks: bottom first, hidden tracks left out): its
   * element at the source time (seeked exactly while paused; while playing it runs by itself and is corrected when it
   * drifts), with the clip's volume, silent when the track is muted. Elements not in use pause.
   */
  private syncVideo() {
    const frames: TrackVideo[] = [], active = new Set<HTMLVideoElement>();
    for (const track of this.clips.list.length ? videoTracks(this.clips.tracks) : []) {
      const at = videoAt(this.clips.list, this.t, track.id);
      if (!at) continue;
      const video = this.videoElement(track.id, at.clip.file);
      active.add(video);
      video.volume = Math.min(1, Math.max(0, at.clip.volume));
      video.muted = this.muted || track.muted;
      if (this.playing) {
        if (video.paused) { video.currentTime = at.time; void video.play().catch(() => {}); }
        else if (Math.abs(video.currentTime - at.time) > 0.2) video.currentTime = at.time;
      } else {
        if (!video.paused) video.pause();
        if (Math.abs(video.currentTime - at.time) > 0.01) video.currentTime = at.time;
      }
      if (video.readyState >= 2) frames.push({ source: video, layout: track.layout, above: track.above });
    }
    for (const video of this.videos.values()) if (!active.has(video) && !video.paused) video.pause();
    this.runtime?.setVideo(frames);
  }

  /** How long the last full frame took and when the last frame was drawn (ms), and the full frame that is to come. */
  private fullFrame = 0; private lastDraw = 0; private restTimer = 0;

  draw() {
    const runtime = this.runtime, canvas = this.canvas;
    if (!runtime || !canvas) return;
    try {
      this.syncVideo(); this.syncSound();
      const t = Math.min(Math.max(0, this.t), runtime.meta.duration);
      if (this.previewEffects && !this.playing && this.project) {
        const settings = { ...this.project.render, ...this.effects };
        const k = Math.min(Math.ceil(runtime.meta.duration * settings.fps) - 1, Math.round(t * settings.fps));
        const output = renderOutputFrame(runtime, canvas, k, settings, this.project.seed, this.valuesFor(runtime));
        const context = canvas.getContext('2d')!;
        const image = context.createImageData(canvas.width, canvas.height); image.data.set(output);
        context.putImageData(image, 0, 0);
      } else {
        // Playing, or dragging through a film whose full frames take long: quick frames; the full one follows at rest.
        clearTimeout(this.restTimer);
        const now = performance.now(), dragging = !this.playing && this.fullFrame > 60 && now - this.lastDraw < 250;
        runtime.setOutput(this.playing || dragging ? { playing: true } : undefined);
        try { runtime.render(t, this.valuesFor(runtime)); } finally { runtime.setOutput(undefined); }
        this.lastDraw = performance.now();
        if (dragging) this.restTimer = window.setTimeout(() => { this.lastDraw = 0; this.draw(); }, 200);
        else if (!this.playing) this.fullFrame = this.lastDraw - now;
      }
      this.error = '';
    } catch (error) {
      this.error = error instanceof Error ? error.message : String(error);
      const wasPlaying = this.playing;
      this.pause();
      if (wasPlaying) this.resumeAfterError = true;
    }
  }

  /**
   * Values arrive for the version being loaded while the previous one is still on screen (switching
   * projects, or a scene that renamed a parameter). Draw it with only the values it declares.
   */
  private valuesFor(runtime: SceneRuntime) {
    return Object.fromEntries(Object.entries(this.params).filter(([id]) => id in runtime.definitions));
  }

  private restartClock() { this.startedAt = performance.now(); this.startT = this.t; }
  private tick = (now: number) => {
    if (!this.playing) return;
    const d = this.duration;
    let t = this.audio.now() ?? this.startT + (now - this.startedAt) / 1000;
    if (t >= d) {
      if (this.loop && d > 0) { t = t % d; this.t = t; this.restartClock(); this.audio.start(t); }
      else { this.t = d; this.playing = false; this.audio.stop(); for (const video of this.videos.values()) video.pause(); this.draw(); this.notify(); return; }
    }
    this.t = t;
    this.draw(); this.notify();
    this.frame = requestAnimationFrame(this.tick);
  };

  play() {
    this.resumeAfterError = false;
    if (this.playing || !this.runtime) return;
    if (!this.loop && this.t >= this.duration) this.t = 0;
    this.playing = true; this.restartClock();
    this.audio.start(this.t);
    this.frame = requestAnimationFrame(this.tick);
    this.notify();
  }
  pause() {
    if (!this.playing) return;
    this.playing = false; cancelAnimationFrame(this.frame);
    this.audio.stop();
    for (const video of this.videos.values()) video.pause();
    for (const el of this.soundEls.values()) el.pause();
    this.draw(); this.notify();
  }
  toggle() { if (this.playing) this.pause(); else this.play(); }
  seek(t: number) {
    this.t = Math.min(Math.max(0, t), this.duration || t);
    if (this.playing) { this.restartClock(); this.audio.start(this.t); }
    this.draw(); this.notify();
  }
  step(frames: number) {
    this.pause();
    const fps = this.fps, index = Math.round(this.t * fps) + frames;
    this.seek(Math.min(Math.max(0, index), Math.ceil(this.duration * fps) - 1) / fps);
  }
  setLoop(loop: boolean) { this.loop = loop; this.notify(); }
  dispose() { this.disposed = true; clearTimeout(this.restTimer); this.loadRequest++; this.pause(); this.runtime?.dispose(); for (const kept of this.kept.values()) kept.runtime.dispose(); this.kept.clear(); this.hidePoster(true); for (const frame of this.container.querySelectorAll('iframe.stage-frame')) frame.remove(); for (const video of this.videos.values()) video.remove(); this.videos.clear(); this.audio.dispose(); this.listeners.clear(); }
}
