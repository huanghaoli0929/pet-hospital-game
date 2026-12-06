// All player-visible text comes from src/data/ui-strings.json (Daily's final copy, synced verbatim).
import ui from './data/ui-strings.json';

export type StringKey = keyof typeof ui.strings;
const strings: Record<string, string> = ui.strings;

export function t(key: string, vars: Record<string, string | number> = {}): string {
  const s = strings[key];
  if (s === undefined) {
    if (import.meta.env?.DEV) console.warn(`missing string ${key}`);
    return key;
  }
  return s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
}

export const ownerBubbles: Record<string, string[]> = ui.ownerBubbles;
export const petBubbles: Record<string, string[]> = ui.petBubbles;
export const levelKeys = (levelId: string) => ui.levels.find((l) => l.id === levelId);
export const has = (key: string) => key in strings;
