import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SPEECH_BUBBLE, speechWrapWidth } from '../src/speech-bubble.ts';

const COLUMN_W = 390;

// "We'll come here next time." is the line that used to split a lone "N"
// onto the checkout tray at 390x844 when wrapped at a fixed 150px.
const PLEASED_3_WIDTH = 156; // Nunito Sans 13px, measured in-game as Text.width (resolution 2).

test('a mid-column pleased-3 line is given enough wrap width to stay on one line', () => {
  const w = speechWrapWidth(PLEASED_3_WIDTH, 195, COLUMN_W);
  assert.ok(w >= PLEASED_3_WIDTH, `wrap width ${w} should fit ${PLEASED_3_WIDTH}px`);
  assert.ok(w <= SPEECH_BUBBLE.maxWrap);
});

test('short lines still wrap at the original 150px minimum', () => {
  assert.equal(speechWrapWidth(80, 195, COLUMN_W), SPEECH_BUBBLE.minWrap);
});

test('near the column edge, wrap width never exceeds the space to the edge', () => {
  const w = speechWrapWidth(PLEASED_3_WIDTH, 80, COLUMN_W);
  const side = Math.min(80, COLUMN_W - 80);
  const edgeCap = Math.max(SPEECH_BUBBLE.minWrap, Math.floor(2 * side - 2 * SPEECH_BUBBLE.padX - 8));
  assert.ok(w <= edgeCap);
  assert.equal(w, SPEECH_BUBBLE.minWrap);
});
