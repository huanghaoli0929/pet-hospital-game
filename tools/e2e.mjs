// node tools/e2e.mjs — needs `npm run build:static` first. Serves release/static under /pet-hospital-game/ (port 4173).
// 1) Screenshots title/map/play/end at 390x844, 820x1180, 1180x820, 1440x900 -> REVIEW_DIR, or ./artifacts if unset.
// 2) One full real-input run of mel-1 at 390×844 (Title tap -> map -> Melbourne -> mel-1 -> play by clicking -> Result),
//    incl. pause button, auto-pause on visibilitychange, console errors, no `$` / CJK in document text.
// 3) Reduced motion: fast map swipe has no inertia (contrast with normal motion).
// Spec 23 §7 UI acceptance checks are named "§7.x <id> ..." and summarised in a table at the end.
// Optional section filter for development: node tools/e2e.mjs spec23  (sections: sizes, real, spec23, result, map).
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { spawn } from 'node:child_process';
import pw from 'playwright';

const BASE = 'http://localhost:4173/pet-hospital-game/';
const OUT = resolve(process.env.REVIEW_DIR || `${import.meta.dirname}/../artifacts`);
const ART = `${OUT}/art-batch1`; // round 2: final art batch 1
const ART_SIZES = new Set(['390x844', '820x1180']);
const HHL3 = `${OUT}/hhl3`; // spec 23: goal card, queue, guide
mkdirSync(HHL3, { recursive: true });
const SIZES = [[390, 844], [820, 1180], [1180, 820], [1440, 900]];
mkdirSync(ART, { recursive: true });
const report = { ownerScale: {}, fades: null };

let failures = 0;
const fail = (msg) => { failures++; console.log('FAIL', msg); };
let passes = 0;
const ok = (msg) => { passes++; console.log('ok  ', msg); };
const check = (cond, msg) => (cond ? ok(msg) : fail(msg));
const ONLY = process.argv[2]?.split(',');
const run = (name) => !ONLY || ONLY.includes(name);

const DATA = resolve(import.meta.dirname, '../src/data');
const readJson = (f) => JSON.parse(readFileSync(`${DATA}/${f}`, 'utf8'));
const STR = readJson('ui-strings.json').strings;
const fmt = (key, vars) => STR[key].replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
const RULES = readJson('rules.json');
const CITY = readJson('cities/melbourne.json');
const CJK = /[\u3000-\u303f\u3400-\u9fff\uf900-\ufaff\uff00-\uffef]/;

// Spec 23 §7: every UI assertion is recorded per item id for the summary table.
const S7 = new Map();
const SEC = { Q: 1, C: 2, T: 3, X: 4 };
function s7(id, cond, msg) {
  const name = `§7.${SEC[id[0]]} ${id} ${msg}`;
  check(cond, name);
  const p = S7.get(id) ?? { pass: true, n: 0, first: name };
  S7.set(id, { pass: p.pass && !!cond, n: p.n + 1, first: p.first });
}

// ---------- server ----------
let server;
async function up() {
  try { return (await fetch(BASE)).ok; } catch { return false; }
}
if (!(await up())) {
  server = spawn(process.execPath, [resolve(import.meta.dirname, 'serve-subpath.ts')], { stdio: 'ignore' });
  for (let i = 0; i < 50 && !(await up()); i++) await new Promise((r) => setTimeout(r, 100));
}
if (!(await up())) { console.log('FAIL server did not start'); process.exit(1); }

const L1_KEYS = ['TUTORIAL_1', 'TUTORIAL_2', 'TUTORIAL_3', 'TUTORIAL_4', 'TUTORIAL_QUEUE', 'TUTORIAL_5', 'TUTORIAL_6'];
const ALL_TIPS = [...L1_KEYS, 'TUTORIAL_7', 'TUTORIAL_7_TAP', 'TUTORIAL_8', 'TUTORIAL_9'];
/** Guide cut-out follows the room AABB; rooms[id] is the polygon centroid (click point). */
const cutoutOnRoom = (guide, box) => {
  const r = guide?.targetRect;
  return !!r && !!box && Math.abs(r.x - box.x) < 2 && Math.abs(r.y - box.y) < 2 && Math.abs(r.w - box.w) < 2 && Math.abs(r.h - box.h) < 2;
};

const seededSave = (stars, seen = ALL_TIPS) => JSON.stringify({
  version: 2, createdAt: 1, updatedAt: 1, coins: 0, levelStars: stars, bestCoins: {}, unlockedCities: ['melbourne'],
  tutorialSeen: Object.fromEntries(seen.map((k) => [k, true])), settings: { sound: false, reduceMotion: 'device' },
});

const browser = await pw.chromium.launch({ channel: 'chrome', headless: true });

async function newPage(w, h, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: opts.dpr ?? 2, reducedMotion: opts.reducedMotion ?? 'no-preference' });
  if (opts.save) await ctx.addInitScript((s) => localStorage.setItem('pet-hospital-save', s), opts.save);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('requestfailed', (r) => errors.push('requestfailed ' + r.url()));
  return { ctx, page, errors };
}

const sceneActive = (page, key, timeout = 15000) => page.waitForFunction((k) => window.__game?.scene.isActive(k), key, { timeout });

/** World point in a scene -> page CSS px. */
async function scr(page, sceneKey, x, y) {
  return page.evaluate(([k, x, y]) => {
    const s = window.__game.scene.getScene(k);
    const cam = s.cameras.main;
    const r = window.__game.canvas.getBoundingClientRect();
    return { x: r.left + (x - cam.worldView.x) * cam.zoom, y: r.top + (y - cam.worldView.y) * cam.zoom };
  }, [sceneKey, x, y]);
}

async function clickWorld(page, sceneKey, x, y) {
  const p = await scr(page, sceneKey, x, y);
  await page.mouse.click(p.x, p.y);
}

async function canvasOffset(page) {
  return page.evaluate(() => { const r = window.__game.canvas.getBoundingClientRect(); return { x: r.left, y: r.top }; });
}

async function targets(page) {
  return page.evaluate(() => window.__clinic.debugTargets());
}

async function clickT(page, p) {
  const o = await canvasOffset(page);
  await page.mouse.click(o.x + p.x, o.y + p.y);
}

async function titleToMap(page) {
  await sceneActive(page, 'Title');
  await page.waitForTimeout(500);
  const v = page.viewportSize();
  await page.mouse.click(v.width / 2, v.height / 2); // Tap to start (unlocks audio)
  await page.waitForTimeout(400);
}

async function plateCentre(page, id) {
  return page.evaluate((id) => {
    const s = window.__game.scene.getScene('WorldMap');
    const p = s.plates.find((x) => x.city.id === id);
    const r = window.__game.canvas.getBoundingClientRect();
    return { x: r.left + p.plate.x - s.cameras.main.scrollX, y: r.top + p.plate.y };
  }, id);
}

async function levelCard(page, levelId) {
  return page.evaluate((levelId) => {
    const s = window.__game.scene.getScene('WorldMap');
    const panel = s.modal.panel;
    const card = panel.list.find((c) => c.getData && c.getData('levelId') === levelId);
    const r = window.__game.canvas.getBoundingClientRect();
    return { x: r.left + panel.x + card.x, y: r.top + panel.y + card.y };
  }, levelId);
}

async function textChecks(page, label) {
  const res = await page.evaluate(() => {
    const attrs = [...document.querySelectorAll('*')].flatMap((el) => ['aria-label', 'alt', 'title'].map((a) => el.getAttribute(a) || ''));
    const all = [document.title, document.body.innerText, ...attrs].join('\n');
    return { dollar: all.includes('$'), cjk: /[\u3000-\u303f\u3400-\u9fff\uf900-\ufaff\uff00-\uffef]/.test(all), title: document.title };
  });
  s7('X2', !res.dollar && !res.cjk, `${label}: no $ / CJK in document text and aria (title "${res.title}")`);
}

const waitRest = (page) => page.waitForFunction(() => window.__restReady === true, null, { timeout: 60000 });
const startClinic = async (page, levelId) => {
  await waitRest(page);
  await page.evaluate((id) => window.__game.scene.getScene('Title').scene.start('Clinic', { cityId: 'melbourne', levelId: id }), levelId);
};

/** Spec 23 §2 goal card: checks (C1; C2-C7 + X1 with opts.full), then a real click on Start. */
async function startLevel(page, label, opts = {}) {
  await page.waitForFunction(() => window.__clinic?.debugTargets().goalCard, null, { timeout: 10000 });
  await page.waitForTimeout(600);
  let st = await targets(page);
  const c = st.goalCard;
  const s0 = await page.evaluate(() => { const s = window.__clinic.sim; return { t: s.t, left: s.timeLeft, sec: s.level.timeSec, earned: s.earned, guests: s.guests.length, id: s.level.id }; });
  s7('C1', s0.t === 0 && s0.left === s0.sec && s0.earned === 0 && s0.guests === 0 && !st.started, `${label}: goal card first; timeLeft ${s0.left} = timeSec, earned 0, no guests`);
  if (opts.full) {
    const lvl = CITY.levels.find((l) => l.id === s0.id);
    const want = Math.floor(Math.min(340, st.view.w * 0.86));
    s7('C2', c.w === want && Math.abs(c.cx - c.viewCx) < 1 && c.radius === 24, `${label}: card width ${c.w} = min(340, ${st.view.w.toFixed(0)} x 0.86) (CSS ${Math.round(c.w * st.zoom)}), radius 24, centred`);
    const S = RULES.levelStars;
    const tx = c.texts;
    const want4 = [fmt('GOAL_CARD_COINS', { goal: lvl.goal.earn }), fmt('GOAL_CARD_TIME', { seconds: lvl.timeSec }), fmt('GOAL_STAR_1', { goal: lvl.goal.earn, max_lost: lvl.goal.maxLost }),
      fmt('GOAL_STAR_2', { avg: S.twoStarAvgS }), fmt('GOAL_STAR_3', { goal: lvl.goal.earn, avg: S.threeStarAvgS, max_lost: S.threeStarMaxLost })];
    s7('C4', JSON.stringify(tx.slice(2)) === JSON.stringify(want4) && S.threeStarMaxLost === 0 && tx[6].includes('No guests lost') && !tx.some((x) => x.includes('$') || CJK.test(x) || /\{\w+\}/.test(x)),
      `${label}: Daily's sentences with level/rules numbers (${tx.slice(2).join(' | ')})`);
    const title = STR[`LEVEL_${s0.id.toUpperCase().replace('-', '_')}_TITLE`];
    s7('C5', tx[1] === title && tx[0] === `Level ${CITY.levels.indexOf(lvl) + 1} · Melbourne`, `${label}: "${tx[0]}" / "${tx[1]}"`);
    s7('C6', opts.reduce ? c.maxOffset === 0 && c.alpha === 1 : c.maxOffset > 0 && c.alpha === 1, `${label}: appear offset ${c.maxOffset} px (${opts.reduce ? 'reduce: none, fade only' : 'normal: rises'})`);
    const cap = c.startCap;
    s7('C7', cap.h >= 50 && Math.abs(cap.labelLeft - cap.labelRight) <= 1 && c.startFill === 0xf9cc54, `${label}: Start capsule h ${cap.h}, label padding L ${cap.labelLeft.toFixed(1)} / R ${cap.labelRight.toFixed(1)}, Marigold`);
    const startTxt = await page.evaluate(() => ({ label: window.__clinic.card.start.label.text, aria: document.getElementById('game')?.getAttribute('aria-label') ?? '' }));
    s7('C7', startTxt.label === STR.BTN_START && startTxt.aria.includes(STR.A11Y_START), `${label}: Start label "${startTxt.label}" = BTN_START, aria includes A11Y_START "${STR.A11Y_START}"`);
    // Measured layout: wrapped star lines get their full height; nothing overlaps, nothing is clipped, Start sits inside the padding.
    const lay = await page.evaluate((startText) => {
      const c = window.__clinic.card;
      const L = c.root.x - c.w / 2, T = c.root.y - c.h / 2;
      const texts = [];
      const walk = (o) => { if (o.type === 'Text') texts.push(o); if (o.list) o.list.forEach(walk); };
      walk(c.root);
      const b = texts.filter((o) => o !== c.start.label).map((o) => { const r = o.getBounds(); return { s: o.text, l: r.left, r: r.right, t: r.top, b: r.bottom, lines: o.getWrappedText(o.text).length }; }).sort((a, x) => a.t - x.t);
      const sy = c.root.y - c.h / 2 + c.start.box.y;
      return { L, T, R: L + c.w, B: T + c.h, pad: 24, texts: b, start: { l: c.root.x + c.start.box.x - c.start.w / 2, r: c.root.x + c.start.box.x + c.start.w / 2, t: sy - c.start.h / 2, b: sy + c.start.h / 2 } };
    });
    const e = 0.5;
    const inside = lay.texts.every((x) => x.l >= lay.L + lay.pad - e && x.r <= lay.R - lay.pad + e && x.t >= lay.T + lay.pad - e && x.b <= lay.start.t + e);
    const noOverlap = lay.texts.every((x, i) => i === 0 || lay.texts[i - 1].b <= x.t + e);
    const st2 = lay.texts.find((x) => x.s === tx[5]), st3 = lay.texts.find((x) => x.s === tx[6]);
    const startIn = lay.start.l >= lay.L + lay.pad - e && lay.start.r <= lay.R - lay.pad + e && lay.start.b <= lay.B - lay.pad + e;
    s7('X1', inside && noOverlap && startIn && st2?.lines >= 2 && st3?.lines >= 2,
      `${label}: goal card measured layout - star 2/3 wrap to ${st2?.lines}/${st3?.lines} lines with full height, no overlap/clipping, Start inside (bottom ${lay.start.b.toFixed(1)} <= ${(lay.B - lay.pad).toFixed(1)})`);
    s7('X1', c.rect.y >= st.hudRects.top && c.rect.y + c.rect.h <= st.hudRects.bar && c.rect.x >= st.view.x && c.rect.x + c.w <= st.view.x + st.view.w,
      `${label}: goal card inside the view, clear of HUD (${Math.round(c.rect.y)} >= ${Math.round(st.hudRects.top)}) and bottom bar (${Math.round(c.rect.y + c.rect.h)} <= ${st.hudRects.bar})`);
    if (opts.shot) await page.screenshot({ path: opts.shot });
    if (opts.zoomShot) {
      const o = await canvasOffset(page);
      const hw = (cap.w / 2) * st.zoom + 14, hh = (cap.h / 2) * st.zoom + 14;
      await page.screenshot({ path: opts.zoomShot, clip: { x: o.x + c.start.x - hw, y: o.y + c.start.y - hh, width: hw * 2, height: hh * 2 } });
    }
    const o = await canvasOffset(page);
    const ch = await page.evaluate(() => window.__game.canvas.getBoundingClientRect().height);
    await page.mouse.click(o.x + 12, o.y + ch - 12); // on the dim, outside the card
    await page.waitForTimeout(400);
    st = await targets(page);
    const t1 = await page.evaluate(() => window.__clinic.sim.t);
    s7('C3', !!st.goalCard && t1 === 0 && !st.started, `${label}: tap on the dim does not close the card; clock stays 0`);
    if (opts.noGuide) s7('T1', !st.guide, `${label}: no guide before Start`);
  }
  if (opts.before) await page.evaluate(opts.before); // after the C1 check, before Start
  await clickT(page, st.goalCard.start);
  await page.waitForFunction(() => window.__clinic.started, null, { timeout: 3000 }).catch(() => {});
  await page.waitForTimeout(300);
  const after = await page.evaluate(() => ({ t: window.__clinic.sim.t, started: window.__clinic.started, card: !!window.__clinic.debugTargets().goalCard }));
  const good = after.started && after.t > 0 && !after.card;
  if (opts.full) s7('C3', good, `${label}: Start closes the card, then the clock runs (t ${after.t.toFixed(2)})`);
  else check(good, `${label}: Start starts the level`);
}

/** One greedy action through real mouse clicks. Returns true if it clicked something. opts.hold: rooms not to use. */
async function botStep(page, st, opts = {}) {
  if (st.goalCard) {
    await clickT(page, st.goalCard.start);
    return true;
  }
  if (st.guide) {
    await clickT(page, st.guide.info ? st.guide.got : st.guide.target);
    return true;
  }
  const settled = st.guests.filter((g) => g.visible && g.settled);
  const co = settled.find((g) => g.phase === 'checkout');
  if (co) { await clickT(page, co.select); return true; }
  const waiting = settled.filter((g) => g.phase === 'waiting' && !g.panic).sort((a, b) => a.op + a.pm - (b.op + b.pm));
  const busy = new Set(st.guests.filter((g) => g.phase === 'treating').map((g) => g.room));
  const go = waiting.find((g) => st.rooms[g.room] && !busy.has(g.room) && !opts.hold?.includes(g.room));
  if (go) {
    await clickT(page, go.select);
    await page.waitForTimeout(60);
    await clickT(page, st.rooms[go.room]);
    return true;
  }
  const front = settled.find((g) => g.phase === 'door' && g.atReception);
  if (front && st.freeSeat && !opts.holdCheckin) { await clickT(page, front.select); return true; }
  const worried = settled.filter((g) => ['waiting', 'toCheckout', 'checkout'].includes(g.phase) && g.op < 60).sort((a, b) => a.op - b.op)[0];
  if (worried && st.reassureReady) { await clickT(page, worried.heart); return true; }
  return false;
}

/** Poll until a guide step is up; the bot plays meanwhile unless opts.noBot. Returns targets() or null. */
async function waitGuide(page, opts = {}) {
  const t0 = Date.now();
  while (Date.now() - t0 < (opts.ms ?? 45000)) {
    const st = await targets(page);
    if (st.guide) return st;
    if (st.finished) return null;
    if (opts.watch) opts.watch(st);
    if (!opts.noBot && (await botStep(page, st, opts))) await page.waitForTimeout(110);
    else await page.waitForTimeout(90);
  }
  return null;
}

// ---------- 1) screenshots at four sizes ----------
for (const [w, h] of run('sizes') ? SIZES : []) {
  const tag = `${w}x${h}`;
  const { ctx, page, errors } = await newPage(w, h, { save: seededSave({ 'melbourne/mel-1': 3, 'melbourne/mel-2': 2 }) });
  await page.goto(`${BASE}?debug&seed=11&speed=3`);
  await titleToMap(page);
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/game-${tag}-title.png` });
  if (ART_SIZES.has(tag)) await page.screenshot({ path: `${ART}/art-${tag}-title.png` });
  const own = await page.evaluate(() => {
    const s = window.__game.scene.getScene('Title');
    const [cat, dog] = ['title-owner-cat', 'title-owner-dog'].map((k) => s.children.list.find((c) => c.texture?.key === k));
    const texts = s.children.list.filter((c) => c.type === 'Text').map((c) => c.getBounds());
    const tagline = texts.reduce((a, b) => (b.bottom < 400 && b.bottom > a ? b.bottom : a), 0);
    const btnTop = Math.min(...s.children.list.filter((c) => c.type === 'Container' && c.visible).map((c) => c.y - c.h / 2));
    const k = s.ownerScale;
    return { k, sx: [cat.scaleX, cat.scaleY, dog.scaleX, dog.scaleY], bottoms: [cat.y, dog.y], origin: [cat.originY, dog.originY],
      figureTop: cat.y - (1280 - 103) * k, soles: cat.y - (1280 - 1179) * k, tagline, btnTop,
      catRight: cat.x + (903 - 512) * k, dogLeft: dog.x + (204 - 512) * k };
  });
  report.ownerScale[tag] = Math.round(own.k * 10000) / 10000;
  check(own.k > 0 && own.sx.every((v) => v === own.k) && own.bottoms[0] === own.bottoms[1] && own.origin.every((o) => o === 1),
    `${tag}: title owners share one scale ${own.k.toFixed(4)} and bottom y ${own.bottoms[0].toFixed(1)}`);
  check(own.figureTop > own.tagline && own.soles < own.btnTop && own.catRight <= own.dogLeft,
    `${tag}: owners clear of tagline (${Math.round(own.figureTop)} > ${Math.round(own.tagline)}) and buttons (${Math.round(own.soles)} < ${Math.round(own.btnTop)}), no overlap`);
  await clickWorld(page, 'Title', 195, 715); // Play
  await sceneActive(page, 'WorldMap');
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${OUT}/game-${tag}-map.png` });
  if (ART_SIZES.has(tag)) await page.screenshot({ path: `${ART}/art-${tag}-map.png` });
  const mel = await plateCentre(page, 'melbourne');
  await page.mouse.click(mel.x, mel.y);
  await page.waitForTimeout(500);
  const card = await levelCard(page, 'mel-3');
  await page.mouse.click(card.x, card.y);
  await sceneActive(page, 'Clinic');
  await startLevel(page, tag, { full: true });

  let shot = false;
  for (let i = 0; i < 400; i++) {
    const st = await targets(page);
    if (st.finished) break;
    const queued = st.guests.filter((g) => g.phase === 'door').length;
    const busy = st.guests.some((g) => g.phase === 'treating');
    if (!shot && !st.guide && queued >= 1 && busy && st.guests.filter((g) => g.visible && g.phase !== 'door').every((g) => g.settled)) {
      await page.screenshot({ path: `${OUT}/game-${tag}-play.png` });
      if (ART_SIZES.has(tag)) await page.screenshot({ path: `${ART}/art-${tag}-clinic.png` });
      shot = true;
      check(st.hud.goalRight <= st.hud.pauseLeft - 4 && st.hud.lostRight <= st.hud.pauseLeft - 4, `${tag}: HUD goal/lost do not run into Pause (${Math.round(st.hud.goalRight)} / ${Math.round(st.hud.pauseLeft)})`);
      const wraps = await page.evaluate(() => window.__clinic.hud.goal.label.height < 26);
      check(wraps, `${tag}: HUD goal on one line`);
    }
    const holdCheckin = !shot && st.guests.some((g) => g.phase === 'waiting' || g.phase === 'treating');
    if (!(await botStep(page, st, { holdCheckin }))) await page.waitForTimeout(120);
    else await page.waitForTimeout(80);
  }
  check(shot, `${tag}: play screenshot (queue + busy room + bars)`);
  await sceneActive(page, 'Result', 120000);
  await page.waitForTimeout(2800); // result motion: tick 0.7 s, confetti 1.85 s, coins + roll-up ~2.5 s
  await page.screenshot({ path: `${OUT}/game-${tag}-end.png` });
  const fin = await page.evaluate(() => ({ r: window.__clinic.sim.result(), label: window.__game.scene.getScene('Result').earnedLabel.text,
    confetti: window.__game.scene.getScene('Result').children.list.filter((c) => c.name === 'confetti').length }));
  if (fin.r.passed && ART_SIZES.has(tag)) await page.screenshot({ path: `${OUT}/result-${tag}-pass.png` });
  check(fin.label === String(fin.r.earned) && fin.confetti === 0, `${tag}: result shows final earned ${fin.r.earned} (label "${fin.label}"), confetti cleaned up`);
  const over = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth || document.documentElement.scrollHeight > innerHeight);
  check(!over, `${tag}: no page overflow`);
  await textChecks(page, tag);
  check(errors.length === 0, `${tag}: no console errors ${errors.slice(0, 3).join(' | ')}`);
  await ctx.close();
}

// ---------- 2) full real-input run, fresh save, tutorial on ----------
if (run('real')) {
  const { ctx, page, errors } = await newPage(390, 844);
  await page.goto(`${BASE}?debug&seed=3`);
  await titleToMap(page);
  await clickWorld(page, 'Title', 195, 715);
  await sceneActive(page, 'WorldMap');
  await page.waitForTimeout(700);
  // A drag that starts on the Melbourne plate must not open it.
  const p0 = await plateCentre(page, 'melbourne');
  await page.mouse.move(p0.x, p0.y);
  await page.mouse.down();
  await page.mouse.move(p0.x + 60, p0.y, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(500);
  check(!(await page.evaluate(() => !!window.__game.scene.getScene('WorldMap').modal)), 'map: drag on a plate does not open it');
  await page.evaluate(() => { const s = window.__game.scene.getScene('WorldMap'); s.killInertia(); s.applyStartFocus(); });
  await page.waitForTimeout(100);
  // Locked city shows the hint.
  const tokyo = await plateCentre(page, 'tokyo');
  if (tokyo.x > 0 && tokyo.x < 390) {
    await page.mouse.click(tokyo.x, tokyo.y);
    await page.waitForTimeout(200);
    check(await page.evaluate(() => window.__game.scene.getScene('WorldMap').toast.alpha === 1), 'map: locked city shows hint');
  }
  const mel = await plateCentre(page, 'melbourne');
  await page.mouse.click(mel.x, mel.y);
  await page.waitForTimeout(500);
  const locked = await levelCard(page, 'mel-2');
  await page.mouse.click(locked.x, locked.y);
  await page.waitForTimeout(200);
  check(await page.evaluate(() => window.__game.scene.isActive('WorldMap')), 'level select: mel-2 locked on a fresh save');
  const card = await levelCard(page, 'mel-1');
  await page.mouse.click(card.x, card.y);
  await sceneActive(page, 'Clinic');
  await startLevel(page, 'real run');
  let pausedChecked = false, visChecked = false, clicks = 0;
  const guideKeys = new Set();
  const t0 = Date.now();
  while (Date.now() - t0 < 150000) {
    const st = await targets(page);
    if (st.finished) break;
    if (st.guide) guideKeys.add(st.guide.key);
    const simT = await page.evaluate(() => window.__clinic.sim.t);
    if (!pausedChecked && simT > 15) {
      await clickT(page, st.pause);
      await page.waitForTimeout(500);
      const a = await page.evaluate(() => window.__clinic.sim.t);
      await page.waitForTimeout(600);
      const b = await page.evaluate(() => window.__clinic.sim.t);
      check(a === b && (await targets(page)).paused, 'pause button stops the clock');
      await page.screenshot({ path: `${OUT}/game-390x844-pause.png` });
      await clickWorld(page, 'Clinic', 195, 422 - 215 + 100); // Resume
      await page.waitForTimeout(500);
      check(!(await targets(page)).paused, 'resume');
      pausedChecked = true;
      continue;
    }
    if (!visChecked && simT > 30) {
      await page.evaluate(() => {
        Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
        document.dispatchEvent(new Event('visibilitychange'));
      });
      const a = await page.evaluate(() => window.__clinic.sim.t);
      await page.waitForTimeout(700);
      const b = await page.evaluate(() => window.__clinic.sim.t);
      check((await targets(page)).paused && a === b, 'hidden tab auto-pauses timers and drains');
      await page.evaluate(() => {
        Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
        document.dispatchEvent(new Event('visibilitychange'));
      });
      await page.waitForTimeout(400);
      await clickWorld(page, 'Clinic', 195, 422 - 215 + 100);
      await page.waitForTimeout(500);
      visChecked = true;
      continue;
    }
    if (await botStep(page, st)) { clicks++; await page.waitForTimeout(120); } else await page.waitForTimeout(150);
  }
  await sceneActive(page, 'Result', 20000).catch(() => {});
  const res = await page.evaluate(() => {
    const s = window.__clinic.sim;
    return { onResult: window.__game.scene.isActive('Result'), ...s.result(), save: JSON.parse(localStorage.getItem('pet-hospital-save')) };
  });
  console.log('real-input run:', JSON.stringify({ earned: res.earned, lost: res.lost, stars: res.stars, avgS: Math.round(res.avgS), clicks, guides: [...guideKeys] }));
  check(res.onResult, 'real-input run reached the Result screen');
  check(res.passed, 'real-input bot passed mel-1');
  check(res.save.levelStars['melbourne/mel-1'] === res.stars && res.save.bestCoins['melbourne/mel-1'] === res.earned, 'result saved (stars + best coins)');
  check(['TUTORIAL_1', 'TUTORIAL_2', 'TUTORIAL_3', 'TUTORIAL_4'].every((k) => guideKeys.has(k) && res.save.tutorialSeen[k]), `real run: L1 guide steps shown and remembered (${[...guideKeys].join(',')})`);
  const order = [...guideKeys];
  check(!guideKeys.has('TUTORIAL_QUEUE') || (res.save.tutorialSeen.TUTORIAL_QUEUE && order.indexOf('TUTORIAL_QUEUE') > order.indexOf('TUTORIAL_4')), `real run: TUTORIAL_QUEUE (if it came up) after TUTORIAL_4 and remembered (${order.join(',')})`);
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${OUT}/game-390x844-real-run-end.png` });
  await textChecks(page, 'real run');
  check(errors.length === 0, `real run: no console errors ${errors.slice(0, 3).join(' | ')}`);
  await ctx.close();
}

// ---------- 2b) spec 23: L1 guide + goal card (fresh save) ----------
async function guideL1(w, h, reduce) {
  const tag = `${w}x${h}`;
  const label = `L1 guide ${tag}${reduce ? ' reduce' : ''}`;
  const { ctx, page, errors } = await newPage(w, h, { reducedMotion: reduce ? 'reduce' : 'no-preference' });
  await page.goto(`${BASE}?debug&seed=3`);
  await sceneActive(page, 'Title');
  await startClinic(page, 'mel-1');
  await sceneActive(page, 'Clinic');
  await startLevel(page, label, { full: true, reduce, noGuide: true, shot: reduce ? null : `${HHL3}/goal-card-${tag}.png`, zoomShot: !reduce && w === 390 ? `${HHL3}/start-button-zoom-390.png` : null });
  const first = await waitGuide(page, { noBot: true, ms: 20000 });
  await page.waitForTimeout(450); // 200 ms dim fade-in
  const a = await targets(page);
  s7('T1', first?.guide.key === 'TUTORIAL_1', `${label}: first guide after Start is TUTORIAL_1`);
  s7('T6', a.guide.text === STR.TUTORIAL_1, `${label}: bubble text = TUTORIAL_1`);
  const frozen = () => page.evaluate(() => { const s = window.__clinic.sim; return JSON.stringify({ t: s.t, g: s.guests.map((g) => [g.op, g.pm]) }); });
  const f0 = await frozen();
  await page.waitForTimeout(700);
  s7('T2', f0 === (await frozen()), `${label}: timer and both meters frozen while the guide is up`);
  const H = a.guide.hole, R = a.guide.targetRect;
  s7('T4', H.x === R.x - 16 && H.y === R.y - 16 && H.w === R.w + 32 && H.h === R.h + 32, `${label}: cut-out = target outset 16 (${[H.x, H.y, H.w, H.h].map(Math.round).join(',')})`);
  const samples = [];
  for (let i = 0; i < 14; i++) { samples.push((await targets(page)).guide.finger); await page.waitForTimeout(90); }
  const end = await targets(page);
  const minScale = Math.min(...samples.map((f) => f.scale));
  const moved = Math.max(...samples.map((f) => Math.hypot(f.x - samples[0].x, f.y - samples[0].y)));
  const rest = end.guide.finger.rest ?? { x: R.x + R.w / 2 + 8, y: R.y + R.h / 2 + 8 };
  if (reduce) s7('T8', end.guide.ripples === 0 && minScale === 1 && moved === 0 && samples[0].x === rest.x && samples[0].y === rest.y, `${label}: reduce: finger static at rest, no ripple, no scale`);
  else s7('T8', end.guide.ripples >= 1 && minScale < 0.95 && moved > 1, `${label}: finger loops (min scale ${minScale.toFixed(2)}, moved ${moved.toFixed(1)}, ripples ${end.guide.ripples})`);
  console.log(`${label}: finger = ${samples[0].kind}`);
  s7('T11', samples[0].kind === 'texture', `${label}: finger uses the Kenney texture (not the geometric placeholder)`);
  // Wait until the loop is at rest so the review shot shows the settled pose (label clear, tip on the owner).
  await page.waitForFunction(() => {
    const f = window.__clinic.debugTargets().guide?.finger;
    return f?.rest && Math.abs(f.scale - 1) < 0.01 && Math.hypot(f.x - f.rest.x, f.y - f.rest.y) < 0.5;
  }, null, { timeout: 2000 }).catch(() => {});
  await page.waitForTimeout(80);
  const settled = await targets(page);
  const f = settled.guide?.finger;
  const doorGuest = settled.guests.find((g) => g.atReception);
  const inBox = (pt, b) => !!b && pt.x >= b.x && pt.x <= b.x + b.w && pt.y >= b.y && pt.y <= b.y + b.h;
  const overlaps = (a, b) => a && b && a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  const labels = settled.guests.map((g) => g.labelBox).filter(Boolean);
  const tipOnOwner = inBox({ x: f.x, y: f.y }, doorGuest?.ownerBox);
  const coversLabel = labels.some((lb) => overlaps(f.bbox, lb));
  check(!coversLabel && tipOnOwner, `${label}: finger opaque box misses guest-card labels and tip is on the owner (tip ${f.x.toFixed(1)},${f.y.toFixed(1)} owner ${JSON.stringify(doorGuest?.ownerBox)} labels ${JSON.stringify(labels)} bbox ${JSON.stringify(f.bbox)})`);
  const shot = reduce ? `${HHL3}/guide-${tag}-reduced-motion.png` : `${HHL3}/guide-${tag}.png`;
  await page.screenshot({ path: shot });
  if (!reduce) await page.screenshot({ path: `${HHL3}/guide-${tag}-v2.png` });
  const B = a.guide.bubble;
  s7('X1', B.y >= a.hudRects.top && B.y + B.h <= a.hudRects.bar && B.x >= a.view.x && B.x + B.w <= a.view.x + a.view.w && (B.y >= H.y + H.h || B.y + B.h <= H.y),
    `${label}: bubble inside the view, clear of HUD, bottom bar and the cut-out`);
  // T3: taps outside the cut-out do nothing; Pause still works.
  const door = a.guests.find((g) => g.atReception);
  await clickT(page, a.rooms.exam);
  await page.waitForTimeout(200);
  let b = await targets(page);
  s7('T3', b.guide?.key === 'TUTORIAL_1' && b.selected === null && b.guests.find((g) => g.id === door.id).phase === 'door', `${label}: tap on a room outside the cut-out does nothing`);
  await clickT(page, b.pause);
  await page.waitForTimeout(450);
  s7('T3', (await targets(page)).paused, `${label}: Pause still works under the dim`);
  await clickWorld(page, 'Clinic', b.view.x + b.view.w / 2, b.view.y + b.view.h / 2 - 215 + 100); // Resume
  await page.waitForTimeout(450);
  b = await targets(page);
  check(!b.paused && b.guide?.key === 'TUTORIAL_1', `${label}: resumed, guide still up`);
  await clickT(page, a.guide.target);
  await page.waitForTimeout(250);
  const c = await targets(page);
  const tA = await page.evaluate(() => window.__clinic.sim.t);
  await page.waitForTimeout(400);
  const tB = await page.evaluate(() => window.__clinic.sim.t);
  s7('T2', c.guide?.key !== 'TUTORIAL_1' && c.guests.find((g) => g.id === door.id).phase === 'checkin' && tB > tA, `${label}: tapping the target checks in, ends the step, clock resumes`);
  if (w === 390 && !reduce) await walkL1(page, label);
  if (w === 820) await skipTest(page, label);
  await textChecks(page, label);
  check(errors.length === 0, `${label}: no console errors ${errors.slice(0, 3).join(' | ')}`);
  await ctx.close();
}

/** L1 after TUTORIAL_1: info steps (T7), the two-step TUTORIAL_3 (T5), then Skip tips (T10). */
async function walkL1(page, label) {
  let st = await waitGuide(page, { noBot: true, ms: 20000 });
  const tShown = Date.now();
  s7('T7', st?.guide.key === 'TUTORIAL_2' && st.guide.info && !!st.guide.got && !st.guide.finger, `${label}: TUTORIAL_2 is an info step (Got it, no finger) [${st?.guide.key}]`);
  s7('T6', st?.guide.text === STR.TUTORIAL_2, `${label}: bubble text = TUTORIAL_2`);
  await page.waitForFunction(() => window.__clinic.debugTargets().guide?.key !== 'TUTORIAL_2', null, { timeout: 8000 }).catch(() => {});
  const dt = (Date.now() - tShown) / 1000;
  s7('T7', Math.abs(dt - RULES.tutorial.autoDismissSec) < 0.8, `${label}: TUTORIAL_2 closes itself after autoDismissSec ${RULES.tutorial.autoDismissSec}s (${dt.toFixed(2)}s)`);
  st = await waitGuide(page, { noBot: true, ms: 15000 });
  await page.waitForTimeout(300);
  st = await targets(page);
  s7('T6', st.guide?.key === 'TUTORIAL_3' && st.guide.text === STR.TUTORIAL_3, `${label}: bubble text = TUTORIAL_3 [${st.guide?.key}]`);
  s7('T7', st.guide?.got === null, `${label}: action step TUTORIAL_3 has no Got it`);
  await clickT(page, st.rooms.exam); // second target first: must do nothing
  await page.waitForTimeout(250);
  let x = await targets(page);
  s7('T5', x.guide?.key === 'TUTORIAL_3' && x.guide.sub === 0 && !x.guests.some((g) => g.phase === 'treating'), `${label}: TUTORIAL_3 - Exam not tappable before the guest card`);
  await clickT(page, x.guide.target);
  await page.waitForTimeout(300);
  x = await targets(page);
  const rr = x.guide?.targetRect;
  const nearRoom = cutoutOnRoom(x.guide, x.roomBoxes?.exam);
  s7('T5', x.guide?.sub === 1 && nearRoom && Math.abs(x.guide.finger.x - (rr.x + rr.w / 2 + 8)) < 25, `${label}: after the card, cut-out and finger move to Exam`);
  s7('T4', !!rr && x.guide.hole.x === rr.x - 16 && x.guide.hole.w === rr.w + 32, `${label}: one cut-out (the current sub-step) = target outset 16`);
  await clickT(page, x.guide.target);
  await page.waitForTimeout(300);
  x = await targets(page);
  s7('T5', x.guide?.key !== 'TUTORIAL_3' && x.guests.some((g) => g.phase === 'treating'), `${label}: Exam tap dispatches and ends TUTORIAL_3`);
  st = x.guide ? x : await waitGuide(page, { noBot: true, ms: 10000 });
  await page.waitForTimeout(300);
  st = await targets(page);
  s7('T7', st.guide?.key === 'TUTORIAL_4' && st.guide.info && !!st.guide.got, `${label}: TUTORIAL_4 is an info step [${st.guide?.key}]`);
  s7('T6', st.guide?.text === STR.TUTORIAL_4, `${label}: bubble text = TUTORIAL_4`);
  await clickT(page, st.guide.got);
  await page.waitForTimeout(250);
  x = await targets(page);
  s7('T7', x.guide?.key !== 'TUTORIAL_4', `${label}: Got it closes TUTORIAL_4 at once`);
  // TUTORIAL_QUEUE: L1 after the first dispatch, between TUTORIAL_4 and TUTORIAL_5. Other steps that come up first are played by the bot.
  let q = null;
  const firstOthers = [];
  const tq = Date.now();
  // Exam takes 3 s, so a perfect bot never has a pet waiting at a busy room. Play like a slower player: hold Exam until
  // two pets wait, then send one by real clicks -> the other waits while Exam is busy (the spec §3.6 trigger).
  while (!q && Date.now() - tq < 70000) {
    const g = await targets(page);
    if (g.finished) break;
    if (g.guide) {
      if (g.guide.key === 'TUTORIAL_QUEUE') { q = g; break; }
      if (!firstOthers.includes(g.guide.key)) firstOthers.push(g.guide.key);
      await page.waitForTimeout(350);
      await botStep(page, await targets(page));
      await page.waitForTimeout(350);
      continue;
    }
    const waiting = g.guests.filter((x) => x.phase === 'waiting' && x.settled && !x.panic);
    if (waiting.length >= 2 && !g.guests.some((x) => x.phase === 'treating')) {
      await clickT(page, waiting[0].select);
      await page.waitForTimeout(80);
      await clickT(page, g.rooms[waiting[0].room]);
      await page.waitForTimeout(200);
      continue;
    }
    if (await botStep(page, g, { hold: ['exam'] })) await page.waitForTimeout(110);
    else await page.waitForTimeout(120);
  }
  check(!!q, `${label}: TUTORIAL_QUEUE shows in L1 after the first dispatch (steps before it: ${firstOthers.join(',') || 'none'})`);
  await page.waitForTimeout(450);
  st = await targets(page);
  s7('T6', st.guide?.key === 'TUTORIAL_QUEUE' && st.guide.text === STR.TUTORIAL_QUEUE, `${label}: bubble text = TUTORIAL_QUEUE "${STR.TUTORIAL_QUEUE}"`);
  s7('T7', st.guide?.got === null, `${label}: action step TUTORIAL_QUEUE has no Got it`);
  await page.screenshot({ path: `${HHL3}/guide-queue-390x844.png` });
  const busyRoom = st.guests.find((g) => g.phase === 'treating')?.room ?? 'exam';
  await clickT(page, st.rooms[busyRoom]); // second target first: must do nothing
  await page.waitForTimeout(250);
  x = await targets(page);
  s7('T5', x.guide?.key === 'TUTORIAL_QUEUE' && x.guide.sub === 0 && x.queue.length === 0, `${label}: TUTORIAL_QUEUE - busy room not tappable before the pet`);
  await clickT(page, x.guide.target);
  await page.waitForTimeout(300);
  x = await targets(page);
  s7('T5', x.guide?.sub === 1 && cutoutOnRoom(x.guide, x.roomBoxes?.[busyRoom]), `${label}: after the pet, cut-out and finger move to the busy ${busyRoom}`);
  await clickT(page, x.guide.target);
  await page.waitForTimeout(350);
  x = await targets(page);
  s7('T5', x.guide?.key !== 'TUTORIAL_QUEUE' && x.queue.length === 1 && x.badges.some((b) => b.n === '1'), `${label}: room tap queues the pet (badge 1) and ends TUTORIAL_QUEUE`);
}

/** T10: Skip tips on the next guide step (TUTORIAL_2 follows TUTORIAL_1 in every fresh L1 run). */
async function skipTest(page, label) {
  let st = await waitGuide(page, { noBot: true, ms: 20000 });
  await page.waitForTimeout(300);
  st = await targets(page);
  check(!!st.guide, `${label}: next step ${st.guide?.key} is up for the Skip test`);
  await clickT(page, st.guide.skip);
  await page.waitForTimeout(300);
  const seen = await page.evaluate(() => JSON.parse(localStorage.getItem('pet-hospital-save')).tutorialSeen);
  const keys = [...L1_KEYS, 'TUTORIAL_7_TAP', 'TUTORIAL_8', 'TUTORIAL_9'];
  s7('T10', keys.every((k) => seen[k] === true), `${label}: Skip tips marks every guide key incl. TUTORIAL_QUEUE and TUTORIAL_7_TAP`);
  const t1 = await page.evaluate(() => window.__clinic.sim.t);
  let again = false;
  for (let i = 0; i < 25; i++) {
    const s = await targets(page);
    if (s.guide) again = true;
    if (!(await botStep(page, s))) await page.waitForTimeout(150);
  }
  const t2 = await page.evaluate(() => window.__clinic.sim.t);
  s7('T10', !again && t2 > t1 + 1, `${label}: no guide after Skip tips; clock runs (${t1.toFixed(1)} -> ${t2.toFixed(1)})`);
}

/** L2 (Comfort Toy, then Treatment on the first dog) and L3 (Pharmacy). */
async function guideL2L3(levelId) {
  const label = `${levelId === 'mel-2' ? 'L2' : 'L3'} guide 390x844`;
  const seen = levelId === 'mel-2' ? L1_KEYS : [...L1_KEYS, 'TUTORIAL_7_TAP', 'TUTORIAL_8'];
  const { ctx, page, errors } = await newPage(390, 844, { save: seededSave({ 'melbourne/mel-1': 3, 'melbourne/mel-2': 3 }, seen) });
  await page.goto(`${BASE}?debug&seed=5&speed=2`);
  await sceneActive(page, 'Title');
  await startClinic(page, levelId);
  await sceneActive(page, 'Clinic');
  await startLevel(page, label);
  const shown = [];
  if (levelId === 'mel-2') {
    let st = await waitGuide(page, { hold: ['treatment'] });
    shown.push(st?.guide.key);
    s7('T9', st?.guide.key === 'TUTORIAL_7_TAP', `${label}: first guide after Start is TUTORIAL_7_TAP (not TUTORIAL_7) [${st?.guide.key}]`);
    await page.waitForTimeout(450);
    st = await targets(page);
    s7('T6', st.guide.text === STR.TUTORIAL_7_TAP, `${label}: bubble text = TUTORIAL_7_TAP`);
    const f = st.guide.finger;
    s7('X1', f.flip ? f.y - f.reach >= st.view.y : f.y + f.reach <= st.view.y + st.view.h, `${label}: finger on the bottom-bar toy stays on screen (mirrored: ${f.flip})`);
    await page.screenshot({ path: `${HHL3}/guide-l2-toy-390x844.png` });
    const pet = st.guests.find((g) => g.phase === 'waiting' && g.settled && !g.panic);
    await clickT(page, pet.select); // second target first
    await page.waitForTimeout(250);
    let x = await targets(page);
    const toy0 = await page.evaluate(() => window.__clinic.sim.toy.state);
    s7('T5', x.guide?.sub === 0 && !x.toySelected && toy0 === 'ready', `${label}: TUTORIAL_7_TAP - pet not tappable before the toy`);
    await clickT(page, x.guide.target);
    await page.waitForTimeout(300);
    x = await targets(page);
    s7('T5', x.guide?.sub === 1 && x.toySelected && Math.abs(x.guide.target.x - x.guests.find((g) => g.id === pet.id).select.x) < 40, `${label}: after the toy, cut-out and finger move to a waiting pet`);
    await clickT(page, x.guide.target);
    await page.waitForTimeout(300);
    x = await targets(page);
    const toy1 = await page.evaluate(() => window.__clinic.sim.toy.state);
    s7('T5', x.guide?.key !== 'TUTORIAL_7_TAP' && toy1 === 'active', `${label}: pet tap gives the toy and ends the step`);
    const dogsAtToyStep = x.guests.filter((g) => g.pet === 'dog').length;
    st = await waitGuide(page, { hold: ['treatment'] });
    shown.push(st?.guide.key);
    const dog = st && st.guests.find((g) => g.id === st.selected);
    s7('T9', st?.guide.key === 'TUTORIAL_8' && dog?.pet === 'dog' && dog.phase === 'waiting', `${label}: TUTORIAL_8 comes with a dog that has arrived (dog pre-selected; dogs at the toy step: ${dogsAtToyStep}) [${st?.guide.key}]`);
    s7('T4', !!st && cutoutOnRoom(st.guide, st.roomBoxes?.treatment), `${label}: TUTORIAL_8 single cut-out on Treatment`);
    await clickT(page, st.guide.target);
    await page.waitForTimeout(300);
    x = await targets(page);
    check(x.guests.find((g) => g.id === dog.id)?.phase === 'treating' && x.guide?.key !== 'TUTORIAL_8', `${label}: Treatment tap sends the dog and ends TUTORIAL_8`);
  } else {
    let st = await waitGuide(page, { hold: ['pharmacy'], ms: 70000 });
    shown.push(st?.guide.key);
    s7('T9', st?.guide.key === 'TUTORIAL_9', `${label}: L3 shows TUTORIAL_9 after Start [${st?.guide.key}]`);
    await page.waitForTimeout(450);
    st = await targets(page);
    s7('T6', st.guide.text === STR.TUTORIAL_9, `${label}: bubble text = TUTORIAL_9`);
    await page.screenshot({ path: `${HHL3}/guide-l3-pharmacy-390x844.png` });
    const id = st.selected;
    await clickT(page, st.guide.target);
    await page.waitForTimeout(300);
    const x = await targets(page);
    check(x.guests.find((g) => g.id === id)?.phase === 'treating' && x.guide?.key !== 'TUTORIAL_9', `${label}: Pharmacy tap sends the pet and ends TUTORIAL_9`);
  }
  s7('T9', !shown.includes('TUTORIAL_7') && !shown.includes('TUTORIAL_QUEUE'), `${label}: no TUTORIAL_7 / queue guide (${shown.join(',')})`);
  await textChecks(page, label);
  check(errors.length === 0, `${label}: no console errors ${errors.slice(0, 3).join(' | ')}`);
  await ctx.close();
}

// ---------- 2c) spec 23: queue lab on mel-3 (guests injected, everything else by real clicks) ----------
async function queueLab(w, h, mode) {
  const tag = `${w}x${h}`;
  const label = `queue ${tag}${mode === 'reduce' ? ' reduce' : ''}`;
  const { ctx, page, errors } = await newPage(w, h, { reducedMotion: mode === 'reduce' ? 'reduce' : 'no-preference', save: seededSave({}) });
  await page.goto(`${BASE}?debug&seed=2`);
  await sceneActive(page, 'Title');
  await startClinic(page, 'mel-3');
  await sceneActive(page, 'Clinic');
  // No arrivals; five calm waiting cats for Exam (injected before Start so the level does not end empty).
  await startLevel(page, label, { before: () => {
    const s = window.__clinic.sim;
    s.schedule = [];
    window.__ev = [];
    const orig = s.takeEvents.bind(s);
    s.takeEvents = () => { const e = orig(); window.__ev.push(...e); return e; };
    for (let i = 0; i < 5; i++) {
      const g = { id: 900 + i, pet: 'cat', condition: 'checkup', room: 'exam', owner: 'abc'[i % 3], op: 100, pm: 100, phase: 'waiting', seat: s.freeSeat(), timer: 0, timerTotal: 0, panic: false, toyLeft: 0 };
      s.seats[g.seat] = g.id;
      s.guests.push(g);
    }
  } });
  const W = [900, 901, 902, 903, 904];
  await page.waitForTimeout(1300);
  const card = (st, id) => st.guests.find((g) => g.id === id);
  const events = () => page.evaluate(() => window.__ev.splice(0));
  const tapCardThenRoom = async (id, room = 'exam') => {
    const s = await targets(page);
    await clickT(page, card(s, id).select);
    await page.waitForTimeout(80);
    await clickT(page, s.rooms[room]);
    await page.waitForTimeout(150);
  };
  await tapCardThenRoom(W[0]);
  let st = await targets(page);
  s7('Q1', card(st, W[0]).phase === 'treating' && st.queue.length === 0 && st.badges.length === 0, `${label}: free Exam -> dispatched at once, no badge`);
  await page.evaluate((id) => { const g = window.__clinic.sim.guest(id); g.timer = g.timerTotal = 999; }, W[0]);
  await events();
  await tapCardThenRoom(W[1]);
  st = await targets(page);
  let ev = await events();
  s7('Q2', st.queue.map((q) => q.id).join() === String(W[1]) && !ev.some((e) => e.type === 'refuse') && st.badges.some((b) => b.id === W[1] && b.n === '1'), `${label}: busy Exam -> queued, no refuse(busy), badge 1`);
  await tapCardThenRoom(W[2]);
  await tapCardThenRoom(W[3]);
  await page.waitForTimeout(250);
  st = await targets(page);
  const bs = W.slice(1, 4).map((id) => st.badges.find((b) => b.id === id));
  s7('Q3', bs.every(Boolean) && bs.map((b) => b.n).join() === '1,2,3' && bs.every((b) => b.x === b.cardX + 58 && b.y === b.cardY - 10), `${label}: three badges 1,2,3 centred at (card.right - 10, card.top - 10)`);
  s7('X1', bs.every((b) => b && b.x + 14 <= st.view.x + st.view.w && b.x - 14 >= st.view.x && b.y - 14 >= st.hudRects.top && b.y + 14 <= st.hudRects.bar), `${label}: badges inside the view, clear of HUD and bottom bar`);
  check(st.ringRooms.includes('exam'), `${label}: Teal ring on the busy Exam`);
  if (mode !== 'reduce') await page.screenshot({ path: `${HHL3}/queue-${tag}.png` });
  await tapCardThenRoom(W[4]);
  await page.waitForTimeout(260);
  st = await targets(page);
  ev = await events();
  const full = ev.some((e) => e.type === 'queueFull' && e.id === W[4]) && st.queue.length === 3 && !st.queue.some((q) => q.id === W[4]);
  if (mode === 'reduce') s7('Q4', full && st.shakeMax === 0 && st.badges.every((b) => b.innerX === 0), `${label}: 4th not queued; reduce: last badge does not move`);
  else s7('Q4', full && st.shakeMax > 1, `${label}: 4th not queued; last badge shakes within 200 ms (max ${st.shakeMax.toFixed(1)} px)`);
  if (mode === 'full') {
    await clickT(page, card(st, W[1]).select); // tap on a queued guest cancels it
    await page.waitForTimeout(250);
    st = await targets(page);
    const n = (id) => st.badges.find((b) => b.id === id)?.n;
    s7('Q5', !st.queue.some((q) => q.id === W[1]) && n(W[2]) === '1' && n(W[3]) === '2', `${label}: tap on queued guest cancels; 2 -> 1`);
    const timer0 = await page.evaluate((id) => window.__clinic.sim.guest(id).timer, W[0]);
    await page.evaluate((id) => { window.__clinic.sim.guest(id).pm = 0.001; }, W[3]); // panics on the next tick
    await page.waitForTimeout(400);
    st = await targets(page);
    const timer1 = await page.evaluate((id) => window.__clinic.sim.guest(id).timer, W[0]);
    s7('Q7', st.queue.map((q) => q.id).join() === String(W[2]) && !st.badges.some((b) => b.id === W[3]) && st.badges.find((b) => b.id === W[2])?.n === '1'
      && card(st, W[0]).phase === 'treating' && timer1 < timer0, `${label}: panicked guest dropped from the queue; running room untouched`);
    await events();
    if (st.selected !== null) { await clickT(page, card(st, st.selected).select); await page.waitForTimeout(120); }
    await clickT(page, st.rooms.exam); // nothing selected
    await page.waitForTimeout(150);
    await tapCardThenRoom(W[3]); // panicked
    await tapCardThenRoom(W[4], 'treatment'); // wrong room
    st = await targets(page);
    ev = await events();
    const reasons = ev.filter((e) => e.type === 'refuse').map((e) => e.reason);
    s7('Q8', st.queue.length === 1 && !ev.some((e) => e.type === 'queued' || e.type === 'dispatch') && reasons.includes('panic') && reasons.includes('wrongRoom'),
      `${label}: no selection / panicked pet / wrong room -> refused, not queued (${reasons.join(',')})`);
    if (st.selected !== null) { await clickT(page, card(st, st.selected).select); await page.waitForTimeout(120); }
    await tapCardThenRoom(W[4]); // queued as #2
    await page.evaluate((id) => { window.__clinic.sim.guest(id).timer = 0.01; }, W[0]); // Exam frees
    await page.waitForTimeout(350);
    st = await targets(page);
    s7('Q6', card(st, W[2]).phase === 'treating' && !st.badges.some((b) => b.id === W[2]) && st.badges.find((b) => b.id === W[4])?.n === '1' && st.ringRooms.includes('exam'),
      `${label}: Exam frees -> head dispatched at once, its badge goes, the rest move up, Teal ring on Exam`);
    const live = await page.evaluate(() => [...document.querySelectorAll('[aria-live]')].map((e) => e.textContent).join(' | '));
    s7('Q10', ['A11Y_QUEUE_ADDED', 'A11Y_QUEUE_CANCELLED', 'A11Y_QUEUE_FULL'].every((k) => st.announced.includes(k)) && !CJK.test(live) && !live.includes('$'),
      `${label}: announce() on queued / cancelled / full (live region "${live}")`);
    // C1 with Retry: back to the goal card, clock and arrivals reset.
    await clickT(page, st.pause);
    await page.waitForTimeout(450);
    await clickWorld(page, 'Clinic', st.view.x + st.view.w / 2, st.view.y + st.view.h / 2 - 215 + 228); // Retry
    await page.waitForTimeout(900);
    await startLevel(page, `${label} Retry`);
  } else if (mode === 'reduce') {
    await page.screenshot({ path: `${HHL3}/queue-${tag}-reduced-motion.png` });
  }
  await textChecks(page, label);
  check(errors.length === 0, `${label}: no console errors ${errors.slice(0, 3).join(' | ')}`);
  await ctx.close();
}

if (run('spec23')) {
  await guideL1(390, 844, false);
  await guideL1(820, 1180, false);
  await guideL1(390, 844, true);
  await guideL2L3('mel-2');
  await guideL2L3('mel-3');
  await queueLab(390, 844, 'full');
  await queueLab(820, 1180, 'shot');
  await queueLab(390, 844, 'reduce');
  const need = ['goal-card-390x844', 'goal-card-820x1180', 'queue-390x844', 'queue-820x1180', 'guide-390x844', 'guide-820x1180'];
  s7('T12', need.every((f) => existsSync(`${HHL3}/${f}.png`)), `390 + 820 screenshots of goal card, queue (2+ badges) and guide dim: ${need.join(', ')}`);
}

// ---------- 3) result motion: normal vs reduced motion (Result started directly with a pass) ----------
async function resultMotion(reducedMotion) {
  const { ctx, page, errors } = await newPage(390, 844, { reducedMotion, save: seededSave({}) });
  await page.goto(`${BASE}?debug`);
  await sceneActive(page, 'Title');
  const result = { earned: 187, lost: 0, served: 6, avgS: 80, passed: true, stars: 3, failReason: null };
  await waitRest(page);
  await page.evaluate((result) => window.__game.scene.getScene('Title').scene.start('Result', { cityId: 'melbourne', levelId: 'mel-1', result }), result);
  await sceneActive(page, 'Result');
  const count = () => page.evaluate(() => {
    const s = window.__game.scene.getScene('Result');
    return { confetti: s.children.list.filter((c) => c.name === 'confetti').length, label: s.earnedLabel.text };
  });
  await page.waitForTimeout(500);
  const early = await count();
  await page.waitForTimeout(2600);
  const late = await count();
  const tag = reducedMotion === 'reduce' ? 'result-390x844-pass-reduced-motion' : 'result-390x844-pass-direct';
  if (reducedMotion === 'reduce') await page.screenshot({ path: `${OUT}/${tag}.png` });
  check(errors.length === 0, `result ${reducedMotion}: no console errors ${errors.slice(0, 3).join(' | ')}`);
  await ctx.close();
  return { early, late, earned: result.earned };
}
if (run('result')) {
  const nmR = await resultMotion('no-preference');
  const rmR = await resultMotion('reduce');
  console.log('result motion normal', JSON.stringify(nmR), '\nresult motion reduce', JSON.stringify(rmR));
  check(nmR.early.confetti >= 30 && nmR.late.label === String(nmR.earned) && nmR.late.confetti === 0, 'result (normal): confetti burst, then final earned number, confetti cleaned up');
  check(rmR.early.label === String(rmR.earned) && rmR.late.label === String(rmR.earned), 'result (reduce): final earned number shown immediately');
  check(rmR.early.confetti === 0 && rmR.late.confetti === 0, 'result (reduce): no confetti objects');
}

// ---------- 4) map dragged to the far left end (art batch 1) ----------
if (run('map')) {
  const { ctx, page, errors } = await newPage(390, 844, { save: seededSave({}) });
  await page.goto(`${BASE}?debug`);
  await sceneActive(page, 'Title');
  await waitRest(page);
  await page.evaluate(() => window.__game.scene.getScene('Title').scene.start('WorldMap'));
  await sceneActive(page, 'WorldMap');
  await page.waitForTimeout(800);
  for (let i = 0; i < 12; i++) {
    const st = await page.evaluate(() => { const s = window.__game.scene.getScene('WorldMap'); return { x: s.cameras.main.scrollX, min: s.layoutState.map.minScroll }; });
    if (st.x <= st.min + 0.5) break;
    await page.mouse.move(30, 560);
    await page.mouse.down();
    await page.mouse.move(360, 560, { steps: 12 });
    await page.mouse.up();
    await page.waitForTimeout(700);
  }
  const st = await page.evaluate(() => { const s = window.__game.scene.getScene('WorldMap'); return { x: s.cameras.main.scrollX, min: s.layoutState.map.minScroll }; });
  await page.screenshot({ path: `${ART}/art-390x844-map-left.png` });
  check(Math.abs(st.x - st.min) < 0.5, `map dragged to far left end (scrollX ${st.x.toFixed(1)}, min ${st.min})`);
  check(errors.length === 0, `map left: no console errors ${errors.slice(0, 3).join(' | ')}`);
  await ctx.close();
}

// ---------- 5) reduced motion: no map inertia ----------
async function swipeTest(reducedMotion) {
  const { ctx, page, errors } = await newPage(390, 844, { reducedMotion, save: seededSave({}) });
  await page.goto(`${BASE}?debug`);
  await sceneActive(page, 'Title');
  await waitRest(page);
  await page.evaluate(() => window.__game.scene.getScene('Title').scene.start('WorldMap'));
  await sceneActive(page, 'WorldMap');
  await page.waitForTimeout(800);
  const y = 520;
  await page.mouse.move(40, y);
  await page.mouse.down();
  await page.mouse.move(120, y);
  await page.mouse.move(220, y);
  await page.mouse.move(330, y);
  const atUp = await page.evaluate(() => window.__game.scene.getScene('WorldMap').cameras.main.scrollX);
  await page.mouse.up();
  const oneFrame = await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(window.__game.scene.getScene('WorldMap').cameras.main.scrollX)))));
  await page.waitForTimeout(900);
  const later = await page.evaluate(() => window.__game.scene.getScene('WorldMap').cameras.main.scrollX);
  const fades = await page.evaluate(() => window.__game.scene.getScene('WorldMap').fadeColours());
  await page.screenshot({ path: `${OUT}/game-390x844-map-swipe-${reducedMotion === 'reduce' ? 'reduced-motion' : 'normal-motion'}.png` });
  check(errors.length === 0, `swipe ${reducedMotion}: no console errors`);
  await ctx.close();
  return { atUp, oneFrame, later, drift: Math.abs(later - atUp), fades };
}
if (run('map')) {
  const rm = await swipeTest('reduce');
  const nm = await swipeTest('no-preference');
  console.log('swipe reduce', JSON.stringify(rm), '\nswipe normal', JSON.stringify(nm));
  check(Math.abs(rm.oneFrame - rm.atUp) < 0.5 && rm.drift < 0.5, 'reduced motion: scrollX stops at mouse up (no inertia)');
  check(nm.drift > 20, 'normal motion: inertia carries the map further');
  check(JSON.stringify(rm.fades.left) !== JSON.stringify([27, 27, 47]), `edge fades sampled from the map texture (${rm.fades.left} / ${rm.fades.right})`);
  report.fades = rm.fades;
  console.log('fadeColours()', JSON.stringify(rm.fades));
}
console.log('title ownerScale', JSON.stringify(report.ownerScale));

// ---------- spec 23 §7 summary (UI items; pure items run in npm test) ----------
const PURE = { Q1: 'sim.test.ts', Q2: 'sim.test.ts', Q3: 'sim.test.ts + spec23.test.ts', Q4: 'sim.test.ts', Q5: 'sim.test.ts', Q6: 'sim.test.ts', Q7: 'sim.test.ts', Q8: 'sim.test.ts', Q9: 'sim.test.ts',
  C2: 'spec23.test.ts', T6: 'spec23.test.ts', T8: 'spec23.test.ts', T11: 'spec23.test.ts + e2e', X3: 'spec23.test.ts' };
const IDS = ['Q1', 'Q2', 'Q3', 'Q4', 'Q5', 'Q6', 'Q7', 'Q8', 'Q9', 'Q10', 'C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'C7', 'T1', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'T8', 'T9', 'T10', 'T11', 'T12', 'X1', 'X2', 'X3'];
console.log('\n§7 item | e2e checks | e2e result | also in npm test');
for (const id of IDS) {
  const r = S7.get(id);
  console.log(`§7.${SEC[id[0]]} ${id} | ${r ? r.n : '-'} | ${r ? (r.pass ? 'pass' : 'FAIL') : '-'} | ${PURE[id] ?? '-'}`);
}

await browser.close();
if (server) server.kill();
console.log(`\n${passes} check(s) passed`);
console.log(failures ? `${failures} check(s) FAILED` : 'all e2e checks passed');
process.exit(failures ? 1 : 0);
