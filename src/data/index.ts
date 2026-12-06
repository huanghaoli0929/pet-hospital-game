import type { CityConfig, CityIndex, Rules } from './types.ts';
import rulesJson from './rules.json';

const files = import.meta.glob<CityConfig | CityIndex>('./cities/*.json', { eager: true, import: 'default' });

export const rules = rulesJson as unknown as Rules;

export function getCityIndex(): CityIndex {
  return files['./cities/index.json'] as CityIndex;
}

/** Playable city config (cities/<id>.json); undefined for index-only (locked) cities. */
export function getCity(id: string): CityConfig | undefined {
  return files[`./cities/${id}.json`] as CityConfig | undefined;
}
