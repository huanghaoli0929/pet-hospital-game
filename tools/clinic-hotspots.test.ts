import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { CARD_W } from '../src/card-layout.ts';
import {
  ALL_POLYS, CHECKOUT_POLY, CHECKOUT_STAND, HOTSPOT_MIN, QUEUE_STAND,
  RECEPTION_POLY, RECEPTION_STAND, TRAY,
  bounds, hitRoom, pointInPolygon, type HotspotId, type Pt,
} from '../src/clinic-layout.ts';

const IMG = resolve(import.meta.dirname, '../src/assets/img/bg-clinic-melbourne.png');
const LOCKED = '23d43a05ed770bcd0d653b119146689090f259ddcd640efcf1a958baee0f45db';

test('bg-clinic-melbourne.png sha256 is unchanged', () => {
  const hash = createHash('sha256').update(readFileSync(IMG)).digest('hex');
  assert.equal(hash, LOCKED);
});

test('every hotspot AABB is at least 110×110 in the 390-wide logical space', () => {
  for (const [id, poly] of Object.entries(ALL_POLYS) as [HotspotId, readonly Pt[]][]) {
    const b = bounds(poly);
    assert.ok(b.w >= HOTSPOT_MIN && b.h >= HOTSPOT_MIN, `${id} is ${b.w}×${b.h}, need ≥ ${HOTSPOT_MIN}`);
  }
});

const INSIDE: Record<string, Pt> = {
  exam: { x: 320, y: 300 },       // exam table / stool
  treatment: { x: 250, y: 450 },  // treatment bed
  pharmacy: { x: 320, y: 560 },   // shelves
  reception: { x: 90, y: 530 },   // tablet and bell
  checkout: { x: 145, y: 610 },   // cash register
  door: { x: -40, y: 430 },       // door leaf (visible at 820)
  tray: { x: 195, y: 710 },
};

const OUTSIDE: Record<string, Pt[]> = {
  exam: [{ x: 100, y: 250 }, { x: 90, y: 530 }],
  treatment: [{ x: 320, y: 300 }, { x: 320, y: 560 }],
  pharmacy: [{ x: 250, y: 450 }, { x: 145, y: 610 }],
  reception: [{ x: 145, y: 610 }, { x: 320, y: 300 }],
  checkout: [{ x: 90, y: 530 }, { x: 320, y: 560 }],
  door: [{ x: 200, y: 400 }, { x: 90, y: 530 }],
  tray: [{ x: 145, y: 610 }, { x: 50, y: 800 }],
};

test('known interior points hit the named polygon and miss the others', () => {
  for (const [id, p] of Object.entries(INSIDE)) {
    assert.equal(pointInPolygon(p, ALL_POLYS[id as HotspotId]), true, `${id} should contain ${p.x},${p.y}`);
    for (const [other, poly] of Object.entries(ALL_POLYS)) {
      if (other === id) continue;
      assert.equal(pointInPolygon(p, poly), false, `${other} must not contain ${id}'s point ${p.x},${p.y}`);
    }
  }
  for (const [id, pts] of Object.entries(OUTSIDE)) {
    for (const p of pts) {
      assert.equal(pointInPolygon(p, ALL_POLYS[id as HotspotId]), false, `${id} should not contain ${p.x},${p.y}`);
    }
  }
});

test('hitRoom uses the polygon itself (exam table is Exam, not Reception; sofa is not Exam)', () => {
  assert.equal(hitRoom({ x: 320, y: 300 }), 'exam');
  assert.equal(hitRoom({ x: 250, y: 450 }), 'treatment');
  assert.equal(hitRoom({ x: 320, y: 560 }), 'pharmacy');
  assert.equal(hitRoom({ x: 90, y: 530 }), undefined); // reception counter is not a treatment room
  assert.equal(hitRoom({ x: 100, y: 400 }), undefined); // sofa / waiting art, not a room
});

test('hotspot interiors do not overlap (1 px grid, 390 column plus the off-screen door)', () => {
  const ids = Object.keys(ALL_POLYS) as HotspotId[];
  const hits: string[] = [];
  for (let y = 140; y < 780; y += 1) {
    for (let x = -100; x < 400; x += 1) {
      const found = ids.filter((id) => pointInPolygon({ x: x + 0.5, y: y + 0.5 }, ALL_POLYS[id]));
      if (found.length > 1) hits.push(`${x},${y}:${found.join('+')}`);
    }
  }
  assert.equal(hits.length, 0, hits.slice(0, 8).join(' | '));
});

test('reception contains the bell/tablet and checkout contains the register', () => {
  assert.equal(pointInPolygon({ x: 120, y: 530 }, RECEPTION_POLY), true);
  assert.equal(pointInPolygon({ x: 80, y: 545 }, RECEPTION_POLY), true);
  assert.equal(pointInPolygon({ x: 145, y: 615 }, CHECKOUT_POLY), true);
  assert.equal(pointInPolygon({ x: 120, y: 530 }, CHECKOUT_POLY), false);
  assert.equal(pointInPolygon({ x: 145, y: 615 }, RECEPTION_POLY), false);
});

test('waiting tray sits above the bottom bar and holds 5 card slots', () => {
  assert.ok(TRAY.y >= 660, `tray top should sit lower than the first pass (650); got ${TRAY.y}`);
  assert.ok(TRAY.h >= HOTSPOT_MIN, `tray height ${TRAY.h} must be ≥ ${HOTSPOT_MIN}`);
  assert.ok(TRAY.y + TRAY.h <= 782 - 4, 'tray must clear the bottom bar');
  assert.ok(TRAY.w >= 5 * 68 + 4 * 8, 'tray is wide enough for 5 cards');
});

test('reception, checkout and door-queue cards stay on screen at 390 width', () => {
  const stands = [RECEPTION_STAND, CHECKOUT_STAND, ...QUEUE_STAND];
  for (const s of stands) {
    assert.ok(s.x >= 0, `stand x ${s.x} is off the left edge`);
    assert.ok(s.x + CARD_W <= 390, `stand x ${s.x} overflows the right edge`);
  }
});

test('the door is not a playable room hit target', () => {
  assert.equal(hitRoom({ x: -40, y: 430 }), undefined);
});
