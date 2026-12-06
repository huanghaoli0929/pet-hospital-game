import Phaser from 'phaser';
import gsap from 'gsap';
import { app, persist } from './state.ts';
import { t } from './i18n.ts';
import type { ReduceMotionSetting } from './save/save.ts';

import { FONT_BODY, FONT_HEAD } from './fonts.ts';
import { reducedMotion, sfx } from './feedback.ts';
import { whenPlayable } from './loading-ui.ts';

export { FONT_HEAD, FONT_BODY } from './fonts.ts';
export { prefersReducedMotion, reducedMotion, sfx } from './feedback.ts';

// Motion: Phaser tweens for anything in the game world; GSAP only for UI details (modal pop, map inertia).

export const COLORS = {
  bg: 0x1b1b2f,
  ink: '#1f2a44',
  inkN: 0x1f2a44,
  paper: 0xfff8ee,
  teal: 0x0d9488,
  tealDark: 0x0b7a70,
  coral: 0xe76f51,
  grey: 0x8a8f9c,
  orange: 0xf28c28,
  heart: 0xe5486b,
  paw: 0x3fa7d6,
  gold: '#ffd24a',
};

export const ms = (n: number) => (reducedMotion() ? 0 : n);

export function txt(
  scene: Phaser.Scene,
  x: number,
  y: number,
  s: string,
  size: number,
  style: Phaser.Types.GameObjects.Text.TextStyle & { head?: boolean } = {},
) {
  const { head, ...rest } = style;
  return scene.add.text(x, y, s, {
    fontFamily: head ? FONT_HEAD : FONT_BODY,
    fontSize: `${size}px`,
    color: COLORS.ink,
    resolution: 2,
    ...rest,
  });
}

export function setSound(scene: Phaser.Scene, on: boolean) {
  app.save.settings.sound = on;
  scene.sound.mute = !on;
  persist();
}

export function setReduceMotion(v: ReduceMotionSetting) {
  app.save.settings.reduceMotion = v;
  persist();
}

// ---- accessibility: the canvas gets a label per screen; tips and toasts go to a polite live region ----
export function setAria(label: string) {
  document.getElementById('game')?.setAttribute('aria-label', label);
}
export function announce(text: string) {
  const el = document.getElementById('live');
  if (el) el.textContent = text;
}

// ---- buttons ----
export interface BtnOpts {
  color?: number;
  textColor?: string;
  fontSize?: number;
  icon?: string;
  head?: boolean;
  sound?: string | null;
}

export class Btn extends Phaser.GameObjects.Container {
  bg: Phaser.GameObjects.Graphics;
  label: Phaser.GameObjects.Text;
  icon?: Phaser.GameObjects.Image;
  w: number;
  h: number;
  enabled = true;
  private color: number;
  private pressed = false;

  constructor(scene: Phaser.Scene, x: number, y: number, w: number, h: number, text: string, onTap: () => void, o: BtnOpts = {}) {
    super(scene, x, y);
    // 50 logical px: still >= 48 CSS px at the smallest column zoom (0.97 at 1180×820).
    this.w = w = Math.max(50, w);
    this.h = h = Math.max(50, h);
    this.color = o.color ?? COLORS.teal;
    this.bg = scene.add.graphics();
    this.label = txt(scene, 0, 0, text, o.fontSize ?? 18, { color: o.textColor ?? '#ffffff', head: o.head ?? true }).setOrigin(0.5);
    this.add([this.bg, this.label]);
    if (o.icon) {
      this.icon = scene.add.image(0, 0, o.icon).setDisplaySize(24, 24);
      this.add(this.icon);
    }
    this.layoutInner();
    this.draw();
    this.setSize(w, h);
    // Container hit areas are measured from the top-left (Phaser adds displayOrigin = size / 2).
    this.setInteractive(new Phaser.Geom.Rectangle(0, 0, w, h), Phaser.Geom.Rectangle.Contains);
    if (this.input) this.input.cursor = 'pointer';
    this.on('pointerdown', () => {
      if (!this.enabled) return;
      this.pressed = true;
      if (reducedMotion()) this.setAlpha(0.75);
      else scene.tweens.add({ targets: this, scale: 0.94, duration: 90, ease: 'Quad.Out' });
    });
    const release = (fire: boolean) => {
      if (!this.pressed) return;
      this.pressed = false;
      this.setAlpha(1);
      scene.tweens.add({ targets: this, scale: 1, duration: reducedMotion() ? 0 : 120, ease: 'Quad.Out' });
      if (fire && this.enabled) {
        if (o.sound !== null) sfx(scene, o.sound ?? 'click_002');
        onTap();
      }
    };
    this.on('pointerup', () => release(true));
    this.on('pointerout', () => release(false));
    scene.add.existing(this);
  }

  private layoutInner() {
    if (this.icon) {
      const gap = this.label.text ? 6 : 0;
      const total = 24 + gap + this.label.width;
      this.icon.setPosition(-total / 2 + 12, 0);
      this.label.setPosition(-total / 2 + 24 + gap + this.label.width / 2, 0);
    }
  }

  private draw() {
    this.bg.clear();
    this.bg.fillStyle(this.enabled ? this.color : COLORS.grey, 1);
    this.bg.fillRoundedRect(-this.w / 2, -this.h / 2, this.w, this.h, Math.min(16, this.h / 2));
    this.bg.lineStyle(2, 0xffffff, 0.9);
    this.bg.strokeRoundedRect(-this.w / 2, -this.h / 2, this.w, this.h, Math.min(16, this.h / 2));
  }

  setText(s: string) {
    this.label.setText(s);
    this.layoutInner();
    return this;
  }

  setEnabled(on: boolean) {
    this.enabled = on;
    this.draw();
    return this;
  }
}

// ---- scene transitions (camera fade = colour/alpha only, so it is fine under reduced motion) ----
export function fadeIn(scene: Phaser.Scene) {
  scene.cameras.main.fadeIn(400, 27, 27, 47);
}

export function fadeTo(scene: Phaser.Scene, key: string, data?: object) {
  const go = () => {
    scene.input.enabled = false;
    const cam = scene.cameras.main;
    cam.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, () => scene.scene.start(key, data));
    cam.fadeOut(400, 27, 27, 47);
  };
  if (key === 'WorldMap' || key === 'Clinic' || key === 'Result') whenPlayable(scene, go, key);
  else go();
}

// ---- portrait column: one 390×844 logical layout, scaled to fit and centred ----
export const COLUMN = { w: 390, h: 844 };
export type View = { x: number; y: number; w: number; h: number; zoom: number };

export function fitColumn(scene: Phaser.Scene, layout: (v: View) => void) {
  const apply = () => {
    const { width, height } = scene.scale;
    const zoom = Math.min(width / COLUMN.w, height / COLUMN.h);
    const cam = scene.cameras.main;
    cam.setZoom(zoom);
    cam.centerOn(COLUMN.w / 2, COLUMN.h / 2);
    const w = width / zoom;
    const h = height / zoom;
    layout({ x: (COLUMN.w - w) / 2, y: (COLUMN.h - h) / 2, w, h, zoom });
  };
  apply();
  scene.scale.on('resize', apply);
  scene.events.once('shutdown', () => scene.scale.off('resize', apply));
}

/** Official clinic-art edge colour, used for Clinic landscape letterbox only. Title/Result keep Teal #45A999. */
export const CLINIC_EDGE = 0x21626e;
const CLINIC_EDGE_TEX = '__clinic-edge-fill';

/** Image scaled to cover a rect (centre anchor). */
export function cover(img: Phaser.GameObjects.Image, x: number, y: number, w: number, h: number) {
  // Clinic sides must meet the official art's edge; Title and Result keep bg-street-melbourne (Teal #45A999).
  // The street PNG itself is not modified.
  if (img.scene.scene.key === 'Clinic' && img.texture.key === 'bg-street-melbourne') {
    const textures = img.scene.textures;
    if (!textures.exists(CLINIC_EDGE_TEX)) {
      const tex = textures.createCanvas(CLINIC_EDGE_TEX, 8, 8);
      const ctx = tex?.getContext();
      if (tex && ctx) {
        ctx.fillStyle = '#21626E';
        ctx.fillRect(0, 0, 8, 8);
        tex.refresh();
      }
    }
    img.setTexture(CLINIC_EDGE_TEX);
  }
  const src = img.texture.getSourceImage() as { width: number; height: number };
  const s = Math.max(w / src.width, h / src.height);
  img.setPosition(x + w / 2, y + h / 2).setScale(s);
}

/** Phaser hit-tests children of a container with their own scrollFactor, so set it on every descendant. */
export function deepScrollFactor(obj: Phaser.GameObjects.GameObject, sf: number) {
  (obj as unknown as Phaser.GameObjects.Components.ScrollFactor).setScrollFactor?.(sf);
  if (obj instanceof Phaser.GameObjects.Container) obj.each((c: Phaser.GameObjects.GameObject) => deepScrollFactor(c, sf));
}

// ---- modal: dim + panel, scale+fade in 300 ms, out ~210 ms ----
export interface Modal {
  panel: Phaser.GameObjects.Container;
  close: (then?: () => void) => void;
}

export function openModal(
  scene: Phaser.Scene,
  area: { x: number; y: number; w: number; h: number },
  panelW: number,
  panelH: number,
  opts: { scrollFactor?: number; depth?: number } = {},
): Modal {
  const depth = opts.depth ?? 1000;
  const sf = opts.scrollFactor ?? 1;
  const dim = scene.add
    .rectangle(area.x - 4, area.y - 4, area.w + 8, area.h + 8, 0x000000, 0.55)
    .setOrigin(0)
    .setDepth(depth)
    .setScrollFactor(sf)
    .setInteractive();
  const panel = scene.add.container(area.x + area.w / 2, area.y + area.h / 2).setDepth(depth + 1).setScrollFactor(sf);
  const bg = scene.add.graphics();
  bg.fillStyle(COLORS.paper, 1).fillRoundedRect(-panelW / 2, -panelH / 2, panelW, panelH, 20);
  bg.lineStyle(3, COLORS.inkN, 1).strokeRoundedRect(-panelW / 2, -panelH / 2, panelW, panelH, 20);
  panel.add(bg);
  const rm = reducedMotion();
  gsap.fromTo(dim, { alpha: 0 }, { alpha: 1, duration: 0.25 });
  gsap.fromTo(panel, { alpha: 0, scale: rm ? 1 : 0.9 }, { alpha: 1, scale: 1, duration: 0.3, ease: 'back.out(1.4)' });
  let closed = false;
  return {
    panel,
    close(then) {
      if (closed) return;
      closed = true;
      panel.iterate((c: Phaser.GameObjects.GameObject) => c.disableInteractive?.());
      gsap.to(dim, { alpha: 0, duration: 0.2 });
      gsap.to(panel, {
        alpha: 0,
        scale: rm ? 1 : 0.94,
        duration: 0.21,
        onComplete: () => {
          dim.destroy();
          panel.destroy();
          then?.();
        },
      });
    },
  };
}

/** Settings panel (Title and Pause): sound, reduce motion (device/on/off), disclaimer. */
export function openSettings(scene: Phaser.Scene, area: { x: number; y: number; w: number; h: number }, opts: { scrollFactor?: number } = {}, onClose?: () => void) {
  const W = Math.min(350, area.w - 24);
  const H = 470;
  const m = openModal(scene, area, W, H, { ...opts, depth: 2000 });
  const p = m.panel;
  const top = -H / 2;
  p.add(txt(scene, 0, top + 34, t('SETTINGS_H1'), 26, { head: true }).setOrigin(0.5));

  p.add(txt(scene, -W / 2 + 24, top + 96, t('SETTINGS_SOUND'), 18, { head: true }).setOrigin(0, 0.5));
  const onOff = () => t(app.save.settings.sound ? 'SETTINGS_REDUCE_MOTION_ON' : 'SETTINGS_REDUCE_MOTION_OFF');
  const soundBtn = new Btn(scene, W / 2 - 74, top + 96, 110, 48, onOff(), () => {
    setSound(scene, !app.save.settings.sound);
    soundBtn.setText(onOff());
  });
  p.add(soundBtn);

  p.add(txt(scene, -W / 2 + 24, top + 160, t('SETTINGS_REDUCE_MOTION'), 18, { head: true }).setOrigin(0, 0.5));
  const status = txt(scene, -W / 2 + 24, top + 190, '', 15, { color: '#4b5563' }).setOrigin(0, 0.5);
  p.add(status);
  const bw = (W - 48 - 16) / 2;
  const on = new Btn(scene, -W / 2 + 24 + bw / 2, top + 240, bw, 48, t('SETTINGS_REDUCE_MOTION_ON'), () => pick('on'));
  const off = new Btn(scene, W / 2 - 24 - bw / 2, top + 240, bw, 48, t('SETTINGS_REDUCE_MOTION_OFF'), () => pick('off'));
  const dev = new Btn(scene, 0, top + 300, W - 48, 48, t('SETTINGS_REDUCE_MOTION_USE_DEVICE'), () => pick('device'), { fontSize: 16 });
  p.add([on, off, dev]);
  const refresh = () => {
    const s = app.save.settings.reduceMotion;
    status.setText(s === 'device' ? t('SETTINGS_REDUCE_MOTION_FOLLOWING') : t(s === 'on' ? 'SETTINGS_REDUCE_MOTION_ON' : 'SETTINGS_REDUCE_MOTION_OFF'));
    on.setAlpha(s === 'on' ? 1 : 0.6);
    off.setAlpha(s === 'off' ? 1 : 0.6);
    dev.setAlpha(s === 'device' ? 1 : 0.6);
  };
  const pick = (v: ReduceMotionSetting) => {
    setReduceMotion(v);
    refresh();
  };
  refresh();

  p.add(txt(scene, 0, top + 362, t('SETTINGS_DISCLAIMER'), 14, { color: '#4b5563', align: 'center', wordWrap: { width: W - 40 } }).setOrigin(0.5));
  p.add(new Btn(scene, 0, H / 2 - 44, 160, 52, t('BTN_BACK'), () => m.close(onClose), { color: COLORS.inkN }));
  return m;
}

/** Small "coin icon + number" pair; returns both so the caller can reposition. */
export function coinAmount(scene: Phaser.Scene, x: number, y: number, n: number, size = 18, color = COLORS.ink) {
  const icon = scene.add.image(x, y, 'icon-coin').setDisplaySize(size + 4, size + 4).setOrigin(0, 0.5);
  const label = txt(scene, x + size + 8, y, String(n), size, { color, head: true }).setOrigin(0, 0.5);
  return { icon, label };
}
