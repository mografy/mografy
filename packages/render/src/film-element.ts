// Runs on someone's web page: the <mografy-film> element that plays a delivered film (see deliver.ts).
// A delivered script calls `register` with its film. Several scripts can share a page: the first one defines the
// element, the others add their films to the same list.
import { addFont, createSceneRuntime, filtersStarted, setFontLines, setStandIns } from '@mografy/runtime';
import type { SceneModule, SceneRuntime, StandIns, TrackVideo } from '@mografy/runtime';
import { fetch as filmFetch, fileUrl, moduleUrl } from './film-page.js';
import { LookPainter, lookSteps } from './film-look.js';
import type { FilmLook } from './film-look.js';
import { FilmSound } from './film-sound.js';
import type { BeatGrid, ParameterValues, SceneProject } from '@mografy/core';

/** One video track of the timeline as a video as long as the film; `spans` are the times it shows a clip. */
export interface FilmClips { base64: string; fps: number; spans: [from: number, to: number][]; layout: TrackVideo['layout']; above: boolean }

export interface FilmData {
  name: string; title: string;
  width: number; height: number; duration: number; background: string;
  seed: number; params: ParameterValues;
  aspectRatio?: SceneProject['aspectRatio']; colors?: SceneProject['colors']; audio?: BeatGrid | undefined;
  /** Fonts of mografy.json; `range` lists the letters the packed file holds. */
  fonts: { family: string; weight: number; path: string; range?: string | undefined }[];
  /** Free fonts for letters none of the film's own holds: each family's files, and where they stand in. */
  standIns?: (StandIns & { files: { family: string; weight: string; range: string; base64: string }[] }) | undefined;
  /** Motion blur, glow and grain as an exported video has them. */
  look?: FilmLook | undefined;
  /** All the film's sound, mixed. */
  sound?: { type: string; base64: string } | undefined;
  clips?: FilmClips[] | undefined;
  /** Where Chrome centres each font's text: Safari cannot tell by itself. */
  lines: Record<string, number>;
  /** The project files the film loads, by project-relative path. */
  files: Record<string, { type: string; base64: string }>;
}
interface Film { data: FilmData; clipUrls(): string[]; mount(canvas: HTMLCanvasElement, scale: number): Promise<SceneRuntime> }
interface Films { list: Map<string, Film>; waiting: Set<() => void> }

const KEY = Symbol.for('mografy.films');
/** The film draws at the size it is shown, in quarter steps, and never above its own. */
const STEP = 0.25, MAX_PIXEL_RATIO = 2;
/** What drawing one picture may take, in ms, for the film to stay at 60 a second. */
const BUDGET = 11;
/** What a still may take. */
const PATIENCE = 600;
/** With a look, pictures closer together than this (a 120 Hz screen) are left out. */
const APART = 12;
/** How much of the film has to be on screen before it starts. */
const VISIBLE = 0.25;

function films(): Films {
  const page = globalThis as unknown as Record<symbol, Films | undefined>;
  return page[KEY] ??= { list: new Map(), waiting: new Set() };
}
function bytes(base64: string) {
  const text = atob(base64), out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) out[i] = text.charCodeAt(i);
  return out;
}

/** `libraries`: the scripts the film imports while it is set up, by project-relative path. */
export function register(data: FilmData, scene: SceneModule, libraries: Record<string, () => Promise<unknown>>) {
  // Shared by every element that shows this film.
  let prepared: Promise<Record<string, string>> | undefined;
  let clipUrls: string[] | undefined;
  const prepare = async () => {
    setFontLines(data.lines);
    if (data.standIns) setStandIns(data.standIns);
    const urls: Record<string, string> = {};
    for (const [path, file] of Object.entries(data.files)) urls[path] = fileUrl(new Blob([bytes(file.base64)], { type: file.type }));
    for (const [path, load] of Object.entries(libraries)) urls[path] = moduleUrl(load);
    await Promise.all(data.standIns?.files.map(f => addFont(window, f.family, bytes(f.base64), { weight: f.weight, unicodeRange: f.range })) ?? []);
    await Promise.all(data.fonts.map(async font => {
      const file = data.files[font.path]!;
      await addFont(window, font.family, bytes(file.base64), { weight: String(font.weight), ...(font.range ? { unicodeRange: font.range } : {}) });
    }));
    return urls;
  };
  const film: Film = {
    data,
    clipUrls: () => clipUrls ??= (data.clips ?? []).map(clip => URL.createObjectURL(new Blob([bytes(clip.base64)], { type: 'video/mp4' }))),
    async mount(canvas, renderScale) {
      const assetUrls = await (prepared ??= prepare());
      return createSceneRuntime(canvas, scene, {
        seed: data.seed, params: data.params, renderScale, assetUrls, audio: data.audio, aspectRatio: data.aspectRatio, colors: data.colors,
        canvas: 'gpu', fetch: filmFetch,
        // The page's own scripts keep their clock and Math.random; Mografy already checked the scene's source.
        guard: false,
      });
    },
  };
  const { list, waiting } = films();
  list.set(data.name, film);
  if (!customElements.get('mografy-film')) customElements.define('mografy-film', filmElement());
  for (const retry of [...waiting]) retry();
}

let painter: LookPainter | null | undefined;
/** Undefined where the page cannot draw the look. */
const lookPainter = () => (painter === undefined || painter?.lost ? painter = painter === undefined ? LookPainter.create() ?? null : null : painter) ?? undefined;

const SPEAKER = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9.5v5h3.5L12 18.5v-13L7.500 9.500z" fill="currentColor"/><path class="on" d="M15.500 9a4.200 4.200 0 0 1 0 6M18 6.500a7.800 7.800 0 0 1 0 11"/><path class="off" d="M16 9.500l5 5M21 9.500l-5 5"/></svg>';
const SOUND_LABEL = /^zh\b/i.test(globalThis.navigator?.language ?? '') ? { on: '開啟聲音', off: '關閉聲音' } : { on: 'Turn sound on', off: 'Turn sound off' };

/** Made in a function, so the file can also be loaded where there is no HTMLElement. */
function filmElement() {
  return class MografyFilm extends HTMLElement {
    static observedAttributes = ['name'];
    /** What shows the film with its look; the runtime's own canvas is under it. */
    private shown: HTMLCanvasElement | undefined;
    /** Samples a picture is mixed from while playing: the first of `steps` this device keeps up with. */
    private steps: number[] = [1];
    /** The device is too slow even for one sample with glow and grain. */
    private plain = false;
    /** What one sample with its glow and grain takes, in ms. */
    private cost = 0;
    private slow: boolean[] = [];
    private drawn = 0;
    private sound: FilmSound | undefined;
    private button: HTMLButtonElement | undefined;
    private silent = true;
    private videos: { element: HTMLVideoElement; data: FilmClips }[] = [];
    private box = this.attachShadow({ mode: 'open' });
    private styles: { textContent: string | null };
    /** Never seen. It is as wide as the film, so a parent that takes its width from what it holds gets one too. */
    private size = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    private canvas: HTMLCanvasElement | undefined;
    private film: Film | undefined;
    private runtime: SceneRuntime | undefined;
    private scale = 0;
    private time = 0;
    private last = 0;
    private frame = 0;
    private visible = false;
    private wanted = true;
    private loading = false;
    private near = false;
    /** Changes whenever the element is taken off the page or shows another film: older work then stops. */
    private turn = 0;
    private watchers: { disconnect(): void }[] = [];
    private retry = () => this.start();

    constructor() {
      super();
      // A style sheet made by script is allowed where a page's security policy forbids <style>.
      try {
        const sheet = new CSSStyleSheet();
        this.box.adoptedStyleSheets = [sheet];
        this.styles = { set textContent(css: string) { sheet.replaceSync(css); } } as { textContent: string };
      } catch { this.box.append(this.styles = document.createElement('style')); }
      this.box.append(this.size);
    }

    get duration() { return this.film?.data.duration ?? 0; }
    get currentTime() { return this.time; }
    set currentTime(value: number) { this.time = Math.min(this.duration, Math.max(0, Number(value) || 0)); this.draw(); this.listen(); }
    get paused() { return !this.wanted; }
    get loop() { return this.getAttribute('loop') !== 'false'; }
    set loop(value: boolean) { if (value) this.removeAttribute('loop'); else this.setAttribute('loop', 'false'); }
    /** The film starts without sound: browsers allow it only after the visitor's click or key press. Set false from one. */
    get muted() { return this.silent; }
    set muted(value: boolean) {
      if (!this.sound || value === this.silent) return;
      this.silent = value; this.label();
      if (value) this.sound.stop();
      else { const { sound } = this; sound.load().then(() => { if (sound === this.sound) this.listen(); }).catch(error => { console.error(`Mografy film "${this.film?.data.name}": no sound`, error); this.silent = true; this.label(); }); }
      this.dispatchEvent(new Event('volumechange'));
    }
    private label() {
      if (!this.button) return;
      this.button.setAttribute('aria-label', this.button.title = this.silent ? SOUND_LABEL.on : SOUND_LABEL.off);
      this.button.setAttribute('aria-pressed', String(!this.silent));
    }
    /** Sound from where the film is, while it plays and is heard. */
    private listen() { if (!this.silent && this.frame) this.sound?.play(this.time); else this.sound?.stop(); }
    play() { if (!this.loop && this.time >= this.duration) this.time = 0; this.wanted = true; this.run(); }
    pause() { this.wanted = false; this.run(); }

    connectedCallback() {
      // A still picture for people who asked their device for less motion, and with the attribute `paused`; play() starts it.
      if (this.hasAttribute('paused') || matchMedia('(prefers-reduced-motion: reduce)').matches) this.wanted = false;
      this.start();
      if (document.readyState !== 'loading') this.release(); else document.addEventListener('DOMContentLoaded', () => this.release(), { once: true });
    }
    /**
     * HTML does not know `<mografy-film />`: written that way the element stays open and swallows the rest of its parent,
     * which then never shows. Give that back. (Closed properly, something follows the element, if only a line break.)
     */
    private release() {
      if (!this.isConnected || this.nextSibling || !this.firstElementChild) return;
      console.warn(`<mografy-film name="${this.getAttribute('name')}">: close it with </mografy-film>. HTML does not read "/>", so the page after it was inside it.`);
      this.after(...this.childNodes);
    }
    disconnectedCallback() { this.stop(); }
    attributeChangedCallback() { if (this.isConnected) { this.stop(); this.time = 0; this.start(); } }

    private start() {
      if (this.film || !this.isConnected) return;
      const { list, waiting } = films(), name = this.getAttribute('name');
      const film = name ? list.get(name) : list.values().next().value;
      if (!film) {
        waiting.add(this.retry);
        // Its script may still be on the way; say so only when the page is done and the film never came.
        setTimeout(() => { if (waiting.has(this.retry)) console.warn(`<mografy-film name="${name}">: no film of that name on this page. Its script brings: ${[...list.keys()].join(', ')}`); }, 5000);
        return;
      }
      waiting.delete(this.retry);
      this.film = film;
      const { width, height, background, title } = film.data;
      // The background shows until the first frame is ready. A page's own rule for `mografy-film` wins over :host.
      this.size.setAttribute('width', String(width)); this.size.setAttribute('height', '1');
      this.styles.textContent = `:host{display:block;position:relative;width:100%;aspect-ratio:${width}/${height};overflow:hidden;background:${background}}:host([hidden]){display:none}canvas{position:absolute;inset:0;width:100%;height:100%;object-fit:contain}canvas[hidden]{display:none}video{position:absolute;left:0;top:0;width:1px;height:1px;opacity:0;pointer-events:none}button{position:absolute;right:12px;bottom:12px;z-index:1;width:40px;height:40px;padding:0;display:grid;place-items:center;border:0;border-radius:50%;background:rgba(0,0,0,.55);color:#fff;cursor:pointer}button svg{width:20px;height:20px;visibility:visible}button:hover{background:rgba(0,0,0,.75)}button:focus-visible{outline:2px solid #fff;outline-offset:2px}button[aria-pressed=true] .off,button[aria-pressed=false] .on{display:none}svg{display:block;max-width:100%;height:0;visibility:hidden}`;
      const { sound, look, clips } = film.data, silent = !sound || this.getAttribute('sound') === 'off';
      // A picture hides what is in it from screen readers, so not with a button.
      if (!this.hasAttribute('role')) this.setAttribute('role', silent ? 'img' : 'group');
      if (!silent) {
        this.sound = new FilmSound(() => bytes(sound.base64));
        const button = this.button = document.createElement('button');
        button.type = 'button'; button.innerHTML = SPEAKER; this.label();
        button.addEventListener('click', event => { event.preventDefault(); event.stopPropagation(); this.muted = !this.silent; });
        this.box.append(button);
      }
      this.steps = look ? lookSteps(look.samples) : [1]; this.plain = !look || look.samples === 1 && !look.glow && !look.grain && !look.dither;
      const urls = clips?.length ? film.clipUrls() : [];
      this.videos = (clips ?? []).map((data, i) => {
        const element = document.createElement('video');
        element.muted = true; element.playsInline = true; element.preload = 'auto'; element.tabIndex = -1; element.setAttribute('aria-hidden', 'true'); element.src = urls[i]!;
        // A picture that was looked for has come.
        element.addEventListener('seeked', () => { if (!this.frame) this.draw(); });
        this.box.append(element);
        return { element, data };
      });
      if (!this.hasAttribute('aria-label')) this.setAttribute('aria-label', title);
      if (!this.wanted && this.time === 0) this.time = film.data.duration * .45;
      const near = new IntersectionObserver(entries => {
        this.near = entries.at(-1)!.isIntersecting;
        if (this.near) this.fit();
      }, { rootMargin: '300px' });
      const seen = new IntersectionObserver(entries => {
        const e = entries.at(-1)!, screen = e.rootBounds?.height ?? innerHeight;
        this.visible = e.isIntersecting && e.intersectionRect.height >= Math.min(e.boundingClientRect.height, screen) * VISIBLE;
        this.run();
      }, { threshold: [0, .05, .1, .15, .2, VISIBLE, .3, .5, 1] });
      const resized = new ResizeObserver(() => { if (this.near) this.fit(); });
      for (const w of [near, seen, resized]) w.observe(this);
      this.watchers = [near, seen, resized];
    }
    private stop() {
      this.turn++;
      films().waiting.delete(this.retry);
      for (const w of this.watchers) w.disconnect();
      this.watchers = [];
      cancelAnimationFrame(this.frame); this.frame = 0;
      this.runtime?.dispose(); this.canvas?.remove(); this.shown?.remove(); this.button?.remove(); this.sound?.stop();
      for (const { element } of this.videos) { element.pause(); element.removeAttribute('src'); element.load(); element.remove(); }
      this.runtime = this.canvas = this.shown = this.film = this.button = this.sound = undefined;
      this.videos = []; this.slow = []; this.silent = true;
      this.scale = 0; this.visible = this.near = this.loading = false;
    }

    /** Set the film up for the size it is shown at; again only when it needs clearly more pixels than it has. */
    private fit() {
      const { film } = this;
      if (!film || this.loading || !this.clientWidth) return;
      const need = this.clientWidth * Math.min(MAX_PIXEL_RATIO, devicePixelRatio || 1) / film.data.width;
      const scale = Math.min(1, Math.max(STEP, Math.ceil(need / STEP - .05) * STEP));
      if (scale <= this.scale) return;
      this.loading = true;
      const turn = this.turn, canvas = document.createElement('canvas');
      Promise.all([film.mount(canvas, scale), this.clipsReady()]).then(([runtime]) => {
        if (turn !== this.turn) { runtime.dispose(); return; }
        const first = !this.runtime;
        this.runtime?.dispose(); this.canvas?.remove();
        this.runtime = runtime; this.canvas = canvas; this.scale = scale; this.loading = false;
        this.box.append(canvas); this.measure(); this.draw(); this.run();
        if (first) this.dispatchEvent(new Event('ready'));
        this.fit();
      }).catch(error => {
        if (turn !== this.turn) return;
        // `loading` stays on: the same film would fail the same way at every resize.
        this.fail(error);
      });
    }
    private fail(error: unknown) {
      this.wanted = false; cancelAnimationFrame(this.frame); this.frame = 0;
      console.error(`Mografy film "${this.film?.data.name}":`, error);
      this.dispatchEvent(new CustomEvent('error', { detail: error }));
    }

    /** The first picture of every video, or three seconds. */
    private clipsReady() {
      return Promise.all(this.videos.map(({ element }) => element.readyState >= 2 ? undefined : new Promise<void>(done => {
        element.addEventListener('loadeddata', () => done(), { once: true }); element.addEventListener('error', () => done(), { once: true }); setTimeout(done, 3000);
      })));
    }
    /** Put the timeline's videos at the film's time and hand their pictures to the film. */
    private syncClips(time: number) {
      if (!this.videos.length) return;
      const playing = this.wanted && this.visible, frames: TrackVideo[] = [];
      for (const { element, data } of this.videos) {
        // The middle of a picture: its edge may show the one before.
        const at = (Math.floor(time * data.fps + 1e-6) + .5) / data.fps, off = Math.abs(element.currentTime - (playing ? time : at));
        if (playing && element.paused && !element.ended) void element.play().catch(() => {});
        if (!playing && !element.paused) element.pause();
        // A device that will not play it (low power mode) still gets pictures, one seek at a time.
        if (off > (playing && !element.paused ? .12 : .5 / data.fps) && !element.seeking) element.currentTime = at;
        if (element.readyState >= 2 && data.spans.some(([from, to]) => time >= from - 1e-6 && time < to - 1e-6)) frames.push({ source: element, layout: data.layout, above: data.above });
      }
      this.runtime!.setVideo(frames);
    }
    /** What a picture with `samples` takes here, in ms: the worst of a few. */
    private timed(painter: LookPainter, samples: number, moments: readonly number[]) {
      const runtime = this.runtime!, canvas = this.canvas!, trial = this.shown ??= document.createElement('canvas');
      if (trial.width !== canvas.width || trial.height !== canvas.height) { trial.width = canvas.width; trial.height = canvas.height; }
      const out = trial.getContext('2d', { alpha: false })!;
      return Math.max(...moments.map(at => { const from = performance.now(); painter.paint(runtime, canvas, runtime.meta.duration * at, this.film!.data.look!, samples, out); painter.settle(); return performance.now() - from; }));
    }
    /** How many samples a picture can have on this device. The first pictures only warm up; a slow device is not asked for more. */
    private measure() {
      const look = this.film?.data.look, painter = this.plain ? undefined : lookPainter();
      if (!painter || !look) { this.plain = true; return; }
      try {
        this.timed(painter, 1, [.5]);
        const one = this.cost = this.timed(painter, 1, [.5]);
        if (one > BUDGET * 3) { this.steps = [1]; this.plain = true; return; }
        this.cost = this.timed(painter, 1, [.2, .8]);
        const n = Math.min(4, look.samples), each = n > 1 ? Math.max(0, this.timed(painter, n, [.2, .5, .8]) - this.cost) / (n - 1) : 0;
        while (this.steps.length > 1 && this.cost + each * (this.steps[0]! - 1) > BUDGET) this.steps.shift();
        if (this.cost > BUDGET * 1.5) this.plain = true;
      } catch (error) { this.plain = true; if (!painter.lost) this.fail(error); }
    }
    private draw() {
      if (!this.runtime || !this.canvas) return;
      const time = Math.min(this.time, this.runtime.meta.duration), filters = filtersStarted();
      // Tells a runtime that asks what it draws for: the frame of a video, or a film that plays.
      const { look } = this.film!.data, runtime = this.runtime as SceneRuntime & { setOutput?(output: { time?: number; fps?: number; playing?: boolean } | undefined): void };
      try {
        this.syncClips(time);
        runtime.setOutput?.(this.wanted && this.visible ? { playing: true } : look && { time: Math.floor(time * look.fps + 1e-3) / look.fps, fps: look.fps });
        this.picture(time);
        if (filtersStarted() !== filters) this.picture(time);
      } catch (error) { this.fail(error); }
    }
    private picture(time: number) {
      const runtime = this.runtime!, canvas = this.canvas!, { look } = this.film!.data, still = !(this.wanted && this.visible);
      // A still is a picture of the video.
      if (still && look) time = Math.floor(time * look.fps + 1e-3) / look.fps;
      // A still has time for more, but the page must not hang for it.
      const samples = !look ? 1 : still ? lookSteps(look.samples).find(n => n * this.cost <= PATIENCE)! || 1 : this.steps[0]!, painter = look && (still || !this.plain) ? lookPainter() : undefined;
      if (!painter || samples === 1 && !look!.glow && !look!.grain && !look!.dither) {
        runtime.render(time); canvas.hidden = false;
        if (this.shown) this.shown.hidden = true;
        return;
      }
      const shown = this.shown ??= document.createElement('canvas');
      if (shown.width !== canvas.width || shown.height !== canvas.height) { shown.width = canvas.width; shown.height = canvas.height; }
      painter.paint(runtime, canvas, time, look!, samples, shown.getContext('2d', { alpha: false })!);
      if (!shown.isConnected) canvas.after(shown);
      shown.hidden = false; canvas.hidden = true;
    }
    /** Too many late pictures: fewer samples, then no look at all, unless something else holds them up (a phone that saves power draws 30 a second). */
    private pace(gap: number) {
      if (this.plain || gap > 500) return;
      this.slow.push(gap > 25);
      if (this.slow.length < 40) return;
      if (this.slow.filter(Boolean).length >= 12) { if (this.steps.length > 1) this.steps.shift(); else if (this.cost > BUDGET / 3) this.plain = true; this.slow = []; } else this.slow.shift();
    }
    private run() {
      const go = this.wanted && this.visible && !!this.runtime;
      if (go && !this.frame) { this.last = this.drawn = performance.now(); this.frame = requestAnimationFrame(this.tick); this.listen(); }
      else if (!go && this.frame) { cancelAnimationFrame(this.frame); this.frame = 0; this.sound?.stop(); if (!this.wanted) this.draw(); }
    }
    private tick = (now: number) => {
      const { duration } = this;
      if (!this.plain && now - this.drawn < APART) { this.frame = requestAnimationFrame(this.tick); return; }
      this.pace(now - this.drawn); this.drawn = now;
      // A page that slept (another tab, a locked phone) goes on where it stopped.
      const step = (now - this.last) / 1000;
      const heard = this.sound?.time;
      this.time = heard ?? this.time + (step > 1 || step < 0 ? 0 : step); this.last = now;
      let ended = false;
      if (this.time >= duration) {
        if (this.loop) { this.time %= duration; this.listen(); }
        else { this.time = duration; this.wanted = false; ended = true; this.sound?.stop(); }
      }
      this.frame = 0;
      this.draw();
      if (ended) this.dispatchEvent(new Event('ended'));
      if (this.wanted && this.visible && this.runtime && !this.frame) this.frame = requestAnimationFrame(this.tick);
    };
  };
}
