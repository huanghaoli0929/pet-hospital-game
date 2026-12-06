// Clinic hotspot geometry in the 390×844 logical column.
// Points follow bg-clinic-melbourne.png as placed by Clinic (height 844, centred).
// The PNG itself is never modified; sha256 is locked in tests.

import { CARD_W } from './card-layout.ts';
import type { RoomId } from './data/types.ts';

export type Pt = { x: number; y: number };
export type Rect = { x: number; y: number; w: number; h: number };
export type HotspotId = RoomId | 'reception' | 'checkout' | 'door' | 'tray';

/** Minimum AABB side length, in CSS px, at 390 width (logical 1:1). */
export const HOTSPOT_MIN = 110;

/** Bottom bar (unchanged). */
export const BAR_Y = 782;

/**
 * Exam / Treatment / Pharmacy follow the cream outlines of the three isometric rooms
 * (Exam upper-right, Treatment middle, Pharmacy lower-right, a stepped diagonal).
 * Adjacent rooms share an edge and do not overlap interiors.
 */
export const ROOM_POLYS: Record<RoomId, readonly Pt[]> = {
  exam: [
    { x: 261, y: 152 }, { x: 380, y: 186 }, { x: 372, y: 382 }, { x: 300, y: 366 },
    { x: 268, y: 352 }, { x: 218, y: 310 }, { x: 205, y: 230 }, { x: 248, y: 208 },
  ],
  treatment: [
    { x: 268, y: 352 }, { x: 348, y: 398 }, { x: 338, y: 440 }, { x: 300, y: 448 },
    { x: 248, y: 460 }, { x: 218, y: 512 }, { x: 200, y: 562 }, { x: 152, y: 418 },
  ],
  pharmacy: [
    { x: 248, y: 460 }, { x: 376, y: 498 }, { x: 368, y: 628 }, { x: 305, y: 648 },
    { x: 278, y: 648 }, { x: 218, y: 530 }, { x: 218, y: 512 },
  ],
};

/** Reception is the bell and tablet end of the L-shaped counter, plus the floor in front. */
export const RECEPTION_POLY: readonly Pt[] = [
  { x: 55, y: 455 }, { x: 150, y: 500 }, { x: 150, y: 545 }, { x: 108, y: 558 },
  { x: 82, y: 618 }, { x: 28, y: 600 }, { x: 28, y: 530 }, { x: 70, y: 470 },
];

/** Checkout is the cash-register end of the same counter, plus the floor to the right. */
export const CHECKOUT_POLY: readonly Pt[] = [
  { x: 150, y: 545 }, { x: 160, y: 535 }, { x: 215, y: 590 }, { x: 215, y: 647 },
  { x: 120, y: 647 }, { x: 82, y: 618 }, { x: 108, y: 558 },
];

/**
 * Entrance door on the left wall, including the doormat.
 * At 390 width the official art crop hides most of the door (world x < 0);
 * the polygon still covers the real door (visible at 820) and a sliver of entry floor.
 */
export const DOOR_POLY: readonly Pt[] = [
  { x: -90, y: 350 }, { x: -5, y: 350 }, { x: -5, y: 365 }, { x: 8, y: 430 },
  { x: 20, y: 500 }, { x: 22, y: 548 }, { x: -78, y: 548 }, { x: -90, y: 520 },
];

/** Waiting-seat tray at the bottom, over the empty sea and the building's shadow.
 * Top edge sits at 668 so more of the checkout counter's front is visible.
 * Height stays 110 (the minimum); waiting cards peek a little above the rim and end above the bar. */
export const TRAY = { x: 8, y: 668, w: 374, h: 110, radius: 16 };
export const TRAY_POLY: readonly Pt[] = [
  { x: TRAY.x, y: TRAY.y }, { x: TRAY.x + TRAY.w, y: TRAY.y },
  { x: TRAY.x + TRAY.w, y: TRAY.y + TRAY.h }, { x: TRAY.x, y: TRAY.y + TRAY.h },
];

export const ALL_POLYS: Record<HotspotId, readonly Pt[]> = {
  exam: ROOM_POLYS.exam,
  treatment: ROOM_POLYS.treatment,
  pharmacy: ROOM_POLYS.pharmacy,
  reception: RECEPTION_POLY,
  checkout: CHECKOUT_POLY,
  door: DOOR_POLY,
  tray: TRAY_POLY,
};

/** Card origin (top-left) for a guest checking in at the tablet/bell.
 * Placed so the patience bars sit in the gap under the sofa and the faces sit on the counter. */
export const RECEPTION_STAND = { x: 70, y: 448 };
/** Door-queue slots, front of the line first. Every card stays on screen at 390 width (x >= 0, x + CARD_W <= 390). */
export const QUEUE_STAND: readonly Pt[] = [
  { x: 10, y: 400 }, { x: 6, y: 432 }, { x: 4, y: 464 },
];
/** Card origin at the register. Card bottom stays just above the tray. */
export const CHECKOUT_STAND = { x: 148, y: 528 };
/** Top-left y of waiting cards. They peek slightly above the tray rim and end with it, above the bottom bar. */
export const SEAT_Y = 661;

export function seatXs(n: number): number[] {
  const gap = n >= 5 ? 8 : n >= 4 ? 12 : 16;
  const total = n * CARD_W + (n - 1) * gap;
  const start = TRAY.x + (TRAY.w - total) / 2;
  return Array.from({ length: n }, (_, i) => start + i * (CARD_W + gap));
}

/** Labels sit near the top of each hotspot so they read against the room they name. */
export const LABEL_AT: Record<Exclude<HotspotId, 'door'>, Pt> = {
  exam: { x: 320, y: 175 },
  treatment: { x: 230, y: 378 },
  pharmacy: { x: 305, y: 478 },
  reception: { x: 95, y: 448 },
  checkout: { x: 200, y: 575 },
  tray: { x: 195, y: 668 },
};

export function bounds(poly: readonly Pt[]): Rect {
  const xs = poly.map((p) => p.x);
  const ys = poly.map((p) => p.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

export function centroid(poly: readonly Pt[]): Pt {
  const n = poly.length;
  return { x: poly.reduce((s, p) => s + p.x, 0) / n, y: poly.reduce((s, p) => s + p.y, 0) / n };
}

/** Ray-cast point-in-polygon (even-odd). Used by tests and by drag-drop dispatch. */
export function pointInPolygon(p: Pt, poly: readonly Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!;
    const b = poly[j]!;
    const hit = (a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y || Number.EPSILON) + a.x;
    if (hit) inside = !inside;
  }
  return inside;
}

export function hitRoom(p: Pt): RoomId | undefined {
  for (const id of ['exam', 'treatment', 'pharmacy'] as const) {
    if (pointInPolygon(p, ROOM_POLYS[id])) return id;
  }
  return undefined;
}

/** Outset a polygon from its centroid (Teal busy ring). */
export function inflate(poly: readonly Pt[], amount: number): Pt[] {
  const c = centroid(poly);
  return poly.map((p) => {
    const d = Math.hypot(p.x - c.x, p.y - c.y) || 1;
    return { x: p.x + (amount * (p.x - c.x)) / d, y: p.y + (amount * (p.y - c.y)) / d };
  });
}

export function flatPoints(poly: readonly Pt[]): number[] {
  return poly.flatMap((p) => [p.x, p.y]);
}
