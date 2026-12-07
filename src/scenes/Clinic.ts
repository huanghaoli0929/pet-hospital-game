import Phaser from 'phaser';
import { getCity, getCityIndex, rules } from '../data/index.ts';
import type { CityConfig, RoomId } from '../data/types.ts';
import { Sim, type Guest, type SimEvent } from '../game/sim.ts';
import { has, levelKeys, ownerBubbles, petBubbles, t } from '../i18n.ts';
import { app, persist } from '../state.ts';
import {
  Btn, COLORS, COLUMN, announce, cover, fadeIn, fadeTo, fitColumn, openModal, openSettings, reducedMotion, setAria, setSound, sfx, txt,
  type Modal, type View,
} from '../ui.ts';
import { capCentreTop, capsule, type Capsule } from '../ui-capsule.ts';
import { GOAL_CARD, GUIDE, QUEUE_BADGE, STYLE_C, fingerAt, fingerOpaqueBox, goalCardWidth, guideCycleMs } from '../feature-style.ts';
import { caseKey, roomKey } from '../string-keys.ts';
import { SPEECH_BUBBLE, speechWrapWidth } from '../speech-bubble.ts';
import { BAR_W, CARD_W, HEART_HIT, OWNER_AT, PET_AT, SELECT_HIT, type Rect } from '../card-layout.ts';
import {
  ALL_POLYS, BAR_Y, CHECKOUT_STAND, LABEL_AT, QUEUE_STAND, RECEPTION_STAND, ROOM_POLYS, SEAT_Y, TRAY,
  bounds, centroid, flatPoints, hitRoom, inflate, pointInPolygon, seatXs,
} from '../clinic-layout.ts';

export interface LevelRef { cityId: string; levelId: string }
type Pt = { x: number; y: number };

// Logical layout (390×844 portrait column; see ui.fitColumn). The smallest zoom at the target sizes is
// 820/844 = 0.97, so hit areas are >= 50 logical px and gaps >= 9 to stay >= 48 / 8 CSS px.
// A guest card is 68 wide: heart hit area y -20..30 (bars), owner/select hit area y 39..117.
// Card geometry lives in src/card-layout.ts (shared with the spec 23 §7 Q3 test).
const inRect = (p: Pt, r: Rect) => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;

const strokePoly = (g: Phaser.GameObjects.Graphics, pts: readonly Pt[], close = true) => {
  if (!pts.length) return;
  g.beginPath();
  g.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) g.lineTo(pts[i].x, pts[i].y);
  if (close) g.closePath();
};
const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];

interface GuestView {
  id: number;
  owner: Phaser.GameObjects.Container;
  pet: Phaser.GameObjects.Container;
  opRow: Phaser.GameObjects.Container;
  ownerImg: Phaser.GameObjects.Image;
  petImg: Phaser.GameObjects.Image;
  opFill: Phaser.GameObjects.Rectangle;
  pmFill: Phaser.GameObjects.Rectangle;
  heart: Phaser.GameObjects.Image;
  ring: Phaser.GameObjects.Graphics;
  outline: Phaser.GameObjects.Graphics;
  emote: Phaser.GameObjects.Image;
  toyBadge: Phaser.GameObjects.Image;
  caseLabel: Phaser.GameObjects.Text;
  ownerAt?: Pt;
  petAt?: Pt;
  lastShake: number;
  gone: boolean;
  scaleBase: { owner: number; pet: number };
}

/** Spec 23 §3 guide step: one or two sub-steps (one cut-out at a time); info steps auto-dismiss. */
interface GuideStep { key: string; info: boolean; subs: { rect: () => Rect | null; card?: boolean; done?: () => boolean }[]; endOn: (e: SimEvent) => boolean; onShow?: () => void }
const TUTORIAL_KEYS = ['TUTORIAL_1', 'TUTORIAL_2', 'TUTORIAL_3', 'TUTORIAL_4', 'TUTORIAL_QUEUE', 'TUTORIAL_5', 'TUTORIAL_6', 'TUTORIAL_7', 'TUTORIAL_7_TAP', 'TUTORIAL_8', 'TUTORIAL_9'];

export class Clinic extends Phaser.Scene {
  sim!: Sim;
  ref!: LevelRef;
  private city!: CityConfig;
  private views = new Map<number, GuestView>();
  private view!: View;
  private paused = false;
  private finished = false;
  private speed = 1;
  private selected: number | null = null;
  private toySelected = false;
  private press: { kind?: string; id?: number; room?: RoomId; sx: number; sy: number; drag: boolean } | null = null;
  private pauseModal?: Modal;
  private settingsOpen = false;
  /** HUD capsules; `goal.label` is the goal Text (e2e checks it stays on one line). */
  hud!: { time: Capsule; earned: Capsule; lost: Capsule; goal: Capsule };
  private pauseBtn!: Capsule;
  private muteBtn!: Capsule;
  private rooms: { id: RoomId; rect: Rect; poly: readonly Pt[]; open: boolean; gfx: Phaser.GameObjects.Graphics; prog: Phaser.GameObjects.Rectangle }[] = [];
  private toyUi?: { zone: Phaser.GameObjects.Zone; img: Phaser.GameObjects.Image; ring: Phaser.GameObjects.Graphics; label: Phaser.GameObjects.Text; drag: Phaser.GameObjects.Image };
  private reassureUi!: Capsule;
  private bg!: Phaser.GameObjects.Image;
  private street!: Phaser.GameObjects.Image;
  private nextBubbleAt = 0;
  /** Spec 23 §2: the sim (timer, OP/PM, arrivals) does not advance until Start on the goal card has closed. */
  started = false;
  private card?: { root: Phaser.GameObjects.Container; dim: Phaser.GameObjects.Rectangle; start: Capsule; w: number; h: number; texts: string[]; finalY: number; maxOffset: number };
  private badges = new Map<number, { outer: Phaser.GameObjects.Container; inner: Phaser.GameObjects.Container; label: Phaser.GameObjects.Text }>();
  private shakeMax = 0;
  private announced: string[] = [];
  private pend: { key: string; id?: number }[] = [];
  private guide?: {
    step: GuideStep; sub: number; shownAt: number; target: Rect; hole: Rect;
    dim: Phaser.GameObjects.Graphics; bubble: Phaser.GameObjects.Container; got?: Capsule; skip: Capsule;
    finger?: Phaser.GameObjects.Container; fingerKind?: 'texture' | 'placeholder'; fingerFlip?: boolean; fingerRest?: Pt; loop?: Phaser.Tweens.Tween; ripples: number;
  };
  private bubbles = 0;
  private onVisibility = () => {
    if (document.visibilityState === 'hidden') this.openPause();
  };

  constructor() {
    super('Clinic');
  }



  create(ref: LevelRef) {
    this.ref = ref;
    this.city = getCity(ref.cityId)!;
    const params = new URLSearchParams(location.search);
    const seed = params.has('debug') && params.get('seed') ? Number(params.get('seed')) : Date.now();
    this.sim = new Sim(this.city, ref.levelId, rules, seed);
    this.speed = params.has('debug') ? Math.max(0.1, Number(params.get('speed')) || 1) : 1;
    this.views = new Map();
    this.paused = false;
    this.finished = false;
    this.selected = null;
    this.toySelected = false;
    this.press = null;
    this.pauseModal = undefined;
    this.settingsOpen = false;
    this.rooms = [];
    this.toyUi = undefined;
    this.bubbles = 0;
    this.nextBubbleAt = rules.bubbles.minGapSec;
    this.started = false;
    this.card = undefined;
    this.badges = new Map();
    this.shakeMax = 0;
    this.announced = [];
    this.pend = [];
    this.guide = undefined;
    if (params.has('debug')) (window as unknown as { __clinic: Clinic }).__clinic = this;

    const keys = levelKeys(ref.levelId);
    setAria(`${keys ? t(keys.titleKey) : ''}. ${keys ? t(keys.goalKey) : ''}`);
    fadeIn(this);

    this.street = this.add.image(0, 0, 'bg-street-melbourne').setDepth(-20);
    this.bg = this.add.image(0, 0, 'bg-clinic-melbourne').setDepth(-19);
    this.buildStatic();
    this.buildHud();
    this.buildBottomBar();

    this.bindInput();
    fitColumn(this, (v) => {
      this.view = v;
      cover(this.street, v.x, v.y, v.w, v.h);
      // Clinic interior spans the full visible height and its own 0.695 aspect; street fills the sides in landscape.
      const src = this.bg.texture.getSourceImage() as { width: number; height: number };
      const h = Math.max(COLUMN.h, v.h);
      const w = Math.max(COLUMN.w, h * (src.width / src.height));
      this.bg.setDisplaySize(w, h).setPosition(COLUMN.w / 2, COLUMN.h / 2);
    });

    document.addEventListener('visibilitychange', this.onVisibility);
    this.events.once('shutdown', () => document.removeEventListener('visibilitychange', this.onVisibility));
    this.openGoalCard();
    if (params.has('hotspots')) this.drawHotspotOverlay();
  }

  // ---------- static scenery ----------
  private panel(x: number, y: number, w: number, h: number, fill: number, alpha: number, stroke = COLORS.inkN, depth = -10) {
    const g = this.add.graphics().setDepth(depth);
    g.fillStyle(fill, alpha).fillRoundedRect(x, y, w, h, 12);
    g.lineStyle(2, stroke, 0.8).strokeRoundedRect(x, y, w, h, 12);
    return g;
  }

  private label(x: number, y: number, s: string) {
    return txt(this, x, y, s, 13, { head: true, color: '#ffffff', backgroundColor: '#1f2a44cc', padding: { x: 6, y: 2 } }).setOrigin(0.5).setDepth(-5);
  }

  private buildStatic() {
    this.label(LABEL_AT.reception.x, LABEL_AT.reception.y, t('ROOM_RECEPTION'));

    const n = this.sim.level.seats;
    this.seatX = seatXs(n);
    const tray = this.add.graphics().setDepth(-12);
    tray.fillStyle(COLORS.inkN, 0.45).fillRoundedRect(TRAY.x, TRAY.y, TRAY.w, TRAY.h, TRAY.radius);
    tray.lineStyle(2, COLORS.inkN, 0.7).strokeRoundedRect(TRAY.x, TRAY.y, TRAY.w, TRAY.h, TRAY.radius);
    this.label(LABEL_AT.tray.x, LABEL_AT.tray.y, t('ROOM_WAITING'));

    rules.roomOrder.forEach((id) => {
      const poly = ROOM_POLYS[id];
      const rect = bounds(poly);
      const c = centroid(poly);
      const open = this.sim.level.rooms.includes(id);
      const gfx = this.add.graphics().setDepth(-10);
      const label = LABEL_AT[id];
      const progY = label.y + 18;
      const progW = Math.min(72, rect.w - 24);
      this.add.rectangle(label.x, progY, progW, 8, 0x000000, 0.15).setDepth(-5);
      const prog = this.add.rectangle(label.x - progW / 2, progY, 0, 8, COLORS.teal).setOrigin(0, 0.5).setDepth(-4);
      txt(this, label.x, label.y, t(roomKey(id)), 15, { head: true, color: open ? '#ffffff' : '#9ca3af', backgroundColor: '#1f2a44cc', padding: { x: 6, y: 2 } }).setOrigin(0.5).setDepth(-4);
      if (!open) {
        this.add.image(c.x, c.y, 'overlay-room-closed').setDisplaySize(Math.min(rect.w, 80), Math.min(rect.h, 80)).setAlpha(0.55).setDepth(-6);
        this.add.image(c.x, c.y, 'icon-lock').setDisplaySize(32, 32).setDepth(-4);
      } else {
        const geom = new Phaser.Geom.Polygon(flatPoints(poly));
        const zone = this.add.zone(0, 0, COLUMN.w, COLUMN.h).setOrigin(0);
        zone.setInteractive(geom, Phaser.Geom.Polygon.Contains);
        zone.setData({ kind: 'room', room: id });
      }
      this.rooms.push({ id, rect, poly, open, gfx, prog });
    });

    this.label(LABEL_AT.checkout.x, LABEL_AT.checkout.y, t('ROOM_CHECKOUT'));
  }

  /** Review overlay: translucent polygons on the official art. Shown only with ?hotspots. */
  private drawHotspotOverlay() {
    const g = this.add.graphics().setDepth(850);
    const colours: Record<string, number> = {
      exam: 0x2ee6c0, treatment: 0xff7a4a, pharmacy: 0x9dce6a,
      reception: 0xf2d14b, checkout: 0x6aa8ff, door: 0xc9a27a, tray: 0xddeeff,
    };
    for (const [id, poly] of Object.entries(ALL_POLYS)) {
      const c = colours[id] ?? 0xffffff;
      g.fillStyle(c, 0.28);
      strokePoly(g, poly);
      g.fillPath();
      g.lineStyle(2, c, 0.95);
      strokePoly(g, poly);
      g.strokePath();
    }
  }
  private seatX: number[] = [];

  private roomOf(id: RoomId) {
    return this.rooms.find((r) => r.id === id);
  }

  private drawRooms() {
    const sel = this.selected !== null ? this.sim.guest(this.selected) : undefined;
    for (const r of this.rooms) {
      const busy = r.open && this.sim.rooms[r.id] !== null;
      const target = !!sel && sel.room === r.id && !busy;
      const g = r.gfx.clear();
      // Light fill so the official isometric art stays visible; stroke and the busy ring follow the polygon.
      g.fillStyle(r.open ? 0xffffff : 0xd1d5db, r.open ? 0.08 : 0.28);
      strokePoly(g, r.poly);
      g.fillPath();
      g.lineStyle(target ? 4 : 2, target ? 0xf2b705 : r.open ? COLORS.teal : COLORS.grey, 1);
      strokePoly(g, r.poly);
      g.strokePath();
      if (busy) {
        const R = QUEUE_BADGE.ring;
        g.lineStyle(R.width, STYLE_C.teal, 1);
        strokePoly(g, inflate(r.poly, R.outset));
        g.strokePath();
      }
      const queued = this.sim.queue.filter((q) => q.room === r.id).length;
      const label = LABEL_AT[r.id];
      if (queued > 0) {
        const n = String(queued);
        const cx = label.x + 44;
        const cy = label.y;
        g.fillStyle(STYLE_C.teal, 1).fillCircle(cx, cy, 10);
        if (!r.gfx.getData('qText')) {
          const txtN = txt(this, cx, cy, n, 12, { head: true, color: '#ffffff' }).setOrigin(0.5).setDepth(-3);
          r.gfx.setData('qText', txtN);
        } else {
          (r.gfx.getData('qText') as Phaser.GameObjects.Text).setText(n).setPosition(cx, cy).setVisible(true);
        }
      } else if (r.gfx.getData('qText')) {
        (r.gfx.getData('qText') as Phaser.GameObjects.Text).setVisible(false);
      }
      const gid = r.open ? this.sim.rooms[r.id] : null;
      const gst = gid != null ? this.sim.guest(gid) : undefined;
      const progW = Math.min(72, r.rect.w - 24);
      r.prog.width = gst ? progW * (1 - Math.max(0, gst.timer) / gst.timerTotal) : 0;
    }
  }

  // ---------- HUD ----------
  private buildHud() {
    // Capsules only (no full-width bar), so the clinic art shows between them. All sizes come from ui-capsule.ts.
    const row1 = 28;
    const base = { fontSize: 17, head: true, fillAlpha: 0.92, stroke: COLORS.inkN, strokeAlpha: 0.3 };
    const time = capsule(this, 0, row1, { ...base, icon: 'icon-clock', text: '' });
    const earned = capsule(this, 0, row1, { ...base, icon: 'icon-coin', text: '0' });
    const lost = capsule(this, 0, row1, { ...base, text: '' });
    const keys = levelKeys(this.ref.levelId);
    const goal = capsule(this, 0, 66, { fontSize: 13, text: keys ? t(keys.hudGoalKey) : '', fillAlpha: 0.88, stroke: COLORS.inkN, strokeAlpha: 0.25 });
    for (const c of [time, earned, lost, goal]) c.box.setDepth(701);
    this.hud = { time, earned, lost, goal };
    this.pauseBtn = capsule(this, 0, row1, { fontSize: 15, head: true, text: t('BTN_PAUSE'), fill: COLORS.inkN, fillAlpha: 1, color: '#ffffff', onTap: () => this.openPause() });
    this.pauseBtn.box.setDepth(702).setX(COLUMN.w - 8 - this.pauseBtn.w / 2);
    this.flowHud();
  }

  /** Capsules grow with their text, so chain them left to right (6 px apart). */
  private flowHud() {
    let x = 8;
    for (const c of [this.hud.time, this.hud.earned, this.hud.lost]) {
      c.box.setX(x + c.w / 2);
      x += c.w + 6;
    }
    this.hud.goal.box.setX(8 + this.hud.goal.w / 2);
  }

  private placeMute() {
    this.muteBtn.box.setX(COLUMN.w - 12 - this.muteBtn.w / 2);
  }

  private buildBottomBar() {
    const g = this.add.graphics().setDepth(700);
    g.fillStyle(0xffffff, 0.78).fillRoundedRect(4, BAR_Y, 382, 58, 14);
    g.lineStyle(2, COLORS.inkN, 0.35).strokeRoundedRect(4, BAR_Y, 382, 58, 14);
    const cy = BAR_Y + 29;
    if (this.sim.has('comfortToy')) {
      const ring = this.add.graphics().setDepth(701);
      const img = this.add.image(40, cy, 'prop-comfort-toy').setDisplaySize(46, 46).setDepth(702);
      const label = txt(this, 72, cy, t('TOY_NAME'), 14, { head: true }).setOrigin(0, 0.5).setDepth(701);
      const zone = this.add.zone(8, BAR_Y + 2, 64, 54).setOrigin(0).setInteractive().setDepth(703);
      zone.setData({ kind: 'toy' });
      const drag = this.add.image(0, 0, 'prop-comfort-toy').setDisplaySize(44, 44).setDepth(950).setVisible(false);
      this.toyUi = { zone, img, ring, label, drag };
    }
    // Reassure status: a fixed-width capsule so the countdown digits do not make it jump.
    this.reassureUi = capsule(this, 0, cy, { fontSize: 14, head: true, icon: 'icon-heart', text: t('BTN_REASSURE'), fill: 0xfde2e8, fillAlpha: 1, minWidth: 112 });
    this.reassureUi.box.setDepth(701).setX(180 + this.reassureUi.w / 2);
    const muteText = () => t(app.save.settings.sound ? 'BTN_MUTE' : 'BTN_UNMUTE');
    this.muteBtn = capsule(this, 0, cy, { fontSize: 14, head: true, text: muteText(), fill: COLORS.inkN, fillAlpha: 1, color: '#ffffff', minWidth: 74, onTap: () => {
      setSound(this, !app.save.settings.sound);
      this.muteBtn.setText(muteText());
      this.placeMute();
    } });
    this.muteBtn.box.setDepth(702);
    this.placeMute();
  }

  private zoneRect(z: Phaser.GameObjects.Zone): Rect {
    return { x: z.x, y: z.y, w: z.width, h: z.height };
  }

  // ---------- guests ----------
  private makeView(g: Guest): GuestView {
    const owner = this.add.container(-90, SEAT_Y).setDepth(100);
    const pet = this.add.container(-90, SEAT_Y).setDepth(101);
    const outline = this.add.graphics().setVisible(false);
    outline.lineStyle(3, 0xf2b705, 1).strokeRoundedRect(-3, 34, CARD_W + 6, 86, 12);
    const ring = this.add.graphics();
    const opRow = this.add.container(0, 0);
    const heart = this.add.image(7, 7, 'icon-heart').setDisplaySize(15, 15);
    const opBg = this.add.rectangle(16, 3, BAR_W, 9, 0x000000, 0.25).setOrigin(0).setStrokeStyle(1, 0xffffff);
    const opFill = this.add.rectangle(16, 3, BAR_W, 9, COLORS.heart).setOrigin(0);
    opRow.add([heart, opBg, opFill]);
    const ownerImg = this.add.image(24, 67, `owner-${g.owner}-calm`).setDisplaySize(44, 59);
    const caseLabel = txt(this, CARD_W / 2, 99, t(caseKey(g.condition)), 11, {
      head: true, color: '#ffffff', backgroundColor: '#1f2a44', padding: { x: 4, y: 1 }, align: 'center', wordWrap: { width: CARD_W - 10 },
    }).setOrigin(0.5, 0);
    const sel = this.add.zone(SELECT_HIT.x, SELECT_HIT.y, SELECT_HIT.w, SELECT_HIT.h).setOrigin(0).setInteractive();
    sel.setData({ kind: 'guest', id: g.id });
    const hz = this.add.zone(HEART_HIT.x, HEART_HIT.y, HEART_HIT.w, HEART_HIT.h).setOrigin(0).setInteractive();
    hz.setData({ kind: 'heart', id: g.id });
    owner.add([outline, ring, opRow, ownerImg, sel, hz]);
    caseLabel.setDepth(GUIDE.depthCaseLabel).setScrollFactor(1);

    const paw = this.add.image(7, 23, 'icon-paw').setDisplaySize(15, 15);
    const pmBg = this.add.rectangle(16, 19, BAR_W, 9, 0x000000, 0.25).setOrigin(0).setStrokeStyle(1, 0xffffff);
    const pmFill = this.add.rectangle(16, 19, BAR_W, 9, COLORS.paw).setOrigin(0);
    const petImg = this.add.image(PET_AT.x, PET_AT.y, `pet-${g.pet}-calm`).setDisplaySize(36, 36);
    const emote = this.add.image(PET_AT.x + 16, PET_AT.y - 22, 'emote-worried').setDisplaySize(24, 24).setVisible(false);
    const toyBadge = this.add.image(PET_AT.x - 18, PET_AT.y - 14, 'prop-comfort-toy').setDisplaySize(20, 20).setVisible(false);
    pet.add([paw, pmBg, pmFill, petImg, emote, toyBadge]);
    const v: GuestView = {
      id: g.id, owner, pet, opRow, ownerImg, petImg, opFill, pmFill, heart, ring, outline, emote, toyBadge, caseLabel,
      lastShake: 0, gone: false, scaleBase: { owner: ownerImg.scaleX, pet: petImg.scaleX },
    };
    owner.setAlpha(0);
    pet.setAlpha(0);
    this.tweens.add({ targets: [owner, pet], alpha: 1, duration: 250 });
    this.views.set(g.id, v);
    this.syncCaseLabel(v);
    return v;
  }

  private ownerTarget(g: Guest): Pt | null {
    switch (g.phase) {
      case 'door': {
        const i = this.sim.doorQueue().findIndex((d) => d.id === g.id);
        if (i === 0 && !this.sim.guests.some((x) => x.phase === 'checkin')) return { ...RECEPTION_STAND };
        const slot = this.sim.guests.some((x) => x.phase === 'checkin') ? i : i - 1;
        const p = QUEUE_STAND[Math.min(Math.max(slot, 0), QUEUE_STAND.length - 1)];
        return { ...p };
      }
      case 'checkin':
        return { ...RECEPTION_STAND };
      case 'waiting':
      case 'treating':
      case 'toCheckout':
        return { x: this.seatX[g.seat], y: SEAT_Y };
      case 'checkout':
        return { ...CHECKOUT_STAND };
      default:
        return null;
    }
  }

  private petTarget(g: Guest, owner: Pt): Pt {
    if (g.phase === 'treating') {
      const c = centroid(this.roomOf(g.room)!.poly);
      return { x: c.x - PET_AT.x, y: c.y - PET_AT.y + 8 };
    }
    return owner;
  }

  private moveTo(obj: Phaser.GameObjects.Container, p: Pt, duration = 320) {
    this.tweens.killTweensOf(obj);
    if (reducedMotion()) {
      // No travel: swap place with a quick fade (alpha only).
      obj.setPosition(p.x, p.y).setAlpha(0.2);
      this.tweens.add({ targets: obj, alpha: 1, duration: 160 });
      return;
    }
    obj.setAlpha(1);
    this.tweens.add({ targets: obj, x: p.x, y: p.y, duration, ease: 'Cubic.Out' });
  }


  private syncCaseLabel(v: GuestView) {
    const label = v.caseLabel;
    label.setPosition(v.owner.x + CARD_W / 2, v.owner.y + 99)
      .setVisible(v.owner.visible)
      .setAlpha(v.owner.alpha)
      .setDepth(GUIDE.depthCaseLabel);
  }

  private queueHidden(g: Guest) {
    if (g.phase !== 'door') return false;
    const i = this.sim.doorQueue().findIndex((d) => d.id === g.id);
    const checkingIn = this.sim.guests.some((x) => x.phase === 'checkin');
    return (checkingIn ? i : i - 1) >= QUEUE_STAND.length;
  }

  private syncGuests(now: number) {
    const F = rules.faces;
    for (const g of this.sim.guests) {
      let v = this.views.get(g.id);
      if (g.phase === 'gone') {
        if (v && !v.gone) this.leave(v, g);
        continue;
      }
      v ??= this.makeView(g);
      const dragging = this.press?.drag && this.press.kind === 'guest' && this.press.id === g.id;
      const o = this.ownerTarget(g);
      if (o && !dragging) {
        const p = this.petTarget(g, o);
        if (!v.ownerAt || v.ownerAt.x !== o.x || v.ownerAt.y !== o.y) {
          this.moveTo(v.owner, o);
          v.ownerAt = o;
        }
        if (!v.petAt || v.petAt.x !== p.x || v.petAt.y !== p.y) {
          this.moveTo(v.pet, p, g.phase === 'treating' ? 340 : 320);
          v.petAt = p;
        }
      }
      const hidden = this.queueHidden(g);
      v.owner.setVisible(!hidden);
      v.pet.setVisible(!hidden);
      this.syncCaseLabel(v);

      // bars
      v.opFill.width = (BAR_W * g.op) / 100;
      v.pmFill.width = (BAR_W * g.pm) / 100;
      const low = rules.lowBarWarnBelow;
      v.opFill.fillColor = g.op < low ? COLORS.orange : COLORS.heart;
      v.pmFill.fillColor = g.pm < low ? COLORS.orange : COLORS.paw;
      if (g.op < low && !reducedMotion() && now - v.lastShake > 400) {
        v.lastShake = now; // <= 2.5 shakes per second
        this.tweens.add({ targets: v.opRow, x: { from: -2, to: 2 }, duration: 60, yoyo: true, onComplete: () => v.opRow.setX(0) });
      }
      const canHeart = this.sim.canReassure(g.id);
      v.heart.setAlpha(canHeart ? 1 : 0.45);

      // faces
      const face = g.phase === 'toCheckout' || g.phase === 'checkout' ? 'happy' : g.pm >= F.petCalmGte ? 'calm' : 'uneasy';
      const petKey = `pet-${g.pet}-${face}`;
      if (v.petImg.texture.key !== petKey) v.petImg.setTexture(petKey);
      const ownerKey = `owner-${g.owner}-${g.op < F.ownerWorriedBelow ? 'worried' : 'calm'}`;
      if (v.ownerImg.texture.key !== ownerKey) v.ownerImg.setTexture(ownerKey);
      const scared = g.pm < F.petUneasyGte;
      v.emote.setVisible(g.panic || (scared && g.phase !== 'treating'));
      if (g.panic) v.emote.setTexture('emote-angry');
      else v.emote.setTexture('emote-worried');
      v.toyBadge.setVisible(g.toyLeft > 0);

      // check-in progress ring
      v.ring.clear();
      if (g.phase === 'checkin') {
        v.ring.lineStyle(5, COLORS.teal, 1);
        v.ring.beginPath();
        v.ring.arc(24, 67, 30, -Math.PI / 2, -Math.PI / 2 + 2 * Math.PI * (1 - g.timer / g.timerTotal));
        v.ring.strokePath();
      }

      const isSel = this.selected === g.id && g.phase === 'waiting';
      if (isSel !== v.outline.visible) this.setSelectedLook(v, isSel);
    }
    if (this.selected !== null && this.sim.guest(this.selected)?.phase !== 'waiting') this.selected = null;
  }

  private setSelectedLook(v: GuestView, on: boolean) {
    v.outline.setVisible(on);
    v.owner.setDepth(on ? 110 : 100);
    v.pet.setDepth(on ? 111 : 101);
    if (reducedMotion()) return;
    const k = on ? 1.1 : 1;
    this.tweens.add({ targets: v.ownerImg, scaleX: v.scaleBase.owner * k, scaleY: v.scaleBase.owner * k, duration: 120, ease: 'Quad.Out' });
    this.tweens.add({ targets: v.petImg, scaleX: v.scaleBase.pet * k, scaleY: v.scaleBase.pet * k, duration: 120, ease: 'Quad.Out' });
  }

  private leave(v: GuestView, g: Guest) {
    v.gone = true;
    this.tweens.killTweensOf([v.owner, v.pet]);
    if (g.outcome === 'lost') {
      v.emote.setTexture('emote-angry').setVisible(true);
      v.owner.setAlpha(0.6);
      v.pet.setAlpha(0.6);
    }
    const out = reducedMotion() ? {} : { x: g.outcome === 'lost' ? -100 : COLUMN.w + 40 };
    this.tweens.add({
      targets: [v.owner, v.pet],
      ...out,
      alpha: 0,
      delay: g.outcome === 'lost' ? 500 : 250,
      duration: 500,
      onUpdate: () => this.syncCaseLabel(v),
      onComplete: () => {
        v.caseLabel.destroy();
        v.owner.destroy();
        v.pet.destroy();
        this.views.delete(v.id);
      },
    });
  }

  private cardRect(id: number): Rect | null {
    const v = this.views.get(id);
    if (!v || v.gone) return null;
    return { x: v.owner.x, y: v.owner.y + SELECT_HIT.y, w: CARD_W, h: SELECT_HIT.h };
  }

  /** Owner portrait box (the face the tutorial finger should land on). */
  private ownerRect(id: number): Rect | null {
    const v = this.views.get(id);
    if (!v || v.gone) return null;
    return { x: v.owner.x + OWNER_AT.x - 22, y: v.owner.y + OWNER_AT.y - 29.5, w: 44, h: 59 };
  }

  private caseLabelRect(id: number): Rect | null {
    const v = this.views.get(id);
    if (!v || v.gone || !v.caseLabel.visible) return null;
    const label = v.caseLabel;
    return {
      x: label.x - label.width * label.originX,
      y: label.y - label.height * label.originY,
      w: label.width,
      h: label.height,
    };
  }

  // ---------- input ----------
  private bindInput() {
    this.input.on('pointerdown', (p: Phaser.Input.Pointer, objs: Phaser.GameObjects.GameObject[]) => {
      if (!this.started || this.paused || this.finished) return;
      const o = objs[0];
      const kind = o?.getData?.('kind') as string | undefined;
      if (o && !kind) return; // a button
      this.press = { kind, id: o?.getData('id'), room: o?.getData('room'), sx: p.x, sy: p.y, drag: false };
    });
    this.input.on('pointermove', (p: Phaser.Input.Pointer) => {
      const pr = this.press;
      if (!pr || !p.isDown) return;
      if (!pr.drag && Math.hypot(p.x - pr.sx, p.y - pr.sy) > 10) {
        if (pr.kind === 'guest' && this.sim.guest(pr.id!)?.phase === 'waiting') {
          pr.drag = true;
          this.selected = pr.id!;
        } else if (pr.kind === 'toy' && this.sim.toy.state === 'ready') {
          pr.drag = true;
          this.toyUi!.drag.setVisible(true);
        }
      }
      if (!pr.drag) return;
      if (pr.kind === 'guest') {
        const v = this.views.get(pr.id!);
        if (!v) return;
        this.tweens.killTweensOf([v.owner, v.pet]);
        v.owner.setPosition(p.worldX - CARD_W / 2, p.worldY - 70).setAlpha(1);
        v.pet.setPosition(p.worldX - CARD_W / 2, p.worldY - 70).setAlpha(1);
        this.syncCaseLabel(v);
        v.ownerAt = undefined;
        v.petAt = undefined;
      } else {
        this.toyUi!.drag.setPosition(p.worldX, p.worldY);
      }
    });
    const up = (p: Phaser.Input.Pointer, objs: Phaser.GameObjects.GameObject[]) => {
      const pr = this.press;
      this.press = null;
      if (!pr || this.paused || this.finished) return;
      const at = { x: p.worldX, y: p.worldY };
      if (pr.drag) {
        if (pr.kind === 'guest') {
          const roomId = hitRoom(at); const room = roomId ? this.rooms.find((r) => r.open && r.id === roomId) : undefined;
          if (room) this.tryDispatch(pr.id!, room.id);
        } else {
          this.toyUi!.drag.setVisible(false);
          const target = this.sim.active().find((g) => g.phase === 'waiting' && inRect(at, this.cardRect(g.id) ?? { x: 0, y: 0, w: 0, h: 0 }));
          if (target) this.giveToy(target.id);
        }
        return;
      }
      const o = objs[0];
      if (o && o.getData?.('kind') !== pr.kind) return;
      if (pr.kind === 'guest') this.tapGuest(pr.id!);
      else if (pr.kind === 'heart') this.tapHeart(pr.id!);
      else if (pr.kind === 'room') this.tapRoom(pr.room!);
      else if (pr.kind === 'toy') this.tapToy();
      else {
        this.selected = null;
        this.toySelected = false;
      }
    };
    this.input.on('pointerup', up);
    this.input.on('pointerupoutside', (p: Phaser.Input.Pointer) => up(p, []));
  }

  private tapGuest(id: number) {
    const g = this.sim.guest(id);
    if (!g) return;
    if (this.toySelected && g.phase === 'waiting') {
      this.giveToy(id);
      return;
    }
    if (g.phase === 'waiting') {
      // Spec §1.1: tapping a queued guest cancels its dispatch; otherwise select / deselect as before.
      if (this.sim.cancelQueued(id)) {
        sfx(this, 'click_002');
        return;
      }
      this.selected = this.selected === id ? null : id;
      sfx(this, this.selected ? 'select_003' : 'click_002');
      return;
    }
    if (g.phase === 'door' || g.phase === 'checkout') {
      if (this.sim.tapGuest(id)) sfx(this, 'click_002');
    } else if (g.phase === 'treating') {
      sfx(this, 'click_002');
    }
  }

  private tapHeart(id: number) {
    if (this.sim.reassure(id)) sfx(this, 'click_002');
    else this.tapGuest(id);
  }

  private tapRoom(room: RoomId) {
    if (this.selected === null) return;
    this.tryDispatch(this.selected, room);
  }

  /** Spec §1: free room -> dispatch now; busy but valid -> queue (badge); full -> shake the last badge. */
  private tryDispatch(id: number, room: RoomId) {
    const r = this.sim.dispatchOrQueue(id, room);
    if (r === 'ran' || r === 'queued') this.selected = null;
    if (r === 'queued') sfx(this, 'select_003');
  }

  private tapToy() {
    if (this.sim.toy.state !== 'ready') {
      sfx(this, 'error_004');
      return;
    }
    this.toySelected = !this.toySelected;
    this.selected = null;
    sfx(this, this.toySelected ? 'select_003' : 'click_002');
  }

  private giveToy(id: number) {
    this.toySelected = false;
    this.sim.useToy(id);
  }

  // ---------- events ----------
  private handle(e: SimEvent) {
    const v = 'id' in e ? this.views.get(e.id) : undefined;
    const g = 'id' in e ? this.sim.guest(e.id) : undefined;
    switch (e.type) {
      case 'spawn':
        if (g?.pet === 'dog' && this.sim.level.rooms.includes('treatment')) this.pendOnce('TUTORIAL_8');
        break;
      case 'checkinDone':
        this.pendOnce('TUTORIAL_2', e.id);
        this.pendOnce('TUTORIAL_3', e.id);
        break;
      case 'dispatch':
        sfx(this, 'drop_002');
        this.pendOnce('TUTORIAL_4', e.id);
        this.pendOnce('TUTORIAL_QUEUE'); // L1: after the first dispatch, between TUTORIAL_4 and TUTORIAL_5 (spec §3.6)
        break;
      case 'toCheckout':
        this.pendOnce('TUTORIAL_6', e.id);
        break;
      case 'queued':
        this.say('A11Y_QUEUE_ADDED', { n: e.pos });
        break;
      case 'queueCancel':
        this.say('A11Y_QUEUE_CANCELLED');
        break;
      case 'queueFull':
        this.say('A11Y_QUEUE_FULL');
        this.shakeLastBadge();
        break;
      case 'collect':
        sfx(this, 'confirmation_001');
        if (v) this.collectFx(v, e.pay.fee + e.pay.tip, e.pay.stars);
        if (v && e.pay.stars >= 2) this.bubble(v, t(pick(ownerBubbles.pleased)), false);
        break;
      case 'lost':
        sfx(this, 'error_004');
        if (v) this.bubble(v, t(pick(ownerBubbles.leaving)), false);
        if (e.penalty > 0) this.floatText(this.hud.earned.right() + 16, 40, `-${e.penalty}`, '#c2410c');
        break;
      case 'panic':
        if (v) this.bubble(v, t(pick(petBubbles.panic)), true);
        break;
      case 'reassure':
        if (v) {
          this.bubble(v, t(pick(ownerBubbles.reassured)), false);
          if (!reducedMotion()) this.tweens.add({ targets: v.heart, scale: v.heart.scale * 1.5, duration: 140, yoyo: true });
        }
        break;
      case 'toy':
        if (v) this.bubble(v, t(pick(petBubbles.comforted)), true);
        break;
      case 'refuse':
        sfx(this, 'error_004');
        if (e.reason === 'panic' && v) this.bubble(v, t(pick(petBubbles.panic)), true);
        break;
      case 'end':
        this.finish();
        break;
    }
    if (this.guide && !this.guide.step.info && this.guide.step.endOn(e)) this.endGuide();
  }

  /** Spec §1.5: announce() only with Daily's copy; never a raw key, CJK or a currency sign. */
  private say(key: string, vars: Record<string, string | number> = {}) {
    this.announced.push(key);
    if (has(key)) announce(t(key, vars));
  }

  private barRect(id: number, which: 'op' | 'pm'): Rect[] {
    const v = this.views.get(id);
    if (!v || v.gone) return [];
    const c = which === 'op' ? v.owner : v.pet;
    return [{ x: c.x - 2, y: c.y + (which === 'op' ? -2 : 14), w: CARD_W + 4, h: 18 }];
  }

  private collectFx(v: GuestView, amount: number, stars: number) {
    const from = { x: v.owner.x + CARD_W / 2, y: v.owner.y + 40 };
    // stars light one by one (150 ms each)
    for (let k = 0; k < 3; k++) {
      const s = this.add.image(from.x - 28 + k * 28, from.y - 66, 'icon-star').setDisplaySize(26, 26).setAlpha(0).setDepth(820);
      this.tweens.add({ targets: s, alpha: k < stars ? 1 : 0.25, delay: k * 150, duration: 150 });
      this.tweens.add({ targets: s, alpha: 0, delay: 1300, duration: 300, onComplete: () => s.destroy() });
    }
    if (stars >= 3) {
      const e = this.add.image(from.x + 40, from.y - 10, 'emote-happy').setDisplaySize(30, 30).setDepth(820);
      this.tweens.add({ targets: e, alpha: 0, delay: 900, duration: 300, onComplete: () => e.destroy() });
    }
    const coin = this.add.image(from.x, from.y, 'icon-coin').setDisplaySize(30, 30).setDepth(830);
    const hudPos = { x: this.hud.earned.box.x + this.hud.earned.icon!.x, y: this.hud.earned.box.y };
    if (reducedMotion()) {
      this.tweens.add({ targets: coin, alpha: 0, delay: 300, duration: 250, onComplete: () => coin.destroy() });
    } else {
      this.tweens.add({ targets: coin, x: hudPos.x, y: hudPos.y, duration: 300, ease: 'Quad.In', onComplete: () => coin.destroy() });
    }
    this.floatText(from.x, from.y - 30, `+${amount}`, '#0b7a70');
  }

  private floatText(x: number, y: number, s: string, color: string) {
    const tx = txt(this, x, y, s, 20, { head: true, color, stroke: '#ffffff', strokeThickness: 4 }).setOrigin(0.5).setDepth(840);
    this.tweens.add({ targets: tx, ...(reducedMotion() ? {} : { y: y - 30 }), alpha: { from: 1, to: 0 }, delay: 300, duration: 700, onComplete: () => tx.destroy() });
  }

  private bubble(v: GuestView, s: string, fromPet: boolean) {
    if (this.bubbles >= 2 || v.gone) return;
    this.bubbles++;
    const src = fromPet ? v.pet : v.owner;
    const x = Phaser.Math.Clamp(src.x + CARD_W / 2, 80, COLUMN.w - 80);
    const below = src.y < SEAT_Y - 40; // tray guests speak up; others speak down away from the HUD
    const { fontSize, padX, padY } = SPEECH_BUBBLE;
    // Measure unwrapped, then wrap only if the line cannot fit. A Phaser Text
    // backgroundColor on a wrapped, centred, resolution-2 string was splitting
    // the chrome and leaving a lone "N" on the checkout tray.
    const text = txt(this, 0, 0, s, fontSize, { color: '#1f2a44', align: 'center' }).setOrigin(0.5, 0);
    const wrapW = speechWrapWidth(text.width, x, COLUMN.w);
    if (text.width > wrapW) text.setStyle({ wordWrap: { width: wrapW, useAdvancedWrap: true } });
    const bw = Math.ceil(text.width) + padX * 2;
    const bh = Math.ceil(text.height) + padY * 2;
    const g = this.add.graphics();
    g.fillStyle(fromPet ? 0xe0f2fe : 0xffffff, 1);
    g.fillRect(-bw / 2, 0, bw, bh);
    text.setPosition(0, padY);
    const y = below ? src.y + 122 : src.y - 22;
    const root = this.add.container(x, below ? y : y - bh, [g, text]).setDepth(800).setAlpha(0);
    this.tweens.add({ targets: root, alpha: 1, duration: 150 });
    this.time.delayedCall(rules.bubbles.showSec * 1000, () => {
      this.tweens.add({ targets: root, alpha: 0, duration: 200, onComplete: () => root.destroy() });
      this.bubbles--;
    });
  }

  private ambientBubble() {
    if (this.sim.t < this.nextBubbleAt) return;
    const B = rules.bubbles;
    this.nextBubbleAt = this.sim.t + B.minGapSec + Math.random() * (B.maxGapSec - B.minGapSec);
    const list = this.sim.active().filter((g) => g.phase !== 'treating' && this.views.has(g.id) && !this.queueHidden(g));
    if (!list.length) return;
    const g = pick(list);
    const v = this.views.get(g.id)!;
    if (Math.random() < 0.5 && (g.phase === 'door' || g.phase === 'waiting')) {
      const cat = g.panic ? 'panic' : g.pm < rules.faces.petUneasyGte ? 'scared' : g.pm < rules.faces.petCalmGte ? 'uneasy' : 'calm';
      this.bubble(v, t(pick(petBubbles[cat])), true);
    } else {
      const cat = g.op < this.city.links.ownerWorriedBelow || g.pm < rules.faces.petUneasyGte ? 'worried' : g.op < rules.tutorial.reassureTipBelow ? 'impatient' : 'waiting';
      this.bubble(v, t(pick(ownerBubbles[cat])), false);
    }
  }

  // ---------- tutorial (spec 23 §3: dim + cut-out + finger + bubble; pauses the sim) ----------
  private seen(key: string) {
    return !!app.save.tutorialSeen[key];
  }

  private pendOnce(key: string, id?: number) {
    if (!this.seen(key) && !this.pend.some((p) => p.key === key) && this.guide?.step.key !== key) this.pend.push({ key, id });
  }

  private settled(id: number) {
    const v = this.views.get(id);
    return !!v && !v.gone && v.owner.visible && !!v.ownerAt && !!v.petAt && v.owner.alpha === 1
      && Math.abs(v.owner.x - v.ownerAt.x) < 1 && Math.abs(v.owner.y - v.ownerAt.y) < 1 && Math.abs(v.pet.x - v.petAt.x) < 1 && Math.abs(v.pet.y - v.petAt.y) < 1;
  }

  private heartRect(id: number): Rect | null {
    const v = this.views.get(id);
    return v && !v.gone ? { x: v.owner.x + HEART_HIT.x, y: v.owner.y + HEART_HIT.y, w: HEART_HIT.w, h: HEART_HIT.h } : null;
  }

  /** Two-step dispatch lesson: the guest card, then the room (spec §3.1: one cut-out at a time). */
  private dispatchSteps(g: Guest, room: RoomId) {
    return [{ rect: () => this.cardRect(g.id), card: true, done: () => this.selected === g.id }, { rect: () => this.roomOf(room)!.rect }];
  }

  /** null = not ready yet, 'drop' = can never happen any more. */
  private buildStep(p: { key: string; id?: number }): GuideStep | null | 'drop' {
    const sim = this.sim;
    const g = p.id !== undefined ? sim.guest(p.id) : undefined;
    const ready = (x?: Guest) => !!x && this.settled(x.id);
    const waitingFor = (room: RoomId) => sim.active().find((x) => x.phase === 'waiting' && x.room === room && !x.panic && ready(x) && sim.queuePos(x.id) < 0);
    switch (p.key) {
      case 'TUTORIAL_1': {
        const f = sim.receptionGuest();
        if (!f || f.phase !== 'door' || sim.freeSeat() < 0 || !ready(f)) return null;
        return { key: p.key, info: false, subs: [{ rect: () => this.cardRect(f.id), card: true }], endOn: (e) => e.type === 'checkinStart' };
      }
      case 'TUTORIAL_2':
        if (!g || g.phase === 'gone') return 'drop';
        if (g.phase !== 'waiting' || !ready(g)) return null;
        return { key: p.key, info: true, subs: [{ rect: () => this.barRect(g.id, 'op')[0] ?? null }], endOn: () => false };
      case 'TUTORIAL_3':
        if (!g || (g.phase !== 'checkin' && g.phase !== 'waiting')) return 'drop';
        if (g.phase !== 'waiting' || g.panic || !ready(g) || sim.canDispatch(g.id, g.room)) return null;
        return { key: p.key, info: false, subs: this.dispatchSteps(g, g.room), endOn: (e) => e.type === 'dispatch' };
      case 'TUTORIAL_4':
        if (!g || g.phase !== 'treating') return 'drop';
        if (!ready(g)) return null;
        return { key: p.key, info: true, subs: [{ rect: () => this.barRect(g.id, 'pm')[0] ?? null }], endOn: () => false };
      case 'TUTORIAL_QUEUE': {
        const w = sim.active().find((x) => x.phase === 'waiting' && !x.panic && ready(x) && sim.queuePos(x.id) < 0 && sim.canDispatch(x.id, x.room) === 'busy');
        if (!w) return null;
        return { key: p.key, info: false, subs: this.dispatchSteps(w, w.room), endOn: (e) => e.type === 'queued' };
      }
      case 'TUTORIAL_5': {
        const w = sim.active().find((x) => sim.canReassure(x.id) && x.op < rules.tutorial.reassureTipBelow && ready(x));
        if (!w) return null;
        return { key: p.key, info: false, subs: [{ rect: () => this.heartRect(w.id) }], endOn: (e) => e.type === 'reassure' };
      }
      case 'TUTORIAL_6':
        if (!g || g.phase === 'gone') return 'drop';
        if (g.phase !== 'checkout' || !ready(g)) return null;
        return { key: p.key, info: false, subs: [{ rect: () => this.cardRect(g.id), card: true }], endOn: (e) => e.type === 'collect' };
      case 'TUTORIAL_7_TAP': {
        const w = sim.active().find((x) => x.phase === 'waiting' && !x.panic && ready(x));
        if (!this.toyUi || sim.toy.state !== 'ready' || !w) return null;
        const zone = this.zoneRect(this.toyUi.zone);
        return { key: p.key, info: false, subs: [{ rect: () => zone, done: () => this.toySelected }, { rect: () => this.cardRect(w.id), card: true }], endOn: (e) => e.type === 'toy' };
      }
      case 'TUTORIAL_8':
      case 'TUTORIAL_9': {
        const room: RoomId = p.key === 'TUTORIAL_8' ? 'treatment' : 'pharmacy';
        const w = waitingFor(room);
        if (!w || sim.rooms[room] !== null) return null;
        // Spec §3.6: the cut-out is the room only, so the waiting pet is pre-selected for the player.
        return { key: p.key, info: false, subs: [{ rect: () => this.roomOf(room)!.rect }], endOn: (e) => e.type === 'dispatch' && e.room === room, onShow: () => { this.selected = w.id; } };
      }
    }
    return 'drop';
  }

  private updateTutorial() {
    const gd = this.guide;
    if (gd) {
      if (gd.step.info && this.time.now - gd.shownAt > rules.tutorial.autoDismissSec * 1000) this.endGuide();
      else if (gd.step.subs[gd.sub].done?.() && gd.sub < gd.step.subs.length - 1) {
        gd.sub++;
        this.placeGuide();
      }
      return;
    }
    const sim = this.sim;
    if (sim.receptionGuest()?.phase === 'door') this.pendOnce('TUTORIAL_1');
    if (sim.has('reassure') && sim.active().some((x) => sim.canReassure(x.id) && x.op < rules.tutorial.reassureTipBelow)) this.pendOnce('TUTORIAL_5');
    if (this.toyUi) this.pendOnce('TUTORIAL_7_TAP');
    if (sim.level.rooms.includes('pharmacy')) this.pendOnce('TUTORIAL_9');
    // Try pending steps in the spec §3.6 table order (e.g. L2: Comfort Toy before the first-dog Treatment step).
    this.pend.sort((a, b) => TUTORIAL_KEYS.indexOf(a.key) - TUTORIAL_KEYS.indexOf(b.key));
    for (const p of [...this.pend]) {
      const step = this.seen(p.key) ? 'drop' : this.buildStep(p);
      if (step === null) continue;
      this.pend.splice(this.pend.indexOf(p), 1);
      if (step !== 'drop') {
        this.showGuide(step);
        return;
      }
    }
  }

  private skipTips() {
    for (const k of TUTORIAL_KEYS) app.save.tutorialSeen[k] = true;
    persist();
    this.pend = [];
    this.endGuide();
  }

  private showGuide(step: GuideStep) {
    app.save.tutorialSeen[step.key] = true;
    persist();
    const G = GUIDE;
    const v = this.view;
    const dim = this.add.graphics().setDepth(G.depthDim).setName('guide-dim');
    // Outside the lit target nothing is tappable, except Pause (and the bubble buttons, which sit above the dim).
    // (A plain {x, y, w, h} hit area would be read as an input config, so pass a Geom.Rectangle in an explicit config.)
    dim.setInteractive({ hitArea: new Phaser.Geom.Rectangle(v.x - 4, v.y - 4, v.w + 8, v.h + 8), hitAreaCallback: (_a: unknown, px: number, py: number) => {
      const gd = this.guide;
      if (!gd) return false;
      const pb = this.pauseBtn.box;
      const pause = { x: pb.x - pb.width / 2, y: pb.y - pb.height / 2, w: pb.width, h: pb.height };
      return !inRect({ x: px, y: py }, gd.target) && !inRect({ x: px, y: py }, pause);
    } });
    const bubble = this.add.container(0, 0).setDepth(G.depthBubble).setName('guide-bubble');
    this.guide = { step, sub: 0, shownAt: this.time.now, target: { x: 0, y: 0, w: 0, h: 0 }, hole: { x: 0, y: 0, w: 0, h: 0 }, dim, bubble, skip: undefined as unknown as Capsule, ripples: 0 };
    this.buildBubble();
    for (const o of [dim, bubble]) {
      o.setAlpha(0);
      this.tweens.add({ targets: o, alpha: 1, duration: G.fadeMs }); // opacity only (also under reduced motion)
    }
    step.onShow?.();
    this.placeGuide();
    announce(t(step.key));
  }

  private buildBubble() {
    const gd = this.guide!;
    const B = GUIDE.bubble;
    const C = STYLE_C;
    const W = Math.min(B.maxWidth, COLUMN.w - 2 * B.sideMargin);
    const text = txt(this, -W / 2 + B.padding, B.padding, t(gd.step.key), B.fontSize, { color: C.inkCss, wordWrap: { width: W - 2 * B.padding } });
    const btn = { fontSize: B.buttonSize, head: true, color: C.inkCss };
    const skip = capsule(this, 0, 0, { ...btn, text: t('TUTORIAL_SKIP'), fillAlpha: 0, onTap: () => this.skipTips() });
    const btnY = B.padding + text.height + 10 + skip.h / 2;
    skip.box.setPosition(W / 2 - B.padding / 2 - skip.w / 2, btnY);
    const parts: Phaser.GameObjects.GameObject[] = [text, skip.box];
    if (gd.step.info) {
      gd.got = capsule(this, 0, btnY, { ...btn, text: t('TUTORIAL_GOT_IT'), fill: C.marigold, fillAlpha: 1, stroke: C.ink, strokeAlpha: 1, onTap: () => this.endGuide() });
      gd.got.box.setX(-W / 2 + B.padding + gd.got.w / 2);
      parts.push(gd.got.box);
    }
    const H = btnY + skip.h / 2 + B.padding;
    const bg = this.add.graphics();
    bg.fillStyle(C.cream, 1).fillRoundedRect(-W / 2, 0, W, H, B.radius);
    bg.lineStyle(B.strokeWidth, C.ink, 1).strokeRoundedRect(-W / 2, 0, W, H, B.radius);
    gd.bubble.add([bg, ...parts]);
    gd.bubble.setSize(W, H);
    gd.skip = skip;
  }

  /** Cut-out, bubble side and finger for the current sub-step. */
  private placeGuide() {
    const gd = this.guide!;
    const G = GUIDE;
    const rect = gd.step.subs[gd.sub].rect();
    if (!rect) {
      this.endGuide();
      return;
    }
    gd.target = rect;
    const o = G.holeOutset;
    gd.hole = { x: rect.x - o, y: rect.y - o, w: rect.w + 2 * o, h: rect.h + 2 * o };
    this.drawDim(gd.dim, gd.hole);
    // Bubble on the far side: lit area in the upper half -> bubble lower, and the other way round.
    const bh = gd.bubble.height;
    const upper = gd.hole.y + gd.hole.h / 2 < COLUMN.h / 2;
    const y = upper
      ? Math.min(gd.hole.y + gd.hole.h + G.feather + G.bubble.gapFromHole, BAR_Y - 12 - bh)
      : Math.max(this.hud.goal.box.y + 24, gd.hole.y - G.feather - G.bubble.gapFromHole - bh);
    gd.bubble.setPosition(COLUMN.w / 2, y);
    this.placeFinger();
  }

  private drawDim(g: Phaser.GameObjects.Graphics, h: Rect) {
    const G = GUIDE;
    const v = this.view;
    const F = G.feather;
    const R = Math.min(G.holeRadius, h.w / 2, h.h / 2);
    g.clear();
    // Full-strength dim outside the feather band.
    const o = { x: h.x - F, y: h.y - F, w: h.w + 2 * F, h: h.h + 2 * F };
    const RO = R + F;
    const pos = (n: number) => Math.max(0, n);
    g.fillStyle(STYLE_C.ink, G.dimAlpha);
    g.fillRect(v.x, v.y, v.w, pos(o.y - v.y));
    g.fillRect(v.x, o.y + o.h, v.w, pos(v.y + v.h - o.y - o.h));
    g.fillRect(v.x, o.y, pos(o.x - v.x), o.h);
    g.fillRect(o.x + o.w, o.y, pos(v.x + v.w - o.x - o.w), o.h);
    const P = Math.PI;
    const fillet = (px: number, py: number, sx: number, sy: number, cx: number, cy: number, a0: number, a1: number) => {
      g.beginPath();
      g.moveTo(px, py);
      g.lineTo(sx, sy);
      g.arc(cx, cy, RO, a0, a1);
      g.closePath();
      g.fillPath();
    };
    fillet(o.x, o.y, o.x, o.y + RO, o.x + RO, o.y + RO, P, 1.5 * P);
    fillet(o.x + o.w, o.y, o.x + o.w - RO, o.y, o.x + o.w - RO, o.y + RO, 1.5 * P, 2 * P);
    fillet(o.x + o.w, o.y + o.h, o.x + o.w, o.y + o.h - RO, o.x + o.w - RO, o.y + o.h - RO, 0, 0.5 * P);
    fillet(o.x, o.y + o.h, o.x + RO, o.y + o.h, o.x + RO, o.y + o.h - RO, 0.5 * P, P);
    // Feather (spec §3.1: 12): concentric bands, transparent at the cut-out edge, full dim at the outer edge.
    const n = G.featherSteps;
    const band = F / n;
    for (let k = 0; k < n; k++) {
      const off = (k + 0.5) * band;
      g.lineStyle(band, STYLE_C.ink, (G.dimAlpha * (k + 0.5)) / n);
      g.strokeRoundedRect(h.x - off, h.y - off, h.w + 2 * off, h.h + 2 * off, R + off);
    }
  }

  private placeFinger() {
    const gd = this.guide!;
    const G = GUIDE;
    const F = G.finger;
    gd.loop?.remove();
    gd.loop = undefined;
    gd.finger?.destroy();
    gd.finger = undefined;
    if (gd.step.info) return; // info steps: no finger (spec §3.4)
    const onCard = !!gd.step.subs[gd.sub].card;
    const off = onCard ? F.cardOffset : F.aimOffset;
    const aim = gd.target;
    // Targets in the bottom bar: the hand would run off-screen below, so it is mirrored to point down from above
    // (same tip, same offset, mirrored).
    const cy = aim.y + aim.h / 2;
    const flip = cy + off.y + (F.size - F.hotspot.y) + (G.loop.moveFrom) > this.view.y + this.view.h;
    const rest = { x: aim.x + aim.w / 2 + off.x, y: cy + (flip ? -off.y : off.y) };
    gd.fingerRest = rest;
    const finger = this.add.container(rest.x, rest.y).setDepth(onCard ? G.depthFingerCard : G.depthFinger).setName('guide-finger');
    const body = this.add.container(0, 0).setScale(1, flip ? -1 : 1);
    finger.add(body);
    gd.fingerFlip = flip;
    if (this.textures.exists(F.texture)) {
      body.add(this.add.image(-F.hotspot.x, -F.hotspot.y, F.texture).setOrigin(0).setDisplaySize(F.size, F.size));
      gd.fingerKind = 'texture';
    } else {
      // Fallback if the Kenney texture is missing: index finger + palm in the same 64 box, Cream fill, Ink stroke.
      const p = this.add.graphics();
      const ox = -F.hotspot.x;
      const oy = -F.hotspot.y;
      p.fillStyle(STYLE_C.cream, 1).lineStyle(F.stroke, STYLE_C.ink, 1);
      p.fillRoundedRect(ox + 20, oy + 44, 36, 19, 9).strokeRoundedRect(ox + 20, oy + 44, 36, 19, 9);
      p.fillRoundedRect(ox + 24, oy + F.hotspot.y, 12, 30, 6).strokeRoundedRect(ox + 24, oy + F.hotspot.y, 12, 30, 6);
      body.add(p);
      gd.fingerKind = 'placeholder';
    }
    gd.finger = finger;
    if (reducedMotion()) return; // static finger, no ripple, no scale (spec §3.4)
    let wasPressing = false;
    gd.loop = this.tweens.addCounter({
      from: 0, to: guideCycleMs(), duration: guideCycleMs(), repeat: -1,
      onUpdate: (tw) => {
        const s = fingerAt(tw.getValue() ?? 0);
        finger.setPosition(rest.x + s.dx, rest.y + (flip ? -s.dy : s.dy)).setScale(s.scale);
        if (s.pressing && !wasPressing) this.ripple();
        wasPressing = s.pressing;
      },
    });
  }

  /** Cream ripple off the cut-out edge on each press (240 ms grow + fade). */
  private ripple() {
    const gd = this.guide;
    if (!gd) return;
    gd.ripples++;
    const h = gd.hole;
    const R = GUIDE.ripple;
    const g = this.add.graphics().setDepth(GUIDE.depthDim + 1).setName('guide-ripple');
    this.tweens.addCounter({
      from: 0, to: 1, duration: R.ms,
      onUpdate: (tw) => {
        const k = tw.getValue() ?? 0;
        const o = k * R.grow;
        g.clear().lineStyle(R.width, STYLE_C.cream, 1 - k).strokeRoundedRect(h.x - o, h.y - o, h.w + 2 * o, h.h + 2 * o, GUIDE.holeRadius + o);
      },
      onComplete: () => g.destroy(),
    });
  }

  private endGuide() {
    const gd = this.guide;
    if (!gd) return;
    this.guide = undefined; // the sim resumes right away
    gd.loop?.remove();
    gd.dim.disableInteractive();
    gd.bubble.iterate((c: Phaser.GameObjects.GameObject) => c.disableInteractive?.());
    gd.finger?.destroy();
    this.tweens.add({ targets: [gd.dim, gd.bubble], alpha: 0, duration: GUIDE.fadeMs, onComplete: () => { gd.dim.destroy(); gd.bubble.destroy(); } });
  }

  // ---------- pause / end ----------
  openPause() {
    if (!this.started || this.paused || this.finished) return;
    this.paused = true;
    this.press = null;
    const W = 320;
    const H = 430;
    const m = openModal(this, this.view, W, H);
    this.pauseModal = m;
    const p = m.panel;
    const top = -H / 2;
    p.add(txt(this, 0, top + 40, t('PAUSE_H1'), 28, { head: true }).setOrigin(0.5));
    const soundText = () => t(app.save.settings.sound ? 'BTN_MUTE' : 'BTN_UNMUTE');
    const items: [string, () => void, number][] = [
      [t('BTN_RESUME'), () => this.resume(), COLORS.coral],
      [t('BTN_SETTINGS'), () => {
        this.settingsOpen = true;
        openSettings(this, this.view, {}, () => (this.settingsOpen = false));
      }, COLORS.teal],
      [t('BTN_RETRY'), () => m.close(() => fadeTo(this, 'Clinic', this.ref)), COLORS.teal],
      [t('BTN_MAP'), () => m.close(() => fadeTo(this, 'WorldMap')), COLORS.teal],
    ];
    items.forEach(([label, fn, color], i) => p.add(new Btn(this, 0, top + 100 + i * 64, W - 60, 52, label, fn, { color })));
    const snd: Btn = new Btn(this, 0, top + 100 + items.length * 64, W - 60, 52, soundText(), () => {
      setSound(this, !app.save.settings.sound);
      snd.setText(soundText());
      this.muteBtn.setText(soundText());
      this.placeMute();
    }, { color: COLORS.inkN });
    p.add(snd);
  }

  private resume() {
    if (!this.pauseModal || this.settingsOpen) return;
    this.pauseModal.close(() => {
      this.pauseModal = undefined;
      this.paused = false;
    });
  }

  private finish() {
    if (this.finished) return;
    this.finished = true;
    this.endGuide();
    const result = this.sim.result();
    this.time.delayedCall(700, () => fadeTo(this, 'Result', { ...this.ref, result }));
  }

  // ---------- frame ----------
  update(time: number, delta: number) {
    if (!this.sim) return;
    const live = this.started && !this.paused && !this.finished;
    if (live && !this.guide) this.sim.step(Math.min(delta / 1000, 0.1) * this.speed); // the guide pauses the sim
    for (const e of this.sim.takeEvents()) this.handle(e);
    this.syncGuests(time);
    this.drawRooms();
    if (live) {
      if (!this.guide) this.ambientBubble();
      this.updateTutorial();
    }
    this.drawBadges();
    this.syncHud();
  }

  private syncHud() {
    const s = this.sim;
    const set = (c: Capsule, v: string) => (c.label!.text === v ? false : (c.setText(v), true));
    const changed = [
      set(this.hud.time, String(Math.ceil(s.timeLeft))),
      set(this.hud.earned, String(s.earned)),
      set(this.hud.lost, t('HUD_LOST', { n: s.lost, max: s.level.goal.maxLost })),
    ];
    if (changed.some(Boolean)) this.flowHud();
    this.hud.lost.label!.setColor(s.lost > s.level.goal.maxLost ? '#c2410c' : '#1f2a44');
    const cd = s.reassureCd;
    this.reassureUi.icon!.setAlpha(cd > 0 ? 0.4 : 1);
    set(this.reassureUi, cd > 0 ? String(Math.ceil(cd)) : t('BTN_REASSURE'));
    if (this.toyUi) {
      const st = s.toy.state;
      const u = this.toyUi;
      u.img.setAlpha(st === 'ready' ? 1 : 0.35);
      u.label.setText(st === 'ready' ? t('TOY_NAME') : st === 'cooldown' || st === 'active' ? `${t('TOY_NAME')} ${Math.ceil(s.toy.left + (st === 'active' ? this.city.comfortToy.cooldownSec : 0))}` : t('TOY_NAME'));
      u.ring.clear();
      if (this.toySelected && st === 'ready') u.ring.lineStyle(4, 0xf2b705, 1).strokeRoundedRect(10, BAR_Y + 4, 60, 50, 12);
      if (st !== 'ready') this.toySelected = false;
    }
  }

  // ---------- spec 23 §2: pre-level goal card (own build, not openModal) ----------
  private openGoalCard() {
    const G = GOAL_CARD;
    const C = STYLE_C;
    const v = this.view;
    const lvl = this.sim.level;
    const R = rules.levelStars;
    const W = goalCardWidth(v.w);
    const inner = W - 2 * G.padding;
    const left = -inner / 2;
    const n = this.city.levels.findIndex((l) => l.id === lvl.id) + 1;
    const cityKey = getCityIndex().cities.find((c) => c.id === this.ref.cityId)?.nameKey ?? '';
    const keys = levelKeys(lvl.id);
    const content = this.add.container(0, 0);
    const texts: string[] = [];
    let y = G.padding;
    const kicker = txt(this, 0, y, t('GOAL_CARD_KICKER', { n, city: t(cityKey) }), G.kickerSize, { head: true, color: C.inkCss, align: 'center', wordWrap: { width: inner } }).setOrigin(0.5, 0);
    y += kicker.height + G.gap.afterKicker;
    const sub = txt(this, 0, y, keys ? t(keys.titleKey) : '', G.subtitleSize, { color: C.inkCss, align: 'center', wordWrap: { width: inner } }).setOrigin(0.5, 0).setAlpha(G.subtitleAlpha);
    y += sub.height + G.gap.afterSubtitle;
    content.add([kicker, sub]);
    texts.push(kicker.text, sub.text);
    // Icon + text rows are transparent capsules: cap-height centring and the 0.35em gap come from ui-capsule.ts.
    for (const [icon, s] of [['icon-coin', t('GOAL_CARD_COINS', { goal: lvl.goal.earn })], ['icon-clock', t('GOAL_CARD_TIME', { seconds: lvl.timeSec })]] as const) {
      const row = capsule(this, 0, y + G.rowIcon / 2, { icon, iconSize: G.rowIcon, text: s, fontSize: G.rowFontSize, color: C.inkCss, fillAlpha: 0 });
      row.box.setX(left - (row.icon!.x - G.rowIcon / 2));
      content.add(row.box);
      texts.push(s);
      y += G.rowIcon + G.gap.row;
    }
    y += G.gap.beforeStars - G.gap.row;
    const starLines = [
      t('GOAL_STAR_1', { goal: lvl.goal.earn, max_lost: lvl.goal.maxLost }),
      t('GOAL_STAR_2', { avg: R.twoStarAvgS }),
      t('GOAL_STAR_3', { goal: lvl.goal.earn, avg: R.threeStarAvgS, max_lost: R.threeStarMaxLost }),
    ];
    const colX = left + 3 * (G.starIcon + 2) + 8;
    starLines.forEach((s, k) => {
      const tx = txt(this, colX, y, s, G.starTextSize, { color: C.inkCss, wordWrap: { width: inner / 2 - colX } });
      const lineH = tx.height / Math.max(1, tx.getWrappedText(s).length);
      for (let i = 0; i <= k; i++) content.add(this.add.image(left + G.starIcon / 2 + i * (G.starIcon + 2), y + lineH / 2, 'icon-star').setDisplaySize(G.starIcon, G.starIcon));
      content.add(tx);
      texts.push(s);
      y += Math.max(G.starIcon, tx.height) + G.gap.starRow;
    });
    y += G.gap.beforeStart - G.gap.starRow;
    const S = G.start;
    const start = capsule(this, 0, y + S.height / 2, {
      text: t('BTN_START'), fontSize: S.fontSize, head: true, color: C.inkCss,
      fill: C.marigold, fillAlpha: 1, stroke: C.ink, strokeAlpha: 1, height: S.height, minWidth: inner, onTap: () => this.closeGoalCard(),
    });
    content.add(start.box);
    const H = y + S.height + G.padding;
    const bg = this.add.graphics();
    bg.fillStyle(C.cream, 1).fillRoundedRect(-W / 2, 0, W, H, G.radius);
    bg.lineStyle(G.strokeWidth, C.ink, 1).strokeRoundedRect(-W / 2, 0, W, H, G.radius);
    content.addAt(bg, 0);
    content.setY(-H / 2);
    // Dim: Ink 60 %, swallows taps, never closes the card (spec §2.1).
    const dim = this.add.rectangle(v.x - 4, v.y - 4, v.w + 8, v.h + 8, C.ink, G.dimAlpha).setOrigin(0).setDepth(G.depth).setInteractive().setName('goal-dim');
    const finalY = v.y + v.h / 2;
    const root = this.add.container(COLUMN.w / 2, finalY, [content]).setDepth(G.depth + 1).setName('goal-card');
    root.setSize(W, H);
    this.card = { root, dim, start, w: W, h: H, texts, finalY, maxOffset: 0 };
    const rm = reducedMotion();
    const A = G.appear;
    dim.setAlpha(0);
    root.setAlpha(0).setY(finalY + (rm ? 0 : A.fromY));
    const track = () => this.card && (this.card.maxOffset = Math.max(this.card.maxOffset, Math.abs(root.y - finalY)));
    track();
    this.tweens.add({ targets: [root, dim], alpha: 1, duration: rm ? A.reducedMs : A.ms });
    if (!rm) this.tweens.add({ targets: root, y: finalY, duration: A.ms, ease: A.ease, onUpdate: track });
    const startA11y = t('A11Y_START');
    setAria([...texts, startA11y].join('. '));
  }

  private closeGoalCard() {
    const c = this.card;
    if (!c) return;
    c.dim.disableInteractive();
    c.start.box.disableInteractive();
    const rm = reducedMotion();
    const K = GOAL_CARD.close;
    this.tweens.add({ targets: [c.root, c.dim], alpha: 0, duration: K.ms });
    // Timer and arrivals start only after the fade-out has finished (spec §2.3).
    this.tweens.add({
      targets: c.root, y: c.finalY + (rm ? 0 : K.toY), duration: K.ms,
      onComplete: () => {
        c.root.destroy();
        c.dim.destroy();
        this.card = undefined;
        this.startLevel();
      },
    });
  }

  private startLevel() {
    this.started = true;
    sfx(this, 'bong_001');
    const keys = levelKeys(this.ref.levelId);
    setAria(`${keys ? t(keys.titleKey) : ''}. ${keys ? t(keys.goalKey) : ''}`);
  }

  // ---------- spec 23 §1.3: queue badges on guest cards ----------
  private drawBadges() {
    const B = QUEUE_BADGE;
    const rm = reducedMotion();
    const live = new Set<number>();
    this.sim.queue.forEach((c, i) => {
      const v = this.views.get(c.id);
      if (!v || v.gone || !v.owner.visible) return;
      live.add(c.id);
      let b = this.badges.get(c.id);
      if (!b) {
        b = this.makeBadge();
        this.badges.set(c.id, b);
        b.outer.setAlpha(0);
        this.tweens.add({ targets: b.outer, alpha: 1, duration: rm ? B.appear.reducedMs : B.appear.ms });
        if (!rm) this.tweens.add({ targets: b.inner, scale: { from: B.appear.fromScale, to: 1 }, duration: B.appear.ms, ease: B.appear.ease });
      }
      const n = String(i + 1); // current position (moves up when earlier ones leave)
      if (b.label.text !== n) b.label.setText(n).setY(capCentreTop(b.label));
      b.outer.setPosition(v.owner.x + B.offset.x, v.owner.y + B.offset.y);
    });
    for (const [id, b] of this.badges) {
      if (live.has(id)) continue;
      this.badges.delete(id);
      this.tweens.killTweensOf([b.outer, b.inner]);
      this.tweens.add({ targets: b.outer, alpha: 0, duration: rm ? B.disappear.reducedMs : B.disappear.ms, onComplete: () => b.outer.destroy() });
    }
  }

  private makeBadge() {
    const B = QUEUE_BADGE;
    const outer = this.add.container(0, 0).setDepth(B.depth).setName('queue-badge');
    const inner = this.add.container(0, 0);
    const r = B.diameter / 2 - B.strokeWidth / 2;
    const g = this.add.graphics();
    g.fillStyle(STYLE_C.marigold, 1).fillCircle(0, 0, r);
    g.lineStyle(B.strokeWidth, STYLE_C.ink, 1).strokeCircle(0, 0, r);
    const label = txt(this, 0, 0, '', B.fontSize, { head: true, color: STYLE_C.inkCss }).setOrigin(0.5, 0);
    inner.add([g, label]);
    outer.add(inner);
    return { outer, inner, label };
  }

  /** Queue full: the LAST badge wiggles ±4 px for 200 ms (two swings). Reduced motion: no movement. */
  private shakeLastBadge() {
    const last = this.sim.queue.at(-1);
    const b = last && this.badges.get(last.id);
    if (!b || reducedMotion()) return;
    const S = QUEUE_BADGE.shake;
    this.tweens.killTweensOf(b.inner);
    this.tweens.addCounter({
      from: 0, to: 1, duration: S.ms,
      onUpdate: (tw) => {
        const x = S.amplitude * Math.sin(2 * Math.PI * S.swings * (tw.getValue() ?? 0));
        b.inner.setX(x);
        this.shakeMax = Math.max(this.shakeMax, Math.abs(x));
      },
      onComplete: () => b.inner.setX(0),
    });
  }

  /** Debug/e2e: screen-space centres of things to tap (CSS px relative to the canvas). */
  debugTargets() {
    const cam = this.cameras.main;
    const scr = (x: number, y: number) => ({ x: (x - cam.worldView.x) * cam.zoom, y: (y - cam.worldView.y) * cam.zoom });
    const guests = this.sim.active().map((g) => {
      const v = this.views.get(g.id);
      const o = v ? { x: v.owner.x, y: v.owner.y } : { x: -999, y: -999 };
      return {
        id: g.id, pet: g.pet, phase: g.phase, room: g.room, panic: g.panic, op: g.op, pm: g.pm, visible: !!v?.owner.visible,
        atReception: this.sim.receptionGuest()?.id === g.id,
        settled: !!v && !!v.ownerAt && !!v.petAt && Math.abs(v.owner.x - v.ownerAt.x) < 1 && Math.abs(v.owner.y - v.ownerAt.y) < 1
          && Math.abs(v.pet.x - v.petAt.x) < 1 && Math.abs(v.pet.y - v.petAt.y) < 1 && v.owner.alpha === 1,
        select: scr(o.x + CARD_W / 2, o.y + SELECT_HIT.y + SELECT_HIT.h / 2),
        heart: scr(o.x + CARD_W / 2, o.y + HEART_HIT.y + HEART_HIT.h / 2),
        ownerBox: this.ownerRect(g.id),
        labelBox: this.caseLabelRect(g.id),
      };
    });
        const rooms = Object.fromEntries(this.rooms.map((r) => {
      const c = centroid(r.poly);
      return [r.id, scr(c.x, c.y)];
    }));
    const roomBoxes = Object.fromEntries(this.rooms.map((r) => [r.id, { ...r.rect }]));

    const c = this.card;
    const gd = this.guide;
    const capInfo = (k: Capsule) => ({ x: k.box.x, w: k.w, h: k.h, labelLeft: k.label!.x + k.w / 2, labelRight: k.w / 2 - (k.label!.x + k.label!.width) });
    return {
      started: this.started,
      goalCard: c ? {
        start: scr(c.root.x + c.start.box.x, c.root.y + c.start.box.y - c.h / 2), w: c.w, h: c.h, radius: GOAL_CARD.radius,
        rect: { x: c.root.x - c.w / 2, y: c.root.y - c.h / 2, w: c.w, h: c.h }, cx: c.root.x, viewCx: this.view.x + this.view.w / 2,
        texts: c.texts, maxOffset: c.maxOffset, startCap: capInfo(c.start), startFill: STYLE_C.marigold, alpha: c.root.alpha,
      } : null,
      guide: gd ? {
        key: gd.step.key, info: gd.step.info, sub: gd.sub, target: scr(gd.target.x + gd.target.w / 2, gd.target.y + gd.target.h / 2),
        targetRect: gd.target, hole: gd.hole, dimAlpha: gd.dim.alpha, bubble: { x: gd.bubble.x - gd.bubble.width / 2, y: gd.bubble.y, w: gd.bubble.width, h: gd.bubble.height },
        skip: scr(gd.bubble.x + gd.skip.box.x, gd.bubble.y + gd.skip.box.y), got: gd.got ? scr(gd.bubble.x + gd.got.box.x, gd.bubble.y + gd.got.box.y) : null,
        finger: gd.finger ? {
          x: gd.finger.x, y: gd.finger.y, scale: gd.finger.scale, kind: gd.fingerKind, flip: !!gd.fingerFlip,
          reach: GUIDE.finger.size - GUIDE.finger.hotspot.y,
          rest: gd.fingerRest ?? null,
          bbox: fingerOpaqueBox(gd.finger.x, gd.finger.y, gd.finger.scale, !!gd.fingerFlip),
        } : null, ripples: gd.ripples,
        text: t(gd.step.key),
      } : null,
      queue: this.sim.queue.map((q, i) => ({ n: i + 1, id: q.id, room: q.room })),
      badges: [...this.badges.entries()].map(([id, b]) => {
        const v = this.views.get(id)!;
        return { id, n: b.label.text, x: b.outer.x, y: b.outer.y, cardX: v.owner.x, cardY: v.owner.y, innerX: b.inner.x };
      }),
      shakeMax: this.shakeMax, announced: this.announced,
      ringRooms: this.rooms.filter((r) => r.open && this.sim.rooms[r.id] !== null).map((r) => r.id),
      hudRects: { top: this.hud.goal.box.y + this.hud.goal.h / 2, bar: BAR_Y },
      guests, rooms, roomBoxes, paused: this.paused, finished: this.finished,
      reassureReady: this.sim.reassureCd <= 0, freeSeat: this.sim.freeSeat() >= 0, selected: this.selected, toySelected: this.toySelected,
      view: this.view, zoom: cam.zoom,
      pause: scr(this.pauseBtn.box.x, this.pauseBtn.box.y),
      toy: this.toyUi ? scr(40, BAR_Y + 29) : null,
      hud: { goalRight: scr(this.hud.goal.right(), 0).x, pauseLeft: scr(this.pauseBtn.left(), 0).x, lostRight: scr(this.hud.lost.right(), 0).x, goalH: this.hud.goal.label!.height },
    };
  }
}
