// Pure validation: no Vite/browser imports, so `node tools/validate-data.ts` can run it.
import type { CityConfig, CityIndex, Rules } from './types.ts';

export interface UiStrings {
  strings: Record<string, string>;
  levels: { id: string; titleKey: string; goalKey: string; hudGoalKey: string }[];
}

export interface DataBundle {
  index: CityIndex;
  cities: CityConfig[];
  rules: Rules;
  strings: UiStrings;
  assetKeys: string[];
}

const ROOMS = ['exam', 'treatment', 'pharmacy'];
const TOOLS = ['reassure', 'comfortToy'];
const dupes = (ids: string[]) => ids.filter((id, i) => ids.indexOf(id) !== i);
const pos = (n: unknown) => typeof n === 'number' && Number.isFinite(n) && n > 0;
const nonNeg = (n: unknown) => typeof n === 'number' && Number.isFinite(n) && n >= 0;
const in01 = (n: unknown) => typeof n === 'number' && n >= 0 && n <= 1;

export function validateData({ index, cities, rules, strings, assetKeys }: DataBundle): string[] {
  const errors: string[] = [];
  const keys = strings.strings;
  const indexIds = index.cities.map((c) => c.id);
  for (const id of dupes(indexIds)) errors.push(`index.json: duplicate city id "${id}"`);
  for (const c of index.cities) {
    const at = `index.json city "${c.id}"`;
    if (!in01(c.mapPos?.x) || !in01(c.mapPos?.y)) errors.push(`${at}: mapPos must be within 0..1`);
    if (!keys[c.nameKey]) errors.push(`${at}: nameKey "${c.nameKey}" missing from ui-strings`);
    if (typeof c.unlockedAtStart !== 'boolean') errors.push(`${at}: unlockedAtStart must be boolean`);
  }

  if (!(Number.isInteger(rules.commandQueue?.max) && rules.commandQueue.max >= 1)) errors.push('rules.json: commandQueue.max must be an integer >= 1');
  for (const [cond, room] of Object.entries(rules.conditionRoom))
    if (!ROOMS.includes(room)) errors.push(`rules.json: condition "${cond}" maps to unknown room "${room}"`);

  for (const c of cities) {
    const id = c.city?.id;
    const at = `city "${id}"`;
    if (!indexIds.includes(id)) errors.push(`${at} is not listed in index.json`);
    for (const p of Object.keys(c.pets ?? {})) {
      if (!pos(c.pets[p].mood) || c.pets[p].mood > 100) errors.push(`${at}: pet "${p}" mood must be 1..100`);
      if (!nonNeg(c.pets[p].moodDrain)) errors.push(`${at}: pet "${p}" moodDrain must be >= 0`);
      for (const face of ['calm', 'uneasy', 'happy'])
        if (!assetKeys.includes(`pet-${p}-${face}`)) errors.push(`${at}: sprite pet-${p}-${face} not found`);
    }
    if (!pos(c.treat?.checkIn)) errors.push(`${at}: treat.checkIn must be > 0`);
    if (!c.tips?.length || c.tips.at(-1)!.sGte !== undefined) errors.push(`${at}: tips must end with a catch-all tier`);
    if (!c.levels?.length) errors.push(`${at}: needs at least one level`);
    for (const id of dupes((c.levels ?? []).map((l) => l.id))) errors.push(`${at}: duplicate level id "${id}"`);

    for (const l of c.levels ?? []) {
      const lat = `${at} level "${l.id}"`;
      for (const n of ['timeSec', 'seats', 'ownerDrain'] as const) if (!pos(l[n])) errors.push(`${lat}: ${n} must be > 0`);
      if (!pos(l.goal?.earn) || !nonNeg(l.goal?.maxLost)) errors.push(`${lat}: bad goal`);
      if (!l.rooms?.length) errors.push(`${lat}: needs rooms`);
      for (const r of l.rooms ?? []) {
        if (!ROOMS.includes(r)) errors.push(`${lat}: unknown room "${r}"`);
        else if (!pos(c.treat?.[r])) errors.push(`${lat}: treat.${r} must be > 0`);
      }
      for (const t of l.tools ?? []) if (!TOOLS.includes(t)) errors.push(`${lat}: unknown tool "${t}"`);
      const s = l.spawn;
      if (!s || !pos(s.max) || !nonNeg(s.initial) || s.initial > s.max || !pos(s.initialGapSec) || !(s.intervalSec?.[0] > 0 && s.intervalSec[1] >= s.intervalSec[0]) || !(s.stopAtSec <= l.timeSec))
        errors.push(`${lat}: bad spawn`);
      if (!Object.keys(l.pets ?? {}).length) errors.push(`${lat}: needs pets`);
      for (const [p, w] of Object.entries(l.pets ?? {})) {
        if (!c.pets?.[p]) errors.push(`${lat}: unknown pet "${p}"`);
        if (!pos(w)) errors.push(`${lat}: pet "${p}" weight must be > 0`);
        if (!l.conditions?.[p]?.length) errors.push(`${lat}: pet "${p}" has no conditions`);
      }
      for (const [p, conds] of Object.entries(l.conditions ?? {})) {
        if (!c.pets?.[p]) errors.push(`${lat}: conditions for unknown pet "${p}"`);
        for (const cond of conds) {
          if (!pos(c.fees?.[cond])) errors.push(`${lat}: no fee for condition "${cond}"`);
          const room = rules.conditionRoom[cond];
          if (!room) errors.push(`${lat}: condition "${cond}" has no room in rules.json`);
          else if (!l.rooms.includes(room)) errors.push(`${lat}: condition "${cond}" needs room "${room}" which the level lacks`);
        }
      }
      const ui = strings.levels.find((x) => x.id === l.id);
      if (!ui) errors.push(`${lat}: no entry in ui-strings levels`);
      else for (const k of [ui.titleKey, ui.goalKey, ui.hudGoalKey]) if (!keys[k]) errors.push(`${lat}: string "${k}" missing`);
    }
  }
  return errors;
}
