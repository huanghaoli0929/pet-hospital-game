import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
const ui = JSON.parse(readFileSync(join(root, 'src/data/ui-strings.json'), 'utf8'));
const allKeys: Record<string, string> = ui.strings;
const CJK = /[\u3000-\u303f\u3400-\u9fff\uf900-\ufaff\uff00-\uffef]/;
const textFiles = () =>
  [
    ...readdirSync(join(root, 'src'), { recursive: true }).filter((f) => /\.(ts|json|css|html)$/.test(f)).map((f) => join(root, 'src', f)),
    join(root, 'index.html'),
  ];

test('ui-strings: English only, no currency symbol', () => {
  for (const [k, v] of Object.entries(allKeys)) {
    assert.ok(!v.includes('$'), `${k} contains $`);
    assert.ok(!CJK.test(v), `${k} contains CJK`);
  }
});

test('no CJK characters anywhere under src/ or in index.html', () => {
  for (const f of textFiles()) assert.ok(!CJK.test(readFileSync(f, 'utf8')), `${f} contains CJK characters`);
});

test('bubble and tutorial keys exist', () => {
  const groups = [...Object.values(ui.ownerBubbles), ...Object.values(ui.petBubbles)] as string[][];
  for (const k of [...groups.flat(), ...ui.tutorialOrder, 'TUTORIAL_7_TAP']) assert.ok(k in ui.strings, k);
  for (const k of ['ROOM_EXAM', 'ROOM_TREATMENT', 'ROOM_PHARMACY', 'CASE_CHECKUP', 'CASE_SORE_PAW', 'CASE_TUMMY_TROUBLE']) assert.ok(k in ui.strings, k);
});
