// Capsules (pills): HUD readouts and pill buttons. HHL's optical-alignment rule, all variables in ONE place.
// - Icon and text are centred on the visual centre: text on its cap height (not the line box), measured with the real
//   font after fonts load; glyph icons whose visual mass is off-centre get an optical offset.
// - Padding compensation: the icon side gets a bit less padding than the text side so both look equal; a larger radius
//   gets a bit more padding at the ends. The icon-text gap scales with font size.
// Pure maths (capsulePadding / capsuleLayout) has no Phaser value import, so node:test can check it.
import type Phaser from 'phaser';
import { FONT_BODY, FONT_HEAD } from './fonts.ts';
import { reducedMotion, sfx } from './feedback.ts';

/** Every capsule size is a multiple of the font size (em). Change values here only. */
export const CAPSULE = {
  heightEm: 2.0, // capsule height
  iconEm: 1.3, // icon box
  gapEm: 0.35, // icon-text gap
  pad: {
    textOnly: 0.8, // both ends
    iconOnly: 0.45, // both ends (icon-only capsules come out close to round)
    iconSide: 0.6, // icon+text: icon end (less: the icon's round silhouette reads as extra space)
    textSide: 0.8, // icon+text: text end
  },
  radiusPad: 0.12, // + radiusPad × radius at each end: a rounder end needs a bit more room
  minHit: 50, // logical px; >= 48 CSS px at the smallest column zoom (0.97)
};

/** Optical offsets, as a fraction of the icon box (+y = down). From each PNG's alpha centroid vs its box centre. */
export const OPTICAL: Record<string, { x: number; y: number }> = {
  'icon-heart': { x: 0, y: 0.05 }, // mass sits high (the point is thin)
  'icon-paw': { x: 0, y: -0.016 },
};

export type CapsuleForm = 'iconOnly' | 'textOnly' | 'iconText';

export interface CapsulePadding { h: number; r: number; left: number; right: number; gap: number; icon: number }

/** Padding set for one of the three forms, from the font size (icon is always on the left). */
export function capsulePadding(fontSize: number, form: CapsuleForm, height = Math.round(fontSize * CAPSULE.heightEm), iconSize?: number): CapsulePadding {
  const f = fontSize;
  const r = height / 2;
  const end = CAPSULE.radiusPad * r;
  const P = CAPSULE.pad;
  const icon = iconSize ?? Math.round(f * CAPSULE.iconEm);
  if (form === 'iconOnly') return { h: height, r, left: P.iconOnly * f + end, right: P.iconOnly * f + end, gap: 0, icon };
  if (form === 'textOnly') return { h: height, r, left: P.textOnly * f + end, right: P.textOnly * f + end, gap: 0, icon: 0 };
  return { h: height, r, left: P.iconSide * f + end, right: P.textSide * f + end, gap: CAPSULE.gapEm * f, icon };
}

export interface CapsuleLayout extends CapsulePadding {
  w: number;
  /** Centre x of the icon and left x of the text, relative to the capsule centre. */
  iconX: number;
  textX: number;
}

export function capsuleLayout(o: { fontSize: number; form: CapsuleForm; textWidth?: number; height?: number; minWidth?: number; iconSize?: number }): CapsuleLayout {
  const p = capsulePadding(o.fontSize, o.form, o.height, o.iconSize);
  const tw = o.form === 'iconOnly' ? 0 : (o.textWidth ?? 0);
  const content = p.icon + p.gap + tw;
  const natural = p.left + content + p.right;
  const w = Math.max(natural, o.minWidth ?? 0, p.h); // never narrower than a circle
  const extra = (w - natural) / 2; // centre the content when widened
  const x0 = -w / 2 + p.left + extra;
  return { ...p, w, iconX: x0 + p.icon / 2, textX: x0 + p.icon + p.gap };
}

// ---- cap-height measurement (real font; call after document.fonts is ready, Boot waits for it) ----
const capCache = new Map<string, number>();
let measureCtx: CanvasRenderingContext2D | null = null;

/** Cap height in px of `font` (CSS font shorthand), from the glyph "H". Cached per font string. */
export function capHeight(font: string, fontSize: number): number {
  const hit = capCache.get(font);
  if (hit !== undefined) return hit;
  measureCtx ??= document.createElement('canvas').getContext('2d');
  let cap = fontSize * 0.7; // fallback if no canvas
  if (measureCtx) {
    measureCtx.font = font;
    const m = measureCtx.measureText('H');
    if (m.actualBoundingBoxAscent > 0) cap = m.actualBoundingBoxAscent;
  }
  capCache.set(font, cap);
  return cap;
}

/** Call once fonts have loaded so later measurements use the real font. */
export function resetCapCache() {
  capCache.clear();
}

/** Top y (origin 0) that puts the cap-height band of a one-line Text centred on y = 0. */
export function capCentreTop(text: Phaser.GameObjects.Text): number {
  const st = text.style;
  const size = parseFloat(String(st.fontSize));
  const cap = capHeight(`${st.fontStyle ? st.fontStyle + ' ' : ''}${st.fontSize} ${st.fontFamily}`, size);
  const ascent = text.getTextMetrics().ascent;
  const baseline = (text.padding.top ?? 0) + st.strokeThickness / 2 + ascent;
  return cap / 2 - baseline;
}

// ---- the one helper for every capsule ----
export interface CapsuleOpts {
  icon?: string;
  text?: string;
  fontSize: number;
  head?: boolean;
  fill?: number;
  fillAlpha?: number;
  stroke?: number;
  strokeAlpha?: number;
  color?: string;
  height?: number;
  minWidth?: number;
  /** Icon box in px (default CAPSULE.iconEm × font size). */
  iconSize?: number;
  /** Makes it a pill button (hit area >= CAPSULE.minHit; press feedback; click sound). */
  onTap?: () => void;
  sound?: string | null;
}

export interface Capsule {
  box: Phaser.GameObjects.Container;
  label?: Phaser.GameObjects.Text;
  icon?: Phaser.GameObjects.Image;
  readonly w: number;
  readonly h: number;
  setText(s: string): Capsule;
  /** Capsule left x in the parent's coordinates. */
  left(): number;
  right(): number;
}

export function capsule(scene: Phaser.Scene, x: number, y: number, o: CapsuleOpts): Capsule {
  const form: CapsuleForm = o.icon && o.text !== undefined ? 'iconText' : o.icon ? 'iconOnly' : 'textOnly';
  const box = scene.add.container(x, y);
  const bg = scene.add.graphics();
  box.add(bg);
  let icon: Phaser.GameObjects.Image | undefined;
  let label: Phaser.GameObjects.Text | undefined;
  if (o.icon) {
    icon = scene.add.image(0, 0, o.icon);
    box.add(icon);
  }
  if (form !== 'iconOnly') {
    label = scene.add.text(0, 0, o.text ?? '', {
      fontFamily: o.head ? FONT_HEAD : FONT_BODY,
      fontSize: `${o.fontSize}px`,
      color: o.color ?? '#1f2a44',
      resolution: 2,
    });
    box.add(label);
  }
  const hit = { w: 0, h: 0 };
  let L = capsuleLayout({ fontSize: o.fontSize, form, textWidth: label?.width, height: o.height, minWidth: o.minWidth, iconSize: o.iconSize });

  const layout = () => {
    L = capsuleLayout({ fontSize: o.fontSize, form, textWidth: label?.width, height: o.height, minWidth: o.minWidth, iconSize: o.iconSize });
    bg.clear();
    bg.fillStyle(o.fill ?? 0xffffff, o.fillAlpha ?? 0.9).fillRoundedRect(-L.w / 2, -L.h / 2, L.w, L.h, L.r);
    if (o.stroke !== undefined) bg.lineStyle(2, o.stroke, o.strokeAlpha ?? 0.9).strokeRoundedRect(-L.w / 2, -L.h / 2, L.w, L.h, L.r);
    if (icon) {
      const off = OPTICAL[o.icon!] ?? { x: 0, y: 0 };
      icon.setDisplaySize(L.icon, L.icon).setPosition(L.iconX + off.x * L.icon, off.y * L.icon);
    }
    if (label) label.setOrigin(0, 0).setPosition(form === 'textOnly' ? -label.width / 2 : L.textX, capCentreTop(label));
    // Pill buttons: hit area >= minHit, measured from the container's top-left (Phaser adds displayOrigin = size / 2).
    hit.w = Math.max(L.w, o.onTap ? CAPSULE.minHit : 0);
    hit.h = Math.max(L.h, o.onTap ? CAPSULE.minHit : 0);
    box.setSize(hit.w, hit.h);
  };
  layout();

  if (o.onTap) {
    box.setInteractive(hit, (a: typeof hit, px: number, py: number) => px >= 0 && py >= 0 && px <= a.w && py <= a.h);
    if (box.input) box.input.cursor = 'pointer';
  }

  const api: Capsule = {
    box,
    label,
    icon,
    get w() { return L.w; },
    get h() { return L.h; },
    setText(s: string) {
      label?.setText(s);
      layout();
      return api;
    },
    left: () => box.x - L.w / 2,
    right: () => box.x + L.w / 2,
  };

  if (o.onTap) bindPress(scene, box, o.onTap, o.sound);
  return api;
}

function bindPress(scene: Phaser.Scene, box: Phaser.GameObjects.Container, onTap: () => void, sound?: string | null) {
  let pressed = false;
  box.on('pointerdown', () => {
    pressed = true;
    if (reducedMotion()) box.setAlpha(0.75);
    else scene.tweens.add({ targets: box, scale: 0.94, duration: 90, ease: 'Quad.Out' });
  });
  const release = (fire: boolean) => {
    if (!pressed) return;
    pressed = false;
    box.setAlpha(1);
    scene.tweens.add({ targets: box, scale: 1, duration: reducedMotion() ? 0 : 120, ease: 'Quad.Out' });
    if (fire) {
      if (sound !== null) sfx(scene, sound ?? 'click_002');
      onTap();
    }
  };
  box.on('pointerup', () => release(true));
  box.on('pointerout', () => release(false));
}
