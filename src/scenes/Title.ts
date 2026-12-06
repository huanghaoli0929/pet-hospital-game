import Phaser from 'phaser';
import { t } from '../i18n.ts';
import { Btn, COLORS, cover, fadeIn, fadeTo, fitColumn, openSettings, reducedMotion, setAria, txt, type View } from '../ui.ts';
import { loadRest, markRestComplete, restReady } from '../assets/loader.ts';

// Both owner images are 1024×1280 with heads and boot soles on the same lines, so they share ONE scale and one bottom y.
// Opaque bounds (alpha > 40) measured from the files: x range per image, figure top and sole line (same in both).
const OWNER_SRC = { w: 1024, h: 1280, top: 103, sole: 1179, cat: [122, 903], dog: [204, 810] } as const;
const OWNER_GAP = 6; // between the cat's carrier and the dog
const FEET_MAX_Y = 676; // soles stay above the Play button / "Tap to start" (top ~685)
const TEXT_BOTTOM = 262; // below the tagline (2 lines at 390)
const OWNER_MAX_SCALE = 0.36;

export class Title extends Phaser.Scene {
  private view!: View;
  /** Shared scale of both owner images (debug/e2e: window.__game.scene.getScene('Title').ownerScale). */
  ownerScale = 0;

  constructor() {
    super('Title');
  }

  create() {
    fadeIn(this);
    setAria(t('ALT_TITLE_SCENE'));
    if (!restReady()) {
      this.load.once('complete', () => markRestComplete());
      loadRest(this);
      this.load.start();
      // Empty queue (everything already in memory) does not emit 'complete'.
      if (!this.load.isLoading()) markRestComplete();
    }
    const bg = this.add.image(0, 0, 'bg-street-melbourne');
    const cat = this.add.image(0, 0, 'title-owner-cat').setOrigin(0.5, 1);
    const dog = this.add.image(0, 0, 'title-owner-dog').setOrigin(0.5, 1);
    const name = txt(this, 195, 150, t('TITLE_GAME_NAME'), 36, { head: true, color: '#ffffff', align: 'center', wordWrap: { width: 350 } })
      .setOrigin(0.5)
      .setStroke('#1f2a44', 8);
    const tagline = txt(this, 195, 225, t('TITLE_TAGLINE'), 18, { color: '#ffffff', align: 'center', wordWrap: { width: 330 } })
      .setOrigin(0.5)
      .setStroke('#1f2a44', 4);
    const tap = txt(this, 195, 730, t('TITLE_TAP_TO_START'), 24, { head: true, color: '#ffffff' }).setOrigin(0.5).setStroke('#1f2a44', 6);
    this.tweens.add({ targets: tap, alpha: 0.45, duration: 900, yoyo: true, repeat: -1 }); // ~0.6 blinks/s, alpha only

    const play = new Btn(this, 195, 715, 240, 60, t('BTN_PLAY'), () => fadeTo(this, 'WorldMap'), { fontSize: 24, color: COLORS.coral });
    const settings = new Btn(this, 195, 790, 240, 52, t('BTN_SETTINGS'), () => openSettings(this, this.view), { color: COLORS.inkN });
    play.setVisible(false);
    settings.setVisible(false);

    // First gesture unlocks Web Audio (iOS Safari), then the menu appears.
    const zone = this.add.zone(0, 0, 10, 10).setOrigin(0).setInteractive();
    zone.once('pointerup', () => {
      const ctx = (this.sound as Phaser.Sound.WebAudioSoundManager).context;
      if (ctx?.state === 'suspended') void ctx.resume();
      this.sound.unlock?.();
      zone.destroy();
      tap.destroy();
      for (const b of [play, settings]) {
        b.setVisible(true).setAlpha(0);
        this.tweens.add({ targets: b, alpha: 1, duration: 250 });
        if (!reducedMotion()) this.tweens.add({ targets: b, y: { from: b.y + 12, to: b.y }, duration: 250, ease: 'Quad.Out' });
      }
    });

    fitColumn(this, (v) => {
      this.view = v;
      cover(bg, v.x, v.y, v.w, v.h);
      this.placeOwners(cat, dog, v);
      zone.setPosition(v.x, v.y).setSize(v.w, v.h);
      if (zone.input?.hitArea) (zone.input.hitArea as Phaser.Geom.Rectangle).setTo(0, 0, v.w, v.h);
    });
  }

  /** One scale for both: fit the pair side by side (wider in landscape) and between the tagline and the buttons. */
  private placeOwners(cat: Phaser.GameObjects.Image, dog: Phaser.GameObjects.Image, v: View) {
    const S = OWNER_SRC;
    const pairW = S.cat[1] - S.cat[0] + (S.dog[1] - S.dog[0]); // opaque widths, source px
    const availW = Math.min(v.w, 600) - 20;
    const s = Math.min(OWNER_MAX_SCALE, (availW - OWNER_GAP) / pairW, (FEET_MAX_Y - TEXT_BOTTOM) / (S.sole - S.top));
    this.ownerScale = s;
    const bottom = FEET_MAX_Y + (S.h - S.sole) * s; // image bottom (origin 0.5,1) so the soles sit on FEET_MAX_Y
    const left = 195 - (pairW * s + OWNER_GAP) / 2; // opaque pair centred on the column
    const catX = left + (S.w / 2 - S.cat[0]) * s;
    const dogX = left + (S.cat[1] - S.cat[0]) * s + OWNER_GAP + (S.w / 2 - S.dog[0]) * s;
    cat.setScale(s).setPosition(catX, bottom);
    dog.setScale(s).setPosition(dogX, bottom);
  }
}
