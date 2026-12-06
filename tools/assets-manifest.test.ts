import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');

test('assets-manifest.json lists every file in src/assets (img + audio) with source, license, url, note', () => {
  const m = JSON.parse(readFileSync(join(root, 'assets-manifest.json'), 'utf8'));
  const files = ['img', 'audio'].flatMap((d) => readdirSync(join(root, 'src/assets', d)).map((f) => `src/assets/${d}/${f}`)).sort();
  assert.deepEqual(m.assets.map((a: { file: string }) => a.file).sort(), files);
  for (const a of m.assets) for (const k of ['source', 'license', 'url', 'note']) assert.equal(typeof a[k], 'string', `${a.file} ${k}`);
});
