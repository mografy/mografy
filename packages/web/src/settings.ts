// Viewer preferences from the settings panel (the gear): kept per browser, never written to the project.
import { createContext, useContext } from 'react';
import type { Lang } from './i18n.js';
import { readLocal, writeLocal } from './storage.js';

export interface Settings {
  lang: Lang;
  /** Snap layers, shots and transitions to beats, the playhead and edges while dragging. */
  snapping: boolean;
  /** Scroll a zoomed timeline to keep the playhead in view while playing. */
  follow: boolean;
  density: 'standard' | 'compact';
  /** Interface text size, 0.9–1.25. */
  textScale: number;
  /** How the transport shows time: timecode (mm:ss:ff), seconds or frame numbers. */
  timeFormat: 'timecode' | 'seconds' | 'frames';
  /** Loop playback when a project opens. */
  loop: boolean;
  /** Draw the music's beat and bar lines on the timeline. */
  beats: boolean;
  /** Calm the interface: no panel slides, fades or springs. */
  reduceMotion: boolean;
  /** Segments (分段): ⌘G merges the picked layers into one segment, a row of its own named after it; a click lists its layers, a
   * double-click opens it. Off: one row per layer, segments in the file are kept but not drawn. Stored as `segmentGroups` (the old `segments` key is ignored). */
  segmentGroups: boolean;
  /** The video track: import videos, place clips, cut, trim and set their volume; the player plays them under the film. */
  video: boolean;
  /** The left icon rail (media, segments, music, components, projects). Off: the projects panel as before. */
  rail: boolean;
  /** The rail's open tab, and whether its panel is open (⌘B). */
  railTab: RailTab;
  railOpen: boolean;
}
export const RAIL_TABS = ['media', 'segments', 'music', 'components', 'projects'] as const;
export type RailTab = typeof RAIL_TABS[number];
export const DEFAULT_SETTINGS: Omit<Settings, 'lang'> = { snapping: true, follow: true, density: 'standard', textScale: 1, timeFormat: 'timecode', loop: true, beats: true, reduceMotion: false, segmentGroups: true, video: true, rail: true, railTab: 'projects', railOpen: true };
export const TEXT_SCALES = [0.9, 1, 1.1, 1.25] as const;
const KEY = 'mografy.settings';

export function loadSettings(lang: Lang): Settings {
  const base: Settings = { lang, ...DEFAULT_SETTINGS };
  try {
    const saved = JSON.parse(readLocal(KEY) ?? 'null') as Partial<Settings> | null;
    if (!saved) return base;
    return {
      lang: saved.lang === 'zh' || saved.lang === 'en' ? saved.lang : lang,
      snapping: saved.snapping !== false, follow: saved.follow !== false,
      density: saved.density === 'compact' ? 'compact' : 'standard',
      textScale: TEXT_SCALES.includes(saved.textScale as typeof TEXT_SCALES[number]) ? saved.textScale! : 1,
      timeFormat: saved.timeFormat === 'seconds' || saved.timeFormat === 'frames' ? saved.timeFormat : 'timecode',
      loop: saved.loop !== false, beats: saved.beats !== false, reduceMotion: saved.reduceMotion === true, segmentGroups: saved.segmentGroups !== false, video: saved.video !== false,
      rail: saved.rail !== false, railTab: (RAIL_TABS as readonly unknown[]).includes(saved.railTab) && (saved.railTab !== 'segments' || saved.segmentGroups !== false) ? saved.railTab! : 'projects', railOpen: saved.railOpen !== false,
    };
  } catch { return base; }
}
export function saveSettings(settings: Settings) { writeLocal(KEY, JSON.stringify(settings)); }

export const SettingsContext = createContext<Settings>({ lang: 'en', ...DEFAULT_SETTINGS });
export const useSettings = () => useContext(SettingsContext);
