// The tools `mografy mcp` offers. Each does what the matching CLI command does, through the same Project or player,
// and answers with text for the model plus structured content for clients that read it.
import { spawn } from 'node:child_process';
import { readdir, readFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import {
  EXPORT_PRESETS, EXPORT_SIZES, aspectRatioSchema, MP4_PORTRAIT_SIZES, exportFormatSchema, exportPresetSchema, frameCostReport, gateRefusal, isVideoFormat,
  launchIssues, rhythmIssues, sharedSkillFiles, shotIssues, shotLabelIssues, smoothnessReport, storyIssues, tempoIssues,
  applyTimelineOps, captionStyleOf, clipEnd, mediaKind, normalizeTimeline, sortTracks,
} from '@mografy/core';
import type { ExportRequest, Snapshot, TimelineContext } from '@mografy/core';
import { videoDuration } from '@mografy/render';
import { createInLibrary, findServer, importAsset, installation, listProjects } from '@mografy/server';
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

const PROJECT = { type: 'string', description: 'Folder or project name; default: current.' };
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
  if (!component) warnings.push(...shotLabelIssues(meta), ...rhythmIssues(meta), ...storyIssues(meta), ...launchIssues(meta));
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

/** Core ops the editor no longer has: segments (分段) and folding rows out of the list (從清單收起, shy). Old files keep the fields. */
const REMOVED = (op: string) => op.startsWith('segment_') ? 'segments (分段) were removed from Mografy. Layers stay one row each; old segments in the file are ignored.'
  : op === 'shy_set' ? 'folding rows out of the list (從清單收起) was removed from the editor; every row shows.' : undefined;
/** Op names timeline_edit takes: core's ops without the removed ones. */

/** Refuses removed ops before core sees them, so nothing is written. */
export function refuseRemovedOps(ops: readonly unknown[]) {
  ops.forEach((raw, i) => {
    const op = (raw as { op?: unknown } | null)?.op;
    const why = typeof op === 'string' ? REMOVED(op) : undefined;
    if (why) throw new Error(`Op ${i + 1}: ${op} is gone: ${why}`);
  });
}

function describeTimeline(state: Awaited<ReturnType<typeof timelineState>>) {
  const { file, context } = state;
  const media = normalizeTimeline(file);
  const tracks = sortTracks(media.tracks ?? []);
  const animTrack = tracks.find(t => t.kind === 'anim')?.id ?? 'anim';
  const video = media.video ?? [], audio = media.audio ?? [];
  const lines = [`Timeline file: ${state.path}${state.duration !== undefined ? ` · film ${sec(state.duration)}` : ''}${state.error ? ` · ! scene error: ${state.error}` : ''}`];
  lines.push('', `Tracks (top first)${tracks.length ? '' : ': none stored'}`);
  tracks.forEach(t => lines.push(`${t.id} ${t.kind} "${t.name}"${['hidden', 'muted', 'locked'].filter(k => t[k as 'hidden']).map(k => ` ${k}`).join('')}${t.layout ? ` layout ${t.layout}` : ''}${t.under ? ` under: ${t.under.length ? t.under.join(', ') : '(none)'}` : ''}`));
  const shots = context.shots ?? [];
  lines.push('', `Shots (${shots.length}${Array.isArray((file as { shots?: unknown } | null)?.shots) ? '; ends edited' : ''})`);
  shots.forEach((s, i) => lines.push(`${i}. ${s.title ?? `S${String(i + 1).padStart(2, '0')}`} ${sec(i ? shots[i - 1]!.end : 0)}–${sec(s.end)}`));
  if (context.sequence) lines.push('(the layers are these shots)');
  const transitions = state.transitions;
  lines.push('', `Transitions (${transitions.length}; read only)`);
  transitions.forEach(t => lines.push(`${t.name ? `"${t.name}" ` : ''}${sec(t.start)}–${sec(t.end)}`));
  lines.push('', `Layers (${context.layers.length}, track ${animTrack})`);
  context.layers.forEach(l => lines.push(`${l.id} "${l.name ?? l.id}" ${sec(l.in)}–${sec(l.out)}${l.locked ? ' locked' : ''}`));
  const parts = media.parts ?? [];
  if (parts.length) lines.push('', `Parts (${parts.length})`);
  parts.forEach(p => lines.push(`${p.id} ${p.component} "${p.name}" ${sec(p.in)}–${sec(p.out)}`));
  const captions = media.captions ?? [], style = captionStyleOf(media.captionStyle);
  lines.push('', `Subtitles (${captions.length}; ${style.position}, ${style.size}, ${style.background ? 'band' : 'outline'}, ${style.lines} line${style.lines === 1 ? '' : 's'})`);
  captions.forEach(c => lines.push(`${c.id} ${sec(c.in)}–${sec(c.out)} ${JSON.stringify(c.text)}`));
  if (video.length) lines.push('', `Video clips (${video.length})`);
  [...video].sort((a, b) => a.track.localeCompare(b.track) || a.start - b.start).forEach(c =>
    lines.push(`${c.id} ${c.file} [${sec(c.from)}–${sec(c.to)}] at ${sec(c.start)}–${sec(clipEnd(c))} ${c.track} vol ${c.volume}`));
  if (audio.length) lines.push('', `Audio clips (${audio.length})`);
  [...audio].sort((a, b) => a.track.localeCompare(b.track) || a.start - b.start).forEach(c =>
    lines.push(`${c.id} ${c.file} [${sec(c.from)}–${sec(c.to)}] at ${sec(c.start)}–${sec(clipEnd(c))} ${c.track} vol ${c.volume}`));
  lines.push('', `Media in assets/ (${context.media.length})`);
  context.media.forEach(m => lines.push(`${m.file} ${m.kind}${m.duration !== undefined ? ` ${sec(m.duration)}` : m.kind === 'video' ? ' (length unknown: pass `to`)' : ''}`));
  const end = Math.max(state.duration ?? 0, ...video.map(clipEnd), ...audio.map(clipEnd));
  lines.push('', `Total: ${sec(end)}`);
  return { lines, structured: { file: state.path, duration: end, filmDuration: state.duration, layers: context.layers.map(l => ({ ...l, track: animTrack })), video, audio, captions, captionStyle: style, transitions, tracks, parts, shots, media: context.media } };
}

const guideFiles = () => sharedSkillFiles().mografy as Record<string, string>;
/** Former reference names, so an agent that remembers one still lands on its new home. */
const GUIDE_ALIASES: Record<string, string> = {
  video: 'editing', storyboard: 'film', 'film-architecture': 'film', 'motion-design': 'film', 'animation-principles': 'taste',
};
/** The lines under the first heading that contains `query` (any level), up to the next heading of the same or a higher level. */
export function guideSection(markdown: string, query: string, file = 'guide') {
  const lines = markdown.split('\n'), q = query.toLowerCase();
  const start = lines.findIndex(line => /^#{1,6} /.test(line) && line.toLowerCase().includes(q));
  if (start < 0) throw new Error(`No section "${query}" in ${file}. Headings: ${lines.filter(l => /^#{1,3} /.test(l)).map(l => l.replace(/^#+ /, '')).join(' · ')}`);
  const level = lines[start]!.match(/^#+/)![0].length;
  const end = lines.findIndex((line, i) => i > start && new RegExp(`^#{1,${level}} `).test(line));
  return lines.slice(start, end < 0 ? undefined : end).join('\n').trim();
}

export function tools(hosts: Hosts): Tool[] {
  return [
    {
      name: 'list_projects', title: 'List projects',
      description: 'List projects (workspace projects/, showcase/, examples/ and recent ones); pass a dir or folder name as `project` elsewhere.',
      inputSchema: { type: 'object', properties: { include_builtin: { type: 'boolean', description: 'Include the 16 built-in component projects.' } } },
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
      description: 'Build the project and describe it: size, length, shots, tempo, sources, params, settings, last error, player.',
      inputSchema: { type: 'object', properties: { project: PROJECT } },
      annotations: { readOnlyHint: true },
      async run(args) {
        const dir = await hosts.resolve(args.project);
        return hosts.with(dir, async host => {
          const info = { ...describeSnapshot(await host.snapshot()), player: host.via === 'player' ? host.url : undefined };
          return done([JSON.stringify(info)], info);
        });
      },
    },
    {
      name: 'check', title: 'Check',
      description: 'mografy check: compile, trial-render, shots, tempo, frame cost, style.md; motion: true also scans for jumps and hard starts/stops. Fix every warning.',
      inputSchema: { type: 'object', properties: { project: PROJECT, motion: { type: 'boolean', description: 'Also run the motion scan.' } } },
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
      description: 'One frame as a PNG at `time` seconds: "output" as exported (default), "raw" the scene alone.',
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
      description: 'mografy review: stills for review.times and a strip per review.transitions window in renders/, returned as images. Look at every one.',
      inputSchema: { type: 'object', properties: { project: PROJECT, images: { type: 'boolean', description: 'Return the PNGs inline (default true).' } } },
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
      description: 'The scene entry and every source file of the current build.',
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
      description: 'Replace whole source files (project-relative); written only if they compile and trial-render, else nothing changes. Never scenes/timeline.json or mografy.json.',
      inputSchema: { type: 'object', properties: { project: PROJECT, files: { type: 'object', additionalProperties: { type: 'string' }, description: 'Path → complete new contents.' } }, required: ['files'] },
      annotations: { destructiveHint: true },
      async run(args) {
        const dir = await hosts.resolve(args.project);
        const files = args.files;
        if (!files || typeof files !== 'object' || Array.isArray(files) || Object.values(files).some(v => typeof v !== 'string')) throw new Error('files must map paths to file contents');
        return hosts.with(dir, async host => {
          const result = await host.writeSource(files as Record<string, string>);
          return done([`✓ Wrote ${Object.keys(files).join(', ')}: version ${result.version}${result.changed ? '' : ' (build unchanged)'}. Keep only what the film uses; run check.`, ...(result.issues.length ? [`! Parameter issues: ${JSON.stringify(result.issues)}`] : [])], { ...result });
        });
      },
    },
    {
      name: 'create_project', title: 'Create project',
      description: 'New project in the workspace projects/ (scenes/main.ts, mografy.json, a font); returns its dir. Make it after the board is approved.',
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
      description: 'Show the project in the player (mografy dev), switching an open one or starting one; returns the URL.',
      inputSchema: { type: 'object', properties: { project: PROJECT, browser: { type: 'boolean', description: 'Open it in the browser (default true).' } } },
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
      description: 'mografy export to renders/, waiting for it; only when the person asks for a file. Cancelling the call cancels it.',
      inputSchema: {
        type: 'object', properties: {
          project: PROJECT,
          format: { type: 'string', enum: exportFormatSchema.options, description: 'Default mp4; mov is ProRes.' },
          preset: { type: 'string', enum: exportPresetSchema.options, description: 'share H.264, high H.265 10-bit, fast hardware, master ProRes.' },
          output: { type: 'string', description: 'File name, or a path inside renders/.' },
          orientation: { type: 'string', enum: ['landscape', 'portrait'], description: 'Video at 16:9 or 9:16, fitting the whole scene.' },
          resolution: { type: 'string', enum: ['720p', '1080p'] },
          codec: { type: 'string', enum: ['h265', 'h264'], description: 'MP4 codec.' },
          editable: { type: 'boolean', description: 'format mografy: editable Motion layers with keyframes (slower).' },
        },
      },
      annotations: { destructiveHint: true },
      async run(args, context) {
        const dir = await hosts.resolve(args.project);
        const request = exportRequest(args);
        return hosts.with(dir, async host => {
          const gates = request.format === 'mografy' ? undefined : await host.gates();
          if (gates?.failures.length) throw new Error(gateRefusal(gates.failures));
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
      name: 'asset_import', title: 'Import a video or sound',
      description: 'Copy a video or sound the film will use into assets/ (other videos become H.264 MP4; never overwrites); returns path, kind, length. Places nothing.',
      inputSchema: {
        type: 'object', properties: {
          project: PROJECT,
          path: { type: 'string', description: 'Absolute path.' },
          name: { type: 'string', description: 'Name in assets/ (default the source name).' },
        },
        required: ['path'],
      },
      async run(args) {
        const dir = await hosts.resolve(args.project);
        const source = str(args, 'path');
        if (!source) throw new Error('path is required');
        const result = await importAsset(dir, source, str(args, 'name'));
        return done([`✓ Imported ${result.path} (${result.kind}${result.duration !== undefined ? `, ${sec(result.duration)}` : ''}). Place it with timeline_edit ${result.kind}_add {file: "${result.path}", start}.`], result);
      },
    },
    {
      name: 'timeline_read', title: 'Read the timeline',
      description: 'Tracks, shots, transitions, layers, parts, subtitles, clips, media in assets/ and length, with the ids timeline_edit takes.',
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
        'Edit scenes/timeline.json in one all-or-nothing write (one undo step; dryRun reports the changes). Seconds; ids from timeline_read. Details: read_guide editing.',
        'shot_set {index, end} · part_delete {id, confirm} · caption_add {text, in, out} (one per subtitle, all in one call; inside one shot; from written words, never transcribed) · caption_set {id, text?, in?, out?} · caption_split {id, at, text?} · caption_delete {id} · caption_style {position?, background?, lines?} ·',
        'video_add {file, start, from?, to?, volume?, track?} · video_split {id, at} · video_move {id, start} · video_trim {id, edge: in|out, to} · video_delete {id, ripple?} · video_volume {id, volume} · audio_* (the same, plus audio_move track?) ·',
        'track_add {kind, name?} · track_delete {id, confirm?} · track_reorder {id, index} · track_set {id, hidden?, muted?, locked?, layout?, under?}.',
        'You cannot see or hear footage: cuts need the person\'s yes on the dryRun lines.',
      ].join(' '),
      inputSchema: {
        type: 'object', properties: {
          project: PROJECT,
          ops: { type: 'array', minItems: 1, maxItems: 100, description: 'Applied in order.', items: { type: 'object', properties: { op: { type: 'string' } }, required: ['op'] } },
          dryRun: { type: 'boolean', description: 'Report the changes without writing.' },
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
          refuseRemovedOps(args.ops as unknown[]);
          const { edits, changes } = applyTimelineOps(state.file, args.ops as unknown[], state.context);
          const cuts = (args.ops as { op?: unknown }[]).some(o => typeof o?.op === 'string' && /^(video|audio)_(split|trim|delete|move)$|^track_(delete|reorder)$/.test(o.op));
          if (dryRun) return done([`Dry run: ${state.path} unchanged. ${changes.length} change(s):`, ...changes, ...(cuts ? ['Cuts: show these lines and apply only after the person\'s yes (editing.md ②).'] : [])], { dryRun: true, changes, edits });
          const result = await host.writeTimeline(edits);
          return done([`✓ Wrote ${state.path}: version ${result.version}${result.changed ? '' : ' (build unchanged)'}`, ...changes], { changes, ...result });
        });
      },
    },
    {
      name: 'read_guide', title: 'Read the Mografy guide',
      description: 'The Mografy Skill (SKILL.md) or a reference; `section` returns one heading. Read each once; fetch a section when a detail slips.',
      inputSchema: { type: 'object', properties: {
        topic: { type: 'string', description: 'SKILL.md (default) or a reference: taste, film, review, editing, layers, scene-authoring, …' },
        section: { type: 'string', description: 'Only the part under the first heading containing this text.' },
      } },
      annotations: { readOnlyHint: true },
      async run(args) {
        const files = guideFiles();
        const asked = str(args, 'topic') ?? 'SKILL.md';
        const topic = GUIDE_ALIASES[asked.replace(/^references\//, '').replace(/\.md$/, '')] ?? asked;
        const key = files[topic] !== undefined ? topic : files[`references/${topic}`] !== undefined ? `references/${topic}` : files[`references/${topic}.md`] !== undefined ? `references/${topic}.md` : undefined;
        if (!key) throw new Error(`Unknown topic ${asked}. Topics: ${Object.keys(files).join(', ')}`);
        const section = str(args, 'section');
        if (section) return done([guideSection(files[key]!, section, key)]);
        const others = key === 'SKILL.md' ? `\n\n---\nReferences: ${Object.keys(files).filter(f => f.startsWith('references/')).map(f => f.slice(11, -3)).join(', ')}` : '';
        return done([files[key]! + others]);
      },
    },
  ];
}
