// `mografy --help`.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { installation } from '@mografy/server';

/** The installation's version: the `mografy` package's, or the checkout's root package.json. */
export const VERSION: string = (() => {
  try { return (JSON.parse(readFileSync(join(installation.root, 'package.json'), 'utf8')) as { version: string }).version; }
  catch { return '0.1.0'; }
})();

/** Help text, grouped by what the user is doing. Brand colour only on an interactive terminal. */
export function helpText(color: boolean) {
  const paint = (code: string) => (text: string) => color ? `\x1b[${code}m${text}\x1b[0m` : text;
  const teal = paint('38;2;18;181;165'), bold = paint('1'), dim = paint('2');
  const row = (command: string, description: string) => command.length < 37
    ? `    ${command.padEnd(37)}${dim(description)}`
    : `    ${command}\n    ${''.padEnd(37)}${dim(description)}`;
  const section = (title: string, rows: string[]) => `  ${bold(title)}\n${rows.join('\n')}`;
  return [
    `  ${teal('●')} ${bold('Mografy')} ${dim(VERSION)}\n  ${dim('Local Canvas animation for Claude Code and Codex. Claude creates. Mografy shows.')}`,
    section('Start', [
      row('npx mografy@latest init [folder]', 'New workspace in ./mografy (or [folder]): projects/, examples/, templates/ and its own Mografy'),
      row('npx mografy init projects/<name>', 'Inside a workspace: a new project in projects/'),
      row('npx mografy dev', 'Inside the workspace (cd mografy): open the player'),
      row('npx mografy@latest init', 'Inside the workspace: update its Mografy and templates'),
      row('mografy dev', 'Open the player: built-in animations and your projects'),
      row('mografy dev <project>', 'Open a project in the player'),
    ]),
    section('Skill', [
      row('npx skills add mografy/mografy', 'Install the Skill in this folder (add -g for every folder); init does not install it'),
      row('.claude/skills/mografy, .agents/skills/mografy', 'Where it goes: Claude Code, Codex and other agents read it there'),
      row('mografy mcp', 'MCP clients read the same Skill with the read_guide tool'),
    ]),
    section('Review and export', [
      row('mografy check <project>', 'Compile and trial-render in Chromium'),
      row('mografy check --motion <project>', 'Also find jumps, hard starts and hard stops'),
      row('mografy review <project>', 'Create visual-review sheets in renders/'),
      row('mografy export <project>', 'Export MP4, WebM, Lottie or SVGA'),
      row('mografy export <project> <project>...', 'Batch export: each project in turn, same options'),
      row('mografy export <project> --format mografy', 'One .mografy file for Mografy Motion: each timeline layer becomes a Motion layer, with fonts and music (short: mografy pack)'),
      row('mografy export <project> --format mografy --editable', 'The same file with the film turned into editable Motion layers and keyframes; pictures, filters and particles stay film layers'),
      row('mografy export --all [folder]', 'Batch export every project in the folder (default: projects folder)'),
    ]),
    section('Add', [
      row('mografy add', 'List the reference films, helpers and templates you can add'),
      row('mografy add examples/ <film>', 'Download a reference film into examples/ (Stage films, mografy-intro)'),
      row('mografy add showcase/ <film>', 'Download a showcase film into showcase/'),
      row('mografy add projects/ <film>', 'Copy a film into projects/ to build on'),
      row('mografy add templates/ <template...>', 'Install Mografy Templates into templates/'),
      row('mografy add <helper...> [project]', 'Add helpers to a project: cinema, cjk, three, d3, p5, glass, music, walkthrough, stage'),
      row('mografy add <template...> <project>', 'Copy templates into a project, or start one: hooks, captions, screens, end cards'),
      row('', '--force replaces helper and template files you changed'),
    ]),
    section('Manage', [
      row('mografy stop [project]', "Stop a project's player"),
      row('mografy update [--check]', 'Update Mografy, or only check for updates'),
      row('mografy setup [ffmpeg|chromium]', 'Download FFmpeg and the Chromium shell now, not on first use'),
      row('mografy setup --check', 'Show which FFmpeg and Chromium exports use'),
      row('mografy mcp', 'Local MCP server on stdio: check, frames, review, export for MCP clients'),
    ]),
    section('Export options', [
      row('--format <mp4|webm|mov|lottie|svga|mografy>', 'Output format (default: mp4); mov is ProRes, mografy opens in Mografy Motion'),
      row('--preset <share|high|fast|master>', 'share: H.264, plays everywhere · high: H.265 10-bit · fast: hardware H.265 · master: ProRes MOV'),
      row('-o, --output <file>', 'File name, or a path inside renders/'),
      row('--orientation <landscape|portrait>', 'MP4/WebM/MOV at 16:9 or 9:16, fitting the whole scene'),
      row('--despite-gates', 'Export a launch film although a check fails (only when you want the file as it is)'),
      row('--codec <h265|h264>', 'MP4 video codec (default: h265, about half the size; h264 plays everywhere)'),
      row('--resolution <720p|1080p>', 'MP4/WebM/MOV size (default with orientation: 720p)'),
      row('--workers <1-8|auto>', 'Frames drawn in parallel; 1 uses the least memory (about 1.3 GB each at 1080p)'),
      row('--cancel', "Cancel the project's current export"),
    ]),
    section('Player and review options', [
      row('--port <port>', 'Player port (default: 4173, then the next free port)'),
      row('--no-open', 'Start the player without opening a browser'),
      row('--video <file>', 'Video to compare against during review'),
    ]),
    `  ${teal('→')} ${dim('New animation: describe it to Claude Code or Codex in this folder.')}\n    ${dim('The agent creates the project and the player switches to it.')}`,
  ].join('\n\n');
}

export const HELP = helpText(false);
