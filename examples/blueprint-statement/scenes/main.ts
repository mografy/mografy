// The film is its blueprint (blueprints.ts) filled with content.ts. Change the content; leave this file and the kit alone.
import { launchFilm } from './shots.js';
import { STATEMENT } from './blueprints.js';
import { content } from './content.js';

export const { meta, params, setup, renderFrame } = launchFilm(STATEMENT, content);
