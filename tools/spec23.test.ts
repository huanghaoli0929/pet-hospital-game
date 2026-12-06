// Spec 23 §7 pure-function acceptance checks (the queue state checks §7.1 Q1-Q9 live in sim.test.ts;
// UI checks are in tools/e2e.mjs under the same §7 names).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { CARD_PARTS, CARD_W, CASE_LABEL_BOX, SELECT_HIT, circleIntoRect } from '../src/card-layout.ts';
import { GOAL_CARD, GUIDE, QUEUE_BADGE, fingerAt, fingerCovers, fingerOpaqueBox, goalCardWidth, guideCycleMs } from '../src/feature-style.ts';

const src = join(import.meta.dirname, '../src');
const ui: { strings: Record<string, string> } = JSON.parse(readFileSync(join(src, 'data/ui-strings.json'), 'utf8'));
const all = ui.strings;
const CJK = /[\u3000-\u9fff\uff00-\uffef]/;

test('§7.1 Q3 badge centre is (card.right - 10, card.top - 10) and covers no bar or face (<= 2 px stroke tolerance)', () => {
  assert.equal(QUEUE_BADGE.offset.x, CARD_W - 10);
  assert.equal(QUEUE_BADGE.offset.y, 0 - 10);
  assert.equal(QUEUE_BADGE.diameter, 28);
  const r = QUEUE_BADGE.diameter / 2;
  for (const [name, rect] of Object.entries(CARD_PARTS)) {
    const d = circleIntoRect(QUEUE_BADGE.offset.x, QUEUE_BADGE.offset.y, r, rect);
    assert.ok(d <= 2, `${name}: badge reaches ${d.toFixed(2)} px in`);
  }
});

test('§7.2 C2 goal card width = min(340, view width * 0.86): 335 at 390, 340 at 820; radius 24', () => {
  assert.equal(goalCardWidth(390), 335);
  assert.equal(goalCardWidth(820), 340);
  assert.equal(goalCardWidth(1024), 340);
  assert.equal(GOAL_CARD.radius, 24);
});

test('§7.3 T6 guide copy: TUTORIAL_1..6, TUTORIAL_QUEUE, 7_TAP, 8, 9 exist, <= 12 words, no CJK, no "$"', () => {
  const keys = ['TUTORIAL_1', 'TUTORIAL_2', 'TUTORIAL_3', 'TUTORIAL_4', 'TUTORIAL_QUEUE', 'TUTORIAL_5', 'TUTORIAL_6', 'TUTORIAL_7_TAP', 'TUTORIAL_8', 'TUTORIAL_9'];
  for (const k of keys) {
    const s = all[k];
    assert.ok(typeof s === 'string' && s.length > 0, `${k} missing`);
    assert.ok(s.trim().split(/\s+/).length <= 12, `${k}: ${s}`);
    assert.ok(!CJK.test(s) && !s.includes('$'), `${k}: ${s}`);
  }
});

test('§7.3 T8 finger loop ≈ 1140 ms: move-in 300 from +20, press to 0.88 (ripple beat), release, idle', () => {
  assert.equal(guideCycleMs(), 1140);
  assert.deepEqual(fingerAt(0), { dx: 20, dy: 20, scale: 1, pressing: false });
  assert.equal(fingerAt(300).pressing, true);
  assert.ok(Math.abs(fingerAt(419.9).scale - 0.88) < 0.01);
  assert.equal(fingerAt(540).scale, 1);
  assert.deepEqual(fingerAt(1000), { dx: 0, dy: 0, scale: 1, pressing: false });
  assert.deepEqual(fingerAt(1140), fingerAt(0), 'loops');
  // exactly one press beat (one ripple) per cycle
  let beats = 0;
  for (let t = 0, was = false; t < 1140; t += 5) {
    const p = fingerAt(t).pressing;
    if (p && !was) beats++;
    was = p;
  }
  assert.equal(beats, 1);
  assert.equal(GUIDE.finger.size, 64);
});

test('§7.3 T11 finger file is Kenney Input Prompts touch_finger_one (64, Cream/Ink) + LICENSES.md CC0 line', () => {
  const file = join(src, 'assets/img/guide-finger.png');
  assert.ok(existsSync(file), 'guide-finger.png is present');
  const buf = readFileSync(file);
  const u32 = (i: number) => ((buf[i] << 24) | (buf[i + 1] << 16) | (buf[i + 2] << 8) | buf[i + 3]) >>> 0;
  assert.equal(String.fromCharCode(buf[1], buf[2], buf[3]), 'PNG');
  assert.equal(u32(16), 128, 'source is 128 (2× of the 64 CSS display size)');
  assert.equal(u32(20), 128);
  assert.equal(GUIDE.finger.size, 64);
  assert.equal(GUIDE.finger.hotspot.x, 30.75);
  assert.equal(GUIDE.finger.hotspot.y, 25);
  const lic = readFileSync(join(src, '../LICENSES.md'), 'utf8');
  assert.ok(lic.includes('kenney.nl/assets/input-prompts'));
  assert.ok(lic.includes('CC0'));
  assert.ok(lic.includes('1.5a'));
  assert.ok(lic.includes('creativecommons.org/publicdomain/zero/1.0'));
  const py = `
from PIL import Image
im = Image.open(${JSON.stringify(file)}).convert('RGBA')
px = im.load()
cream = ink = 0
for y in range(im.height):
    for x in range(im.width):
        r,g,b,a = px[x,y]
        if a == 255 and (r,g,b) == (0xF6, 0xEF, 0xDC): cream += 1
        if a == 255 and (r,g,b) == (0x20, 0x22, 0x3C): ink += 1
print(cream, ink)
assert cream >= 1000, cream
assert ink >= 400, ink
`
  const r = spawnSync('python3', ['-c', py], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr + r.stdout);
});


test('guest-card finger: tip is on the owner face; opaque box misses the case label and the cat chin at rest', () => {
  const tip = {
    x: CARD_W / 2 + GUIDE.finger.cardOffset.x,
    y: SELECT_HIT.y + SELECT_HIT.h / 2 + GUIDE.finger.cardOffset.y,
  };
  const face = CARD_PARTS.ownerFace;
  assert.ok(tip.x >= face.x && tip.x <= face.x + face.w && tip.y >= face.y && tip.y <= face.y + face.h, `tip ${JSON.stringify(tip)} outside owner face`);
  const box = fingerOpaqueBox(tip.x, tip.y);
  assert.equal(fingerCovers(box, CASE_LABEL_BOX), false, `opaque ${JSON.stringify(box)} overlaps label ${JSON.stringify(CASE_LABEL_BOX)}`);
  const chin = { x: CARD_PARTS.petFace.x, y: CARD_PARTS.petFace.y + CARD_PARTS.petFace.h * (2 / 3), w: CARD_PARTS.petFace.w, h: CARD_PARTS.petFace.h / 3 };
  assert.equal(fingerCovers(box, chin), false, `opaque ${JSON.stringify(box)} overlaps cat chin ${JSON.stringify(chin)}`);
  assert.deepEqual(GUIDE.finger.cardOffset, { x: 6, y: -30 });
  assert.deepEqual(GUIDE.finger.opaque, { x: 23, y: 25, w: 32, h: 32 });
  assert.ok(GUIDE.depthFingerCard < GUIDE.depthCaseLabel);
});

test('§7.4 X3 COLORS keeps its approved values; approved image files unchanged', () => {
  const ts = readFileSync(join(src, 'ui.ts'), 'utf8');
  const block = ts.slice(ts.indexOf('export const COLORS = {'), ts.indexOf('};', ts.indexOf('export const COLORS = {')));
  const snapshot = `export const COLORS = {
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
`;
  assert.equal(block, snapshot);
  // The four batch-1 official files only (placeholders and the new finger may change).
  const dir = join(src, 'assets/img');
  const official: Record<string, string> = {
    'bg-clinic-melbourne.png': '23d43a05ed770bcd0d653b119146689090f259ddcd640efcf1a958baee0f45db',
    'title-owner-cat.png': '431ec9d643ee04d5c53427fce58ab4468d176c4f7a4c8b6be36652b206fc79cd',
    'title-owner-dog.png': '5313950b8760ede6d4cfe3ced6a165514e64409003403119efe3fc8963d9b58a',
    'bg-world-map.png': '4c61e1eac86128da12f4fe5e79831b923e26a250103cbe4679219c3d4a9aef93',
  };
  for (const [f, h] of Object.entries(official)) {
    assert.equal(createHash('sha256').update(readFileSync(join(dir, f))).digest('hex'), h, f);
  }
});
