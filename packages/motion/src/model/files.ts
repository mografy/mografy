// File naming shared by the browser and the server.
import { FILE_EXT, LEGACY_EXT } from './types.ts';

export { FILE_EXT, LEGACY_EXT };

/** Drops our extension (new or old) or .json from a file name. */
export function stripExt(name: string): string {
  return name.replace(/(\.motion)?\.mografy$|\.json$/i, '');
}

/** File stems come from user-typed names: keep letters of any script, drop path characters. */
export function safeStem(name: string): string {
  const s = name.normalize('NFC').replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().replace(/^\.+/, '').slice(0, 80);
  return s || 'Untitled';
}
