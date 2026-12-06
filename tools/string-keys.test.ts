// Every string key the game can ask for exists in src/data/ui-strings.json, and that file is Daily's file verbatim.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { caseKey, resultKeys, roomKey } from '../src/string-keys.ts';

const root = join(import.meta.dirname, '..');
const data = join(root, 'src/data');
const UI_FILE = join(data, 'ui-strings.json');
const COPY_SOURCE = process.env.COPY_SOURCE;
const ui = JSON.parse(readFileSync(UI_FILE, 'utf8'));
const keys = new Set(Object.keys(ui.strings));
const json = (f: string) => JSON.parse(readFileSync(join(data, f), 'utf8'));
const missingFrom = (list: Iterable<string>) => [...new Set(list)].filter((k) => !keys.has(k)).sort();

if (!COPY_SOURCE) {
  console.log('Skipping Daily copy sync check: COPY_SOURCE is not set.');
}
test("src/data/ui-strings.json equals Daily's ui-strings.json byte for byte", { skip: !COPY_SOURCE }, () => {
  assert.ok(existsSync(COPY_SOURCE!), `Daily's file not found at ${COPY_SOURCE}`);
  assert.equal(readFileSync(UI_FILE, 'utf8'), readFileSync(COPY_SOURCE!, 'utf8'));
});

test('no placeholder copy file is left (Daily provides every key)', () => {
  assert.equal(existsSync(join(data, 'ui-strings-placeholder.json')), false);
});

// Key namespaces = first segment of Daily's keys (BTN, A11Y, TUTORIAL, GOAL, ROOM, ...). Any string literal in
// src/**/*.ts that looks like KEY_NAME in one of these namespaces is treated as a key reference (covers t('X'),
// has('X'), cond ? 'X' : 'Y' and key lists such as Clinic's TUTORIAL_KEYS).
const prefixes = new Set([...keys].map((k) => k.split('_')[0]));
const tsFiles = (readdirSync(join(root, 'src'), { recursive: true }) as string[]).filter((f) => f.endsWith('.ts')).map((f) => join(root, 'src', f));

test('every string key literal in src/**/*.ts exists in ui-strings.json', () => {
  const refs: string[] = [];
  for (const f of tsFiles) {
    for (const m of readFileSync(f, 'utf8').matchAll(/['"`]([A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+)['"`]/g)) {
      if (prefixes.has(m[1].split('_')[0])) refs.push(m[1]);
    }
  }
  assert.ok(refs.length > 40, `scan found only ${refs.length} literals`);
  assert.deepEqual(missingFrom(refs), []);
});

test('every computed key (rooms, cases, results, cities, level maps, bubbles, tutorial order, config *Key fields) exists', () => {
  const city = json('cities/melbourne.json');
  const index = json('cities/index.json');
  const computed: string[] = [];
  for (const l of city.levels) {
    for (const r of l.rooms) computed.push(roomKey(r));
    for (const list of Object.values(l.conditions) as string[][]) for (const c of list) computed.push(caseKey(c));
  }
  for (const r of ['exam', 'treatment', 'pharmacy']) computed.push(roomKey(r)); // all room cards are drawn, open or not
  for (const s of [1, 2, 3]) computed.push(resultKeys(s).h1, resultKeys(s).sub);
  for (const c of index.cities) computed.push(c.nameKey);
  for (const l of ui.levels) computed.push(l.titleKey, l.goalKey, l.hudGoalKey);
  for (const l of city.levels) assert.ok(ui.levels.some((x: { id: string }) => x.id === l.id), `no level keys for ${l.id}`);
  for (const g of [...Object.values(ui.ownerBubbles), ...Object.values(ui.petBubbles)] as string[][]) computed.push(...g);
  computed.push(...ui.tutorialOrder);
  // rules / city config: every "...Key" property holds a string key
  const walk = (v: unknown, k = ''): void => {
    if (Array.isArray(v)) v.forEach((x) => walk(x));
    else if (v && typeof v === 'object') for (const [kk, vv] of Object.entries(v)) walk(vv, kk);
    else if (typeof v === 'string' && /Key$/.test(k)) computed.push(v);
  };
  for (const f of ['rules.json', 'cities/index.json', 'cities/melbourne.json']) walk(json(f));
  assert.deepEqual(missingFrom(computed), []);
});

test('tutorialOrder puts TUTORIAL_QUEUE between TUTORIAL_4 and TUTORIAL_5 (spec 23 §3.6)', () => {
  const o: string[] = ui.tutorialOrder;
  assert.equal(o.indexOf('TUTORIAL_QUEUE'), o.indexOf('TUTORIAL_4') + 1);
  assert.equal(o.indexOf('TUTORIAL_5'), o.indexOf('TUTORIAL_QUEUE') + 1);
});
