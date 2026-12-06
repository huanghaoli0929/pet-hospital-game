import type Phaser from 'phaser';

// Put new art in src/assets/img/<key>.png (or .webp/.jpg/.svg) and audio in src/assets/audio/<key>.wav|mp3|ogg.
// key = file name without extension. Keys must be unique across folders.
const images = import.meta.glob<string>('./**/*.{png,webp,jpg,svg}', { eager: true, query: '?url', import: 'default' });
const audio = import.meta.glob<string>('./**/*.{mp3,ogg,wav}', { eager: true, query: '?url', import: 'default' });

const byKey = (files: Record<string, string>) =>
  Object.fromEntries(Object.entries(files).map(([path, url]) => [path.split('/').pop()!.replace(/\.[^.]+$/, ''), url]));

export const imageManifest: Record<string, string> = byKey(images);
export const audioManifest: Record<string, string> = byKey(audio);

export function loadAll(scene: Phaser.Scene): void {
  for (const [key, url] of Object.entries(imageManifest)) scene.load.image(key, url);
  for (const [key, url] of Object.entries(audioManifest)) scene.load.audio(key, url);
}
