// Three places a font can come from:
//   google   the Google Fonts CDN (the built-in list below; each family lists the weights it really
//            has, because a css2 request that names a missing weight fails as a whole)
//   file     a font file added to the workspace (kept in <workspace>/fonts, shared by every file)
//   local    a font installed on this computer (Chrome and Edge, after the user allows it)

export type FontGroup = 'Sans' | 'Serif' | 'Display' | 'Script' | 'Mono' | 'Chinese (Traditional)' | 'Chinese (Simplified)' | 'Japanese' | 'Korean' | 'Added' | 'This computer';
export type FontSource = 'google' | 'file' | 'local';
export interface FontFamily { family: string; label?: string; weights: number[]; group: FontGroup; source: FontSource; sample?: string }

const range = (a: number, b: number) => Array.from({ length: (b - a) / 100 + 1 }, (_, i) => a + i * 100);
const g = (group: FontGroup, sample: string | undefined, list: [string, number[]][]): FontFamily[] => list.map(([family, weights]) => ({ family, weights, group, source: 'google', sample }));
const ALL = range(100, 900), ONE = [400];

export const FONTS: FontFamily[] = [
  ...g('Sans', undefined, [['Inter', ALL], ['Geist', ALL], ['DM Sans', ALL], ['Manrope', range(200, 800)], ['Plus Jakarta Sans', range(200, 800)], ['Figtree', range(300, 900)], ['Outfit', ALL], ['Sora', range(100, 800)],
    ['Lexend', ALL], ['Urbanist', ALL], ['Onest', ALL], ['Poppins', ALL], ['Montserrat', ALL], ['Space Grotesk', range(300, 700)], ['Nunito', range(200, 900)], ['Roboto', ALL]]),
  ...g('Serif', undefined, [['Playfair Display', range(400, 900)], ['Instrument Serif', ONE], ['Fraunces', ALL], ['DM Serif Display', ONE], ['Lora', range(400, 700)]]),
  ...g('Display', undefined, [['Bebas Neue', ONE], ['Fredoka', range(300, 700)], ['Baloo 2', range(400, 800)], ['Unbounded', range(200, 900)], ['Syne', range(400, 800)]]),
  ...g('Script', undefined, [['Pacifico', ONE], ['Caveat', range(400, 700)]]),
  ...g('Mono', undefined, [['JetBrains Mono', range(100, 800)], ['Roboto Mono', range(100, 700)]]),
  ...g('Chinese (Traditional)', '動態設計 永', [['Noto Sans TC', ALL], ['Noto Serif TC', range(200, 900)], ['Chiron Hei HK', range(200, 900)], ['Chiron Sung HK', range(200, 900)], ['Chiron GoRound TC', range(200, 900)],
    ['LXGW WenKai TC', [300, 400, 700]], ['Huninn', ONE], ['Iansui', ONE], ['Chocolate Classical Sans', ONE], ['Cactus Classical Serif', ONE], ['WDXL Lubrifont TC', ONE], ['Noto Sans HK', ALL], ['Bpmf Huninn', ONE]]),
  ...g('Chinese (Simplified)', '动态设计 永', [['Noto Sans SC', ALL], ['Noto Serif SC', range(200, 900)], ['ZCOOL XiaoWei', ONE], ['ZCOOL KuaiLe', ONE], ['ZCOOL QingKe HuangYou', ONE], ['Ma Shan Zheng', ONE], ['Zhi Mang Xing', ONE], ['Liu Jian Mao Cao', ONE], ['Long Cang', ONE]]),
  ...g('Japanese', 'モーション 永', [['Noto Sans JP', ALL], ['Zen Maru Gothic', [300, 400, 500, 700, 900]], ['M PLUS Rounded 1c', [100, 300, 400, 500, 700, 800, 900]], ['Dela Gothic One', ONE], ['Yuji Syuku', ONE], ['Rampart One', ONE], ['Kosugi Maru', ONE]]),
  ...g('Korean', '모션 디자인', [['Noto Sans KR', ALL]]),
];
const LABELS: Record<string, string> = {
  'Noto Sans TC': '思源黑體', 'Noto Serif TC': '思源宋體', 'Chiron Hei HK': '昭源黑體', 'Chiron Sung HK': '昭源宋體', 'Chiron GoRound TC': '昭源環方', 'LXGW WenKai TC': '霞鶩文楷', Huninn: '粉圓體', Iansui: '芫荽',
  'Chocolate Classical Sans': '朱古力黑體', 'Cactus Classical Serif': '仙人掌明體', 'WDXL Lubrifont TC': '滑油字', 'Noto Sans HK': '思源黑體 香港', 'Bpmf Huninn': '注音粉圓',
  'Noto Sans SC': '思源黑体', 'Noto Serif SC': '思源宋体', 'ZCOOL XiaoWei': '站酷小薇', 'ZCOOL KuaiLe': '站酷快乐体', 'ZCOOL QingKe HuangYou': '站酷庆科黄油体', 'Ma Shan Zheng': '马善政楷书', 'Zhi Mang Xing': '钟齐志莽行书', 'Liu Jian Mao Cao': '刘建毛草', 'Long Cang': '龙藏体',
};
for (const f of FONTS) if (LABELS[f.family]) f.label = LABELS[f.family];

// ── Fonts found at run time ──────────────────────────────────────────────────
export interface FontFileInfo { file: string; family: string; label?: string; weight: number; weightMax?: number; italic: boolean; bytes: number }
let fileFonts: FontFamily[] = [], localFonts: FontFamily[] = [], fileInfos: FontFileInfo[] = [];
const listeners = new Set<() => void>();
let version = 0;
const changed = () => { version++; for (const fn of listeners) fn(); };
export const subscribeFonts = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
export const fontsVersion = () => version;
export const addedFonts = () => fileFonts;
export const addedFontFiles = () => fileInfos;
export const computerFonts = () => localFonts;
export const allFonts = (): FontFamily[] => [...fileFonts, ...FONTS, ...localFonts];
export const findFont = (family?: string): FontFamily | undefined => (family ? fileFonts.find(f => f.family === family) ?? FONTS.find(f => f.family === family) ?? localFonts.find(f => f.family === family) : undefined);

export const SYSTEM_STACK = 'system-ui, -apple-system, "Segoe UI", "PingFang TC", "Noto Sans TC", "Microsoft JhengHei", sans-serif';
export const fontStack = (family?: string) => (family ? `"${family}", ${SYSTEM_STACK}` : SYSTEM_STACK);
export const weightsOf = (family?: string) => findFont(family)?.weights ?? [400, 700];
export const nearestWeight = (family: string | undefined, w: number) => weightsOf(family).reduce((a, b) => (Math.abs(b - w) < Math.abs(a - w) ? b : a));
export const fontLabel = (family?: string) => (family ? findFont(family)?.label ?? family : 'System font');

export function fontCssUrl(family: string, text?: string): string {
  const f = FONTS.find(x => x.family === family);
  const name = family.trim().replace(/ /g, '+');
  // An unlisted family is requested without weights (regular only), which always resolves if the family exists.
  const axis = !text && f && f.weights.length > 1 ? `:wght@${f.weights.join(';')}` : '';
  return `https://fonts.googleapis.com/css2?family=${name}${axis}${text ? `&text=${encodeURIComponent(text)}` : ''}&display=swap`;
}

// Workspace font files → FontFace objects.
const faces = new Map<string, FontFace>();
function registerFiles(infos: FontFileInfo[]) {
  fileInfos = infos;
  const byFamily = new Map<string, FontFamily>();
  for (const i of infos) {
    const fam = byFamily.get(i.family) ?? { family: i.family, label: i.label, weights: [], group: 'Added' as const, source: 'file' as const, sample: /[㐀-鿿]/.test(i.label ?? '') ? '動態設計 永' : undefined };
    const ws = i.weightMax ? range(Math.ceil(i.weight / 100) * 100, Math.floor(i.weightMax / 100) * 100) : [i.weight];
    fam.weights = [...new Set([...fam.weights, ...ws])].sort((a, b) => a - b);
    byFamily.set(i.family, fam);
    if (typeof FontFace !== 'undefined' && !faces.has(i.file)) {
      const face = new FontFace(i.family, `url("/api/motion/fonts/${encodeURIComponent(i.file)}")`, { weight: i.weightMax ? `${i.weight} ${i.weightMax}` : String(i.weight), style: i.italic ? 'italic' : 'normal', display: 'swap' });
      faces.set(i.file, face); document.fonts.add(face);
    }
  }
  for (const [file, face] of faces) if (!infos.some(i => i.file === file)) { document.fonts.delete(face); faces.delete(file); }
  fileFonts = [...byFamily.values()].sort((a, b) => a.family.localeCompare(b.family));
  changed();
}
let filesReady: Promise<void> | null = null;
/** Reads the workspace's font files once (again with `force`, after an upload). Never throws. */
export function loadWorkspaceFonts(force = false): Promise<void> {
  if (typeof document === 'undefined') return Promise.resolve();
  if (!filesReady || force) filesReady = fetch('/api/motion/fonts').then(r => (r.ok ? r.json() : { fonts: [] })).then((j: { fonts?: FontFileInfo[] }) => registerFiles(j.fonts ?? [])).catch(() => { /* no workspace on disk */ });
  return filesReady;
}
export async function uploadFont(file: File): Promise<FontFileInfo> {
  const res = await fetch(`/api/motion/fonts/${encodeURIComponent(file.name)}`, { method: 'POST', body: file, headers: { 'X-Mografy-Motion': '1', 'Content-Type': 'application/octet-stream' } });
  const j = await res.json().catch(() => ({})) as { font?: FontFileInfo; error?: string };
  if (!res.ok || !j.font) throw new Error(j.error ?? 'The font could not be added');
  await loadWorkspaceFonts(true);
  return j.font;
}
export async function deleteFontFamily(family: string): Promise<void> {
  for (const i of fileInfos.filter(x => x.family === family)) await fetch(`/api/motion/fonts/${encodeURIComponent(i.file)}`, { method: 'DELETE', headers: { 'X-Mografy-Motion': '1' } });
  await loadWorkspaceFonts(true);
}

// Fonts installed on this computer (Local Font Access API).
interface LocalFontData { family: string; fullName: string; style: string }
const STYLE_WEIGHT: [RegExp, number][] = [[/thin|hairline/i, 100], [/extra ?light|ultra ?light/i, 200], [/semi ?bold|demi ?bold/i, 600], [/extra ?bold|ultra ?bold/i, 800], [/light/i, 300], [/medium/i, 500], [/black|heavy/i, 900], [/bold/i, 700]];
export const canReadComputerFonts = () => typeof window !== 'undefined' && 'queryLocalFonts' in window;
/** Asks the browser for the installed fonts. Throws when the user says no. */
export async function loadComputerFonts(): Promise<number> {
  const query = (window as unknown as { queryLocalFonts?: () => Promise<LocalFontData[]> }).queryLocalFonts;
  if (!query) throw new Error('This browser cannot list installed fonts. Chrome and Edge can.');
  const list = await query.call(window);
  const by = new Map<string, FontFamily>();
  for (const f of list) {
    if (!f.family || f.family.startsWith('.')) continue;
    const fam = by.get(f.family) ?? { family: f.family, weights: [], group: 'This computer' as const, source: 'local' as const, sample: /[㐀-鿿]/.test(f.fullName + f.family) ? '動態設計 永' : undefined };
    const w = STYLE_WEIGHT.find(([re]) => re.test(f.style))?.[1] ?? 400;
    if (!fam.weights.includes(w)) fam.weights.push(w);
    by.set(f.family, fam);
  }
  localFonts = [...by.values()].map(f => ({ ...f, weights: f.weights.sort((a, b) => a - b) })).sort((a, b) => a.family.localeCompare(b.family));
  changed();
  return localFonts.length;
}
/** Lists installed fonts again without asking, when the user allowed it before. */
export async function restoreComputerFonts(): Promise<void> {
  if (!canReadComputerFonts() || localFonts.length) return;
  try {
    const st = await navigator.permissions.query({ name: 'local-fonts' as PermissionName });
    if (st.state === 'granted') await loadComputerFonts();
  } catch { /* the permission name is unknown here */ }
}

const requested = new Map<string, Promise<void>>();
function addSheet(key: string, href: string): Promise<void> {
  let p = requested.get(key);
  if (!p) {
    p = new Promise<void>(resolve => {
      const link = document.createElement('link');
      link.rel = 'stylesheet'; link.href = href;
      link.onload = () => resolve(); link.onerror = () => resolve();
      document.head.appendChild(link);
    });
    requested.set(key, p);
  }
  return p;
}
/** Makes the family usable. Resolves when its CSS is in (or failed); glyph files load on use. */
export async function ensureFont(family?: string): Promise<void> {
  if (!family || typeof document === 'undefined') return;
  await loadWorkspaceFonts();
  const f = findFont(family);
  if (f && f.source !== 'google') return;
  return addSheet(family, fontCssUrl(family));
}
/** A light way to draw a family's own name in a font list: only the glyphs of `text` are fetched. */
export function previewFamily(f: FontFamily, text: string): string {
  if (f.source !== 'google') return f.family;
  if (requested.has(f.family)) return f.family;
  const alias = `${f.family} · preview`;
  if (typeof document !== 'undefined' && !requested.has(alias)) {
    requested.set(alias, fetch(fontCssUrl(f.family, text)).then(r => (r.ok ? r.text() : '')).then(css => {
      if (!css) return;
      const style = document.createElement('style');
      style.textContent = css.replace(/font-family:\s*'[^']+'/g, `font-family: '${alias}'`);
      document.head.appendChild(style);
    }).catch(() => { /* offline: the fallback stack draws */ }));
  }
  return alias;
}

/** Waits until the glyphs this text needs are ready to draw on a canvas. Never throws. */
export async function loadFontFor(family: string | undefined, weight: number, text: string): Promise<void> {
  if (!family || typeof document === 'undefined') return;
  await ensureFont(family);
  try { await Promise.race([document.fonts.load(`${weight} 24px "${family}"`, text || 'A'), new Promise(r => setTimeout(r, 6000))]); } catch { /* offline: the fallback stack draws */ }
}
