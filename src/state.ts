// The loaded save, shared by all scenes. Boot fills it.
import { save, defaultSave, type SaveV2 } from './save/save.ts';

export const app: { save: SaveV2; readOnly: boolean } = { save: defaultSave(), readOnly: false };

export function persist() {
  if (!app.readOnly) save(app.save);
}

export const levelKey = (cityId: string, levelId: string) => `${cityId}/${levelId}`;
