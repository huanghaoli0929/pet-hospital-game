import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Sim, buildSchedule, levelStars, payout, rng, treatTimeMul, type Guest } from '../src/game/sim.ts';
import type { CityConfig, Rules } from '../src/data/types.ts';

const data = join(import.meta.dirname, '../src/data');
const city: CityConfig = JSON.parse(readFileSync(join(data, 'cities/melbourne.json'), 'utf8'));
const rules: Rules = JSON.parse(readFileSync(join(data, 'rules.json'), 'utf8'));
const near = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

/** Sim with no automatic spawns; add guests by hand. */
function emptySim(levelId = 'mel-1') {
  const sim = new Sim(city, levelId, rules, 1);
  sim.schedule = [];
  return sim;
}
function addGuest(sim: Sim, over: Partial<Guest> = {}): Guest {
  const g: Guest = {
    id: sim.guests.length + 100, pet: 'cat', condition: 'checkup', room: 'exam', owner: 'a',
    op: 100, pm: 80, phase: 'door', seat: -1, timer: 0, timerTotal: 0, panic: false, toyLeft: 0, ...over,
  };
  if (g.phase === 'waiting' || g.phase === 'toCheckout') {
    g.seat = sim.freeSeat();
    sim.seats[g.seat] = g.id;
  }
  sim.guests.push(g);
  return g;
}
const L = city.links;
const mel = (id: string) => city.levels.find((l) => l.id === id)!;

test('base drains while waiting come from config', () => {
  const sim = emptySim('mel-2');
  const g = addGuest(sim, { phase: 'waiting', pet: 'dog', pm: 70 });
  const r = sim.drainRates(g);
  near(r.op, mel('mel-2').ownerDrain);
  near(r.pm, city.pets.dog.moodDrain);
});

test('door queue drains x doorQueueDrainMul only when no seat is free', () => {
  const sim = emptySim();
  const door = addGuest(sim, { phase: 'door' });
  near(sim.drainRates(door).op, mel('mel-1').ownerDrain);
  for (let i = 0; i < mel('mel-1').seats; i++) addGuest(sim, { phase: 'waiting' });
  const r = sim.drainRates(door);
  near(r.op, mel('mel-1').ownerDrain * L.doorQueueDrainMul);
  near(r.pm, city.pets.cat.moodDrain * L.doorQueueDrainMul);
});

test('links: scared pet speeds owner drain, worried owner speeds pet drain', () => {
  const sim = emptySim();
  const scared = addGuest(sim, { phase: 'waiting', pm: L.petScaredBelow - 1 });
  near(sim.drainRates(scared).op, mel('mel-1').ownerDrain * L.ownerDrainMulWhenPetScared);
  const worried = addGuest(sim, { phase: 'waiting', op: L.ownerWorriedBelow - 1 });
  near(sim.drainRates(worried).pm, city.pets.cat.moodDrain * L.petDrainMulWhenOwnerWorried);
});

test('OP paused during check-in and treatment; checkout uses checkoutOwnerDrainMul; no PM drain after treatment', () => {
  const sim = emptySim();
  assert.deepEqual(sim.drainRates(addGuest(sim, { phase: 'checkin' })), { op: 0, pm: 0 });
  assert.deepEqual(sim.drainRates(addGuest(sim, { phase: 'treating' })), { op: 0, pm: 0 });
  const c = sim.drainRates(addGuest(sim, { phase: 'checkout' }));
  near(c.op, mel('mel-1').ownerDrain * L.checkoutOwnerDrainMul);
  near(c.pm, 0);
});

test('treatment time multiplier by pet mood', () => {
  near(treatTimeMul(city, 80), 0.85);
  near(treatTimeMul(city, 70), 0.85);
  near(treatTimeMul(city, 50), 1.0);
  near(treatTimeMul(city, 29), 1.4);
});

test('panic at PM 0: refuses room, extra owner drain, resumes at panicResumeAt via toy', () => {
  const sim = emptySim('mel-2');
  const g = addGuest(sim, { phase: 'waiting', pm: 0.01 });
  sim.step(0.1);
  assert.equal(g.panic, true);
  assert.equal(sim.dispatch(g.id, 'exam'), false);
  assert.ok(sim.takeEvents().some((e) => e.type === 'refuse' && e.reason === 'panic'));
  const r = sim.drainRates(g);
  near(r.op, mel('mel-2').ownerDrain * L.ownerDrainMulWhenPetScared * L.ownerDrainMulWhilePanic);
  assert.equal(sim.useToy(g.id), true);
  assert.ok(g.pm >= L.panicResumeAt);
  assert.equal(g.panic, false);
  assert.equal(sim.dispatch(g.id, 'exam'), true);
});

test('treatment ends with afterTreatMood and goes to checkout', () => {
  const sim = emptySim();
  const g = addGuest(sim, { phase: 'waiting', pm: 50 });
  assert.equal(sim.dispatch(g.id, 'exam'), true);
  near(g.timerTotal, city.treat.exam * 1.0);
  assert.equal(sim.dispatch(addGuest(sim, { phase: 'waiting' }).id, 'exam'), false); // room busy
  sim.step(city.treat.exam + 0.1);
  assert.equal(g.phase, 'checkout');
  near(g.pm, 60);
  assert.equal(sim.rooms.exam, null);
});

test('wrong room and missing room are refused', () => {
  const sim = emptySim('mel-2');
  const dog = addGuest(sim, { phase: 'waiting', pet: 'dog', condition: 'sorePaw', room: 'treatment' });
  assert.equal(sim.dispatch(dog.id, 'exam'), false);
  assert.equal(sim.dispatch(dog.id, 'pharmacy'), false);
  assert.equal(sim.dispatch(dog.id, 'treatment'), true);
});

test('reassure: +ownerPatience, global cooldown', () => {
  const sim = emptySim();
  const a = addGuest(sim, { phase: 'waiting', op: 40 });
  const b = addGuest(sim, { phase: 'waiting', op: 40 });
  assert.equal(sim.reassure(a.id), true);
  near(a.op, 40 + city.reassure.ownerPatience);
  assert.equal(sim.reassure(b.id), false);
  sim.step(city.reassure.cooldownSec - 0.5);
  assert.equal(sim.reassure(b.id), false);
  sim.step(0.6);
  assert.equal(sim.reassure(b.id), true);
  const door = addGuest(sim, { phase: 'door' });
  sim.step(city.reassure.cooldownSec + 0.1);
  assert.equal(sim.reassure(door.id), false); // only waiting / checkout
});

test('comfort toy: boost, drain multipliers for durationSec, then cooldown, then ready', () => {
  const T = city.comfortToy;
  const sim = emptySim('mel-2');
  const g = addGuest(sim, { phase: 'waiting', pet: 'dog', pm: 30 });
  assert.equal(sim.useToy(g.id), true);
  near(g.pm, 30 + T.moodBoost);
  const r = sim.drainRates(g);
  near(r.pm, city.pets.dog.moodDrain * T.petDrainMul);
  near(r.op, mel('mel-2').ownerDrain * T.ownerDrainMul);
  assert.equal(sim.useToy(addGuest(sim, { phase: 'waiting' }).id), false); // only one toy
  sim.step(T.durationSec + 0.05);
  assert.equal(sim.toy.state, 'cooldown');
  near(sim.drainRates(g).pm, city.pets.dog.moodDrain);
  sim.step(T.cooldownSec + 0.05);
  assert.equal(sim.toy.state, 'ready');
});

test('toy is not available on levels without comfortToy', () => {
  const sim = emptySim('mel-1');
  assert.equal(sim.toy.state, 'none');
  assert.equal(sim.useToy(addGuest(sim, { phase: 'waiting' }).id), false);
});

test('payout and tip table', () => {
  assert.deepEqual(payout(city, 'checkup', 100, 100), { fee: 30, tip: 12, stars: 3, s: 100 });
  assert.deepEqual(payout(city, 'sorePaw', 80, 70), { fee: 45, tip: 18, stars: 3, s: 75 });
  assert.deepEqual(payout(city, 'tummyTrouble', 50, 40), { fee: 40, tip: 6, stars: 2, s: 45 });
  assert.deepEqual(payout(city, 'checkup', 50, 39), { fee: 30, tip: 0, stars: 1, s: 44.5 });
});

test('level stars rules', () => {
  assert.equal(levelStars(rules, false, 0, 100), 0);
  assert.equal(levelStars(rules, true, 0, 50), 1);
  assert.equal(levelStars(rules, true, 1, 60), 2);
  assert.equal(levelStars(rules, true, 1, 90), 2);
  assert.equal(levelStars(rules, true, 0, 69.9), 2);
  assert.equal(levelStars(rules, true, 0, 70), 3);
});

test('lost guest: penalty with floor at 0', () => {
  const sim = emptySim();
  const g = addGuest(sim, { phase: 'waiting', op: 0.01 });
  sim.earned = 10;
  sim.step(0.1);
  assert.equal(g.outcome, 'lost');
  assert.equal(sim.lost, 1);
  assert.equal(sim.earned, 0);
  assert.equal(g.seat, -1);
  assert.ok(sim.seats.every((s) => s === null));
  const sim2 = emptySim();
  const h = addGuest(sim2, { phase: 'waiting', op: 0.01 });
  sim2.earned = 40;
  sim2.step(0.1);
  assert.equal(sim2.earned, 40 - city.lostPenalty);
  assert.equal(h.outcome, 'lost');
});

test('check-in needs the front guest and a free seat; OP paused while checking in', () => {
  const sim = emptySim();
  const a = addGuest(sim);
  const b = addGuest(sim);
  assert.equal(sim.tapGuest(b.id), false);
  assert.equal(sim.tapGuest(a.id), true);
  const op = a.op;
  sim.step(city.treat.checkIn / 2);
  near(a.op, op);
  sim.step(city.treat.checkIn / 2 + 0.05);
  assert.equal(a.phase, 'waiting');
});

test('spawn schedule respects initial gap, stopAtSec and max', () => {
  for (const level of city.levels) {
    for (let seed = 1; seed < 50; seed++) {
      const s = buildSchedule(level, rng(seed));
      assert.ok(s.length <= level.spawn.max, `${level.id} ${s.length}`);
      assert.ok(s.length >= level.spawn.initial);
      for (let k = 0; k < level.spawn.initial; k++) near(s[k], k * level.spawn.initialGapSec);
      assert.ok(s.every((t) => t <= level.spawn.stopAtSec));
      for (let i = level.spawn.initial; i < s.length; i++) {
        const gap = s[i] - s[i - 1];
        assert.ok(gap >= level.spawn.intervalSec[0] - 1e-9 && gap <= level.spawn.intervalSec[1] + 1e-9);
      }
    }
  }
});

test('an idle player loses guests and fails mel-1', () => {
  const sim = new Sim(city, 'mel-1', rules, 3);
  while (!sim.ended) sim.step(0.25);
  const r = sim.result();
  assert.equal(r.passed, false);
  assert.equal(r.stars, 0);
  assert.ok(r.lost > 0);
  assert.equal(r.earned, 0);
});

/** Greedy bot: collect, check in, dispatch, toy the saddest pet, reassure the most impatient owner. */
export function playGreedy(levelId: string, seed: number) {
  const sim = new Sim(city, levelId, rules, seed);
  let spawned = 0;
  while (!sim.ended) {
    if (sim.checkout !== null) sim.tapGuest(sim.checkout);
    const front = sim.receptionGuest();
    if (front?.phase === 'door' && sim.freeSeat() >= 0) sim.tapGuest(front.id);
    const waiting = sim.active().filter((g) => g.phase === 'waiting').sort((a, b) => a.op + a.pm - (b.op + b.pm));
    for (const g of waiting) if (!sim.canDispatch(g.id, g.room)) sim.dispatch(g.id, g.room);
    const sad = waiting.filter((g) => g.phase === 'waiting').sort((a, b) => a.pm - b.pm)[0];
    if (sad && sim.toy.state === 'ready' && (sad.pm < 50 || sad.panic)) sim.useToy(sad.id);
    const imp = sim.active().filter((g) => sim.canReassure(g.id) && g.op < 60).sort((a, b) => a.op - b.op)[0];
    if (imp) sim.reassure(imp.id);
    sim.step(0.1);
    spawned = sim.spawned;
    sim.takeEvents();
  }
  return { ...sim.result(), spawned, max: sim.level.spawn.max, t: sim.t };
}

test('greedy bot plays mel-1..3; passes mel-1 every seed; spawn count <= max', () => {
  const summary: string[] = [];
  for (const id of ['mel-1', 'mel-2', 'mel-3']) {
    let passes = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const r = playGreedy(id, seed);
      assert.ok(r.spawned <= r.max);
      if (r.passed) passes++;
      if (id === 'mel-1') assert.ok(r.passed, `mel-1 seed ${seed}: ${JSON.stringify(r)}`);
    }
    const one = playGreedy(id, 7);
    summary.push(`${id}: ${passes}/20 pass, seed7 earned ${one.earned} lost ${one.lost} stars ${one.stars} avgS ${one.avgS.toFixed(0)}`);
  }
  console.log(summary.join('\n'));
});

// ---------- spec 23 §7.1: dispatch queue (pure; the UI side Q10 + badge drawing is in tools/e2e.mjs) ----------
/** Exam busy with `a`; returns the waiting guests given. */
function busyExam(levelId = 'mel-1', n = 3, r: Rules = rules) {
  const sim = new Sim(city, levelId, r, 1);
  sim.schedule = [];
  const a = addGuest(sim, { phase: 'waiting', room: 'exam' });
  assert.equal(sim.dispatchOrQueue(a.id, 'exam'), 'ran');
  const w = Array.from({ length: n }, () => addGuest(sim, { phase: 'waiting', room: 'exam' }));
  sim.takeEvents();
  return { sim, a, w };
}

test('§7.1 Q1 room free: dispatch runs at once, nothing is queued', () => {
  const sim = emptySim();
  const g = addGuest(sim, { phase: 'waiting', room: 'exam' });
  assert.equal(sim.dispatchOrQueue(g.id, 'exam'), 'ran');
  assert.equal(g.phase, 'treating');
  assert.equal(sim.queue.length, 0);
  assert.equal(sim.queuePos(g.id), -1);
});

test('§7.1 Q2 room busy, right room, calm waiting pet: queued, no refuse(busy)', () => {
  const { sim, w } = busyExam('mel-1', 1);
  assert.equal(sim.dispatchOrQueue(w[0].id, 'exam'), 'queued');
  const ev = sim.takeEvents();
  assert.ok(!ev.some((e) => e.type === 'refuse'));
  assert.ok(ev.some((e) => e.type === 'queued' && e.id === w[0].id && e.pos === 1));
  assert.equal(sim.queuePos(w[0].id), 0);
  assert.equal(w[0].phase, 'waiting');
});

test('§7.1 Q3 three queued commands get positions 1, 2, 3 (FIFO)', () => {
  const { sim, w } = busyExam('mel-1', 3);
  for (const g of w) assert.equal(sim.dispatchOrQueue(g.id, 'exam'), 'queued');
  assert.equal(rules.commandQueue.max, 3);
  assert.deepEqual(w.map((g) => sim.queuePos(g.id) + 1), [1, 2, 3]);
  assert.deepEqual(sim.takeEvents().filter((e) => e.type === 'queued').map((e) => (e as { pos: number }).pos), [1, 2, 3]);
});

test('§7.1 Q4 a 4th command is not queued (full event, no refuse)', () => {
  const { sim, w } = busyExam('mel-1', 4);
  for (const g of w.slice(0, 3)) sim.dispatchOrQueue(g.id, 'exam');
  sim.takeEvents();
  assert.equal(sim.dispatchOrQueue(w[3].id, 'exam'), 'full');
  assert.equal(sim.queue.length, 3);
  assert.equal(sim.queuePos(w[3].id), -1);
  const ev = sim.takeEvents();
  assert.ok(ev.some((e) => e.type === 'queueFull' && e.id === w[3].id));
  assert.ok(!ev.some((e) => e.type === 'refuse'));
});

test('§7.1 Q5 cancelling a queued guest removes it; later ones move up (2 -> 1)', () => {
  const { sim, w } = busyExam('mel-1', 2);
  for (const g of w) sim.dispatchOrQueue(g.id, 'exam');
  assert.equal(sim.cancelQueued(w[0].id), true);
  assert.equal(sim.queuePos(w[0].id), -1);
  assert.equal(sim.queuePos(w[1].id), 0);
  assert.equal(sim.cancelQueued(w[0].id), false);
  assert.ok(sim.takeEvents().some((e) => e.type === 'queueCancel' && e.id === w[0].id));
});

test('§7.1 Q6 when the room frees, the head is dispatched at once and the rest move up', () => {
  const { sim, a, w } = busyExam('mel-1', 2);
  for (const g of w) sim.dispatchOrQueue(g.id, 'exam');
  for (let i = 0; i < 2000 && a.phase === 'treating'; i++) sim.step(0.05);
  assert.ok(a.phase !== 'treating');
  assert.equal(w[0].phase, 'treating', 'head dispatched in the same tick the room freed');
  assert.equal(sim.rooms.exam, w[0].id);
  assert.equal(sim.queuePos(w[1].id), 0);
});

test('§7.1 Q7 a queued guest that panics or leaves is dropped; the running room is untouched', () => {
  const { sim, a, w } = busyExam('mel-1', 3);
  for (const g of w) sim.dispatchOrQueue(g.id, 'exam');
  const before = a.timer;
  w[0].pm = 0.001; // mood runs out -> panic this tick
  w[1].op = 0.001; // patience runs out -> leaves this tick
  sim.step(0.05);
  assert.equal(w[1].phase, 'gone');
  assert.equal(sim.queuePos(w[0].id), -1);
  assert.equal(sim.queuePos(w[1].id), -1);
  assert.equal(sim.queuePos(w[2].id), 0);
  const drops = sim.takeEvents().filter((e) => e.type === 'queueDrop').map((e) => (e as { id: number }).id).sort();
  assert.deepEqual(drops, [w[0].id, w[1].id].sort());
  assert.equal(a.phase, 'treating');
  assert.equal(sim.rooms.exam, a.id);
  assert.ok(a.timer < before && a.timer > before - 0.1, 'treatment progress continues normally');
});

test('§7.1 Q8 wrong room, panicked pet, not-waiting guest: refused and not queued', () => {
  const { sim, w } = busyExam('mel-2', 2);
  assert.equal(sim.dispatchOrQueue(w[0].id, 'treatment'), false);
  w[1].panic = true;
  assert.equal(sim.dispatchOrQueue(w[1].id, 'exam'), false);
  const d = addGuest(sim, { phase: 'door' });
  assert.equal(sim.dispatchOrQueue(d.id, 'exam'), false);
  assert.equal(sim.queue.length, 0);
  const reasons = sim.takeEvents().filter((e) => e.type === 'refuse').map((e) => (e as { reason: string }).reason);
  assert.ok(reasons.includes('wrongRoom') && reasons.includes('panic'), reasons.join());
  assert.equal(reasons.length, 3);
});

test('§7.1 Q9 rules.commandQueue.max = 2 makes the 3rd command full (no code constant)', () => {
  const r2: Rules = { ...rules, commandQueue: { max: 2 } };
  const { sim, w } = busyExam('mel-1', 3, r2);
  assert.equal(sim.dispatchOrQueue(w[0].id, 'exam'), 'queued');
  assert.equal(sim.dispatchOrQueue(w[1].id, 'exam'), 'queued');
  assert.equal(sim.dispatchOrQueue(w[2].id, 'exam'), 'full');
  assert.equal(sim.queue.length, 2);
});
