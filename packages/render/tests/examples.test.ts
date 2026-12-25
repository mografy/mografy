import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { transform } from 'esbuild';

const examples = resolve(fileURLToPath(import.meta.url), '../../../../examples');

test('every reference film parses, so `mografy add` never hands out a broken one', async () => {
  const broken: string[] = [];
  for (const film of await readdir(examples, { withFileTypes: true })) {
    if (!film.isDirectory()) continue;
    const root = join(examples, film.name);
    for (const file of await readdir(root, { recursive: true })) {
      if (!file.endsWith('.ts') || /(^|[\\/])(node_modules|\.mografy)[\\/]/.test(file)) continue;
      await transform(await readFile(join(root, file), 'utf8'), { loader: 'ts' }).catch((error: Error) => broken.push(`${film.name}/${file}: ${error.message}`));
    }
  }
  assert.deepEqual(broken, []);
});
