// Project state: the only writer of mografy.json and scene sources.
// Every change goes compile → Chromium trial render → publish, in one queue.
import { projectPaths } from '@mografy/render/fs-util';
import { EventEmitter } from 'node:events';
import { mkdir, readFile, readdir, realpath, stat, unlink } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { keyframeFile, KEYFRAMES_FILE, shotSpans, outputFrameCount, projectPatchSchema, timelineEditsSchema, reconcileParams, resolveParams, sceneRuntimeKey, smoothness, holdMotion, crossings, deadTime, joins, blinks, pointerProblems, contrastProblems, straightCuts, launchGates, normalizeKeyframes, normalizeTimeline, validateSceneProject, manifestOf } from '@mografy/core';
import type { DeliveryResult, ExportRequest, GateReport, TimelineEdits, ParameterIssue, ParameterValues, ProjectPatch, SceneError, SceneInfo, SceneProject, Smoothness, Snapshot, ServerEvent } from '@mografy/core';
import { buildScene, deliverFilm, renderReview, SceneHost, shotKeyframes, TIMELINE_FILE } from '@mografy/render';
import type { SharedBrowsers } from '@mografy/render';
import type { Cell, SceneBuild } from '@mografy/render';
import { atomicWrite, queueProjectWrite, readJson, saveAsset, saveClips, sha256, sourcePath } from './files.js';
import { ProjectWatcher } from './project-watcher.js';
import { BackgroundWork } from './background.js';
import { ProjectFrames } from './project-frames.js';
import { RenderJobs } from './render-jobs.js';
import { ApiError, describe } from './errors.js';
import { staleNote } from './http-io.js';
import { libraryDir, mcpTarget } from './installation.js';

/** The sixteen bundled component projects (library/.components/<id>): references, kept as installed. */
const isBuiltIn = (dir: string) => { const rel = relative(join(libraryDir(), '.components'), dir); return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel) && !rel.includes(sep); };
export { ApiError } from './errors.js';
const now = () => new Date().toISOString();
/** What a passed trial render reports, saved in .mografy/verified.json. */
type Verified = Awaited<ReturnType<SceneHost['inspect']>>;
/**
 * How long background Chromium work waits after a publish, in milliseconds. The player is setting the film up and may
 * start playing it, so the trial waits longest; the thumbnail normally comes from the player before its turn.
 */
export const backgroundDelays = { trial: 15_000, thumbnail: 8_000 };

export { queueProjectWrite };

export class Project extends EventEmitter<{ event: [ServerEvent] }> {
  readonly manifestFile: string;
  private queue: Promise<unknown> = Promise.resolve();
  private sequence = 0;
  private raw = '';
  private project: SceneProject | null = null;
  private scene: SceneInfo | null = null;
  private preparedKey = '';
  private error: SceneError | null = null;
  private issues: ParameterIssue[] = [];
  private state = { playhead: 0 };
  private builds = new Map<string, SceneBuild>();
  private stateTimer: ReturnType<typeof setTimeout> | undefined;
  private thumbnail: string | null = null;
  private saving: Promise<unknown> | undefined;
  private closed = false;
  private reviews = new Set<Promise<unknown>>();
  private readonly watcher: ProjectWatcher;
  private readonly frames: ProjectFrames;
  private readonly jobs: RenderJobs;
  private readonly background = new BackgroundWork(() => this.jobs.status?.state === 'running' || this.reviews.size > 0);
  /** The version and manifest a thumbnail is missing for. */
  private thumbMissing = '';
  url = '';
  /** Opened only as a placeholder before any project was chosen: the player shows the start screen. */
  welcome = false;

  private constructor(readonly dir: string, readonly host: SceneHost) {
    super();
    this.manifestFile = join(dir, 'mografy.json');
    this.watcher = new ProjectWatcher(dir, () => this.rebuild('watch'));
    this.frames = new ProjectFrames(host, () => this.current());
    this.jobs = new RenderJobs(dir, host, (file, data, signal) => this.run(async () => {
      signal.throwIfAborted();
      await atomicWrite(file, data);
    }), () => { if (!this.closed) this.publish('render'); });
  }

  /** `browsers`: Chromium shared with other projects (batch export); the caller closes it. */
  static async open(projectDir: string, browsers?: SharedBrowsers) {
    const dir = await realpath(resolve(projectDir));
    await mkdir(projectPaths(dir).builds, { recursive: true });
    const project = new Project(dir, await SceneHost.start(dir, browsers));
    const saved = await readJson<{ playhead?: unknown }>(projectPaths(dir).stateFile);
    if (typeof saved?.playhead === 'number' && Number.isFinite(saved.playhead)) project.state.playhead = Math.max(0, saved.playhead);
    await project.rebuild('startup');
    return project;
  }

  watch() { this.watcher.start(); }

  private run<T>(task: () => Promise<T>): Promise<T> {
    if (this.closed) return Promise.reject(new ApiError(503, 'CLOSED', 'Server is closing'));
    const next = this.queue.then(() => queueProjectWrite(this.dir, task));
    this.queue = next.catch(() => {});
    return next;
  }

  snapshot(): Snapshot {
    return structuredClone({
      sequence: this.sequence, url: this.url, projectDir: this.dir, revision: sha256(this.raw),
      project: this.project, scene: this.scene, keyframes: (this.scene && this.builds.get(this.scene.version)?.keyframes) ?? null, error: this.error, issues: this.issues,
      state: this.state, render: this.jobs.status, thumbnail: this.thumbnail, thumbnailWanted: !!this.scene && this.thumbMissing === `${this.scene.version} ${sha256(this.raw)}`, builtIn: isBuiltIn(this.dir), mcp: mcpTarget(this.dir), welcome: this.welcome,
    });
  }
  private publish(reason: string, clientId?: string) {
    if (this.scene && (reason === 'scene' || reason === 'project')) this.scheduleThumb();
    this.sequence++;
    this.emit('event', { type: 'snapshot', reason, clientId, snapshot: this.snapshot() });
  }
  build(version: string) { return this.builds.get(version); }
  current() {
    if (!this.project || !this.scene) throw new ApiError(409, 'NO_SCENE', this.error?.message ?? 'No working scene yet');
    return { project: this.project, scene: this.scene, build: this.builds.get(this.scene.version)! };
  }

  private async readManifest() {
    const raw = await readFile(this.manifestFile, 'utf8');
    let project: SceneProject;
    try { project = validateSceneProject(JSON.parse(raw)); }
    catch (error) { throw new Error(`mografy.json is invalid:\n${describe(error)}`); }
    return { raw, project };
  }
  private async writeManifest(project: SceneProject) {
    const raw = JSON.stringify(manifestOf(project), null, 2) + '\n';
    await atomicWrite(this.manifestFile, raw);
    this.raw = raw; this.project = project;
  }

  /** Compile and trial-render in Chromium. Nothing is published or written here. */
  private async prepare(project: SceneProject, overrides?: Record<string, string>, opening = false, sameLook = false) {
    const build = await buildScene(this.dir, project, overrides);
    const key = sceneRuntimeKey(build.version, project);
    // An edit inside a keyframe version changes no code: the film describes itself as before, and is tried out later.
    const known = this.preparedKey === key || (sameLook && this.scene?.look === build.look) ? this.scene ?? undefined : undefined;
    // Opening a project used to trial-render the unchanged build again in headless Chromium, whose WebGL is software
    // (SwiftShader): 3D films took many seconds to switch to. A build that already passed keeps its result on disk;
    // any source or settings change gives a new key, so edits are always trial-rendered.
    const verifiedFile = projectPaths(this.dir).verified;
    const saved = !known && opening ? await readJson<{ key?: string } & Partial<Verified>>(verifiedFile) : undefined;
    const reused = saved?.key === key && saved.meta && saved.params ? { meta: saved.meta, params: saved.params } : undefined;
    // An unverified build being opened is only described (module exports, no setup); its trial runs later in the
    // background (verifyLater), so the player starts at once. Edits still wait for the trial before publishing.
    const unverified = !known && !reused && opening;
    const loaded = known ? { meta: known.meta, params: known.params } : reused ?? (unverified ? await this.host.describe(build, project) : await this.host.inspect(build, project));
    if (!known && !reused && !unverified) await atomicWrite(verifiedFile, JSON.stringify({ key, meta: loaded.meta, params: loaded.params }) + '\n').catch(() => {});
    return { build, meta: loaded.meta, params: loaded.params, key, unverified };
  }

  /** Make a prepared build current: keep compatible saved values, persist the build, publish. */
  private async commit(project: SceneProject, prepared: Awaited<ReturnType<Project['prepare']>>, reason: SceneInfo['reason']) {
    const { build, meta, params } = prepared;
    const { values, issues } = reconcileParams(params, project.params);
    if (issues.length) await this.writeManifest({ ...project, params: values });
    this.builds.set(build.version, build);
    for (const key of [...this.builds.keys()].slice(0, -8)) this.builds.delete(key);
    await atomicWrite(join(projectPaths(this.dir).builds, `${build.version}.js`), build.code).catch(() => {});
    await this.pruneBuilds().catch(() => {});
    const changed = this.scene?.version !== build.version || this.scene.meta.width !== meta.width || this.scene.meta.height !== meta.height;
    if (changed) this.scene = { version: build.version, look: build.look, meta, params, sources: build.sources, publishedAt: now(), reason };
    this.project = issues.length ? { ...project, params: values } : project;
    this.preparedKey = prepared.key;
    this.state.playhead = Math.min(this.state.playhead, meta.duration);
    this.issues = issues.length ? issues : changed ? [] : this.issues;
    this.error = null;
    return { changed, issues };
  }

  /**
   * The trial render of a build opened unverified, well after the player has it and with no other background work
   * beside it (so they do not compete for the machine). Passing saves the result for the next open; failing shows the error, as a blocking trial would.
   */
  private verifyLater(build: SceneBuild, project: SceneProject, key: string) {
    this.background.schedule('trial', backgroundDelays.trial, async () => {
      if (this.closed || this.preparedKey !== key) return;
      await this.host.inspect(build, project).then(
        loaded => this.run(() => atomicWrite(projectPaths(this.dir).verified, JSON.stringify({ key, meta: loaded.meta, params: loaded.params }) + '\n')),
        error => this.run(async () => {
          if (this.closed || this.preparedKey !== key) return;
          this.error = { message: describe(error), reason: 'startup', at: now() }; this.publish('error');
        }),
      );
    });
  }

  /** Keep the newest saved builds on disk, so a player still showing a recent version can reload it. */
  private async pruneBuilds(keep = 16) {
    const folder = projectPaths(this.dir).builds;
    const names = (await readdir(folder)).filter(name => /^[\da-f]{16}\.js$/.test(name) && !this.builds.has(name.slice(0, -3)));
    const dated = await Promise.all(names.map(async name => ({ name, at: (await stat(join(folder, name)).catch(() => undefined))?.mtimeMs ?? 0 })));
    const extra = Math.max(0, names.length + this.builds.size - keep);
    for (const { name } of dated.sort((a, b) => a.at - b.at).slice(0, extra)) await unlink(join(folder, name)).catch(() => {});
  }

  /** Rebuild from disk (startup and file changes). Failures keep the last good version. */
  rebuild(reason: 'startup' | 'watch') {
    // Comp files change without touching the scene: report them first, the scene rebuild follows as before.
    return this.run(async () => {
      try {
        const { raw, project } = await this.readManifest();
        const manifestChanged = raw !== this.raw;
        this.raw = raw;
        if (!this.scene) this.project = project;
        const prepared = await this.prepare(project, undefined, reason === 'startup');
        const hadError = !!this.error;
        const { changed } = await this.commit(project, prepared, reason);
        if (changed || manifestChanged || hadError || reason === 'startup') this.publish(changed ? 'scene' : 'project');
        if (prepared.unverified) this.verifyLater(prepared.build, project, prepared.key);
      } catch (error) {
        const message = describe(error);
        if (this.error?.message !== message || reason === 'startup') { this.error = { message, reason, at: now() }; this.publish('error'); }
        if (reason === 'startup') return;
        throw error;
      }
    });
  }

  /**
   * Rebuild from disk now and report the result. `mografy check` uses this while a player serves the
   * project, so it reuses the running Chromium and never writes outside this Project's queue.
   */
  async check() {
    try { await this.rebuild('watch'); }
    catch (error) { throw new ApiError(422, 'SCENE_ERROR', describe(error)); }
    if (!this.scene || this.error) throw new ApiError(422, 'SCENE_ERROR', this.error?.message ?? 'The scene did not publish.');
    return { ...this.snapshot(), cost: await this.measure().catch(() => undefined) };
  }
  /**
   * Trial-render the current build now, for `mografy check` without a running player: opening a project only
   * describes a build that has not passed yet (its trial would run seconds later in the background), so a check
   * must run it before it can report the scene as rendered. Throws the trial's error.
   */
  verify() {
    return this.run(async () => {
      const { project, build } = this.current();
      const loaded = await this.host.inspect(build, project);
      await atomicWrite(projectPaths(this.dir).verified, JSON.stringify({ key: sceneRuntimeKey(build.version, project), meta: loaded.meta, params: loaded.params }) + '\n').catch(() => {});
    });
  }
  /** Time frames of the current version in Chromium, for `mografy check`. Advisory: never fails a check. */
  measure() {
    return this.run(async () => { const { project, build } = this.current(); return this.host.measure(build, project); });
  }

  /** Frame-to-frame change over the whole film, for `mografy check --motion` (see smoothness in core). */
  motion(): Promise<Smoothness> {
    return this.run(async () => {
      const { project, build, scene } = this.current();
      const subtitles = normalizeTimeline(build.subtitles ?? {});
      const frames = await this.host.motionFrames(build, project, { seen: scene.meta.pace === 'launch' });
      return {
        ...smoothness(frames, undefined, { loop: scene.meta.loop }),
        // A launch film keeps moving while it is read: its holds are measured the other way round.
        ...(scene.meta.pace === 'launch' ? { dead: deadTime(frames, scene.meta.shots?.at(-2)?.end), joins: straightCuts(joins(frames, scene.meta.shots), frames, scene.meta.shots), blinks: blinks(frames.seen ?? [], frames.step), pointer: pointerProblems(frames.traces ?? [], frames.step), contrast: contrastProblems(frames.traces ?? [], frames.step) }
          : { holds: holdMotion(frames, scene.meta.shots, { captions: subtitles.captions, top: subtitles.captionStyle?.position === 'top' }) }),
        crossings: crossings(frames, subtitles.captions?.map(c => c.text)),
      };
    });
  }

  /** What keeps a launch film from being exported (`launchGates` in core); any other film passes at once. */
  async gates(fps?: number): Promise<GateReport> {
    const { scene, project } = this.current();
    return scene.meta.pace === 'launch' ? launchGates(scene.meta, await this.motion(), { fps: fps ?? project.render.fps }) : { applies: false, failures: [] };
  }

  /** Submitted sources are compiled and trial-rendered first; only then written to disk. */
  updateSource(files: Record<string, string>) {
    return this.run(async () => {
      const entries = Object.entries(files);
      if (!entries.length) throw new ApiError(400, 'EMPTY', 'No files submitted');
      const paths = entries.map(([path, text]) => {
        if (typeof text !== 'string' || text.length > 1_000_000) throw new ApiError(400, 'INVALID', `Invalid content for ${path}`);
        try { return sourcePath(this.dir, path); } catch (error) { throw new ApiError(400, 'INVALID_PATH', describe(error)); }
      });
      const { raw, project } = await this.readManifest().catch(error => { throw new ApiError(422, 'MANIFEST', describe(error)); });
      this.raw = raw;
      let prepared;
      try { prepared = await this.prepare(project, files); }
      catch (error) { throw new ApiError(422, 'SCENE_ERROR', describe(error)); }
      for (const [i, [, text]] of entries.entries()) await atomicWrite(paths[i]!, text);
      const { changed, issues } = await this.commit(project, prepared, 'update');
      this.publish(changed ? 'scene' : 'project');
      return { version: this.scene!.version, changed, issues };
    });
  }

  /**
   * Save the timeline editor's changes to the file the scene imports (meta.layers.file, or scenes/timeline.json for a
   * scene retimed by its shots). Like a source update, the change is compiled and trial-rendered first and written
   * only when the scene still works.
   */
  updateTimeline(input: TimelineEdits, clientId?: string) {
    return this.run(async () => {
      let edits: TimelineEdits;
      try { edits = timelineEditsSchema.parse(input); } catch (error) { throw new ApiError(422, 'VALIDATION', describe(error) + staleNote()); }
      const file = this.scene?.meta.layers?.file ?? TIMELINE_FILE;
      if (!this.scene?.meta.layers && !this.scene?.meta.shots?.length) throw new ApiError(409, 'NO_LAYERS', 'This scene has no layers and no shots yet. Ask Claude to mark shots with beats([...]) or declare layers with timeline().');
      let path: string;
      try { path = sourcePath(this.dir, file, true); } catch (error) { throw new ApiError(400, 'INVALID_PATH', describe(error)); }
      const text = JSON.stringify(edits, null, 2) + '\n';
      const { raw, project } = await this.readManifest().catch(error => { throw new ApiError(422, 'MANIFEST', describe(error)); });
      this.raw = raw;
      let prepared;
      try { prepared = await this.prepare(project, { [file]: text }); }
      catch (error) { throw new ApiError(422, 'SCENE_ERROR', describe(error)); }
      if (!prepared.build.sources.includes(file)) throw new ApiError(422, 'NOT_IMPORTED', `The scene does not import ${file}, so the timeline cannot change it.`);
      await atomicWrite(path, text);
      const { changed } = await this.commit(project, prepared, 'update');
      this.publish(changed ? 'scene' : 'project', clientId);
      return { version: this.scene!.version, changed };
    });
  }

  /**
   * Make the keyframe version of a shot from the film's code as it is now, and play it. The film itself is not
   * touched: turning the keyframe version off (`playKeyframes`) shows it exactly as before.
   */
  async makeKeyframes(shot: string, clientId?: string) {
    const { project, scene } = this.current(), span = shotSpans(scene.meta).find(s => s.id === shot);
    if (!span) throw new ApiError(404, 'NO_SHOT', `This film has no ${shot}.`);
    const made = await shotKeyframes(this.host, project, shot, span.title || project.name).catch(error => { throw new ApiError(422, 'KEYFRAMES', describe(error)); });
    await this.writeKeyframes(list => ({ on: true, shots: [...new Set([...list.shots, shot])] }), { [keyframeFile(shot)]: made.text }, clientId);
    return { shot, layers: made.layers, keys: made.keys, kept: made.kept };
  }
  /** Save an edited keyframe version. */
  saveKeyframes(shot: string, text: string, clientId?: string) {
    if (!this.snapshot().keyframes?.shots.includes(shot)) return Promise.reject(new ApiError(409, 'NO_KEYFRAMES', `${shot} has no keyframe version yet.`));
    return this.writeKeyframes(list => list, { [keyframeFile(shot)]: text }, clientId);
  }
  /** Which version the player, checks and exports show. */
  playKeyframes(on: boolean, clientId?: string) { return this.writeKeyframes(list => ({ ...list, on }), {}, clientId); }

  private writeKeyframes(change: (list: { on: boolean; shots: string[] }) => { on: boolean; shots: string[] }, docs: Record<string, string>, clientId?: string) {
    return this.run(async () => {
      const list = normalizeKeyframes(await readJson(join(this.dir, KEYFRAMES_FILE)));
      const files = { ...docs, [KEYFRAMES_FILE]: JSON.stringify(change(list), null, 2) + '\n' };
      const { raw, project } = await this.readManifest().catch(error => { throw new ApiError(422, 'MANIFEST', describe(error)); });
      this.raw = raw;
      const prepared = await this.prepare(project, files, false, true).catch(error => { throw new ApiError(422, 'SCENE_ERROR', describe(error)); });
      for (const [path, text] of Object.entries(files)) {
        const file = join(this.dir, path);
        if (await readFile(file, 'utf8').catch(() => undefined) !== text) await atomicWrite(file, text);
      }
      const known = this.preparedKey === prepared.key;
      const { changed } = await this.commit(project, prepared, 'update');
      this.publish(changed ? 'scene' : 'project', clientId);
      if (!known) this.verifyLater(prepared.build, project, prepared.key);
      return { version: this.scene!.version };
    });
  }

  async readSource() {
    const entry = this.project?.scene ?? 'scenes/main.ts';
    const paths = this.scene?.sources.length ? this.scene.sources : [entry];
    const files: Record<string, string> = {};
    for (const path of paths) files[path] = await readFile(join(this.dir, path), 'utf8').catch(() => '');
    return { entry, files };
  }

  patchProject(input: ProjectPatch, expected?: string, clientId?: string) {
    return this.run(async () => {
      let patch: ProjectPatch;
      try { patch = projectPatchSchema.parse(input); }
      catch (error) { throw new ApiError(422, 'VALIDATION', describe(error)); }
      const { raw, project } = await this.readManifest().catch(error => { throw new ApiError(422, 'MANIFEST', describe(error)); });
      this.raw = raw;
      if (expected && expected !== sha256(raw)) throw new ApiError(409, 'REVISION_CONFLICT', 'mografy.json changed since you last read it. Reload and try again.');
      const next: Record<string, unknown> = structuredClone(project);
      if (patch.params) {
        if (!this.scene) throw new ApiError(409, 'NO_SCENE', 'Parameters can be set once the scene has loaded');
        const values: ParameterValues = { ...project.params };
        for (const [id, value] of Object.entries(patch.params)) { if (value === null) delete values[id]; else values[id] = value; }
        try { resolveParams(this.scene.params, values); } catch (error) { throw new ApiError(422, 'INVALID_PARAM', describe(error)); }
        next.params = values;
      }
      if (patch.name !== undefined) next.name = patch.name;
      if (patch.seed !== undefined) next.seed = patch.seed;
      if (patch.aspectRatio !== undefined) { if (patch.aspectRatio === null) delete next.aspectRatio; else next.aspectRatio = patch.aspectRatio; }
      if (patch.audio !== undefined) { if (patch.audio === null) delete next.audio; else next.audio = patch.audio; }
      if (patch.colors !== undefined) { if (patch.colors === null || !Object.keys(patch.colors).length) delete next.colors; else next.colors = patch.colors; }
      if (patch.render) next.render = { ...project.render, ...patch.render };
      if (patch.review) next.review = { ...project.review, ...patch.review };
      let validated: SceneProject;
      try { validated = validateSceneProject(next); } catch (error) { throw new ApiError(422, 'VALIDATION', describe(error)); }
      // Seed, canvas and the audio grid change the runtime even when compiled code is unchanged.
      const needsTrial = patch.aspectRatio !== undefined || patch.seed !== undefined || patch.audio !== undefined
        || (this.scene !== null && sceneRuntimeKey(this.scene.version, validated) !== this.preparedKey);
      const prepared = needsTrial ? await this.prepare(validated).catch(error => {
        throw new ApiError(422, patch.aspectRatio !== undefined ? 'CANVAS' : 'SCENE_ERROR', describe(error));
      }) : undefined;
      await this.writeManifest(validated);
      if (prepared) await this.commit(validated, prepared, 'update');
      this.publish('project', clientId);
      return this.snapshot();
    });
  }

  /** Filename allocation and the write form one serialized project operation. */
  /** A Motion animation dropped on the timeline: copied into clips/; the timeline edit that places it follows. */
  saveClips(name: string, data: Buffer, place?: { at: number; length: number }) {
    return this.run(() => saveClips(this.dir, name, data, place));
  }
  saveAsset(name: string, data: Buffer) {
    return this.run(() => saveAsset(this.dir, name, data));
  }

  setPlayhead(t: number, clientId?: string, seek = false) {
    if (this.closed) throw new ApiError(503, 'CLOSED', 'Server is closing');
    if (!Number.isFinite(t) || t < 0) throw new ApiError(400, 'INVALID', 'Invalid time');
    this.state.playhead = Math.min(t, this.scene?.meta.duration ?? t);
    clearTimeout(this.stateTimer);
    this.stateTimer = setTimeout(() => { void this.run(() => atomicWrite(projectPaths(this.dir).stateFile, JSON.stringify(this.state) + '\n')).catch(() => {}); }, 300);
    if (seek) { this.sequence++; this.emit('event', { type: 'seek', t: this.state.playhead, clientId }); }
    return this.state;
  }

  /** PNG of the current version, raw at time t or as the output frame containing t. */
  still(cell: { kind: 'raw'; t: number } | { kind: 'output'; t: number }, sheet?: { title: string[]; cells: Cell[]; columns: number; cellWidth: number }) {
    return this.frames.withPage((page, project, scene) => {
      const settings = project.render;
      if (sheet) return page.sheet({ ...sheet, settings });
      const t = Math.min(Math.max(0, cell.t), scene.meta.duration);
      const frames = outputFrameCount(scene.meta.duration, settings.fps);
      return page.png(cell.kind === 'raw' ? { kind: 'raw', t, label: '' } : { kind: 'output', k: Math.min(frames - 1, Math.floor(t * settings.fps + 1e-9)), label: '' }, settings);
    });
  }

  private scheduleThumb() {
    const version = this.scene?.version, revision = sha256(this.raw);
    void this.thumbIsCurrent(version, revision).then(current => {
      if (this.closed || this.scene?.version !== version) return;
      this.thumbMissing = current ? '' : `${version} ${revision}`;
      if (!current) this.background.schedule('thumbnail', backgroundDelays.thumbnail, () => this.refreshThumbnail());
      this.publish('thumbnail');
    });
  }
  /** The saved thumbnail was drawn from this version and manifest, so it need not be drawn again on open. */
  private async thumbIsCurrent(version: string | undefined, revision: string) {
    const saved = await readJson<{ version?: string; revision?: string }>(projectPaths(this.dir).thumbInfo);
    if (!version || saved?.version !== version || saved.revision !== revision) return false;
    const png = await readFile(projectPaths(this.dir).thumb).catch(() => null);
    if (!png) return false;
    this.thumbnail = sha256(png);
    return true;
  }

  /** Capture then queue the write; discard a capture superseded by a source/parameter update. */
  async refreshThumbnail(time?: number) {
    this.background.cancel('thumbnail');
    const { png, revision, version } = await this.frames.withPage(async (page, _project, scene) => {
      const revision = sha256(this.raw), version = scene.version;
      return { png: await page.thumb(Math.max(0, Math.min(time ?? scene.meta.duration * .45, scene.meta.duration)), 480), revision, version };
    });
    const save = () => this.writeThumbnail(png, version, revision);
    // A capture that finishes while the project closes (switching no longer waits for it) is still saved, so the next
    // open does not draw it again.
    return this.closed ? (this.saving = queueProjectWrite(this.dir, save)) : this.run(save);
  }

  private async writeThumbnail(png: Buffer, version: string, revision: string) {
    if (this.scene?.version !== version || sha256(this.raw) !== revision) return;
    await atomicWrite(projectPaths(this.dir).thumb, png);
    await atomicWrite(projectPaths(this.dir).thumbInfo, JSON.stringify({ version, revision }) + '\n').catch(() => {});
    this.thumbnail = sha256(png); this.thumbMissing = '';
    this.publish('thumbnail');
    return this.thumbnail;
  }

  /** A thumbnail the player drew of the version and manifest it shows, so headless Chromium need not set the film up again. */
  saveThumbnail(png: Buffer, version: string, revision: string) {
    if (!png.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return Promise.reject(new ApiError(400, 'INVALID', 'The thumbnail must be a PNG'));
    return this.run(async () => {
      const thumbnail = await this.writeThumbnail(png, version, revision);
      if (!thumbnail) throw new ApiError(409, 'STALE', 'The film changed since this thumbnail was drawn');
      this.background.cancel('thumbnail');
      return thumbnail;
    });
  }

  startRender(input: ExportRequest | string = {}) { return this.jobs.start(input, this.current()); }
  cancelRender(id?: string) { return this.jobs.cancel(id); }

  /**
   * Review renders from a frozen version outside the project queue, so scene edits keep publishing
   * while sheets render. Only the finished files go through the queue.
   */
  review(video?: string) {
    if (this.closed) return Promise.reject(new ApiError(503, 'CLOSED', 'Server is closing'));
    const { project, build } = this.current();
    const comparisonVideo = video ?? (this.jobs.status?.state === 'done' && (this.jobs.status.format === 'mp4' || this.jobs.status.format === 'webm') && this.jobs.status.version === build.version ? this.jobs.status.output : undefined);
    const task = renderReview({
      projectDir: this.dir,
      project: structuredClone(project),
      build,
      host: this.host,
      write: (file, data) => this.run(() => atomicWrite(file, data)),
      video: comparisonVideo,
    });
    this.reviews.add(task);
    void task.catch(() => {}).finally(() => this.reviews.delete(task));
    return task;
  }

  /**
   * The film as files for a web page, in renders/<name>-web/: its script and a finished page with it. Made from a
   * frozen version outside the project queue, like a review.
   */
  deliver(): Promise<DeliveryResult> {
    if (this.closed) return Promise.reject(new ApiError(503, 'CLOSED', 'Server is closing'));
    const { project, build } = this.current(), older = !!this.error;
    const task = (async () => {
      const { script, page, ...made } = await deliverFilm(this.dir, structuredClone(project), build)
        .catch(error => { throw new ApiError(422, 'DELIVER', describe(error)); });
      if (older) made.notes.unshift('older');
      const path = `renders/${made.name}-web`, folder = join(this.dir, 'renders', `${made.name}-web`), files = { script: `${made.name}.js`, page: 'index.html' };
      await this.run(async () => { await atomicWrite(join(folder, files.script), script); await atomicWrite(join(folder, files.page), page); });
      return { ...made, folder, path, files, size: Buffer.byteLength(script), gzip: gzipSync(script).length };
    })();
    this.reviews.add(task);
    void task.catch(() => {}).finally(() => this.reviews.delete(task));
    return task;
  }

  async close() {
    if (this.closed) return;
    this.closed = true;
    this.watcher.close();
    this.background.close();
    clearTimeout(this.stateTimer);
    await this.jobs.close();
    await Promise.allSettled([...this.reviews]);
    await this.queue;
    if (this.stateTimer) await queueProjectWrite(this.dir, () => atomicWrite(projectPaths(this.dir).stateFile, JSON.stringify(this.state) + '\n')).catch(() => {});
    await this.frames.close();
    await this.saving?.catch(() => {});
    await this.host.close();
    this.removeAllListeners();
  }
}
