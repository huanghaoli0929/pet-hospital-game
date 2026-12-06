import Phaser from 'phaser';
import { getCity, rules } from '../data/index.ts';
import type { LevelResult } from '../game/sim.ts';
import { levelKeys, t } from '../i18n.ts';
import { resultKeys } from '../string-keys.ts';
import { app, levelKey, persist } from '../state.ts';
import { Btn, COLORS, coinAmount, cover, fadeIn, fadeTo, fitColumn, reducedMotion, setAria, sfx, txt } from '../ui.ts';
import type { LevelRef } from './Clinic.ts';

export class Result extends Phaser.Scene {
  /** e2e: the Earned number (rolls up to its final value on a pass). */
  earnedLabel?: Phaser.GameObjects.Text;

  constructor() {
    super('Result');
  }

  create(data: LevelRef & { result: LevelResult }) {
    const { cityId, levelId, result } = data;
    const city = getCity(cityId)!;
    const key = levelKey(cityId, levelId);
    const s = app.save;
    const prevBest = s.bestCoins[key] ?? 0;
    s.levelStars[key] = Math.max(s.levelStars[key] ?? 0, result.stars);
    s.bestCoins[key] = Math.max(prevBest, result.earned);
    s.coins += result.earned;
    persist();

    const idx = city.levels.findIndex((l) => l.id === levelId);
    const next = city.levels[idx + 1];
    const nextUnlocked = !!next && (s.levelStars[key] ?? 0) >= rules.unlockNeedsStars;

    const goal = city.levels[idx].goal.earn;
    const rk = resultKeys(result.stars);
    const h1 = result.stars ? t(rk.h1) : t('RESULT_FAIL_H1');
    const sub = result.stars
      ? t(rk.sub)
      : result.failReason === 'lost' ? t('RESULT_FAIL_SUB_LOST') : result.failReason === 'earn' ? t('RESULT_FAIL_SUB_EARN', { goal }) : t('RESULT_FAIL_SUB_ANY');
    setAria(`${h1} ${sub}`);
    fadeIn(this);
    sfx(this, result.stars ? 'maximize_006' : 'error_004');

    const bg = this.add.image(0, 0, 'bg-street-melbourne');
    this.add.image(195, 430, 'result-panel').setDisplaySize(350, 600).setAlpha(0.35);
    const g = this.add.graphics();
    g.fillStyle(COLORS.paper, 0.96).fillRoundedRect(20, 130, 350, 600, 24);
    g.lineStyle(3, COLORS.inkN, 1).strokeRoundedRect(20, 130, 350, 600, 24);
    const keys = levelKeys(levelId);
    txt(this, 195, 166, keys ? t(keys.titleKey) : '', 16, { color: '#4b5563' }).setOrigin(0.5);
    txt(this, 195, 206, h1, 28, { head: true, align: 'center', wordWrap: { width: 320 } }).setOrigin(0.5);
    txt(this, 195, 250, sub, 16, { align: 'center', wordWrap: { width: 310 } }).setOrigin(0.5);

    for (let k = 0; k < 3; k++) {
      const star = this.add.image(115 + k * 80, 326, 'icon-star').setDisplaySize(64, 64).setAlpha(0.2);
      if (k < result.stars) {
        const delay = 400 + k * 150;
        this.tweens.add({ targets: star, alpha: 1, delay, duration: 150 });
        if (!reducedMotion()) this.tweens.add({ targets: star, scale: { from: star.scale * 1.3, to: star.scale }, delay, duration: 150 });
      }
    }

    const rowL = 60;
    const rowR = 330;
    const row = (y: number, label: string) => txt(this, rowL, y, label, 18, { head: true }).setOrigin(0, 0.5);
    row(410, t('STAT_EARNED'));
    const e = coinAmount(this, 0, 410, result.earned, 20);
    this.earnedLabel = e.label;
    e.icon.setX(rowR - e.label.width - 30);
    e.label.setX(rowR - e.label.width);
    row(456, t('STAT_LOST'));
    txt(this, rowR, 456, String(result.lost), 20, { head: true }).setOrigin(1, 0.5);
    row(502, t('STAT_BEST'));
    const b = coinAmount(this, 0, 502, s.bestCoins[key], 20);
    b.icon.setX(rowR - b.label.width - 30);
    b.label.setX(rowR - b.label.width);

    if (result.stars > 0) this.celebrate(e, result.earned);

    const nextBtn = new Btn(this, 195, 568, 290, 56, t('BTN_NEXT'), () => fadeTo(this, 'Clinic', { cityId, levelId: next!.id }), { color: COLORS.coral, fontSize: 22 });
    nextBtn.setVisible(nextUnlocked);
    const retryY = nextUnlocked ? 636 : 576;
    new Btn(this, 117, retryY + 10, 140, 52, t('BTN_RETRY'), () => fadeTo(this, 'Clinic', { cityId, levelId }), { color: nextUnlocked ? COLORS.teal : COLORS.coral });
    new Btn(this, 273, retryY + 10, 140, 52, t('BTN_MAP'), () => fadeTo(this, 'WorldMap'), { color: COLORS.inkN, fontSize: 16 });

    fitColumn(this, (v) => cover(bg, v.x, v.y, v.w, v.h));
  }

  /** Win only: check badge (0 ms), confetti (250 ms), coins into the Earned row after the stars (900 ms). */
  private celebrate(e: { icon: Phaser.GameObjects.Image; label: Phaser.GameObjects.Text }, earned: number) {
    const rm = reducedMotion();
    const cx = 195;
    const cy = 124; // badge sits on the panel's top edge, above the heading
    const R = 28;

    // a) Check mark: circle fills in, then the tick is drawn progressively (like stroke-dashoffset).
    const circle = this.add.circle(cx, cy, R, COLORS.teal).setStrokeStyle(3, 0xffffff).setDepth(10);
    const tick = this.add.graphics().setDepth(11);
    const pts = [new Phaser.Math.Vector2(cx - 12, cy + 1), new Phaser.Math.Vector2(cx - 4, cy + 10), new Phaser.Math.Vector2(cx + 13, cy - 9)];
    const l1 = pts[0].distance(pts[1]);
    const total = l1 + pts[1].distance(pts[2]);
    const drawTick = (p: number) => {
      const d = p * total;
      tick.clear().lineStyle(5, 0xffffff, 1).beginPath().moveTo(pts[0].x, pts[0].y);
      if (d <= l1) {
        const m = pts[0].clone().lerp(pts[1], d / l1);
        tick.lineTo(m.x, m.y);
      } else {
        const m = pts[1].clone().lerp(pts[2], (d - l1) / (total - l1));
        tick.lineTo(pts[1].x, pts[1].y).lineTo(m.x, m.y);
      }
      tick.strokePath();
    };
    if (rm) drawTick(1);
    else {
      circle.setScale(0);
      this.tweens.add({ targets: circle, scale: 1, duration: 220, ease: 'Back.Out' });
      this.tweens.addCounter({ from: 0, to: 1, delay: 200, duration: 500, ease: 'Sine.InOut', onUpdate: (tw) => drawTick(tw.getValue() ?? 0) });
    }
    if (rm) return; // no confetti, no flying coins; the earned number already shows its final value

    // b) Confetti: one burst, fall with gravity, fade out, destroy. No flashing.
    const palette = [COLORS.teal, COLORS.coral, COLORS.orange, COLORS.heart, COLORS.paw, 0xffd24a];
    this.time.delayedCall(250, () => {
      for (let i = 0; i < 40; i++) {
        const piece = this.add.rectangle(cx, cy, 7, 11, palette[i % palette.length]).setDepth(20).setAngle(Phaser.Math.Between(0, 180)).setName('confetti');
        const a = Phaser.Math.FloatBetween(-Math.PI * 0.95, -Math.PI * 0.05); // upward fan
        const sp = Phaser.Math.FloatBetween(120, 260);
        const vx = Math.cos(a) * sp;
        const vy = Math.sin(a) * sp;
        const dur = Phaser.Math.Between(1200, 1600);
        const T = dur / 1000;
        this.tweens.add({ targets: piece, angle: piece.angle + Phaser.Math.Between(-360, 360), duration: dur });
        this.tweens.add({ targets: piece, alpha: 0, delay: dur * 0.6, duration: dur * 0.4 });
        this.tweens.addCounter({
          from: 0, to: T, duration: dur,
          onUpdate: (tw) => {
            const s = tw.getValue() ?? 0;
            piece.setPosition(cx + vx * s, cy + vy * s + 0.5 * 520 * s * s);
          },
          onComplete: () => piece.destroy(),
        });
      }
    });

    // c) Coins fly from the stars into the Earned row; the number rolls up when the first one lands.
    if (earned <= 0) return;
    e.icon.setOrigin(0.5).setX(e.icon.x + e.icon.displayWidth / 2); // pop from its centre
    const to = { x: e.icon.x, y: e.icon.y };
    e.label.setText('0');
    const n = 6;
    for (let k = 0; k < n; k++) {
      const from = { x: 115 + (k * 160) / (n - 1), y: 326 };
      const ctrl = { x: (from.x + to.x) / 2 + (k - n / 2) * 18, y: Math.min(from.y, to.y) - 70 };
      const coin = this.add.image(from.x, from.y, 'icon-coin').setDisplaySize(22, 22).setDepth(15).setVisible(false);
      this.tweens.addCounter({
        from: 0, to: 1, delay: 900 + k * 70, duration: 600, ease: 'Quad.In',
        onStart: () => coin.setVisible(true),
        onUpdate: (tw) => {
          const p = tw.getValue() ?? 0;
          coin.setPosition(Phaser.Math.Interpolation.QuadraticBezier(p, from.x, ctrl.x, to.x), Phaser.Math.Interpolation.QuadraticBezier(p, from.y, ctrl.y, to.y));
        },
        onComplete: () => {
          coin.destroy();
          if (k > 0) return;
          const sx = e.icon.scaleX;
          const sy = e.icon.scaleY;
          this.tweens.add({ targets: e.icon, scaleX: sx * 1.3, scaleY: sy * 1.3, duration: 120, yoyo: true, ease: 'Quad.Out' });
          this.tweens.addCounter({ from: 0, to: earned, duration: 600, onUpdate: (tw) => e.label.setText(String(Math.round(tw.getValue() ?? 0))) });
        },
      });
    }
  }
}
