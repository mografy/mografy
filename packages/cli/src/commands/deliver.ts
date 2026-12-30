// `mografy deliver`: the film as files for a web page, through the running player when there is one.
import { realpath } from 'node:fs/promises';
import { resolve } from 'node:path';
import { readApiResponse, sendApi } from '@mografy/core';
import type { DeliveryNote, DeliveryResult } from '@mografy/core';
import { Project, findServer } from '@mografy/server';
import { displayPath, requireProject } from '../paths.js';

const NOTES: Record<DeliveryNote, string> = {
  older: 'The film has an error right now, so this is its last working version. Fix it and deliver again.',
  music: 'The page plays the film without sound: its music and sound clips are left out. Export MP4 for a version with sound.',
  effects: 'Glow, grain and motion blur belong to exported videos; the page shows the film as the player does.',
  fonts: 'Some letters are in none of the project\'s fonts, so each device draws them with a font of its own. Add a font that has them to assets/ and mografy.json to make them look the same everywhere.',
  heavy: 'The script is large, so a phone will wait for it. Smaller pictures or models make it lighter; an MP4 is the other way.',
};
const size = (bytes: number) => bytes < 1048576 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1048576).toFixed(1)} MB`;

function print(made: DeliveryResult) {
  console.log(`✓ Ready for a web page: ${displayPath(made.folder)}`);
  console.log(`  ${made.files.script}  the film (${size(made.size)}, ${size(made.gzip)} when a web server compresses it)`);
  console.log(`  ${made.files.page}  a finished page with the film: double-click it, or publish the whole folder`);
  console.log(`\nFor your own page, put ${made.files.script} next to it and paste these two lines:\n`);
  console.log(made.code.split('\n').map(line => `  ${line}`).join('\n'));
  for (const note of made.notes) console.log(`\n! ${NOTES[note]}`);
}

export async function deliverProject(dir: string) {
  await requireProject(dir);
  console.log(`Preparing ${displayPath(dir)} for a web page…`);
  const running = await findServer(dir);
  if (running) {
    const response = await sendApi(running.url, 'deliver', 'POST', undefined, await realpath(resolve(dir)));
    // 409: the player switched to another project just now. 404: it is an older player without this. Work directly then.
    if (response.status !== 409 && response.status !== 404) { print(await readApiResponse<DeliveryResult>(response)); return; }
  }
  const project = await Project.open(dir);
  try { print(await project.deliver()); }
  finally { await project.close(); }
}
