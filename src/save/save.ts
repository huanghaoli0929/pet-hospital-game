// Versioned local save. No Vite/browser-only imports, so node:test can run it with a fake Storage.
//
// Cloud save (later, NOT implemented): merge local + remote instead of picking one blob.
// Rule: per level key keep max(stars) (newer updatedAt wins only for non-monotonic fields like settings),
// coins = max(local, remote), unlockedCities = union, updatedAt = max.

export const SAVE_VERSION = 2;
export const SAVE_KEY = 'pet-hospital-save';
export const BACKUP_KEY = `${SAVE_KEY}.bak`;

export type ReduceMotionSetting = 'device' | 'on' | 'off';

export interface SaveV2 {
  version: 2;
  createdAt: number;
  updatedAt: number;
  coins: number; // lifetime coins earned
  levelStars: Record<string, number>; // `${cityId}/${levelId}` (e.g. melbourne/mel-1) -> 0..3
  bestCoins: Record<string, number>; // same keys -> most coins earned in one run
  unlockedCities: string[];
  tutorialSeen: Record<string, boolean>; // TUTORIAL_n -> shown once
  settings: { sound: boolean; reduceMotion: ReduceMotionSetting };
}

export interface LoadResult {
  state: SaveV2;
  source: 'primary' | 'backup' | 'fresh';
  readOnly: boolean; // true when the stored save is from a newer game version: never overwrite it
}

type Store = Pick<Storage, 'getItem' | 'setItem'>;

export function defaultSave(): SaveV2 {
  const now = Date.now();
  return {
    version: 2, createdAt: now, updatedAt: now, coins: 0, levelStars: {}, bestCoins: {}, unlockedCities: [], tutorialSeen: {},
    settings: { sound: true, reduceMotion: 'device' },
  };
}

// Skeleton level ids (m1..m3) became the design ids (mel-1..mel-3) in v2.
const V1_LEVEL_IDS: Record<string, string> = { m1: 'mel-1', m2: 'mel-2', m3: 'mel-3' };

// migrations[n] turns a version-n save into version n+1.
export const migrations: Record<number, (old: any) => any> = {
  // v0 (legacy prototype): { coins, stars: { [melbourneLevelId]: n } }
  0: (old) => ({
    version: 1,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    coins: Number(old.coins) || 0,
    levelStars: Object.fromEntries(Object.entries(old.stars ?? {}).map(([lvl, n]) => [`melbourne/${lvl}`, Number(n) || 0])),
    unlockedCities: [],
    settings: { sound: true },
  }),
  // v1 (skeleton): ids m1..m3, settings { sound }. v2 adds bestCoins, tutorialSeen, settings.reduceMotion.
  1: (old) => ({
    ...defaultSave(),
    createdAt: Number(old.createdAt) || Date.now(),
    coins: Number(old.coins) || 0,
    levelStars: Object.fromEntries(
      Object.entries(old.levelStars ?? {}).map(([key, n]) => {
        const [city, lvl] = key.split('/');
        return [`${city}/${V1_LEVEL_IDS[lvl] ?? lvl}`, Number(n) || 0];
      }),
    ),
    unlockedCities: Array.isArray(old.unlockedCities) ? old.unlockedCities : [],
    settings: { sound: old.settings?.sound !== false, reduceMotion: 'device' },
  }),
};

// file:// and private mode can throw on localStorage access: fall back to memory and flag it.
const memory = new Map<string, string>();
const memoryStore: Store = { getItem: (k) => memory.get(k) ?? null, setItem: (k, v) => void memory.set(k, String(v)) };
export let storageOk = true;

function pick(storage?: Store): Store {
  if (storage) return storage;
  try {
    localStorage.setItem(`${SAVE_KEY}.probe`, '1');
    return localStorage;
  } catch {
    storageOk = false;
    return memoryStore;
  }
}

function get(s: Store, k: string): string | null {
  try { return s.getItem(k); } catch { storageOk = false; return memoryStore.getItem(k); }
}
function set(s: Store, k: string, v: string): void {
  try { s.setItem(k, v); } catch { storageOk = false; memoryStore.setItem(k, v); }
}
function parse(raw: string | null): any {
  if (raw == null) return null;
  try { const v = JSON.parse(raw); return v && typeof v === 'object' ? v : null; } catch { return null; }
}

export function load(storage?: Store): LoadResult {
  const s = pick(storage);
  const raw = get(s, SAVE_KEY);
  let data = parse(raw);
  let source: LoadResult['source'] = 'primary';
  if (!data) {
    if (raw != null) set(s, `${SAVE_KEY}.corrupt-${Date.now()}`, raw);
    data = parse(get(s, BACKUP_KEY));
    source = 'backup';
  }
  if (!data) return { state: defaultSave(), source: 'fresh', readOnly: false };

  let v = typeof data.version === 'number' ? data.version : 0;
  if (v > SAVE_VERSION) {
    set(s, `${SAVE_KEY}.corrupt-${Date.now()}`, JSON.stringify(data));
    return { state: defaultSave(), source, readOnly: true };
  }
  for (; v < SAVE_VERSION; v++) data = { ...migrations[v](data), version: v + 1 };
  const base = defaultSave();
  return { state: { ...base, ...data, settings: { ...base.settings, ...data.settings } }, source, readOnly: false };
}

// Writes backup (copy of previous valid primary) first, then primary. Returns false if refused.
export function save(state: SaveV2, storage?: Store): boolean {
  const s = pick(storage);
  const prevRaw = get(s, SAVE_KEY);
  const prev = parse(prevRaw);
  if (prev && typeof prev.version === 'number' && prev.version > SAVE_VERSION) return false;
  if (prev) set(s, BACKUP_KEY, prevRaw!);
  state.updatedAt = Date.now();
  set(s, SAVE_KEY, JSON.stringify(state));
  return true;
}
