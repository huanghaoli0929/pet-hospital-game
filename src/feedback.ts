// Reduced-motion preference and sound effects. No Phaser value imports, so pure UI modules (ui-capsule.ts) can use them.
import type Phaser from 'phaser';
import { app } from './state.ts';

/** System setting only. */
export function prefersReducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** System setting, unless the player overrode it in Settings. */
export function reducedMotion(): boolean {
  const s = app.save.settings.reduceMotion;
  return s === 'on' ? true : s === 'off' ? false : prefersReducedMotion();
}

export function sfx(scene: Phaser.Scene, key: string) {
  if (!app.save.settings.sound) return;
  try {
    scene.sound.play(key);
  } catch {
    /* audio locked or missing: ignore */
  }
}
