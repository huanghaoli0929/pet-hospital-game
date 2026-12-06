// Pure layout for the world map: used by the scene and by tests. No Phaser.

export const SAFE_INSET = { min: 0.06, max: 0.94 };
export const PREFER_UP_Y = 0.8;
export const MAP_TEX = { w: 3072, h: 1536 };
export const BOTTOM_PAD = 16;
export const DOT_R = 10;
// Inflate plates slightly when testing lines, so a line that only grazes an edge is rejected.
export const LINE_CLEAR = 2;
export const DRAG_THRESHOLD = 8;
export const STANDARD_PLATE = { w: 132, h: 64 };
export const COMPACT_PLATE = { w: 104, h: 44 };
export const FADE_WIDTH = 56;

export type Rect = { x: number; y: number; w: number; h: number };
export type Point = { x: number; y: number };
export type MapPos = { x: number; y: number };
export type CityPos = { id: string; mapPos: MapPos };

export type MapBox = Rect & {
  pannable: boolean;
  minScroll: number;
  maxScroll: number;
  viewW: number;
};

export type PlateLayout = {
  id: string;
  mapPos: MapPos;
  dot: Point;
  plate: Rect;
  lineTo: Point;
};

export type WorldMapLayout = {
  compact: boolean;
  plateSize: { w: number; h: number };
  map: MapBox;
  cities: PlateLayout[];
};

export function clamp(v: number, lo: number, hi: number) {
  return Math.max(lo, Math.min(hi, v));
}

/**
 * Compact 104×44 plates stay as a fallback (pass useCompact).
 * The wide, pannable map uses the standard 132×64 plate at every width.
 */
export function plateMetrics(viewWidth: number, useCompact = false): { compact: boolean; w: number; h: number } {
  const compact = useCompact && viewWidth <= 480;
  return compact ? { compact: true, ...COMPACT_PLATE } : { compact: false, ...STANDARD_PLATE };
}

/** Height fills the area below the header; width follows the 2:1 texture. May be wider than the view. */
export function mapBox(viewW: number, viewH: number, headerBottom: number, texW = MAP_TEX.w, texH = MAP_TEX.h): MapBox {
  const h = Math.max(80, viewH - BOTTOM_PAD - headerBottom);
  const w = h * (texW / texH);
  const pannable = w > viewW + 0.5;
  return {
    x: pannable ? 0 : (viewW - w) / 2,
    y: headerBottom,
    w,
    h,
    pannable,
    minScroll: 0,
    maxScroll: pannable ? w - viewW : 0,
    viewW,
  };
}

export function inSafeInset(pos: MapPos): boolean {
  return pos.x >= SAFE_INSET.min && pos.x <= SAFE_INSET.max && pos.y >= SAFE_INSET.min && pos.y <= SAFE_INSET.max;
}

export function focusScrollX(map: MapBox, focusX: number): number {
  if (!map.pannable) return 0;
  return clamp(focusX - map.viewW / 2, map.minScroll, map.maxScroll);
}

export function plateFullyVisibleAt(plate: Rect, viewW: number, scrollX: number, eps = 1e-6): boolean {
  return plate.x >= scrollX - eps && plate.x + plate.w <= scrollX + viewW + eps;
}

/** True if some camera scroll in [minScroll, maxScroll] shows the whole plate. */
export function canBringPlateIntoView(plate: Rect, map: MapBox, eps = 1e-6): boolean {
  if (plate.w > map.viewW + eps) return false;
  if (!map.pannable) return plateFullyVisibleAt(plate, map.viewW, 0, eps);
  const lo = Math.max(map.minScroll, plate.x + plate.w - map.viewW);
  const hi = Math.min(map.maxScroll, plate.x);
  return lo <= hi + eps;
}

export function rectsOverlap(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

export function rectInside(inner: Rect, outer: Rect, eps = 1e-6): boolean {
  return (
    inner.x + eps >= outer.x &&
    inner.y + eps >= outer.y &&
    inner.x + inner.w <= outer.x + outer.w + eps &&
    inner.y + inner.h <= outer.y + outer.h + eps
  );
}

export function inflate(r: Rect, pad: number): Rect {
  return { x: r.x - pad, y: r.y - pad, w: r.w + pad * 2, h: r.h + pad * 2 };
}

export function rectContainsPoint(r: Rect, p: Point, pad = 0): boolean {
  return p.x >= r.x - pad && p.x <= r.x + r.w + pad && p.y >= r.y - pad && p.y <= r.y + r.h + pad;
}

export function leaderLine(dot: Point, plate: Rect): Point {
  return {
    x: clamp(dot.x, plate.x, plate.x + plate.w),
    y: clamp(dot.y, plate.y, plate.y + plate.h),
  };
}

function orient(a: Point, b: Point, c: Point) {
  return (b.y - a.y) * (c.x - b.x) - (b.x - a.x) * (c.y - b.y);
}

/** Proper (interior) intersection of two open segments. Touching at a shared endpoint is not a crossing. */
export function segmentsCross(a: Point, b: Point, c: Point, d: Point, eps = 1e-8): boolean {
  const o1 = orient(a, b, c);
  const o2 = orient(a, b, d);
  const o3 = orient(c, d, a);
  const o4 = orient(c, d, b);
  return Math.sign(o1) * Math.sign(o2) < 0 && Math.sign(o3) * Math.sign(o4) < 0 && Math.abs(o1) > eps && Math.abs(o2) > eps;
}

export function segmentHitsRect(a: Point, b: Point, r: Rect, eps = 1e-6): boolean {
  const inner = inflate(r, -eps);
  if (rectContainsPoint(inner, a) || rectContainsPoint(inner, b)) return true;
  const corners: Point[] = [
    { x: r.x, y: r.y },
    { x: r.x + r.w, y: r.y },
    { x: r.x + r.w, y: r.y + r.h },
    { x: r.x, y: r.y + r.h },
  ];
  for (let i = 0; i < 4; i++) {
    if (segmentsCross(a, b, corners[i], corners[(i + 1) % 4])) return true;
  }
  return false;
}

function offsets(pw: number, ph: number, preferUp: boolean): [number, number][] {
  const yUnit = ph + 16;
  const xUnit = pw * 0.7;
  const xs = [0, 1, -1, 1.4, -1.4, 1.8, -1.8, 2.2, -2.2, 2.7, -2.7].map((k) => k * xUnit);
  const ysPrimary = (preferUp ? [-1, -1.4, -1.8, -2.2] : [1, 1.4, 1.8, 2.2]).map((k) => k * yUnit);
  const ysSecondary = (preferUp ? [1, 1.4, 1.8, 2.2] : [-1, -1.4, -1.8, -2.2]).map((k) => k * yUnit);
  const out: [number, number][] = [];
  for (const y of ysPrimary) out.push([0, y]);
  for (const y of ysPrimary) for (const x of xs) if (x !== 0) out.push([x, y]);
  for (const x of xs) if (x !== 0) out.push([x, 0]);
  for (const y of ysSecondary) out.push([0, y]);
  for (const y of ysSecondary) for (const x of xs) if (x !== 0) out.push([x, y]);
  return out;
}

function plateAt(cx: number, cy: number, pw: number, ph: number): Rect {
  return { x: cx - pw / 2, y: cy - ph / 2, w: pw, h: ph };
}

function uniqueOrders(cities: CityPos[]): CityPos[][] {
  const by = (key: (c: CityPos) => number, desc = false) =>
    [...cities].sort((a, b) => (desc ? key(b) - key(a) : key(a) - key(b)));
  const nearest = (c: CityPos) =>
    Math.min(
      ...cities.filter((o) => o.id !== c.id).map((o) => (o.mapPos.x - c.mapPos.x) ** 2 + (o.mapPos.y - c.mapPos.y) ** 2),
    );
  const raw = [
    cities,
    by((c) => c.mapPos.x),
    by((c) => c.mapPos.x, true),
    by((c) => c.mapPos.y),
    by((c) => c.mapPos.y, true),
    [...by((c) => (c.mapPos.y > PREFER_UP_Y ? 0 : 1)), ...[]],
    [...cities].sort((a, b) => nearest(a) - nearest(b)),
    [...cities].sort((a, b) => nearest(b) - nearest(a)),
  ];
  const seen = new Set<string>();
  const out: CityPos[][] = [];
  for (const order of raw) {
    const sig = order.map((c) => c.id).join(',');
    if (seen.has(sig)) continue;
    seen.add(sig);
    out.push(order);
  }
  return out;
}

function placeInOrder(cities: CityPos[], map: Rect, pw: number, ph: number): PlateLayout[] | undefined {
  const dots = new Map(cities.map((c) => [c.id, { x: map.x + c.mapPos.x * map.w, y: map.y + c.mapPos.y * map.h }] as const));
  const placed: PlateLayout[] = [];

  const blocksLine = (from: Point, to: Point, ignoreId: string) =>
    placed.some((p) => p.id !== ignoreId && segmentHitsRect(from, to, inflate(p.plate, LINE_CLEAR)));

  for (const city of cities) {
    const dot = dots.get(city.id)!;
    const preferUp = city.mapPos.y > PREFER_UP_Y;
    const tryOne = (requireAbove: boolean): PlateLayout | undefined => {
      let soft: PlateLayout | undefined;
      for (const [dx, dy] of offsets(pw, ph, preferUp)) {
        const box = plateAt(dot.x + dx, dot.y + dy, pw, ph);
        if (!rectInside(box, map)) continue;
        if (requireAbove && box.y + box.h > dot.y + 1e-6) continue;
        if (placed.some((p) => rectsOverlap(box, p.plate))) continue;
        const coversDot = [...dots].some(
          ([id, p]) => id !== city.id && rectContainsPoint(inflate(box, LINE_CLEAR), p),
        );
        if (rectContainsPoint(inflate(box, 0), { x: dot.x, y: dot.y }, DOT_R)) continue;
        if (coversDot) continue;
        const lineTo = leaderLine(dot, box);
        if (blocksLine(dot, lineTo, city.id)) continue;
        if (placed.some((p) => segmentHitsRect(p.dot, p.lineTo, inflate(box, LINE_CLEAR)))) continue;
        const item: PlateLayout = { id: city.id, mapPos: city.mapPos, dot, plate: box, lineTo };
        const crosses = placed.some((p) => segmentsCross(dot, lineTo, p.dot, p.lineTo));
        if (!crosses) return item;
        soft ??= item;
      }
      return soft;
    };
    const chosen = tryOne(preferUp) ?? (preferUp ? tryOne(false) : undefined);
    if (!chosen) return undefined;
    placed.push(chosen);
  }
  return placed;
}

function crossings(cities: PlateLayout[]): number {
  let n = 0;
  for (let i = 0; i < cities.length; i++) {
    for (let j = i + 1; j < cities.length; j++) {
      if (segmentsCross(cities[i].dot, cities[i].lineTo, cities[j].dot, cities[j].lineTo)) n++;
    }
  }
  return n;
}

function lengthOf(c: PlateLayout): number {
  return Math.hypot(c.lineTo.x - c.dot.x, c.lineTo.y - c.dot.y);
}

export function layoutWorldMap(
  viewW: number,
  viewH: number,
  headerBottom: number,
  cities: CityPos[],
  texW = MAP_TEX.w,
  texH = MAP_TEX.h,
  useCompact = false,
): WorldMapLayout {
  const { compact, w: pw, h: ph } = plateMetrics(viewW, useCompact);
  const map = mapBox(viewW, viewH, headerBottom, texW, texH);
  let best: PlateLayout[] | undefined;
  let bestScore = Infinity;
  for (const order of uniqueOrders(cities)) {
    const placed = placeInOrder(order, map, pw, ph);
    if (!placed) continue;
    const score = crossings(placed) * 1000 + placed.reduce((s, c) => s + lengthOf(c), 0);
    if (score < bestScore) {
      best = placed;
      bestScore = score;
      if (score < 1000) break;
    }
  }
  if (!best) {
    throw new Error(`no in-map plate placement at ${viewW}×${viewH}`);
  }
  const byId = new Map(best.map((c) => [c.id, c]));
  const ordered = cities.map((c) => {
    const item = byId.get(c.id);
    if (!item) throw new Error(`missing placement for ${c.id}`);
    return item;
  });
  return { compact, plateSize: { w: pw, h: ph }, map, cities: ordered };
}
