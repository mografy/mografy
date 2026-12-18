// The film is a blueprint filled with content.ts. Change the content; the shots come from Mografy (@mografy/runtime/launch).
import { launchFilm, APP } from '@mografy/runtime/launch';
import { content } from './content.js';

export const { meta, params, setup, renderFrame } = launchFilm(APP, content);
