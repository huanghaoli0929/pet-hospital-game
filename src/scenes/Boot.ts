import Phaser from 'phaser';
import { loadTitle } from '../assets/loader.ts';
import { getCityIndex } from '../data/index.ts';
import { load, storageOk } from '../save/save.ts';
import { app } from '../state.ts';
import { resetCapCache } from '../ui-capsule.ts';

const FONT_WAIT_MS = 4000;

export class Boot extends Phaser.Scene {
  constructor() {
    super('Boot');
  }

  preload() {
    // No text here: fonts are not ready yet, and the bar needs no words.
    const { width, height } = this.scale;
    const barW = Math.min(300, width * 0.7);
    this.add.rectangle(width / 2, height / 2, barW, 14).setStrokeStyle(2, 0xffffff);
    const bar = this.add.rectangle(width / 2 - barW / 2, height / 2, 0, 14, 0x7ad37a).setOrigin(0, 0.5);
    this.load.on('progress', (p: number) => (bar.width = barW * p));
    loadTitle(this);
  }

  async create() {
    const { state, readOnly, source } = load();
    for (const c of getCityIndex().cities)
      if (c.unlockedAtStart && !state.unlockedCities.includes(c.id)) state.unlockedCities.push(c.id);
    app.save = state;
    app.readOnly = readOnly;
    this.sound.mute = !state.settings.sound;

    // Local @fontsource files: wait so Phaser measures text with the real fonts (fallback after a timeout).
    const fonts = Promise.all([
      document.fonts.load('20px "Varela Round"'),
      document.fonts.load('16px "Nunito Sans"'),
      document.fonts.load('bold 16px "Nunito Sans"'),
    ]);
    await Promise.race([fonts, new Promise((r) => setTimeout(r, FONT_WAIT_MS))]);
    resetCapCache(); // capsules measure cap height with the real font from here on

    if (location.search.includes('debug'))
      console.info(`build ${__BUILD_MODE__} | save:${source}${readOnly ? ' (read-only)' : ''}${storageOk ? '' : ' (memory only)'}`);
    this.scene.start('Title');
  }
}
