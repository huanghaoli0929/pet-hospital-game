import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readData } from './validate-data.ts';
import { validateData } from '../src/data/validate.ts';

test('real data passes validation', () => {
  assert.deepEqual(validateData(readData()), []);
});

test('missing pet reference is reported', () => {
  const data = readData();
  const broken = structuredClone(data.cities);
  broken[0].levels[0].pets = { dragon: 1 };
  const errors = validateData({ ...data, cities: broken });
  assert.ok(errors.some((e) => e.includes('unknown pet "dragon"')), errors.join('\n'));
});

test('missing fee and wrong room are reported', () => {
  const data = readData();
  const broken = structuredClone(data.cities);
  delete broken[0].fees.checkup;
  broken[0].levels[0].rooms = ['treatment'];
  const errors = validateData({ ...data, cities: broken });
  assert.ok(errors.some((e) => e.includes('no fee for condition "checkup"')), errors.join('\n'));
  assert.ok(errors.some((e) => e.includes('needs room "exam"')), errors.join('\n'));
});

test('invalid room id is reported', () => {
  const data = readData();
  const broken = structuredClone(data.cities);
  (broken[0].levels[0].rooms as string[]).push('xray');
  assert.ok(validateData({ ...data, cities: broken }).some((e) => e.includes('unknown room "xray"')));
});
