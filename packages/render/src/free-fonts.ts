// Free fonts (Google's Noto, SIL Open Font License) for letters a film draws without holding a font for them. Fonts of
// the computer it was made on may not be passed on, so a page gets these. Each file is downloaded the first time it is
// needed, checked, and kept beside Mografy's other downloads.
import { createHash, randomBytes } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { toolsDir } from './tools.js';

const SOURCE = 'https://raw.githubusercontent.com/google/fonts/d50d12f162efc7bde4ce60f64b03949c56c9f317/ofl';
const FILES = {
  NotoSans: ['notosans/NotoSans%5Bwdth,wght%5D.ttf', 'bfb7bb691513f12e734dc346c03a03f784912432d7e3fa8e56efcf906fe86b3d'],
  NotoSansTC: ['notosanstc/NotoSansTC%5Bwght%5D.ttf', '864727d210d54f2537bbe23b3a839436c3992af72de9322af5270897246bd44f'],
  NotoSansSC: ['notosanssc/NotoSansSC%5Bwght%5D.ttf', 'a3041811a78c361b1de50f953c805e0244951c21c5bd412f7232ef0d899af0da'],
  NotoSansJP: ['notosansjp/NotoSansJP%5Bwght%5D.ttf', 'c2f3b4d463500a2ddcd3849cded1fceeb9fd6d1c32e6cbecd568453ba50fc68f'],
  NotoSansKR: ['notosanskr/NotoSansKR%5Bwght%5D.ttf', '194018e6b2b293a7964f037b25c0249ce1418bc9ab3c971060a03aa57861e252'],
  NotoSerif: ['notoserif/NotoSerif%5Bwdth,wght%5D.ttf', '4d8e6761424656867019081a1a01336f3cb086982682698714054fc33f782713'],
  NotoSerifTC: ['notoseriftc/NotoSerifTC%5Bwght%5D.ttf', '0077e18f57c6908f4a000969880940bdb0dad057c0e8d98b49dc364c3d1b09c6'],
  NotoSerifSC: ['notoserifsc/NotoSerifSC%5Bwght%5D.ttf', '050080d9255a86808f2945bffac582b31ef32bc36411ce29563b4961670c66f9'],
  NotoSerifJP: ['notoserifjp/NotoSerifJP%5Bwght%5D.ttf', '2fd527ba12b6a44ec30d796d633360da0aeba6c5d4af1304ce12bb4dc15a7dfc'],
  NotoSerifKR: ['notoserifkr/NotoSerifKR%5Bwght%5D.ttf', '11f8d5de6f1b79195efba3828aaa2ec95c1178f5ae976fb23c8d53250a9938f3'],
  NotoSansMono: ['notosansmono/NotoSansMono%5Bwdth,wght%5D.ttf', '2cb2adb378a8f574213e23df697050b83c54c27df465a2015552740b2769a081'],
  NotoSansMath: ['notosansmath/NotoSansMath-Regular.ttf', '3f495fe933c06786e4d5f6d86b8ee70b6753a68ee3b9d87528726de0f6e2c47d'],
  NotoSansSymbols: ['notosanssymbols/NotoSansSymbols%5Bwght%5D.ttf', 'f7e7e04b4a24b6c78893d50cbfd2b2f6cae49617ab047bfef668d252adb128f7'],
  NotoSansSymbols2: ['notosanssymbols2/NotoSansSymbols2-Regular.ttf', '7d5fb73b7ca67a6798101741f5d280a3d016a56a197afcd4199dbb57b4b82a21'],
} as const;
export type FreeFont = keyof typeof FILES;

/** The fonts to look in for these letters, in order. */
export function freeFonts(kind: 'sans' | 'serif' | 'mono', letters: readonly string[]): FreeFont[] {
  const some = (test: RegExp) => letters.some(c => test.test(c)), out: FreeFont[] = [], serif = kind === 'serif';
  if (kind === 'mono') out.push('NotoSansMono');
  out.push(serif ? 'NotoSerif' : 'NotoSans');
  // Fullwidth forms and the marks of Chinese and Japanese text come with these fonts.
  if (some(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Bopomofo}\u3000-\u303f\uff00-\uffef]/u)) {
    const japanese = some(/[\p{Script=Hiragana}\p{Script=Katakana}]/u), korean = some(/\p{Script=Hangul}/u);
    const order = [...japanese ? ['JP'] as const : [], ...korean ? ['KR'] as const : [], 'TC', 'SC'] as const;
    for (const place of new Set(order)) out.push(`${serif ? 'NotoSerif' : 'NotoSans'}${place}`);
  }
  if (some(/[\p{Sm}\p{So}\p{Sk}]/u)) out.push('NotoSansMath', 'NotoSansSymbols2', 'NotoSansSymbols');
  return out;
}

const pending = new Map<FreeFont, Promise<Buffer>>();
/** The font's file. Throws without a connection the first time. */
export function freeFont(name: FreeFont): Promise<Buffer> {
  let job = pending.get(name);
  if (!job) {
    const [path, sha256] = FILES[name], folder = join(toolsDir(), 'fonts'), file = join(folder, `${name}-${sha256.slice(0, 8)}.ttf`);
    const right = (data: Buffer) => createHash('sha256').update(data).digest('hex') === sha256;
    job = (async () => {
      const kept = await readFile(file).catch(() => undefined);
      if (kept && right(kept)) return kept;
      const response = await fetch(`${SOURCE}/${path}`, { signal: AbortSignal.timeout(60_000) });
      if (!response.ok) throw new Error(`Could not download ${name} (${response.status})`);
      const data = Buffer.from(await response.arrayBuffer());
      if (!right(data)) throw new Error(`${name} download is damaged. Try again.`);
      // Whole or not at all: another Mografy may be reading it.
      const part = `${file}.${randomBytes(4).toString('hex')}`;
      try { await mkdir(folder, { recursive: true }); await writeFile(part, data); await rename(part, file); } catch { await rm(part, { force: true }).catch(() => {}); }
      return data;
    })();
    pending.set(name, job);
    // Files are large; keep them in memory only while a hand-off is made.
    const forget = () => pending.delete(name);
    job.then(forget, forget);
  }
  return job;
}
