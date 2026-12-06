// node tools/validate-data.ts — checks src/data/**/*.json against the schema + asset files.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { validateData, type DataBundle } from '../src/data/validate.ts';

const root = join(import.meta.dirname, '..');
const dataDir = join(root, 'src/data');
const citiesDir = join(dataDir, 'cities');
const json = (p: string) => JSON.parse(readFileSync(p, 'utf8'));

export function readData(): DataBundle {
  const index = json(join(citiesDir, 'index.json'));
  const cities = readdirSync(citiesDir)
    .filter((f) => f.endsWith('.json') && f !== 'index.json')
    .map((f) => json(join(citiesDir, f)));
  const assetKeys = ['img', 'audio'].flatMap((d) => readdirSync(join(root, 'src/assets', d)).map((f) => f.replace(/\.[^.]+$/, '')));
  return { index, cities, rules: json(join(dataDir, 'rules.json')), strings: json(join(dataDir, 'ui-strings.json')), assetKeys };
}

if (import.meta.filename === process.argv[1]) {
  const data = readData();
  const errors = validateData(data);
  if (errors.length) {
    for (const e of errors) console.error('x ' + e);
    process.exit(1);
  }
  console.log(`data OK (${data.index.cities.length} cities, ${data.cities.length} playable)`);
}
