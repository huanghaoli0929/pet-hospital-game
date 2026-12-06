import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readData } from './validate-data.ts';
import {
  SAFE_INSET,
  PREFER_UP_Y,
  LINE_CLEAR,
  STANDARD_PLATE,
  inSafeInset,
  layoutWorldMap,
  rectsOverlap,
  rectInside,
  rectContainsPoint,
  inflate,
  segmentHitsRect,
  segmentsCross,
  canBringPlateIntoView,
  plateFullyVisibleAt,
} from '../src/scenes/world-map-layout.ts';

const VIEWPORTS = [
  [390, 844],
  [820, 1180],
] as const;

// Header height is an input to the pure layout (the scene measures text).
const HEADER_BOTTOM = 10 + 20 + 8 + 24 + 12;

function cities() {
  return readData().index.cities.map((c) => ({ id: c.id, mapPos: c.mapPos }));
}

test('every city mapPos sits inside the 6% safe inset', () => {
  const list = cities();
  assert.equal(list.length, 6);
  for (const c of list) {
    assert.ok(
      inSafeInset(c.mapPos),
      `${c.id} mapPos ${c.mapPos.x},${c.mapPos.y} is outside ${SAFE_INSET.min}–${SAFE_INSET.max}`,
    );
  }
});

test('plates do not overlap or leave the map at 390×844 and 820×1180', () => {
  for (const [w, h] of VIEWPORTS) {
    const layout = layoutWorldMap(w, h, HEADER_BOTTOM, cities());
    assert.equal(layout.cities.length, 6, `${w}×${h}: expected 6 plates`);
    assert.equal(layout.plateSize.w, STANDARD_PLATE.w, `${w}×${h}: expected standard plates`);
    assert.equal(layout.compact, false);
    for (const a of layout.cities) {
      assert.ok(rectInside(a.plate, layout.map), `${a.id} plate leaves the map at ${w}×${h}`);
    }
    for (let i = 0; i < layout.cities.length; i++) {
      for (let j = i + 1; j < layout.cities.length; j++) {
        const a = layout.cities[i];
        const b = layout.cities[j];
        assert.ok(!rectsOverlap(a.plate, b.plate), `${a.id} overlaps ${b.id} at ${w}×${h}`);
      }
    }
  }
});

test('leader lines do not pass through other plates, and plates do not cover other dots', () => {
  for (const [w, h] of VIEWPORTS) {
    const layout = layoutWorldMap(w, h, HEADER_BOTTOM, cities());
    for (const a of layout.cities) {
      for (const b of layout.cities) {
        if (a.id === b.id) continue;
        assert.ok(
          !segmentHitsRect(a.dot, a.lineTo, inflate(b.plate, LINE_CLEAR)),
          `${a.id} leader line pierces ${b.id} plate at ${w}×${h}`,
        );
        assert.ok(
          !rectContainsPoint(inflate(a.plate, LINE_CLEAR), b.dot),
          `${a.id} plate covers ${b.id} dot at ${w}×${h}`,
        );
      }
    }
  }
});

test('plates for cities with mapPos.y > 0.8 sit above their dots', () => {
  for (const [w, h] of VIEWPORTS) {
    const layout = layoutWorldMap(w, h, HEADER_BOTTOM, cities());
    const south = layout.cities.filter((c) => c.mapPos.y > PREFER_UP_Y);
    assert.ok(south.length >= 2, `${w}×${h}: expected southern cities`);
    for (const c of south) {
      assert.ok(
        c.plate.y + c.plate.h <= c.dot.y + 1e-6,
        `${c.id} plate is not above its dot at ${w}×${h}`,
      );
    }
  }
});

test('leader lines do not cross at 390×844 and 820×1180 with the current cities', () => {
  for (const [w, h] of VIEWPORTS) {
    const layout = layoutWorldMap(w, h, HEADER_BOTTOM, cities());
    for (let i = 0; i < layout.cities.length; i++) {
      for (let j = i + 1; j < layout.cities.length; j++) {
        const a = layout.cities[i];
        const b = layout.cities[j];
        assert.ok(
          !segmentsCross(a.dot, a.lineTo, b.dot, b.lineTo),
          `${a.id} line crosses ${b.id} line at ${w}×${h}`,
        );
      }
    }
  }
});

test('panning to either end can bring every city plate fully into the viewport', () => {
  for (const [w, h] of VIEWPORTS) {
    const layout = layoutWorldMap(w, h, HEADER_BOTTOM, cities());
    const { map } = layout;
    assert.ok(map.pannable, `${w}×${h}: map should be wider than the view`);
    assert.ok(map.w > w, `${w}×${h}: map width ${map.w}`);
    for (const c of layout.cities) {
      assert.ok(
        canBringPlateIntoView(c.plate, map),
        `${c.id} plate cannot be fully shown at ${w}×${h}`,
      );
    }
    const left = layout.cities.filter((c) => plateFullyVisibleAt(c.plate, w, map.minScroll));
    const right = layout.cities.filter((c) => plateFullyVisibleAt(c.plate, w, map.maxScroll));
    assert.ok(
      left.some((c) => c.id === 'new-york'),
      `${w}×${h}: New York should be fully visible at the left end`,
    );
    assert.ok(
      right.some((c) => c.id === 'melbourne'),
      `${w}×${h}: Melbourne should be fully visible at the right end`,
    );
  }
});
