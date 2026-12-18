// The film is its table and content, both in content.ts. Change the content; the shots come from Mografy (@mografy/runtime/launch).
import { launchFilm } from '@mografy/runtime/launch';
import { content, TABLE } from './content.js';

export const { meta, params, setup, renderFrame } = launchFilm(TABLE, content);
