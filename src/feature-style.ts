// Spec 23 (../23-*.md, the design director's interaction spec): every visual / timing value for the three additions
// (dispatch queue, pre-level goal card, guide) lives here. Values are the design director's spec values.
// Units: logical px of the 390×844 column (= CSS px at zoom 1); durations ms; easing = Phaser ease names.
// No Phaser imports: node tests read these values and the pure helpers below.

/** Spec §0.1 Style C. New constant on purpose: ui.ts COLORS keeps its approved values. */
export const STYLE_C = {
  ink: 0x20223c,
  inkCss: '#20223C',
  cream: 0xf6efdc,
  creamCss: '#F6EFDC',
  marigold: 0xf9cc54,
  coral: 0xf07a63, // not used for the three additions (spec §0.1)
  teal: 0x45a999,
};

/** §1.3 / §1.4 queue badge on the guest card + Teal ring on the room being worked on. */
export const QUEUE_BADGE = {
  diameter: 28, // incl. stroke
  strokeWidth: 2.5,
  fontSize: 15, // FONT_HEAD, cap-height centred
  offset: { x: 58, y: -10 }, // centre from the card origin = (card.right - 10, card.top - 10) with CARD_W 68
  depth: 860,
  appear: { ms: 160, fromScale: 0.6, ease: 'Back.Out', reducedMs: 80 },
  disappear: { ms: 120, reducedMs: 80 },
  shake: { ms: 200, amplitude: 4, swings: 2 }, // full queue: last badge only; none under reduced motion
  ring: { width: 3, outset: 4, radius: 18 }, // Teal ring outside the busy room card
};

/** §2 pre-level goal card (not openModal). */
export const GOAL_CARD = {
  maxWidth: 340,
  widthFrac: 0.86,
  minMarginY: 48,
  radius: 24,
  strokeWidth: 3,
  padding: 24,
  dimAlpha: 0.6,
  depth: 1500,
  kickerSize: 20, // FONT_HEAD
  subtitleSize: 15, // FONT_BODY
  subtitleAlpha: 0.7,
  rowFontSize: 16,
  rowIcon: 24,
  starIcon: 18,
  starTextSize: 14,
  gap: { afterKicker: 6, afterSubtitle: 18, row: 12, beforeStars: 14, starRow: 10, beforeStart: 20 },
  start: { height: 52, fontSize: 20, strokeWidth: 2 },
  appear: { ms: 220, fromY: 24, ease: 'Quad.Out', reducedMs: 180 },
  close: { ms: 160, toY: 8 },
};

/** Card width: min(340, view width × 86%), floored (335 at 390, 340 at 820). */
export function goalCardWidth(viewW: number): number {
  return Math.floor(Math.min(GOAL_CARD.maxWidth, viewW * GOAL_CARD.widthFrac));
}

/** §3 guide: dim with a cut-out, finger, ripple, bubble. */
export const GUIDE = {
  dimAlpha: 0.65,
  fadeMs: 200,
  holeOutset: 16,
  holeRadius: 16,
  feather: 12,
  featherSteps: 6,
  depthDim: 880,
  depthBubble: 900,
  depthFinger: 905, // rooms, toys (above the dim)
  depthFingerCard: 110, // guest-card steps: above the card art, below the case label (120)
  depthCaseLabel: 120,
  finger: {
    texture: 'guide-finger', // Kenney Input Prompts 1.5a touch_finger_one, Cream fill, Ink stroke; geometric fallback if missing
    size: 64,
    hotspot: { x: 30.75, y: 25 }, // re-measured on the 128 stroked file (tip of ink outline / 2)
    aimOffset: { x: 8, y: 8 }, // fingertip = target centre + this (rooms, toys, non-card targets)
    // Guest-card steps only (design director, 2026-12-07): tip near the owner's face, palm above the case label.
    cardOffset: { x: 6, y: -30 },
    // Opaque bounds of the 64 CSS-px display (measured on the Kenney file; the 64 box is mostly empty).
    opaque: { x: 23, y: 25, w: 32, h: 32 },
    stroke: 2,
  },
  loop: { moveMs: 300, moveFrom: 20, pressMs: 120, pressScale: 0.88, releaseMs: 120, idleMs: 600 }, // ≈1140 ms
  ripple: { ms: 240, grow: 14, width: 3 },
  bubble: { maxWidth: 320, sideMargin: 20, padding: 14, radius: 16, strokeWidth: 2, fontSize: 16, gapFromHole: 20, buttonSize: 15 },
};

export const guideCycleMs = () => GUIDE.loop.moveMs + GUIDE.loop.pressMs + GUIDE.loop.releaseMs + GUIDE.loop.idleMs;

/** Finger state at time `ms` into the loop (pure; the scene applies it). dx/dy = offset from the rest position. */
export function fingerAt(ms: number): { dx: number; dy: number; scale: number; pressing: boolean } {
  const L = GUIDE.loop;
  const t = ((ms % guideCycleMs()) + guideCycleMs()) % guideCycleMs();
  if (t < L.moveMs) {
    const k = 1 - (1 - t / L.moveMs) ** 2; // ease-out
    const d = L.moveFrom * (1 - k);
    return { dx: d, dy: d, scale: 1, pressing: false };
  }
  if (t < L.moveMs + L.pressMs) return { dx: 0, dy: 0, scale: 1 - (1 - L.pressScale) * ((t - L.moveMs) / L.pressMs), pressing: true };
  if (t < L.moveMs + L.pressMs + L.releaseMs) return { dx: 0, dy: 0, scale: L.pressScale + (1 - L.pressScale) * ((t - L.moveMs - L.pressMs) / L.releaseMs), pressing: false };
  return { dx: 0, dy: 0, scale: 1, pressing: false };
}

/** Axis-aligned box of the opaque finger pixels, tip at (tipX, tipY). Scale is around the tip; flip mirrors in Y. */
export function fingerOpaqueBox(tipX: number, tipY: number, scale = 1, flip = false): { x: number; y: number; w: number; h: number } {
  const F = GUIDE.finger;
  const o = F.opaque;
  const x = tipX - (F.hotspot.x - o.x) * scale;
  const y = flip
    ? tipY - (o.y + o.h - F.hotspot.y) * scale
    : tipY - (F.hotspot.y - o.y) * scale;
  return { x, y, w: o.w * scale, h: o.h * scale };
}

function rectsOverlap(a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

export function fingerCovers(box: { x: number; y: number; w: number; h: number }, label: { x: number; y: number; w: number; h: number }): boolean {
  return rectsOverlap(box, label);
}
