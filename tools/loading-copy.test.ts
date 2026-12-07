import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const src = readFileSync(join(import.meta.dirname, '../src/loading-ui.ts'), 'utf8');
const ui = JSON.parse(readFileSync(join(import.meta.dirname, '../src/data/ui-strings.json'), 'utf8'));
const fade = readFileSync(join(import.meta.dirname, '../src/ui.ts'), 'utf8');

test('clinic loading uses Daily LOADING_CLINIC and A11Y_LOADING; no hard-coded Loading…', () => {
  assert.equal(src.includes('Loading…'), false);
  assert.equal(src.includes('LOADING_COPY'), false);
  assert.equal(src.includes("t('LOADING_CLINIC')"), true);
  assert.equal(src.includes("t('A11Y_LOADING')"), true);
  assert.equal(ui.strings.LOADING_CLINIC, 'Preparing the clinic…');
  assert.equal(ui.strings.A11Y_LOADING, 'Preparing the clinic');
  assert.equal(src.includes("dest === 'Clinic'"), true);
});

test('world map and result loading show no clinic copy (progress bar only)', () => {
  assert.equal(src.includes("return { text: '', aria: '' }"), true);
  assert.ok(!/WorldMap[\s\S]{0,80}LOADING_CLINIC/.test(src));
  assert.ok(!/Result[\s\S]{0,80}LOADING_CLINIC/.test(src));
  // fadeTo passes the destination scene key so World Map / Result do not reuse the clinic line
  assert.equal(fade.includes('whenPlayable(scene, go, key)'), true);
});

test('loading announcement writes to #live, not the missing #aria', () => {
  assert.equal(src.includes("getElementById('aria')"), false);
  assert.equal(src.includes("getElementById('live')"), true);
});
