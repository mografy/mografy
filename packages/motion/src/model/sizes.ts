// Canvas sizes offered when a file is created, in the inspector and when exporting.
export interface SizePreset { id: string; group: 'video' | 'app'; name: string; ratio: string; w: number; h: number; use: string }

export const SIZE_PRESETS: SizePreset[] = [
  { id: 'landscape', group: 'video', name: 'Landscape', ratio: '16:9', w: 1920, h: 1080, use: 'YouTube, slides, websites' },
  { id: 'vertical', group: 'video', name: 'Vertical', ratio: '9:16', w: 1080, h: 1920, use: 'Reels, Shorts, TikTok, Stories' },
  { id: 'square', group: 'video', name: 'Square', ratio: '1:1', w: 1080, h: 1080, use: 'Feed posts' },
  { id: 'portrait', group: 'video', name: 'Portrait', ratio: '4:5', w: 1080, h: 1350, use: 'Instagram feed' },
  { id: 'uhd', group: 'video', name: '4K', ratio: '16:9', w: 3840, h: 2160, use: 'Large screens' },
  { id: 'app-square', group: 'app', name: 'Square', ratio: '1:1', w: 375, h: 375, use: 'Celebrations, badges' },
  { id: 'app-phone', group: 'app', name: 'Phone', ratio: '9:19.5', w: 390, h: 844, use: 'Full-screen moments' },
  { id: 'app-effect', group: 'app', name: 'Effect', ratio: '9:16', w: 750, h: 1334, use: 'Gifts, full-screen effects' },
  { id: 'app-banner', group: 'app', name: 'Banner', ratio: '5:2', w: 750, h: 300, use: 'Toasts, banners' },
  { id: 'app-icon', group: 'app', name: 'Icon', ratio: '1:1', w: 200, h: 200, use: 'Buttons, loaders' },
];

export const MIN_SIDE = 16, MAX_SIDE = 4096;
export const clampSide = (v: number) => Math.min(MAX_SIDE, Math.max(MIN_SIDE, Math.round(v) || MIN_SIDE));
export const presetFor = (w: number, h: number) => SIZE_PRESETS.find(p => p.w === w && p.h === h);

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
const COMMON: [number, number][] = [[16, 9], [9, 16], [1, 1], [4, 5], [5, 4], [4, 3], [3, 4], [3, 2], [2, 3], [21, 9], [2, 1], [1, 2], [5, 2]];
/** "16:9" for exact and near-exact common ratios, otherwise the reduced ratio or a decimal one. */
export function ratioLabel(w: number, h: number): string {
  if (!(w > 0 && h > 0)) return '';
  for (const [a, b] of COMMON) if (Math.abs(w / h - a / b) < 0.004) return `${a}:${b}`;
  const g = gcd(Math.round(w), Math.round(h)), a = Math.round(w) / g, b = Math.round(h) / g;
  if (a <= 32 && b <= 32) return `${a}:${b}`;
  return w >= h ? `${+(w / h).toFixed(2)}:1` : `1:${+(h / w).toFixed(2)}`;
}
export const orientation = (w: number, h: number) => (w === h ? 'Square' : w > h ? 'Landscape' : 'Portrait');
