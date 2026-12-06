import type Phaser from 'phaser';
import { audioManifest, imageManifest } from './manifest.ts';

/** Images the title screen needs before it can be shown and tapped. */
export const TITLE_IMAGE_KEYS = ['title-owner-cat', 'title-owner-dog', 'bg-street-melbourne'] as const;

let restComplete = false;
const waiters: Array<() => void> = [];

export function restReady(): boolean {
  return restComplete;
}

export function whenRestReady(): Promise<void> {
  if (restComplete) return Promise.resolve();
  return new Promise((resolve) => waiters.push(resolve));
}

export function markRestComplete(): void {
  if (restComplete) return;
  restComplete = true;
  if (typeof window !== 'undefined') (window as Window & { __restReady?: boolean }).__restReady = true;
  for (const w of waiters.splice(0)) w();
}

export function loadTitle(scene: Phaser.Scene): void {
  for (const key of TITLE_IMAGE_KEYS) {
    const url = imageManifest[key];
    if (url) scene.load.image(key, url);
  }
}

/** Map, clinic, remaining UI and audio. Safe to call more than once. */
export function loadRest(scene: Phaser.Scene): void {
  if (restComplete) return;
  const skip = new Set<string>(TITLE_IMAGE_KEYS);
  for (const [key, url] of Object.entries(imageManifest)) {
    if (skip.has(key) || scene.textures.exists(key)) continue;
    scene.load.image(key, url);
  }
  for (const [key, url] of Object.entries(audioManifest)) {
    if (scene.cache.audio.exists(key)) continue;
    scene.load.audio(key, url);
  }
}

/** Call from a scene preload(): Phaser will wait for this load to finish. */
export function ensureRestPreload(scene: Phaser.Scene): void {
  if (restComplete) return;
  scene.load.once('complete', () => markRestComplete());
  loadRest(scene);
}
