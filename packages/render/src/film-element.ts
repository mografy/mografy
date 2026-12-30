// Runs on someone's web page: the <mografy-film> element that plays a delivered film (see deliver.ts).
// A delivered script calls `register` with its film. Several scripts can share a page: the first one defines the
// element, the others add their films to the same list.
import { createSceneRuntime, filtersStarted, setFontLines } from '@mografy/runtime';
import type { SceneModule, SceneRuntime } from '@mografy/runtime';
import { fetch as filmFetch, fileUrl, moduleUrl } from './film-page.js';
import type { BeatGrid, ParameterValues, SceneProject } from '@mografy/core';

export interface FilmData {
  name: string; title: string;
  width: number; height: number; duration: number; background: string;
  seed: number; params: ParameterValues;
  aspectRatio?: SceneProject['aspectRatio']; colors?: SceneProject['colors']; audio?: BeatGrid | undefined;
  /** Fonts of mografy.json; `range` lists the letters the packed file holds. */
  fonts: { family: string; weight: number; path: string; range?: string | undefined }[];
  /** Where Chrome centres each font's text: Safari cannot tell by itself. */
  lines: Record<string, number>;
  /** The project files the film loads, by project-relative path. */
  files: Record<string, { type: string; base64: string }>;
}
interface Film { data: FilmData; mount(canvas: HTMLCanvasElement, scale: number): Promise<SceneRuntime> }
interface Films { list: Map<string, Film>; waiting: Set<() => void> }

const KEY = Symbol.for('mografy.films');
/** The film draws at the size it is shown, in quarter steps, and never above its own. */
const STEP = 0.25, MAX_PIXEL_RATIO = 2;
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
  const prepare = async () => {
    setFontLines(data.lines);
    const urls: Record<string, string> = {};
    for (const [path, file] of Object.entries(data.files)) urls[path] = fileUrl(new Blob([bytes(file.base64)], { type: file.type }));
    for (const [path, load] of Object.entries(libraries)) urls[path] = moduleUrl(load);
    await Promise.all(data.fonts.map(async font => {
      const file = data.files[font.path]!;
      const face = new FontFace(font.family, bytes(file.base64), { weight: String(font.weight), ...(font.range ? { unicodeRange: font.range } : {}) });
      document.fonts.add(await face.load());
    }));
    return urls;
  };
  const film: Film = {
    data,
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

/** Made in a function, so the file can also be loaded where there is no HTMLElement. */
function filmElement() {
  return class MografyFilm extends HTMLElement {
    static observedAttributes = ['name'];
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
    set currentTime(value: number) { this.time = Math.min(this.duration, Math.max(0, Number(value) || 0)); this.draw(); }
    get paused() { return !this.wanted; }
    get loop() { return this.getAttribute('loop') !== 'false'; }
    set loop(value: boolean) { if (value) this.removeAttribute('loop'); else this.setAttribute('loop', 'false'); }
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
      this.styles.textContent = `:host{display:block;position:relative;width:100%;aspect-ratio:${width}/${height};overflow:hidden;background:${background}}:host([hidden]){display:none}canvas{position:absolute;inset:0;width:100%;height:100%;object-fit:contain}svg{display:block;max-width:100%;height:0;visibility:hidden}`;
      if (!this.hasAttribute('role')) this.setAttribute('role', 'img');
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
      this.runtime?.dispose(); this.canvas?.remove();
      this.runtime = this.canvas = this.film = undefined;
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
      film.mount(canvas, scale).then(runtime => {
        if (turn !== this.turn) { runtime.dispose(); return; }
        const first = !this.runtime;
        this.runtime?.dispose(); this.canvas?.remove();
        this.runtime = runtime; this.canvas = canvas; this.scale = scale; this.loading = false;
        this.draw(); this.box.append(canvas); this.run();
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

    private draw() {
      if (!this.runtime) return;
      const time = Math.min(this.time, this.runtime.meta.duration), filters = filtersStarted();
      try {
        this.runtime.render(time);
        if (filtersStarted() !== filters) this.runtime.render(time);
      } catch (error) { this.fail(error); }
    }
    private run() {
      const go = this.wanted && this.visible && !!this.runtime;
      if (go && !this.frame) { this.last = performance.now(); this.frame = requestAnimationFrame(this.tick); }
      else if (!go && this.frame) { cancelAnimationFrame(this.frame); this.frame = 0; }
    }
    private tick = (now: number) => {
      this.frame = 0;
      const { duration } = this;
      // A page that slept (another tab, a locked phone) goes on where it stopped.
      const step = (now - this.last) / 1000;
      this.time += step > 1 || step < 0 ? 0 : step; this.last = now;
      let ended = false;
      if (this.time >= duration) {
        if (this.loop) this.time %= duration;
        else { this.time = duration; this.wanted = false; ended = true; }
      }
      this.draw();
      if (ended) this.dispatchEvent(new Event('ended'));
      if (this.wanted && this.visible && this.runtime && !this.frame) this.frame = requestAnimationFrame(this.tick);
    };
  };
}
