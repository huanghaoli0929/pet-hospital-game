// Guest card geometry (logical px, relative to the card origin = owner container position). Pure: used by
// Clinic.ts and by the spec 23 §7 Q3 node test (badge must not cover bars or faces).
export type Rect = { x: number; y: number; w: number; h: number };

export const CARD_W = 68;
export const BAR_W = 50;
export const HEART_HIT: Rect = { x: 0, y: -20, w: CARD_W, h: 50 };
export const SELECT_HIT: Rect = { x: 0, y: 39, w: CARD_W, h: 78 };
export const PET_AT = { x: 51, y: 80 }; // pet image centre
export const OWNER_AT = { x: 24, y: 67 }; // owner portrait centre

/** Drawn parts a queue badge must not cover (the pet layer shares the card origin while waiting). */
export const CARD_PARTS: Record<string, Rect> = {
  heartBar: { x: 16, y: 3, w: BAR_W, h: 9 },
  pawBar: { x: 16, y: 19, w: BAR_W, h: 9 },
  ownerFace: { x: OWNER_AT.x - 22, y: OWNER_AT.y - 29.5, w: 44, h: 59 },
  petFace: { x: PET_AT.x - 18, y: PET_AT.y - 18, w: 36, h: 36 },
  emote: { x: PET_AT.x + 16 - 12, y: PET_AT.y - 22 - 12, w: 24, h: 24 },
  toyBadge: { x: PET_AT.x - 18 - 10, y: PET_AT.y - 14 - 10, w: 20, h: 20 },
};

/** How far a circle reaches into a rect (0 = no overlap). */
export function circleIntoRect(cx: number, cy: number, r: number, b: Rect): number {
  const nx = Math.max(b.x, Math.min(cx, b.x + b.w));
  const ny = Math.max(b.y, Math.min(cy, b.y + b.h));
  return Math.max(0, r - Math.hypot(cx - nx, cy - ny));
}

/** Case-label chip on the guest card (Checkup / Sore Paw / …). Origin is (0.5, 0) at CASE_LABEL. */
export const CASE_LABEL = { x: CARD_W / 2, y: 99, fontSize: 11, padX: 4, padY: 1, wrap: CARD_W - 10 };
/** Conservative axis-aligned box used by the unit test; e2e uses the live text bounds. */
export const CASE_LABEL_BOX: Rect = { x: 7, y: 99, w: 58, h: 16 };
