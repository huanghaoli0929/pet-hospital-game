import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BACKUP_KEY, SAVE_KEY, SAVE_VERSION, load, save } from '../src/save/save.ts';

function fakeStorage(init: Record<string, string> = {}) {
  const m = new Map(Object.entries(init));
  return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
}

test('fresh save when storage is empty', () => {
  const r = load(fakeStorage());
  assert.equal(r.source, 'fresh');
  assert.equal(r.state.version, SAVE_VERSION);
  assert.deepEqual(r.state.levelStars, {});
});

test('migrates legacy v0 shape', () => {
  const s = fakeStorage({ [SAVE_KEY]: JSON.stringify({ coins: 42, stars: { m1: 2 } }) });
  const r = load(s);
  assert.equal(r.state.version, SAVE_VERSION);
  assert.equal(r.state.coins, 42);
  assert.deepEqual(r.state.levelStars, { 'melbourne/mel-1': 2 });
});

test('migrates v1 to v2', () => {
  const v1 = {
    version: 1, createdAt: 1000, updatedAt: 2000, coins: 150,
    levelStars: { 'melbourne/m1': 3, 'melbourne/m2': 1 }, unlockedCities: ['melbourne'], settings: { sound: false },
  };
  const r = load(fakeStorage({ [SAVE_KEY]: JSON.stringify(v1) }));
  assert.equal(r.state.version, 2);
  assert.equal(r.state.createdAt, 1000);
  assert.equal(r.state.coins, 150);
  assert.deepEqual(r.state.levelStars, { 'melbourne/mel-1': 3, 'melbourne/mel-2': 1 });
  assert.deepEqual(r.state.bestCoins, {});
  assert.deepEqual(r.state.tutorialSeen, {});
  assert.deepEqual(r.state.unlockedCities, ['melbourne']);
  assert.deepEqual(r.state.settings, { sound: false, reduceMotion: 'device' });
});

test('corrupt primary falls back to backup', () => {
  const s = fakeStorage();
  const { state } = load(s);
  state.coins = 7;
  save(state, s);
  state.coins = 9;
  save(state, s); // backup now holds coins=7
  s.m.set(SAVE_KEY, '{not json');
  const r = load(s);
  assert.equal(r.source, 'backup');
  assert.equal(r.state.coins, 7);
  assert.ok([...s.m.keys()].some((k) => k.startsWith(`${SAVE_KEY}.corrupt-`)));
});

test('newer save version is never overwritten', () => {
  const future = JSON.stringify({ version: SAVE_VERSION + 1, coins: 999 });
  const s = fakeStorage({ [SAVE_KEY]: future });
  const r = load(s);
  assert.equal(r.readOnly, true);
  assert.equal(save(r.state, s), false);
  assert.equal(s.m.get(SAVE_KEY), future);
  assert.equal(s.m.get(BACKUP_KEY), undefined);
  assert.ok([...s.m.keys()].some((k) => k.startsWith(`${SAVE_KEY}.corrupt-`)));
});
