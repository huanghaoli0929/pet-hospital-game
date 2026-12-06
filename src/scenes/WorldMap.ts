import Phaser from 'phaser';
import gsap from 'gsap';
import { getCity, getCityIndex, rules } from '../data/index.ts';
import type { CityIndexEntry } from '../data/types.ts';
import type { SaveV2 } from '../save/save.ts';
import { app, levelKey } from '../state.ts';
import { levelKeys, t } from '../i18n.ts';
import { Btn, COLORS, deepScrollFactor, FONT_BODY, FONT_HEAD, fadeIn, fadeTo, openModal, reducedMotion, setAria, sfx, txt, type Modal } from '../ui.ts';
import {
  DRAG_THRESHOLD,
  FADE_WIDTH,
  clamp,
  focusScrollX,
  layoutWorldMap,
  type WorldMapLayout,
} from './world-map-layout.ts';

const PAD = 12;

type PlateBits = {
  city: CityIndexEntry;
  open: boolean;
  star?: Phaser.GameObjects.Image;
  starText?: Phaser.GameObjects.Text;
  dot: Phaser.GameObjects.Arc;
  plate: Phaser.GameObjects.Container;
  bg: Phaser.GameObjects.Rectangle;
  name: Phaser.GameObjects.Text;
  sub: Phaser.GameObjects.Text;
  lock?: Phaser.GameObjects.Image;
};

export class WorldMap extends Phaser.Scene {
  private slogan!: Phaser.GameObjects.Text;
  private progress!: Phaser.GameObjects.Text;
  private map!: Phaser.GameObjects.Image;
  private lines!: Phaser.GameObjects.Graphics;
  private toast!: Phaser.GameObjects.Text;
  private fadeL!: Phaser.GameObjects.Image;
  private fadeR!: Phaser.GameObjects.Image;
  private plates: PlateBits[] = [];
  private save!: SaveV2;
  private modal?: Modal;
  private edgeSource?: unknown;
  private layoutState?: WorldMapLayout;
  private focusedOnce = false;
  private userPanned = false;
  private panning = false;
  private panMoved = false;
  private panStart = { x: 0, scroll: 0, lastX: 0, lastT: 0, vx: 0 };
  private inertia?: gsap.core.Tween;

  constructor() {
    super('WorldMap');
  }

  create() {
    this.save = app.save;
    this.modal = undefined;
    this.userPanned = false;
    this.focusedOnce = false;
    fadeIn(this);
    setAria(`${t('TITLE_TAGLINE')} ${t('MAP_CLINICS_OPENED', this.openedCounts())}`);
    this.ensureFadeTextures();

    this.slogan = this.add
      .text(0, 0, t('TITLE_TAGLINE'), {
        fontFamily: FONT_BODY,
        resolution: 2,
        fontSize: '16px',
        color: '#ffffff',
        align: 'center',
      })
      .setOrigin(0.5, 0)
      .setScrollFactor(0)
      .setDepth(9);
    this.progress = this.add
      .text(0, 0, t('MAP_CLINICS_OPENED', this.openedCounts()), {
        fontFamily: FONT_HEAD,
        resolution: 2,
        fontSize: '20px',
        color: '#ffd24a',
        align: 'center',
      })
      .setOrigin(0.5, 0)
      .setScrollFactor(0)
      .setDepth(9);

    this.map = this.add.image(0, 0, 'bg-world-map').setOrigin(0.5).setDepth(0);
    this.lines = this.add.graphics().setDepth(1);
    this.plates = [];

    for (const city of getCityIndex().cities) {
      const id = city.id;
      const open = this.save.unlockedCities.includes(id) && !!getCity(id)?.levels.length;
      const dot = this.add.circle(0, 0, 5, open ? 0x0d9488 : 0x888888).setStrokeStyle(2, 0xffffff).setDepth(2);
      const bg = this.add.rectangle(0, 0, 132, 64, open ? 0x0d9488 : 0x3a3a4a).setStrokeStyle(2, 0xffffff);
      const name = this.add.text(0, -10, t(city.nameKey), { fontFamily: FONT_HEAD, fontSize: '15px', color: '#ffffff', resolution: 2 }).setOrigin(0.5);
      const sub = this.add
        .text(0, 12, open ? t('BTN_PLAY') : t('MAP_COMING_SOON'), {
          fontFamily: FONT_BODY,
          resolution: 2,
          fontSize: '12px',
          color: open ? '#d1fae5' : '#ffd24a',
        })
        .setOrigin(0.5);
      const kids: Phaser.GameObjects.GameObject[] = [bg, name, sub];
      let lock: Phaser.GameObjects.Image | undefined;
      let star: Phaser.GameObjects.Image | undefined;
      let starText: Phaser.GameObjects.Text | undefined;
      if (open) {
        star = this.add.image(0, 0, 'icon-star').setDisplaySize(16, 16);
        starText = this.add
          .text(0, 0, String(this.cityStars(id)), { fontFamily: FONT_HEAD, fontSize: '13px', color: '#ffd24a', resolution: 2 })
          .setOrigin(0, 0.5);
        kids.push(star, starText);
      } else {
        lock = this.add.image(-50, 0, 'badge-lock').setDisplaySize(22, 22);
        kids.push(lock);
      }
      const plate = this.add.container(0, 0, kids).setSize(132, 64).setInteractive({ useHandCursor: true }).setDepth(3);
      plate.on('pointerup', () => {
        if (this.panMoved) return;
        this.onPlate(city, open);
      });
      this.plates.push({ city, open, dot, plate, bg, name, sub, lock, star, starText });
    }

    this.fadeL = this.add.image(0, 0, 'map-fade-left').setOrigin(0, 0).setScrollFactor(0).setDepth(8);
    this.fadeR = this.add.image(0, 0, 'map-fade-right').setOrigin(1, 0).setScrollFactor(0).setDepth(8);

    this.toast = this.add
      .text(0, 0, '', {
        fontFamily: FONT_BODY,
        resolution: 2,
        fontSize: '15px',
        color: '#ffffff',
        backgroundColor: '#000000aa',
        padding: { x: 10, y: 8 },
        align: 'center',
        wordWrap: { width: 320 },
      })
      .setOrigin(0.5, 1)
      .setAlpha(0)
      .setDepth(10)
      .setScrollFactor(0);

    this.bindPan();
    this.layout();
    this.scale.on('resize', this.layout, this);
    const onTex = (key: string) => key === 'bg-world-map' && this.layout();
    this.textures.on(Phaser.Textures.Events.ADD, onTex);
    this.events.once('shutdown', () => this.textures.off(Phaser.Textures.Events.ADD, onTex));
    this.events.once('shutdown', () => {
      this.scale.off('resize', this.layout, this);
      this.killInertia();
    });
  }

  /** Average colour of a thin column at the texture's left or right edge (so the fades match the sea). */
  private edgeColour(side: 'left' | 'right'): [number, number, number] {
    const src = this.textures.get('bg-world-map').getSourceImage() as CanvasImageSource & { width: number; height: number };
    try {
      const col = 4;
      const c = document.createElement('canvas');
      c.width = col;
      c.height = src.height;
      const ctx = c.getContext('2d', { willReadFrequently: true })!;
      ctx.drawImage(src, side === 'left' ? 0 : src.width - col, 0, col, src.height, 0, 0, col, src.height);
      const d = ctx.getImageData(0, 0, col, src.height).data;
      let r = 0, g = 0, b = 0, n = 0;
      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] < 8) continue;
        r += d[i]; g += d[i + 1]; b += d[i + 2]; n++;
      }
      return n ? [Math.round(r / n), Math.round(g / n), Math.round(b / n)] : [27, 27, 47];
    } catch {
      return [27, 27, 47];
    }
  }

  private ensureFadeTextures() {
    // Recompute when the map texture changes (new art dropped in, or texture re-added).
    const source = this.textures.get('bg-world-map').getSourceImage();
    if (source === this.edgeSource && this.textures.exists('map-fade-left')) return;
    this.edgeSource = source;
    const make = (key: string, side: 'left' | 'right') => {
      if (this.textures.exists(key)) this.textures.remove(key);
      const [r, g, b] = this.edgeColour(side);
      const w = FADE_WIDTH;
      const tex = this.textures.createCanvas(key, w, 8);
      if (!tex) return;
      const ctx = tex.getContext();
      const grad = ctx.createLinearGradient(0, 0, w, 0);
      const solid = `rgba(${r},${g},${b},0.85)`;
      const clear = `rgba(${r},${g},${b},0)`;
      grad.addColorStop(0, side === 'left' ? solid : clear);
      grad.addColorStop(1, side === 'left' ? clear : solid);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, 8);
      tex.refresh();
    };
    make('map-fade-left', 'left');
    make('map-fade-right', 'right');
  }

  /** Exposed for tests: the colours the fades were built from. */
  fadeColours() {
    return { left: this.edgeColour('left'), right: this.edgeColour('right') };
  }

  private openedCounts() {
    const cities = getCityIndex().cities;
    return { opened: cities.filter((c) => app.save.unlockedCities.includes(c.id)).length, total: cities.length };
  }

  private cityStars(cityId: string) {
    const city = getCity(cityId);
    return (city?.levels ?? []).reduce((sum, l) => sum + (this.save.levelStars[levelKey(cityId, l.id)] ?? 0), 0);
  }

  private levelUnlocked(cityId: string, index: number) {
    const city = getCity(cityId)!;
    return index === 0 || (this.save.levelStars[levelKey(cityId, city.levels[index - 1].id)] ?? 0) >= rules.unlockNeedsStars;
  }

  /** Level select for an open city: one card per level (title, goal, stars, locked state). */
  private openLevelSelect(cityId: string) {
    const city = getCity(cityId)!;
    const { width, height } = this.scale;
    const W = Math.min(360, width - 24);
    const cardH = 104;
    const H = 90 + city.levels.length * (cardH + 12) + 76;
    this.panning = false;
    const m = openModal(this, { x: 0, y: 0, w: width, h: height }, W, H, { scrollFactor: 0 });
    this.modal = m;
    const p = m.panel;
    const top = -H / 2;
    const entry = getCityIndex().cities.find((c) => c.id === cityId)!;
    p.add(txt(this, 0, top + 38, t(entry.nameKey), 26, { head: true }).setOrigin(0.5));
    city.levels.forEach((l, i) => {
      const keys = levelKeys(l.id);
      const y = top + 80 + i * (cardH + 12);
      const unlocked = this.levelUnlocked(cityId, i);
      const stars = this.save.levelStars[levelKey(cityId, l.id)] ?? 0;
      const card = this.add.container(0, y + cardH / 2);
      const g = this.add.graphics();
      g.fillStyle(unlocked ? 0xffffff : 0xe5e7eb, 1).fillRoundedRect(-W / 2 + 16, -cardH / 2, W - 32, cardH, 14);
      g.lineStyle(2, unlocked ? COLORS.teal : COLORS.grey, 1).strokeRoundedRect(-W / 2 + 16, -cardH / 2, W - 32, cardH, 14);
      card.add(g);
      const left = -W / 2 + 30;
      card.add(txt(this, left, -cardH / 2 + 12, keys ? t(keys.titleKey) : l.title, 18, { head: true, color: unlocked ? '#1f2a44' : '#6b7280' }));
      card.add(
        txt(this, left, -cardH / 2 + 40, keys ? t(keys.goalKey) : '', 14, { color: unlocked ? '#374151' : '#6b7280', wordWrap: { width: W - 70 } }),
      );
      if (unlocked) {
        for (let k = 0; k < 3; k++)
          card.add(this.add.image(W / 2 - 40 - (2 - k) * 22, -cardH / 2 + 22, 'icon-star').setDisplaySize(20, 20).setAlpha(k < stars ? 1 : 0.25));
      } else {
        card.add(this.add.image(W / 2 - 44, -cardH / 2 + 22, 'icon-lock').setDisplaySize(24, 24));
      }
      card.setSize(W - 32, cardH).setInteractive(new Phaser.Geom.Rectangle(0, 0, W - 32, cardH), Phaser.Geom.Rectangle.Contains);
      card.setData('levelId', l.id);
      card.on('pointerup', () => {
        if (!unlocked) {
          sfx(this, 'error_004');
          return;
        }
        sfx(this, 'click_002');
        m.close();
        fadeTo(this, 'Clinic', { cityId, levelId: l.id });
      });
      p.add(card);
    });
    p.add(
      new Btn(this, 0, H / 2 - 44, 160, 52, t('BTN_BACK'), () => m.close(() => (this.modal = undefined)), { color: COLORS.inkN }),
    );
    deepScrollFactor(p, 0);
  }

  private bindPan() {
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      if (this.modal) return;
      const map = this.layoutState?.map;
      this.killInertia();
      this.panning = !!map?.pannable;
      this.panMoved = false;
      this.panStart = {
        x: p.x,
        scroll: this.cameras.main.scrollX,
        lastX: p.x,
        lastT: performance.now(),
        vx: 0,
      };
    });
    this.input.on('pointermove', (p: Phaser.Input.Pointer) => {
      const map = this.layoutState?.map;
      if (!this.panning || !p.isDown || !map?.pannable) return;
      const dx = p.x - this.panStart.x;
      if (!this.panMoved && Math.abs(dx) < DRAG_THRESHOLD) return;
      this.panMoved = true;
      this.userPanned = true;
      this.cameras.main.setScroll(clamp(this.panStart.scroll - dx, map.minScroll, map.maxScroll), 0);
      const now = performance.now();
      const dt = Math.max(8, now - this.panStart.lastT);
      this.panStart.vx = ((this.panStart.lastX - p.x) / dt) * 1000;
      this.panStart.lastX = p.x;
      this.panStart.lastT = now;
      this.syncFades();
    });
    this.input.on('pointerup', () => this.endPan());
    this.input.on('pointerupoutside', () => this.endPan());
  }

  private endPan() {
    if (!this.panning) return;
    this.panning = false;
    const map = this.layoutState?.map;
    if (!this.panMoved || !map?.pannable) {
      this.syncFades();
      return;
    }
    if (reducedMotion() || Math.abs(this.panStart.vx) < 80) {
      this.cameras.main.setScroll(clamp(this.cameras.main.scrollX, map.minScroll, map.maxScroll), 0);
      this.syncFades();
      return;
    }
    const dur = clamp(Math.abs(this.panStart.vx) / 2200, 0.2, 0.85);
    const end = clamp(this.cameras.main.scrollX + this.panStart.vx * dur * 0.42, map.minScroll, map.maxScroll);
    this.inertia = gsap.to(this.cameras.main, {
      scrollX: end,
      duration: dur,
      ease: 'power2.out',
      onUpdate: () => this.syncFades(),
    });
  }

  private killInertia() {
    this.inertia?.kill();
    this.inertia = undefined;
    gsap.killTweensOf(this.cameras.main);
  }

  private syncFades() {
    const map = this.layoutState?.map;
    const cam = this.cameras.main;
    if (!map?.pannable) {
      this.fadeL.setVisible(false);
      this.fadeR.setVisible(false);
      return;
    }
    this.fadeL.setVisible(cam.scrollX > map.minScroll + 1);
    this.fadeR.setVisible(cam.scrollX < map.maxScroll - 1);
  }

  private onPlate(city: CityIndexEntry, open: boolean) {
    if (this.modal) return;
    sfx(this, 'click_002');
    if (open) {
      this.openLevelSelect(city.id);
      return;
    }
    this.toast.setText(t('MAP_LOCKED_HINT'));
    this.toast.setAlpha(1);
    this.time.removeAllEvents();
    this.time.delayedCall(2200, () => this.toast.setAlpha(0));
  }

  private applyPlateStyle(p: PlateBits, compact: boolean, pw: number, ph: number) {
    p.bg.setSize(pw, ph);
    p.plate.setSize(pw, ph);
    const hit = p.plate.input?.hitArea as Phaser.Geom.Rectangle | undefined;
    if (hit?.setTo) hit.setTo(0, 0, pw, ph); // container hit areas start at the top-left

    if (compact) {
      p.name.setFontSize(14).setY(p.open ? -8 : 0);
      if (p.open) {
        p.sub.setVisible(true).setText(t('BTN_PLAY')).setFontSize(11).setPosition(-12, 10);
        p.star?.setPosition(14, 10).setDisplaySize(13, 13);
        p.starText?.setPosition(22, 10).setFontSize(11);
        p.name.setX(0);
      } else {
        p.sub.setVisible(false);
        p.name.setX(8);
        p.lock?.setPosition(-pw / 2 + 14, 0).setDisplaySize(18, 18);
      }
    } else {
      p.name.setFontSize(15).setY(-10);
      p.sub.setVisible(true).setText(p.open ? t('BTN_PLAY') : t('MAP_COMING_SOON')).setFontSize(12).setPosition(p.open ? -14 : 8, 12);
      p.star?.setPosition(16, 12).setDisplaySize(16, 16);
      p.starText?.setPosition(26, 12).setFontSize(13);
      p.name.setX(p.open ? 0 : 8);
      p.lock?.setPosition(-pw / 2 + 16, 0).setDisplaySize(22, 22);
    }
  }

  private latestUnlockedId(): string {
    const ids = this.save.unlockedCities.filter((id) => this.plates.some((p) => p.city.id === id));
    return ids.at(-1) ?? 'melbourne';
  }

  private applyStartFocus() {
    const placed = this.layoutState;
    if (!placed) return;
    const focusId = this.latestUnlockedId();
    const focus = placed.cities.find((c) => c.id === focusId) ?? placed.cities.find((c) => c.id === 'melbourne');
    const x = focus ? focusScrollX(placed.map, focus.dot.x) : 0;
    this.cameras.main.setScroll(x, 0);
    this.focusedOnce = true;
  }

  layout = () => {
    const { width, height } = this.scale;
    this.ensureFadeTextures();
    this.fadeL.setTexture('map-fade-left');
    this.fadeR.setTexture('map-fade-right');
    this.slogan.setPosition(width / 2, 10).setWordWrapWidth(width - PAD * 2);
    const afterSlogan = 10 + this.slogan.height + 8;
    this.progress.setPosition(width / 2, afterSlogan);
    const headerBottom = afterSlogan + this.progress.height + 12;
    const src = this.textures.get('bg-world-map').getSourceImage() as { width: number; height: number };
    const placed = layoutWorldMap(
      width,
      height,
      headerBottom,
      this.plates.map((p) => ({ id: p.city.id, mapPos: p.city.mapPos })),
      src.width,
      src.height,
    );
    const prevMax = this.layoutState?.map.maxScroll ?? 0;
    const prevScroll = this.cameras.main.scrollX;
    this.layoutState = placed;
    const { compact, plateSize, map } = placed;
    this.map.setPosition(map.x + map.w / 2, map.y + map.h / 2).setDisplaySize(map.w, map.h);

    this.lines.clear().lineStyle(2, 0xffffff, 0.85);
    this.plates.forEach((p, i) => {
      const item = placed.cities[i];
      this.applyPlateStyle(p, compact, plateSize.w, plateSize.h);
      p.dot.setPosition(item.dot.x, item.dot.y);
      p.plate.setPosition(item.plate.x + item.plate.w / 2, item.plate.y + item.plate.h / 2);
      this.lines.lineBetween(item.dot.x, item.dot.y, item.lineTo.x, item.lineTo.y);
    });

    const cam = this.cameras.main;
    if (map.pannable) cam.setBounds(map.x, 0, map.w, height);
    else cam.setBounds(0, 0, width, height);

    // Keep the opening focus until the player pans. A scene restart or a
    // resize right after create can otherwise reset scrollX to 0 and then
    // "preserve" that zero.
    if (!this.userPanned) {
      this.applyStartFocus();
    } else if (map.pannable) {
      const ratio = prevMax > 0 ? prevScroll / prevMax : 0;
      cam.setScroll(clamp(ratio * map.maxScroll, map.minScroll, map.maxScroll), 0);
    } else {
      cam.setScroll(0, 0);
    }

    this.fadeL.setPosition(0, map.y).setDisplaySize(FADE_WIDTH, map.h);
    this.fadeR.setPosition(width, map.y).setDisplaySize(FADE_WIDTH, map.h);
    this.syncFades();

    this.toast.setPosition(width / 2, height - 20).setStyle({ wordWrap: { width: width - 32 } });
  };
}
