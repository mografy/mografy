// Shapes shared by the server, player, and CLI (types only).
import type { ExportFormat, ParameterDefinitions, ParameterIssue, SceneMeta, SceneProject } from './index.js';

export interface SceneInfo {
  version: string; meta: SceneMeta; params: ParameterDefinitions;
  /** Project-relative source files in this build. */
  sources: string[]; publishedAt: string;
  /** The version without the editor's subtitles: equal for two builds that differ only in subtitles. */
  look?: string | undefined;
  /** What published it: startup, a file change, or a verified HTTP source update. */
  reason: 'startup' | 'watch' | 'update';
}
/** What frames cost to draw, measured by `mografy check` in Chromium at the project's own size. */
export interface FrameCost {
  width: number; height: number; canvas: 'cpu' | 'gpu';
  /** Frames measured, spread over the whole duration. */
  frames: number;
  medianMs: number;
  /** The slowest measured frames, slowest first. */
  slowest: { time: number; ms: number }[];
  /** Most filters set on the frame context in one frame, and when. */
  maxFilters: { time: number; count: number };
  /** Canvases created while re-drawing frames that were already drawn once (should be 0). */
  canvasesPerFrame: number;
}
export interface SceneError { message: string; reason: 'startup' | 'watch'; at: string }
export interface RenderStatus {
  id: string; format: ExportFormat; state: 'running' | 'done' | 'failed' | 'cancelled'; stage: 'download' | 'capture' | 'encode' | 'package' | 'done';
  done: number; total: number; version: string; output: string; error?: string | undefined;
  /** The job is still cleaning up and cannot be replaced yet. */
  cancelling?: boolean | undefined;
  startedAt: string; finishedAt?: string | undefined;
  /** Video exports: the encoder that wrote the file (e.g. `libx265`, `hevc_nvenc`) and why it differs from the request. */
  encoder?: string | undefined; note?: string | undefined;
  /** A launch film's file that is too heavy to play smoothly (`weightGate`): its megabits a second. */
  heavy?: number | undefined;
}
export interface PlayerState { playhead: number }
export interface Snapshot {
  sequence: number; url: string; projectDir: string;
  /** Hash of mografy.json as last read or written. */
  revision: string;
  project: SceneProject | null;
  scene: SceneInfo | null;
  /** The shots with a keyframe version and whether the film plays them (scenes/keyframes.json); null: none yet. */
  keyframes: { on: boolean; shots: string[] } | null;
  /** Latest failed build; the player keeps showing `scene` meanwhile. */
  error: SceneError | null;
  /** Saved values dropped by the latest scene update. */
  issues: ParameterIssue[];
  state: PlayerState;
  render: RenderStatus | null;
  /** Content hash of the latest thumbnail; changes after the image is actually saved. */
  thumbnail?: string | null;
  /** No thumbnail of this version and manifest is saved yet: the player sends one (POST /thumb) when its film stands still. */
  thumbnailWanted?: boolean;
  /** One of the bundled component projects, which cannot be presented. */
  builtIn?: boolean;
  /** Where an MCP client should run Mografy for this project (the player's MCP settings). */
  mcp?: { folder: string; workspace: boolean; bin: string } | undefined;
  /** No project has been chosen yet: the player shows the workspace's start screen instead of this placeholder. */
  welcome?: boolean;
}
/** One project in the player's batch export queue. */
export interface QueueJob {
  id: string; dir: string; name: string;
  state: 'queued' | 'running' | 'done' | 'failed' | 'cancelled';
  format: ExportFormat;
  stage?: 'download' | 'capture' | 'encode' | 'package' | 'done' | undefined;
  done: number; total: number;
  output?: string | undefined; error?: string | undefined;
  startedAt?: string | undefined; finishedAt?: string | undefined;
}
export interface ExportQueueStatus { jobs: QueueJob[] }
export type ServerEvent =
  | { type: 'snapshot'; reason: string; clientId?: string | undefined; snapshot: Snapshot }
  | { type: 'queue'; queue: ExportQueueStatus }
  | { type: 'seek'; t: number; clientId?: string | undefined };
export interface ApiErrorBody { error: { code: string; message: string } }
export interface ProjectSummary {
  dir: string; name: string;
  /** component: bundled showcase; recent: opened before; library: user folder; example: bundled example; showcase: a film from the website's showcase (a workspace's showcase/); template: a film folder in a workspace's templates/. */
  kind: 'component' | 'recent' | 'library' | 'example' | 'showcase' | 'template';
  valid: boolean; updatedAt: string;
  /** mtime of .mografy/thumb.png, or null when there is no thumbnail yet. */
  thumb: number | null;
}
/** One template in the workspace's templates/ folder (templates/catalog.json). */
export interface TemplateSummary { id: string; name: string; category: string; aspect: string; summary: string; duration?: number | undefined }
/** The folders of an npx workspace (`npx mografy init`), when the player runs in one. */
export interface WorkspaceFolders { dir: string; projects: string; examples: string; templates: string; showcase: string }
export interface ProjectList {
  current: string | null; library: string; projects: ProjectSummary[];
  /** Set in a workspace: the sidebar always shows its projects/, examples/ and templates/ folders. */
  workspace?: WorkspaceFolders | null | undefined;
  templates?: TemplateSummary[] | undefined;
}

/** What is different on a web page, for the person to read; `older`: the scene has an error now, so this is its last working version; `music`: it starts silent; `standIns`: letters in none of its fonts come with a free one; `fonts`: some of those come from each device. */
export type DeliveryNote = 'older' | 'music' | 'standIns' | 'fonts' | 'heavy';
/** `mografy deliver`: the film as files for a web page. */
export interface DeliveryResult {
  /** The film's name in the tag, and its script's file name without `.js`. */
  name: string;
  /** The folder with both files, absolute and project-relative. */
  folder: string; path: string;
  /** The film, and a finished page with it. */
  files: { script: string; page: string };
  /** The lines to paste into another page. */
  code: string;
  notes: DeliveryNote[];
  /** Bytes of the script, and as a web server sends it (gzip). */
  size: number; gzip: number;
  width: number; height: number; duration: number;
}
