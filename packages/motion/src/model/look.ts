// The film look's numbers, kept apart from the renderer so the file format can read them without pulling in
// the post-processing code (a Mografy scene bundle only has the runtime's scene half).
import { paintColor } from './paint.ts';
import { parseColor } from './color.ts';

export type MixingSpace = 'srgb' | 'linear';
export interface FilmLook {
  /** Samples mixed per output frame; 1 turns motion blur off. */
  samples: number;
  /** Shutter angle in degrees (360: the samples span the whole frame interval). */
  shutter: number;
  mixing: MixingSpace;
  glow: number;
  grain: number;
  dither: boolean;
  /** Mix only the first and last sample when a frame barely changes. */
  adaptive: boolean;
  seed: number;
}

/** Mografy's own render defaults (mografy.json `render`), so a Motion export matches a Mografy film. */
export const FILM_LOOK: FilmLook = { samples: 4, shutter: 360, mixing: 'srgb', glow: 0.12, grain: 0.008, dither: false, adaptive: false, seed: 1 };
/** No blur, glow or grain: the drawing exactly as it is (transparent exports, previews of single frames). */
export const PLAIN_LOOK: FilmLook = { ...FILM_LOOK, samples: 1, glow: 0, grain: 0 };

/** Glow brightens what is already bright, so on a light background it would wash the picture out to white. */
export function autoGlow(background: string): number {
  if (!background || background === 'transparent') return FILM_LOOK.glow;
  const [r, g, b] = parseColor(paintColor(background));
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return lum > 0.45 ? 0 : FILM_LOOK.glow;
}
