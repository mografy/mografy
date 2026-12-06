// The tools `mografy mcp` offers. Each does what the matching CLI command does, through the same Project or player,
// and answers with text for the model plus structured content for clients that read it.
import { spawn } from 'node:child_process';
import { readdir, readFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import {
  EXPORT_PRESETS, EXPORT_SIZES, aspectRatioSchema, MP4_PORTRAIT_SIZES, exportFormatSchema, exportPresetSchema, frameCostReport, isVideoFormat,
  sharedSkillFiles, shotIssues, shotLabelIssues, smoothnessReport, tempoIssues,
  applyTimelineOps, captionStyleOf, clipEnd, mediaKind, normalizeTimeline, sortTracks, TIMELINE_OPS,
} from '@mografy/core';
import type { ExportRequest, Snapshot, TimelineContext } from '@mografy/core';
import { videoDuration } from '@mografy/render';
import { createInLibrary, findServer, installation, listProjects } from '@mografy/server';
import { switchActive } from '../commands/dev.js';
import type { CheckResult, Hosts } from './hosts.js';
import type { CallContext, Content, ToolResult } from './rpc.js';
import { delay, exists } from '../util.js';

type Args = Record<string, unknown>;
interface Tool {
  name: string; title: string; description: string;
  inputSchema: { type: 'object'; properties: Record<string, unknown>; required?: string[] };
  annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean; idempotentHint?: boolean; openWorldHint?: boolean };
  run(args: Args, context: CallContext): Promise<ToolResult>;
}

const PROJECT = { type: 'string', description: 'Project folder: an absolute path, or a folder name from list_projects. Defaults to MOGRAFY_PROJECT or the current folder.' };
const text = (value: string): Content => ({ type: 'text', text: value });
const png = (data: Buffer): Content => ({ type: 'image', data: data.toString('base64'), mimeType: 'image/png' });
const done = (lines: string[], structured?: Record<string, unknown>, images: Content[] = []): ToolResult =>
  ({ content: [text(lines.join('\n')), ...images], ...(structured ? { structuredContent: structured } : {}) });

const str = (args: Args, key: string) => typeof args[key] === 'string' && (args[key] as string).trim() ? (args[key] as string).trim() : undefined;
const num = (args: Args, key: string) => {
  const value = args[key];
  if (value === undefined) return undefined;
  const n = typeof value === 'string' ? Number(value) : value;
  if (typeof n !== 'number' || !Number.isFinite(n)) throw new Error(`${key} must be a number`);
  return n;
};
const oneOf = <T extends string>(args: Args, key: string, values: readonly T[]) => {
  const value = str(args, key);
  if (value === undefined) return undefined;
  if (!values.includes(value as T)) throw new Error(`${key} must be one of ${values.join(', ')}`);
  return value as T;
};

/** The parts of a snapshot a model needs: what the film is, and whether it currently builds. */
function describeSnapshot(snapshot: Snapshot) {
  const meta = snapshot.scene?.meta;
  return {
    dir: snapshot.projectDir,
    name: snapshot.project?.name,
    scene: snapshot.project?.scene ?? 'scenes/main.ts',
    version: snapshot.scene?.version,
    size: meta ? { width: meta.width, height: meta.height } : undefined,
    duration: meta?.duration,
    loop: meta?.loop,
    shots: meta?.shots,
    tempo: meta?.tempo,
    sources: snapshot.scene?.sources,
    params: snapshot.scene?.params,
    settings: snapshot.project ? {
      aspectRatio: snapshot.project.aspectRatio, seed: snapshot.project.seed, params: snapshot.project.params,
      audio: snapshot.project.audio, render: snapshot.project.render, review: snapshot.project.review,
    } : undefined,
    error: snapshot.error?.message,
    issues: snapshot.issues.length ? snapshot.issues : undefined,
    export: snapshot.render ?? undefined,
  };
}

function checkLines(snapshot: CheckResult, hasStyle: boolean, component = false) {
  const lines: string[] = [], warnings: string[] = [];
  if (!snapshot.scene || snapshot.error) throw new Error(snapshot.error?.message ?? 'The scene did not publish.');
  const { meta } = snapshot.scene;
  lines.push(`✓ Compiled and trial-rendered in Chromium: ${meta.width}×${meta.height}, ${meta.duration}s, version ${snapshot.scene.version}`);
  if (meta.shots) {
    const issues = shotIssues(meta);
    if (issues.length) throw new Error(issues.join('\n'));
    lines.push(`✓ ${meta.shots.length} shot${meta.shots.length === 1 ? '' : 's'}`);
  }
  if (!component) warnings.push(...shotLabelIssues(meta));
  if (meta.tempo) {
    const issues = tempoIssues(meta, snapshot.project?.audio);
    if (issues.length) warnings.push(...issues);
    else lines.push(`✓ Timed to ${meta.tempo.bpm} BPM`);
  }
  if (snapshot.cost) {
    const report = frameCostReport(snapshot.cost);
    lines.push(`${report.warnings.length ? '!' : '✓'} ${report.summary}`);
    warnings.push(...report.warnings);
  }
  if (!hasStyle) warnings.push("No style.md: write the film's idea, design system and motion decisions to style.md, so later changes keep this look.");
  return { lines, warnings };
}

function exportRequest(args: Args): ExportRequest {
  const preset = oneOf(args, 'preset', exportPresetSchema.options);
  const formatArg = oneOf(args, 'format', exportFormatSchema.options);
  const presetSettings = preset ? EXPORT_PRESETS[preset] : undefined;
  if (presetSettings && formatArg && formatArg !== presetSettings.format) throw new Error(`preset ${preset} exports ${presetSettings.format}; leave out format or choose another preset`);
  const format = presetSettings?.format ?? formatArg ?? 'mp4';
  const orientation = oneOf(args, 'orientation', ['landscape', 'portrait'] as const);
  const resolution = oneOf(args, 'resolution', ['720p', '1080p'] as const);
  const codec = oneOf(args, 'codec', ['h265', 'h264'] as const);
  if ((orientation || resolution) && !isVideoFormat(format)) throw new Error('orientation and resolution are MP4, WebM and MOV options');
  if (codec && format !== 'mp4') throw new Error('codec is an MP4 option');
  if (args.editable !== undefined && typeof args.editable !== 'boolean') throw new Error('editable must be true or false');
  const editable = args.editable === true;
  if (editable && format !== 'mografy') throw new Error('editable is a mografy format option');
  const sized = (orientation === 'portrait' ? MP4_PORTRAIT_SIZES : EXPORT_SIZES.mp4)[resolution === '1080p' ? 1 : 0]!;
  let output = str(args, 'output')?.replaceAll('\\', '/');
  if (output) {
    if (output.startsWith('/') || output.split('/').includes('..') || output.includes(':')) throw new Error('output must be a file inside renders/');
    if (!output.startsWith('renders/')) output = `renders/${output}`;
  }
  return {
    format,
    ...(orientation || resolution ? { size: { width: sized.width, height: sized.height, fit: 'contain' as const } } : {}),
    ...(output ? { output } : {}),
    ...(editable ? { editable: true } : {}),
    ...(presetSettings || codec ? { render: { ...presetSettings?.render, ...(codec ? { codec } : {}) } } : {}),
  };
}

const TIMELINE_FILE = 'scenes/timeline.json';
const sec = (v: number) => `${Math.round(v * 1000) / 1000}s`;

/**
 * Files in assets/ (two folders deep), as `assets/<path>` with their kind; a video's length is read with the built-in
 * FFmpeg (cached per file), so video_add can default `to` to it and no clip runs past the end of its source.
 */
async function mediaFiles(dir: string): Promise<TimelineContext['media'][number][]> {
  const walk = async (rel: string, depth: number): Promise<string[]> => {
    const entries = await readdir(join(dir, rel), { withFileTypes: true }).catch(() => []);
    const nested = await Promise.all(entries.filter(e => !e.name.startsWith('.')).map(e =>
      e.isDirectory() ? (depth < 2 ? walk(`${rel}/${e.name}`, depth + 1) : Promise.resolve([])) : Promise.resolve([`${rel}/${e.name}`])));
    return nested.flat().sort();
  };
  return Promise.all((await walk('assets', 0)).map(async file => {
    const kind = mediaKind(file);
    const duration = kind === 'video' ? await videoDuration(join(dir, file)).catch(() => undefined) : undefined;
    return { file, kind, ...(duration !== undefined ? { duration } : {}) };
  }));
}

/** Everything timeline_read and timeline_edit need: the timeline file as it is on disk, and the scene's layers. */
async function timelineState(dir: string, snapshot: Snapshot) {
  const meta = snapshot.scene?.meta;
  const path = meta?.layers?.file ?? TIMELINE_FILE;
  const text = await readFile(join(dir, path), 'utf8').catch(() => undefined);
  let file: unknown = {};
  if (text?.trim()) {
    try { file = JSON.parse(text); } catch { throw new Error(`${path} is not valid JSON; fix or empty it first.`); }
  }
  const context: TimelineContext = {
    layers: (meta?.layers?.layers ?? []).map(l => ({ id: l.id, name: l.name, in: l.in, out: l.out, locked: l.locked })),
    media: await mediaFiles(dir),
    shots: meta?.shots,
    sequence: meta?.layers?.sequence,
  };
  return { path, file, context, duration: meta?.duration, error: snapshot.error?.message, transitions: snapshot.project?.review?.transitions ?? [] };
}

/**
 * The editor's rules for a merge (⌘G) that core leaves to the editor, applied to the AI's segment_create too:
 * segments are one level (no segment and no layer already in one is merged), and shot layers merge only with
 * neighbouring shots. Each op is checked against the file as the ops before it leave it.
 */
export function checkMerges(file: unknown, ops: readonly unknown[], context: TimelineContext) {
  const shotOrder = context.sequence ? [...context.layers].sort((a, b) => a.in - b.in).map(l => l.id) : [];
  ops.forEach((raw, i) => {
    const op = raw as { op?: unknown; layers?: unknown } | null;
    if (op?.op !== 'segment_create' || !Array.isArray(op.layers)) return;
    const fail = (message: string): never => { throw new Error(`Op ${i + 1}: ${message}`); };
    const segments = normalizeTimeline(i ? applyTimelineOps(file, ops.slice(0, i), context).edits : file).segments ?? [];
    const ids = op.layers.filter((x): x is string => typeof x === 'string');
    const seg = ids.find(id => segments.some(s => s.id === id));
    if (seg) fail(`${seg} is a segment, and segments are one level: dissolve it (segment_dissolve) and merge its layers instead`);
    const inside = ids.find(id => segments.some(s => s.layers.includes(id)));
    if (inside) fail(`${inside} is already in segment ${segments.find(s => s.layers.includes(inside))!.id}; segments are one level`);
    const at = ids.map(id => shotOrder.indexOf(id)).filter(n => n >= 0).sort((a, b) => a - b);
    if (at.some((n, k) => k > 0 && n !== at[k - 1]! + 1)) fail(`shots merge only with their neighbours: ${at.map(n => shotOrder[n]).join(', ')} are not next to each other`);
  });
}

function describeTimeline(state: Awaited<ReturnType<typeof timelineState>>) {
  const { file, context } = state;
  const media = normalizeTimeline(file);
  const tracks = sortTracks(media.tracks ?? []);
  const animTrack = tracks.find(t => t.kind === 'anim')?.id ?? 'anim';
  const segments = media.segments ?? [], video = media.video ?? [], audio = media.audio ?? [], shy = new Set(media.shy ?? []);
  const folded = (id: string) => shy.has(id) ? ' · folded out of the list (從清單收起, shy; still drawn)' : '';
  const lines = [`Timeline file: ${state.path}${state.duration !== undefined ? ` · film ${sec(state.duration)}` : ''}${state.error ? ` · ! scene error: ${state.error}` : ''}`];
  lines.push('', `Tracks (top to bottom; audio stays at the bottom)${tracks.length ? '' : ': none stored (clips use v1, layers the animation row)'}`);
  tracks.forEach((t, i) => lines.push(`${i + 1}. ${t.id} ${t.kind} "${t.name}"${['hidden', 'muted', 'locked'].filter(k => t[k as 'hidden']).map(k => ` ${k}`).join('')}${t.layout ? ` layout ${t.layout}` : ''}${t.under ? ` under: ${t.under.length ? t.under.join(', ') : '(none)'}` : ''}${folded(t.id)}`));
  const shots = context.shots ?? [];
  lines.push('', `Shots (${shots.length}; markers above the ruler, moved with shot_set {index, end}${Array.isArray((file as { shots?: unknown } | null)?.shots) ? '; ends set in the timeline file' : ''})`);
  shots.forEach((s, i) => lines.push(`${i}. ${s.title ?? `S${String(i + 1).padStart(2, '0')}`} ${sec(i ? shots[i - 1]!.end : 0)}–${sec(s.end)}`));
  if (context.sequence) lines.push('The layers below are these shots in order (shot layers): merge neighbouring shots with segment_create {layers: [their ids]}.');
  const transitions = state.transitions;
  lines.push('', `Transitions (${transitions.length}; read only: drawn by the scene code, listed in mografy.json review.transitions)`);
  transitions.forEach((t, i) => lines.push(`${i + 1}. ${t.name ? `"${t.name}" ` : ''}${sec(t.start)}–${sec(t.end)}`));
  lines.push('', `Layers (${context.layers.length}, track ${animTrack})`);
  context.layers.forEach((l, i) => lines.push(`${i + 1}. ${l.id} "${l.name ?? l.id}" ${sec(l.in)}–${sec(l.out)}${l.locked ? ' locked' : ''}${folded(l.id)}`));
  const parts = media.parts ?? [];
  lines.push('', `Parts (${parts.length}; built-in components placed in the editor; only part_delete changes them)`);
  parts.forEach((p, i) => lines.push(`${i + 1}. ${p.id} ${p.component} "${p.name}" ${sec(p.in)}–${sec(p.out)}`));
  const captions = media.captions ?? [], style = captionStyleOf(media.captionStyle);
  lines.push('', `Subtitles (${captions.length}; the editor's subtitle row, drawn over the film in one style: ${style.position}, size ${style.size}, ${style.background ? 'on a band' : 'outlined'}, at most ${style.lines} line${style.lines === 1 ? '' : 's'})`);
  captions.forEach((c, i) => lines.push(`${i + 1}. ${c.id} ${sec(c.in)}–${sec(c.out)} ${JSON.stringify(c.text)}`));
  lines.push('', `Segments (${segments.length})`);
  const tree = (parent: string | undefined, indent: string) => {
    for (const s of segments.filter(x => x.parent === parent)) {
      lines.push(`${indent}- ${s.id} "${s.name}" ${sec(s.in)}–${sec(s.out)}${s.colour ? ` colour ${s.colour}` : ''}${s.fixed ? ' fixed span' : ''}: ${s.layers.join(', ')}${s.layers.some(l => parts.some(p => p.id === l)) ? ' (holds a part)' : ''}${folded(s.id)}`);
      tree(s.id, `${indent}  `);
    }
  };
  tree(undefined, '');
  lines.push('', `Video clips (${video.length})`);
  [...video].sort((a, b) => a.track.localeCompare(b.track) || a.start - b.start).forEach((c, i) =>
    lines.push(`${i + 1}. ${c.id} ${c.file} file ${sec(c.from)}–${sec(c.to)} at ${sec(c.start)}–${sec(clipEnd(c))} track ${c.track} volume ${c.volume}`));
  lines.push('', `Audio clips (${audio.length}; sounds placed on audio tracks; the film's music is audio in mografy.json)`);
  [...audio].sort((a, b) => a.track.localeCompare(b.track) || a.start - b.start).forEach((c, i) =>
    lines.push(`${i + 1}. ${c.id} ${c.file} file ${sec(c.from)}–${sec(c.to)} at ${sec(c.start)}–${sec(clipEnd(c))} track ${c.track} volume ${c.volume}`));
  lines.push('', `Media in assets/ (${context.media.length})`);
  context.media.forEach((m, i) => lines.push(`${i + 1}. ${m.file} ${m.kind}${m.duration !== undefined ? ` ${sec(m.duration)}` : m.kind === 'video' ? ' (length unreadable: give to)' : ''}`));
  const end = Math.max(state.duration ?? 0, ...video.map(clipEnd), ...audio.map(clipEnd));
  lines.push('', `Total: ${sec(end)}`);
  return { lines, structured: { file: state.path, duration: end, filmDuration: state.duration, layers: context.layers.map(l => ({ ...l, track: animTrack })), segments, video, audio, captions, captionStyle: style, transitions, tracks, parts, shots, shy: [...shy], media: context.media } };
}

const guideFiles = () => sharedSkillFiles().mografy as Record<string, string>;

export function tools(hosts: Hosts): Tool[] {
  return [
    {
      name: 'list_projects', title: 'List projects',
      description: 'List Mografy projects: in a workspace its projects/, showcase/ and examples/ folders, plus recently opened ones. Use a project\'s dir (or its folder name) as the `project` argument of the other tools.',
      inputSchema: { type: 'object', properties: { include_builtin: { type: 'boolean', description: 'Also list the sixteen bundled component projects (default false).' } } },
      annotations: { readOnlyHint: true },
      async run(args) {
        const list = await listProjects();
        const projects = list.projects.filter(p => args.include_builtin === true || p.kind !== 'component')
          .map(({ dir, name, kind, valid, updatedAt }) => ({ dir, name, kind, valid, updatedAt }));
        return done([`Library: ${list.library}`, ...projects.map(p => `- ${p.name} (${p.kind}${p.valid ? '' : ', invalid mografy.json'}): ${p.dir}`)], { library: list.library, projects });
      },
    },
    {
      name: 'project_info', title: 'Project info',
      description: 'Describe a project: size, duration, shots (beat table), tempo, source files, parameters, mografy.json settings, the last build error, and whether a player is serving it. Builds the current files first.',
      inputSchema: { type: 'object', properties: { project: PROJECT } },
      annotations: { readOnlyHint: true },
      async run(args) {
        const dir = await hosts.resolve(args.project);
        return hosts.with(dir, async host => {
          const info = { ...describeSnapshot(await host.snapshot()), player: host.via === 'player' ? host.url : undefined };
          return done([JSON.stringify(info, null, 2)], info);
        });
      },
    },
    {
      name: 'check', title: 'Check',
      description: 'Compile the scene and trial-render it in Chromium (mografy check): shot table, storyboard shot IDs and layer tag colours, tempo, frame cost and style.md. With motion: true, also scan every frame for jumps, hard starts and hard stops (slower). Run after every scene change and fix every warning.',
      inputSchema: { type: 'object', properties: { project: PROJECT, motion: { type: 'boolean', description: 'Also run the motion scan (mografy check --motion).' } } },
      annotations: { readOnlyHint: true },
      async run(args) {
        const dir = await hosts.resolve(args.project);
        const component = dir.split(sep).includes('.components');
        const hasStyle = component || await exists(join(dir, 'style.md'));
        return hosts.with(dir, async host => {
          const { lines, warnings } = checkLines(await host.check(), hasStyle, component);
          let motion;
          if (args.motion === true) {
            const result = await host.motion();
            const report = smoothnessReport(result);
            lines.push(`${report.warnings.length ? '!' : '✓'} ${report.summary}`);
            warnings.push(...report.warnings);
            motion = result;
          }
          return done([...lines, ...warnings.map(w => `! ${w}`)], { passed: true, warnings, ...(motion ? { motion } : {}) });
        });
      },
    },
    {
      name: 'render_frame', title: 'Render a frame',
      description: 'Render one frame of the current scene in Chromium and return it as a PNG, to look at a moment of the film. `time` is in seconds. kind "output" gives the exported frame (post-processing, output frame grid); "raw" the scene at exactly that time.',
      inputSchema: { type: 'object', properties: { project: PROJECT, time: { type: 'number', description: 'Time in seconds.' }, kind: { type: 'string', enum: ['output', 'raw'], description: 'Default output.' } }, required: ['time'] },
      annotations: { readOnlyHint: true },
      async run(args) {
        const dir = await hosts.resolve(args.project);
        const time = num(args, 'time') ?? 0;
        const kind = oneOf(args, 'kind', ['output', 'raw'] as const) ?? 'output';
        return hosts.with(dir, async host => done([`Frame at ${time}s (${kind})`], undefined, [png(await host.still(time, kind))]));
      },
    },
    {
      name: 'review', title: 'Visual review',
      description: 'Create the visual-review sheets in renders/ (mografy review): stop frames for review.times and a strip for each review.transitions handoff. Returns the file paths and, by default, the sheet images. Look at every sheet before delivering.',
      inputSchema: { type: 'object', properties: { project: PROJECT, images: { type: 'boolean', description: 'Return the sheet PNGs inline (default true).' } } },
      async run(args) {
        const dir = await hosts.resolve(args.project);
        return hosts.with(dir, async host => {
          const result = await host.review();
          const sheets = result.files.filter(file => file.endsWith('.png'));
          const images = args.images === false ? [] : await Promise.all(sheets.slice(0, 12).map(async file => png(await readFile(file))));
          const lines = ['✓ Visual review created', ...result.files.map(f => `  ${relative(dir, f)}`), `  ${relative(dir, result.report)}`];
          if (result.comparisons.length) lines.push(`  PSNR: ${result.comparisons.map(c => `#${c.frame} ${c.psnr}dB`).join(', ')}`);
          return done(lines, { ...result }, images);
        });
      },
    },
    {
      name: 'read_source', title: 'Read scene source',
      description: 'Read the scene entry and every source file of its current build (project-relative paths). Agents with file access can read the files directly instead.',
      inputSchema: { type: 'object', properties: { project: PROJECT } },
      annotations: { readOnlyHint: true },
      async run(args) {
        const dir = await hosts.resolve(args.project);
        return hosts.with(dir, async host => {
          const source = await host.readSource();
          return done(Object.entries(source.files).map(([path, contents]) => `// ${path}\n${contents}`), { ...source });
        });
      },
    },
    {
      name: 'write_source', title: 'Write scene source',
      description: 'Replace scene source files (project-relative paths under scenes/ or other source folders). The files are compiled and trial-rendered in Chromium first and written only if that passes; a failure returns the error and leaves the files unchanged. Animation belongs only in scene modules, never in mografy.json.',
      inputSchema: { type: 'object', properties: { project: PROJECT, files: { type: 'object', additionalProperties: { type: 'string' }, description: 'Map of project-relative path to the complete new file contents.' } }, required: ['files'] },
      annotations: { destructiveHint: true },
      async run(args) {
        const dir = await hosts.resolve(args.project);
        const files = args.files;
        if (!files || typeof files !== 'object' || Array.isArray(files) || Object.values(files).some(v => typeof v !== 'string')) throw new Error('files must map paths to file contents');
        return hosts.with(dir, async host => {
          const result = await host.writeSource(files as Record<string, string>);
          return done([`✓ Wrote ${Object.keys(files).join(', ')}: version ${result.version}${result.changed ? '' : ' (build unchanged)'}`, ...(result.issues.length ? [`! Parameter issues: ${JSON.stringify(result.issues)}`] : [])], { ...result });
        });
      },
    },
    {
      name: 'create_project', title: 'Create project',
      description: 'Create a new animation project with the starter scene in the projects folder (projects/ of the workspace; a free folder name is picked from `name`). Returns its dir. Then write style.md and the scene, and check it.',
      inputSchema: { type: 'object', properties: { name: { type: 'string', description: 'Project name.' }, aspect_ratio: { type: 'string', enum: aspectRatioSchema.options, description: 'Default 16:9; 9:16 for a native portrait film.' } }, required: ['name'] },
      async run(args) {
        const name = str(args, 'name');
        if (!name) throw new Error('name is required');
        const dir = await createInLibrary(name, oneOf(args, 'aspect_ratio', aspectRatioSchema.options));
        return done([`Created ${dir}`], { dir });
      },
    },
    {
      name: 'open_player', title: 'Open player',
      description: 'Show a project in the Mografy player (mografy dev): switches the player that is already open, or starts one in the background. Returns the player URL. While a player serves a project, the other tools work through it.',
      inputSchema: { type: 'object', properties: { project: PROJECT, browser: { type: 'boolean', description: 'Open the URL in the default browser (default true).' } } },
      annotations: { openWorldHint: false },
      async run(args) {
        const dir = await hosts.resolve(args.project);
        const existing = await findServer(dir);
        if (existing) return done([`The player is serving this project: ${existing.url}`], { url: existing.url });
        await hosts.release(dir);
        const switched = await switchActive(dir).catch(() => undefined);
        if (switched) return done([`Opened the project in the current player: ${switched}`], { url: switched });
        const child = spawn(process.execPath, [installation.cliBin, 'dev', dir, ...(args.browser === false ? ['--no-open'] : [])], { detached: true, stdio: 'ignore', env: { ...process.env, MOGRAFY_CHECKOUT_CHECKED: '1' } });
        child.on('error', () => {}); child.unref();
        for (let i = 0; i < 60; i++) {
          await delay(500);
          const server = await findServer(dir);
          if (server) return done([`Started the player: ${server.url}`], { url: server.url });
        }
        throw new Error('The player did not start within 30 seconds. Run `mografy dev` in a terminal to see why.');
      },
    },
    {
      name: 'export', title: 'Export',
      description: 'Export the film to a file in renders/ (mografy export) and wait for it. Only when the user asks for a file: exports take time and may replace a file in renders/. Reports progress when the client asks for it; cancelling the call cancels the export.',
      inputSchema: {
        type: 'object', properties: {
          project: PROJECT,
          format: { type: 'string', enum: exportFormatSchema.options, description: 'Default mp4; mov is ProRes.' },
          preset: { type: 'string', enum: exportPresetSchema.options, description: 'share: H.264 · high: H.265 10-bit · fast: hardware H.265 · master: ProRes MOV.' },
          output: { type: 'string', description: 'File name, or a path inside renders/.' },
          orientation: { type: 'string', enum: ['landscape', 'portrait'], description: 'Video at 16:9 or 9:16, fitting the whole scene.' },
          resolution: { type: 'string', enum: ['720p', '1080p'] },
          codec: { type: 'string', enum: ['h265', 'h264'], description: 'MP4 codec.' },
          editable: { type: 'boolean', description: 'With format mografy: turn the film into editable Motion layers with keyframes (shapes, text, groups). Layers that draw pictures, filters or particles stay film layers. Takes longer: the film is read frame by frame.' },
        },
      },
      annotations: { destructiveHint: true },
      async run(args, context) {
        const dir = await hosts.resolve(args.project);
        const request = exportRequest(args);
        return hosts.with(dir, async host => {
          const started = await host.startRender(request);
          const cancel = () => { void host.cancelRender(started.id).catch(() => {}); };
          context.signal.addEventListener('abort', cancel, { once: true });
          try {
            for (;;) {
              const current = await host.render();
              if (!current || current.id !== started.id) throw new Error('The export job disappeared.');
              if (current.state === 'done') return done([`✓ ${current.format.toUpperCase()} export complete: ${current.output}${current.encoder ? ` (${current.encoder})` : ''}`, ...(current.note ? [current.note] : [])], { ...current });
              if (current.state === 'failed') throw new Error(current.error ?? 'Export failed.');
              if (current.state === 'cancelled') return done(['Export cancelled.'], { ...current });
              context.progress(current.done, current.total || undefined, current.stage);
              await delay(300);
            }
          } finally { context.signal.removeEventListener('abort', cancel); }
        });
      },
    },
    {
      name: 'timeline_read', title: 'Read the timeline',
      description: 'Read the editor timeline (scenes/timeline.json with the scene\'s layers): tracks top to bottom, layers with their times, shot markers, segments (分段, grouped layers, with label colours) as a tree, rows folded out of the list (從清單收起), component parts, video clips, the media files in assets/ (with the length of each video), and the total length. Read it before timeline_edit; ids it lists are the ids timeline_edit takes.',
      inputSchema: { type: 'object', properties: { project: PROJECT } },
      annotations: { readOnlyHint: true },
      async run(args) {
        const dir = await hosts.resolve(args.project);
        return hosts.with(dir, async host => {
          const { lines, structured } = describeTimeline(await timelineState(dir, await host.snapshot()));
          return done(lines, structured);
        });
      },
    },
    {
      name: 'timeline_edit', title: 'Edit the timeline',
      description: [
        'Edit segments (分段), shot markers, shy marks, subtitles (字幕), video and audio clips and tracks in scenes/timeline.json. The ops run in order and all must pass: one invalid op changes nothing, and the whole call is one write (the editor undoes it in one step). The result is compiled and trial-rendered before it is written; dryRun: true only reports the changes. Times are seconds; read ids with timeline_read. Transitions are read only: the scene code draws them.',
        'Ops: segment_create {layers: [layer ids], name?} (merges layers into one segment, like ⌘G in the editor; shot layers must be neighbouring shots; segments are one level: a segment, or a layer already in one, is not merged again) · segment_dissolve {id} (splits a segment back into its layers, like ⇧⌘G) · segment_rename {id, name} · segment_colour {id, colour (#rrggbb label colour; default: its shot\'s)} · segment_delete {id, confirm: true} (also removes its layers: ask first; not a segment holding a component part) · part_delete {id, confirm: true} (removes a component part and its own segment: ask first; a part\'s own segment cannot be dissolved) · shy_set {ids: [layer, segment or track ids], shy} (從清單收起: folds rows out of the editor\'s list when the person turns on hiding; they still draw) · shot_set {index (0 = S01), end} (moves the shot marker between shot index and the next; the last shot ends with the film) ·',
        'Subtitle row: caption_add {text, in, out} (to subtitle a film, send one caption_add per subtitle in a single call: one write, undone in one step) · caption_set {id, text?, in?, out?} · caption_split {id, at, text? (the second half\'s text; default the same)} · caption_delete {id} · caption_style {position?: bottom|top, size?: s|m|l, background?: true (a dark band) | false (outlined), lines?: 1|2} (one style for every subtitle). Write subtitles from the script, the scene\'s text or text the person gives you; never transcribe speech ·',
        'video_add {file (in assets/), start, from?, to? (default: the end of the file), volume?, track?} · video_split {id, at} · video_move {id, start} · video_trim {id, edge: "in"|"out", to} · video_delete {id, ripple? (default true: later clips on the track move up)} · video_volume {id, volume 0–1} · audio_add, audio_split, audio_move {id, start, track?}, audio_trim, audio_delete, audio_volume (the same for sound files on audio tracks, default a1) ·',
        'track_add {kind: video|audio|anim, name?} (a video track goes directly above v1) · track_delete {id, confirm: true when it holds clips} · track_reorder {id, index (0 = top; audio stays at the bottom, v1 below the other video tracks)} · track_set {id, hidden?, muted?, locked?, layout? (overlay video tracks, not v1: full|tl|tr|bl|br), under? (v1 only: layer ids drawn under the video, [] for none)}.',
        'You cannot see or hear video or audio: ask the person which part to cut before splitting, trimming or deleting.',
      ].join(' '),
      inputSchema: {
        type: 'object', properties: {
          project: PROJECT,
          ops: { type: 'array', minItems: 1, maxItems: 100, description: 'Edits, applied in order.', items: { type: 'object', properties: { op: { type: 'string', enum: TIMELINE_OPS } }, required: ['op'] } },
          dryRun: { type: 'boolean', description: 'Check the ops and report the changes without writing (default false).' },
        },
        required: ['ops'],
      },
      annotations: { destructiveHint: true },
      async run(args) {
        const dir = await hosts.resolve(args.project);
        if (!Array.isArray(args.ops) || !args.ops.length) throw new Error('ops must be a non-empty list');
        if (args.ops.length > 100) throw new Error('send at most 100 ops at once');
        const dryRun = args.dryRun === true;
        return hosts.with(dir, async host => {
          const state = await timelineState(dir, await host.snapshot());
          checkMerges(state.file, args.ops as unknown[], state.context);
          const { edits, changes } = applyTimelineOps(state.file, args.ops as unknown[], state.context);
          if (dryRun) return done([`Dry run: ${state.path} unchanged. These ${changes.length} change(s) would apply:`, ...changes], { dryRun: true, changes, edits });
          const result = await host.writeTimeline(edits);
          return done([`✓ Wrote ${state.path}: version ${result.version}${result.changed ? '' : ' (build unchanged)'}`, ...changes], { changes, ...result });
        });
      },
    },
    {
      name: 'read_guide', title: 'Read the Mografy guide',
      description: 'Read the Mografy Skill (hard rules, quality floor, which reference to read for which job) or one of its references, such as references/scene-authoring.md. Read SKILL.md before writing or changing a scene when the Skill is not installed.',
      inputSchema: { type: 'object', properties: { topic: { type: 'string', description: 'SKILL.md (default) or a reference such as references/scene-authoring.md, layers or video (simple video editing).' } } },
      annotations: { readOnlyHint: true },
      async run(args) {
        const files = guideFiles();
        const topic = str(args, 'topic') ?? 'SKILL.md';
        const key = files[topic] !== undefined ? topic : files[`references/${topic}`] !== undefined ? `references/${topic}` : files[`references/${topic}.md`] !== undefined ? `references/${topic}.md` : undefined;
        if (!key) throw new Error(`Unknown topic ${topic}. Topics: ${Object.keys(files).join(', ')}`);
        const others = key === 'SKILL.md' ? `\n\n---\nReferences (read with read_guide): ${Object.keys(files).filter(f => f !== 'SKILL.md').join(', ')}` : '';
        return done([files[key]! + others]);
      },
    },
  ];
}
