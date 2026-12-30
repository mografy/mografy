// `mografy open <link>`: takes the animation behind a one-time link from Mografy Motion and opens it as a film.
// The link is used up by the first download, so what came down is kept when the import does not work out.
import { mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { existsSync, realpathSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { WORKSPACE_FILE, workspaceDir } from '@mografy/server';
import { isMotionFileArg } from '../motion-file.js';
import { resolveProjectArg } from '../project-args.js';

const SITE = 'https://www.mografy.app';
const MAX_BYTES = 300 * 1024 * 1024;
const USAGE = 'Usage: mografy open <link>  (in Mografy Motion: Export, Open Source, copy the command). A .mografy file works too.';

/** The code in a Motion link. Only links to mografy.app count: the command never fetches from anywhere else. */
export function linkCode(value: string): string | undefined {
  return /^(?:https:\/\/)?(?:www\.)?mografy\.app\/o\/([A-Za-z0-9]{8,40})\/?$/.exec(value.trim())?.[1];
}

/** Where links are answered. MOGRAFY_SITE is for a site running on this computer, never another address. */
export function siteUrl(env: NodeJS.ProcessEnv = process.env): string {
  if (!env.MOGRAFY_SITE) return SITE;
  const url = new URL(env.MOGRAFY_SITE);
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) throw new Error('MOGRAFY_SITE can only be an address on this computer.');
  return url.origin;
}

/** The file's own name, without anything that could lead out of the folder it is written to. */
export function linkFileName(disposition: string | null): string {
  let name = '';
  const encoded = /filename\*\s*=\s*UTF-8''([^;]+)/i.exec(disposition ?? '')?.[1];
  if (encoded) try { name = decodeURIComponent(encoded.trim()); } catch { /* the plain name below */ }
  name ||= /filename\s*=\s*"?([^";]+)"?/i.exec(disposition ?? '')?.[1] ?? '';
  // Bytes, not letters, are what a file system counts: 60 Chinese characters are 180 of the 255 allowed.
  const plain = [...name.replace(/\.mografy$/i, '').replace(/[\p{Cc}\\/:*?"<>|]/gu, ' ').replace(/^[\s.]+|[\s.]+$/g, '')].slice(0, 60).join('');
  return `${plain || 'motion'}.mografy`;
}

async function limited(response: Response): Promise<Buffer> {
  const tooBig = () => new Error('The animation is larger than 300 MB. Download the source file in Mografy Motion and open that instead.');
  if (Number(response.headers.get('content-length')) > MAX_BYTES) throw tooBig();
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const part of response.body ?? []) { size += part.byteLength; if (size > MAX_BYTES) throw tooBig(); parts.push(part); }
  return Buffer.concat(parts);
}

/** Uses the link up and returns the file that was behind it. */
export async function downloadLink(code: string, site = siteUrl()): Promise<{ name: string; data: Buffer }> {
  let response: Response;
  try { response = await fetch(`${site}/o/${code}`, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(120_000) }); }
  catch { throw new Error('Could not reach mografy.app. Check the internet connection, then copy a new command in Mografy Motion.'); }
  if (response.status === 410 || response.status === 404) throw new Error('This link has been used or is older than 10 minutes. Copy a new command in Mografy Motion (Export, Open Source).');
  if (response.status === 429) throw new Error('Too many tries. Wait a minute, then run the same command again.');
  if (!response.ok) throw new Error(`mografy.app answered with an error (${response.status}). Copy a new command in Mografy Motion and try again.`);
  try { return { name: linkFileName(response.headers.get('content-disposition')), data: await limited(response) }; }
  catch (error) { throw error instanceof Error && error.message.startsWith('The animation') ? error : new Error('The download stopped halfway. Copy a new command in Mografy Motion and try again.'); }
}

/**
 * The command is often pasted into a new terminal, outside the workspace. The film then goes to the workspace the
 * person used last (each keeps a list of its projects under ~/.mografy), or the one `init` made in the current or home
 * folder, not to a second library.
 */
export async function findWorkspace(cwd = process.cwd(), home = homedir()): Promise<string | undefined> {
  const above = (dir: string): string | undefined => existsSync(join(dir, WORKSPACE_FILE)) ? dir : dirname(dir) === dir ? undefined : above(dirname(dir));
  const states = join(home, '.mografy', 'installations');
  const lists = await Promise.all((await readdir(states).catch(() => [])).map(async id => {
    const file = join(states, id, 'recent.json');
    try { return { at: (await stat(file)).mtimeMs, projects: (JSON.parse(await readFile(file, 'utf8')) as { projects?: unknown }).projects }; } catch { return { at: 0, projects: [] }; }
  }));
  const used = lists.sort((a, b) => b.at - a.at).flatMap(list => Array.isArray(list.projects) ? list.projects.filter((dir): dir is string => typeof dir === 'string').map(above) : []);
  const found = [...used, join(cwd, 'mografy'), join(home, 'mografy')].find(dir => dir && existsSync(join(dir, WORKSPACE_FILE)));
  return found && realpathSync(found);
}

/** The film for `mografy open <link or file>`. */
export async function openMotion(args: string[]): Promise<string> {
  const [arg] = args;
  if (!arg || args.length > 1) throw new Error(USAGE);
  const code = linkCode(arg);
  if (!code && !isMotionFileArg(arg)) throw new Error(/\.mografy$/i.test(arg) ? `${arg} was not found.` : `${arg} is not a Mografy Motion link.\n${USAGE}`);
  if (!process.env.MOGRAFY_HOME && !workspaceDir()) { const found = await findWorkspace(); if (found) process.env.MOGRAFY_WORKSPACE = found; }
  if (!code) return resolveProjectArg(arg);

  const { name, data } = await downloadLink(code), folder = await mkdtemp(join(tmpdir(), 'mografy-open-')), file = join(folder, name);
  await writeFile(file, data);
  let dir: string;
  try { dir = await resolveProjectArg(file); }
  catch (error) { throw new Error(`${error instanceof Error ? error.message : String(error)}\nThe downloaded file is kept in ${file}`); }
  await rm(folder, { recursive: true, force: true });
  return dir;
}
