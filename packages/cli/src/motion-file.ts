// `mografy dev|check|review|export <file.mografy>`: a Mografy Motion file is a mografy.json with `motion`, so it
// opens as a film. The file is copied into a project folder in the library (named after it) and refreshed from the
// file every time it is opened this way; renders and review sheets land in that folder, not next to the file.
import { existsSync, statSync } from 'node:fs';
import { mkdir, readFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { atomicWrite, libraryDir } from '@mografy/server';
import { readMotion, writeMotion } from '@mografy/motion';

export const isMotionFileArg = (arg: string) => /\.mografy$/i.test(arg) && existsSync(arg) && statSync(arg).isFile();

const slug = (s: string) => s.normalize('NFC').trim().replace(/[\\/:*?"<>|\s]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'motion';

/** The project folder for a .mografy file, created or refreshed from it. */
export async function motionProject(file: string): Promise<string> {
  let raw: unknown;
  try { raw = JSON.parse(await readFile(file, 'utf8')); } catch { throw new Error(`${file} is not a valid .mografy file (not JSON).`); }
  // Files from before the mografy.json shape are converted on the way in; the .mografy file itself is not changed.
  const manifest = writeMotion(readMotion(raw));
  const base = join(libraryDir(), slug(basename(file).replace(/\.mografy$/i, '')));
  let dir = base;
  for (let n = 2; existsSync(join(dir, 'mografy.json')); n++) {
    const current = JSON.parse(await readFile(join(dir, 'mografy.json'), 'utf8')) as { motion?: unknown };
    if (current.motion !== undefined) break;
    dir = `${base}-${n}`;
  }
  await mkdir(dir, { recursive: true });
  await atomicWrite(join(dir, 'mografy.json'), JSON.stringify(manifest, null, 2) + '\n');
  return dir;
}
