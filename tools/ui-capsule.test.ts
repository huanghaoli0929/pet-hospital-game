import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CAPSULE, capsuleLayout, capsulePadding } from '../src/ui-capsule.ts';

const near = (a: number, b: number, msg: string) => assert.ok(Math.abs(a - b) < 1e-9, `${msg}: ${a} vs ${b}`);

test('capsule padding: text-only is symmetric and scales with font size (em)', () => {
  const a = capsulePadding(16, 'textOnly');
  const b = capsulePadding(32, 'textOnly');
  near(a.left, a.right, 'symmetric');
  near(a.h, Math.round(16 * CAPSULE.heightEm), 'height in em');
  near(b.left, 2 * a.left, 'padding doubles with font size');
  assert.equal(a.gap, 0);
  assert.equal(a.icon, 0);
});

test('capsule padding: icon+text uses less padding on the icon side; gap scales with font size', () => {
  const p = capsulePadding(18, 'iconText');
  assert.ok(p.left < p.right, `icon side ${p.left} < text side ${p.right}`);
  near(p.gap, 18 * CAPSULE.gapEm, 'gap');
  near(capsulePadding(36, 'iconText').gap, 2 * p.gap, 'gap doubles');
  near(p.right, capsulePadding(18, 'textOnly').right, 'text end matches text-only end');
});

test('capsule padding: icon-only is symmetric, near round; larger radius adds end padding', () => {
  const p = capsulePadding(16, 'iconOnly');
  near(p.left, p.right, 'symmetric');
  const L = capsuleLayout({ fontSize: 16, form: 'iconOnly' });
  assert.ok(L.w >= L.h, 'never narrower than a circle');
  assert.ok(L.w - L.h < 0.5 * L.h, `close to round (${L.w} × ${L.h})`);
  const tall = capsulePadding(16, 'textOnly', 48);
  const short = capsulePadding(16, 'textOnly', 24);
  assert.ok(tall.left > short.left, 'rounder end -> more padding');
  near(tall.left - short.left, CAPSULE.radiusPad * (24 - 12), 'radius term');
});

test('capsule layout: content is laid out left-to-right inside the width and centred when widened', () => {
  const L = capsuleLayout({ fontSize: 18, form: 'iconText', textWidth: 40 });
  near(L.w, L.left + L.icon + L.gap + 40 + L.right, 'width = sum');
  near(L.iconX - L.icon / 2, -L.w / 2 + L.left, 'icon starts after left pad');
  near(L.textX, L.iconX + L.icon / 2 + L.gap, 'text after gap');
  const W = capsuleLayout({ fontSize: 18, form: 'iconText', textWidth: 40, minWidth: L.w + 20 });
  near(W.iconX, L.iconX + 0, 'widened content stays centred (offset cancels)');
});
