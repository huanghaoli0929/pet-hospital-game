/** Guest speech-bubble metrics. Shared with unit tests. */
export const SPEECH_BUBBLE = {
  fontSize: 13,
  minWrap: 150,
  maxWrap: 220,
  padX: 8,
  padY: 5,
};

/**
 * Width passed to Phaser wordWrap.
 * Prefer one line when the sentence fits within maxWrap and the column edge;
 * otherwise wrap at minWrap. Never mid-word (callers must use advanced wrap).
 */
export function speechWrapWidth(
  textWidth: number,
  centerX: number,
  columnW: number,
  o = SPEECH_BUBBLE,
): number {
  const side = Math.min(centerX, columnW - centerX);
  const edgeCap = Math.max(o.minWrap, Math.floor(2 * side - 2 * o.padX - 8));
  const cap = Math.min(o.maxWrap, edgeCap);
  if (textWidth <= cap) return Math.max(o.minWrap, Math.ceil(textWidth));
  return Math.min(o.minWrap, cap);
}
