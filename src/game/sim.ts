// Pure game logic for one clinic level. No Phaser, no DOM: node:test runs whole levels with step(dt).
// Rules: design doc 20 §3.1–3.4. Numbers: the city config (22-melbourne-config.json) + src/data/rules.json.
import type { CityConfig, LevelConfig, RoomId, Rules } from '../data/types.ts';

export type Phase = 'door' | 'checkin' | 'waiting' | 'treating' | 'toCheckout' | 'checkout' | 'gone';
export type OwnerLook = 'a' | 'b' | 'c';

export interface Guest {
  id: number;
  pet: string;
  condition: string;
  room: RoomId; // the room this condition needs
  owner: OwnerLook;
  op: number; // owner patience 0..100
  pm: number; // pet mood 0..100
  phase: Phase;
  seat: number; // seat index, -1 if none
  timer: number; // seconds left in checkin / treating
  timerTotal: number;
  panic: boolean;
  toyLeft: number; // seconds of Comfort Toy effect left
  outcome?: 'served' | 'lost';
  pay?: Payout;
}

export interface Payout { fee: number; tip: number; stars: number; s: number }

export type Refusal = 'panic' | 'busy' | 'wrongRoom' | 'noSeat' | 'cooldown' | 'notReady' | 'noTool';

/** Spec 23 §1: only "dispatch" (guest -> room) is queued. */
export interface QueuedDispatch { id: number; room: RoomId }
export type DispatchResult = 'ran' | 'queued' | 'full' | false;

export type SimEvent =
  | { type: 'spawn'; id: number }
  | { type: 'checkinStart'; id: number }
  | { type: 'checkinDone'; id: number }
  | { type: 'dispatch'; id: number; room: RoomId }
  | { type: 'treated'; id: number }
  | { type: 'toCheckout'; id: number }
  | { type: 'collect'; id: number; pay: Payout }
  | { type: 'lost'; id: number; penalty: number }
  | { type: 'panic'; id: number }
  | { type: 'calm'; id: number }
  | { type: 'reassure'; id: number }
  | { type: 'toy'; id: number }
  | { type: 'toyReady' }
  | { type: 'refuse'; id: number; reason: Refusal }
  | { type: 'queued'; id: number; room: RoomId; pos: number }
  | { type: 'queueCancel'; id: number }
  | { type: 'queueDrop'; id: number }
  | { type: 'queueFull'; id: number }
  | { type: 'end' };

export type ToyState = 'none' | 'ready' | 'active' | 'cooldown';

export interface LevelResult {
  earned: number;
  lost: number;
  served: number;
  avgS: number;
  passed: boolean;
  stars: number; // 0 = fail
  failReason: 'lost' | 'earn' | null;
}

const clamp100 = (v: number) => Math.max(0, Math.min(100, v));

/** Deterministic RNG (mulberry32) so tests and replays are stable. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Arrival times: `initial` guests every initialGapSec from t=0, then random intervalSec gaps until stopAtSec, capped at max. */
export function buildSchedule(level: LevelConfig, rand: () => number): number[] {
  const { initial, initialGapSec, intervalSec, stopAtSec, max } = level.spawn;
  const out: number[] = [];
  for (let k = 0; k < initial && out.length < max; k++) out.push(k * initialGapSec);
  let next = (out.at(-1) ?? 0) + intervalSec[0] + rand() * (intervalSec[1] - intervalSec[0]);
  while (next <= stopAtSec && out.length < max) {
    out.push(next);
    next += intervalSec[0] + rand() * (intervalSec[1] - intervalSec[0]);
  }
  return out;
}

export function treatTimeMul(city: CityConfig, pm: number): number {
  const list = city.links.treatTimeMul;
  for (const e of list) {
    if (e.moodGte !== undefined && pm >= e.moodGte) return e.mul;
    if (e.moodLt !== undefined && pm < e.moodLt) return e.mul;
  }
  return list.at(-1)?.mul ?? 1;
}

/** Fee + tip at checkout. S = (OP + PM) / 2 at the moment of collecting. */
export function payout(city: CityConfig, condition: string, op: number, pm: number): Payout {
  const s = (op + pm) / 2;
  const tier = city.tips.find((t) => t.sGte === undefined || s >= t.sGte) ?? city.tips[city.tips.length - 1];
  const fee = city.fees[condition];
  return { fee, tip: Math.round(fee * tier.tipPct), stars: tier.stars, s };
}

/** Level stars (doc 20 §3.3): 1 = goal met; 2 = + avg S >= 60; 3 = + 0 lost and avg S >= 70; 0 = fail. */
export function levelStars(rules: Rules, passed: boolean, lost: number, avgS: number): number {
  if (!passed) return 0;
  const r = rules.levelStars;
  if (lost <= r.threeStarMaxLost && avgS >= r.threeStarAvgS) return 3;
  if (avgS >= r.twoStarAvgS) return 2;
  return 1;
}

export class Sim {
  readonly level: LevelConfig;
  t = 0;
  earned = 0;
  lost = 0;
  guests: Guest[] = [];
  seats: (number | null)[];
  rooms: Partial<Record<RoomId, number | null>> = {};
  checkout: number | null = null;
  reassureCd = 0;
  toy: { state: ToyState; left: number; target: number | null };
  schedule: number[];
  spawned = 0;
  ended = false;
  events: SimEvent[] = [];
  /** Queued dispatch commands (FIFO; spec 23 §1). Max rules.commandQueue.max. */
  queue: QueuedDispatch[] = [];
  private servedS: number[] = [];
  private checkoutQueue: number[] = [];
  private nextId = 1;
  private rand: () => number;

  readonly city: CityConfig;
  readonly rules: Rules;

  constructor(city: CityConfig, levelId: string, rules: Rules, seed = Date.now()) {
    this.city = city;
    this.rules = rules;
    const level = city.levels.find((l) => l.id === levelId);
    if (!level) throw new Error(`unknown level ${levelId}`);
    this.level = level;
    this.rand = rng(seed);
    this.schedule = buildSchedule(level, this.rand);
    this.seats = Array(level.seats).fill(null);
    for (const r of level.rooms) this.rooms[r] = null;
    this.toy = { state: this.has('comfortToy') ? 'ready' : 'none', left: 0, target: null };
  }

  has(tool: 'reassure' | 'comfortToy') {
    return this.level.tools.includes(tool);
  }

  get timeLeft() {
    return Math.max(0, this.level.timeSec - this.t);
  }

  guest(id: number) {
    return this.guests.find((g) => g.id === id);
  }

  active() {
    return this.guests.filter((g) => g.phase !== 'gone');
  }

  /** Door queue in arrival order; the first one stands at reception. */
  doorQueue() {
    return this.guests.filter((g) => g.phase === 'door');
  }

  /** Guest at the reception desk: the one checking in, else the front of the door queue. */
  receptionGuest() {
    return this.guests.find((g) => g.phase === 'checkin') ?? this.doorQueue()[0];
  }

  freeSeat() {
    return this.seats.indexOf(null);
  }

  /** Points per second this guest loses right now. */
  drainRates(g: Guest): { op: number; pm: number } {
    const L = this.city.links;
    const noSeat = this.freeSeat() < 0;
    const toy = g.toyLeft > 0;
    let op = 0;
    let pm = 0;
    if (g.phase === 'door' || g.phase === 'waiting') {
      op = this.level.ownerDrain;
      pm = this.city.pets[g.pet].moodDrain;
      if (g.phase === 'door' && noSeat) {
        op *= L.doorQueueDrainMul;
        pm *= L.doorQueueDrainMul;
      }
      if (g.pm < L.petScaredBelow) op *= L.ownerDrainMulWhenPetScared;
      if (g.panic) op *= L.ownerDrainMulWhilePanic;
      if (g.op < L.ownerWorriedBelow) pm *= L.petDrainMulWhenOwnerWorried;
      if (toy) {
        op *= this.city.comfortToy.ownerDrainMul;
        pm *= this.city.comfortToy.petDrainMul;
      }
    } else if (g.phase === 'toCheckout' || g.phase === 'checkout') {
      op = this.level.ownerDrain * L.checkoutOwnerDrainMul;
    }
    return { op, pm };
  }

  step(dt: number) {
    if (this.ended) return;
    // Small sub-steps so threshold links (scared, worried, panic) kick in close to when they should.
    while (dt > 1e-9 && !this.ended) {
      const h = Math.min(dt, 0.05);
      this.tick(h);
      dt -= h;
    }
  }

  private tick(h: number) {
    this.t += h;
    while (this.spawned < this.schedule.length && this.schedule[this.spawned] <= this.t) this.spawn();

    // Rates are taken at the start of the tick for everyone (seat availability is shared state).
    const rates = new Map(this.active().map((g) => [g.id, this.drainRates(g)]));
    for (const g of this.active()) {
      const r = rates.get(g.id)!;
      g.op = clamp100(g.op - r.op * h);
      g.pm = clamp100(g.pm - r.pm * h);
      if (g.toyLeft > 0) g.toyLeft = Math.max(0, g.toyLeft - h);

      if (g.phase === 'checkin') {
        g.timer -= h;
        if (g.timer <= 0) {
          g.phase = 'waiting';
          this.events.push({ type: 'checkinDone', id: g.id });
        }
      } else if (g.phase === 'treating') {
        g.timer -= h;
        if (g.timer <= 0) {
          g.pm = clamp100(g.pm + this.city.links.afterTreatMood);
          this.rooms[g.room] = null;
          g.phase = 'toCheckout';
          this.checkoutQueue.push(g.id);
          this.events.push({ type: 'treated', id: g.id });
        }
      }

      if (!g.panic && g.pm <= 0 && (g.phase === 'door' || g.phase === 'waiting')) {
        g.panic = true;
        this.events.push({ type: 'panic', id: g.id });
      } else if (g.panic && g.pm >= this.city.links.panicResumeAt) {
        g.panic = false;
        this.events.push({ type: 'calm', id: g.id });
      }
      if (g.op <= 0 && r.op > 0) this.loseGuest(g);
    }

    this.runQueue();

    if (this.checkout === null && this.checkoutQueue.length) {
      const g = this.guest(this.checkoutQueue.shift()!)!;
      this.freeSeatOf(g);
      g.phase = 'checkout';
      this.checkout = g.id;
      this.events.push({ type: 'toCheckout', id: g.id });
    }

    this.reassureCd = Math.max(0, this.reassureCd - h);
    if (this.toy.state === 'active' || this.toy.state === 'cooldown') {
      this.toy.left -= h;
      if (this.toy.left <= 0) {
        if (this.toy.state === 'active') {
          this.toy = { state: 'cooldown', left: this.city.comfortToy.cooldownSec, target: null };
        } else {
          this.toy = { state: 'ready', left: 0, target: null };
          this.events.push({ type: 'toyReady' });
        }
      }
    }

    const allDone = this.spawned >= this.schedule.length && this.active().length === 0;
    if (this.t >= this.level.timeSec || allDone) {
      this.ended = true;
      this.events.push({ type: 'end' });
    }
  }

  private pick<T>(items: T[]): T {
    return items[Math.min(items.length - 1, Math.floor(this.rand() * items.length))];
  }

  private spawn() {
    this.spawned++;
    const weights = Object.entries(this.level.pets);
    const total = weights.reduce((s, [, w]) => s + w, 0);
    let roll = this.rand() * total;
    let pet = weights[0][0];
    for (const [p, w] of weights) {
      if ((roll -= w) < 0) {
        pet = p;
        break;
      }
    }
    const condition = this.pick(this.level.conditions[pet]);
    const g: Guest = {
      id: this.nextId++,
      pet,
      condition,
      room: this.rules.conditionRoom[condition],
      owner: this.pick<OwnerLook>(['a', 'b', 'c']),
      op: this.rules.startOwnerPatience,
      pm: this.city.pets[pet].mood,
      phase: 'door',
      seat: -1,
      timer: 0,
      timerTotal: 0,
      panic: false,
      toyLeft: 0,
    };
    this.guests.push(g);
    this.events.push({ type: 'spawn', id: g.id });
  }

  private freeSeatOf(g: Guest) {
    if (g.seat >= 0) this.seats[g.seat] = null;
    g.seat = -1;
  }

  private loseGuest(g: Guest) {
    this.freeSeatOf(g);
    if (this.checkout === g.id) this.checkout = null;
    this.checkoutQueue = this.checkoutQueue.filter((id) => id !== g.id);
    g.phase = 'gone';
    g.outcome = 'lost';
    this.lost++;
    const before = this.earned;
    this.earned = Math.max(0, this.earned - this.city.lostPenalty);
    this.events.push({ type: 'lost', id: g.id, penalty: before - this.earned });
  }

  private refuse(id: number, reason: Refusal): false {
    this.events.push({ type: 'refuse', id, reason });
    return false;
  }

  /** Tap on a guest: check in at reception, or collect at checkout. */
  tapGuest(id: number): boolean {
    const g = this.guest(id);
    if (!g || this.ended) return false;
    if (g.phase === 'door') {
      if (this.receptionGuest()?.id !== g.id) return this.refuse(id, 'busy');
      const seat = this.freeSeat();
      if (seat < 0) return this.refuse(id, 'noSeat');
      this.seats[seat] = g.id;
      g.seat = seat;
      g.phase = 'checkin';
      g.timer = g.timerTotal = this.city.treat.checkIn;
      this.events.push({ type: 'checkinStart', id });
      return true;
    }
    if (g.phase === 'checkout') return this.collect(g);
    return this.refuse(id, 'notReady');
  }

  private collect(g: Guest) {
    const pay = payout(this.city, g.condition, g.op, g.pm);
    this.earned += pay.fee + pay.tip;
    this.servedS.push(pay.s);
    g.pay = pay;
    g.phase = 'gone';
    g.outcome = 'served';
    this.checkout = null;
    this.events.push({ type: 'collect', id: g.id, pay });
    return true;
  }

  canDispatch(id: number, room: RoomId): Refusal | null {
    const g = this.guest(id);
    if (!g || g.phase !== 'waiting') return 'notReady';
    if (!(room in this.rooms)) return 'wrongRoom';
    if (g.room !== room) return 'wrongRoom';
    if (this.rooms[room] !== null) return 'busy';
    if (g.panic) return 'panic';
    return null;
  }

  /** Send the pet into a room (the owner stays in the seat). */
  dispatch(id: number, room: RoomId): boolean {
    if (this.ended) return false;
    const why = this.canDispatch(id, room);
    if (why) return this.refuse(id, why);
    const g = this.guest(id)!;
    g.phase = 'treating';
    g.timer = g.timerTotal = this.city.treat[room] * treatTimeMul(this.city, g.pm);
    this.rooms[room] = id;
    this.events.push({ type: 'dispatch', id, room });
    return true;
  }

  // ---------- dispatch queue (spec 23 §1) ----------

  /** Position of this guest's queued dispatch (0 = next), or -1. */
  queuePos(id: number) {
    return this.queue.findIndex((c) => c.id === id);
  }

  /**
   * Player dispatch: room free and valid -> runs now (as before). Room busy but right room, pet waiting and calm ->
   * queued instead of refuse('busy'). Full -> 'full' (no refuse). Anything else -> refused as before.
   */
  dispatchOrQueue(id: number, room: RoomId): DispatchResult {
    if (this.ended) return false;
    const why = this.canDispatch(id, room);
    if (!why) {
      this.dispatch(id, room);
      return 'ran';
    }
    if (why !== 'busy') return this.refuse(id, why);
    if (this.guest(id)!.panic) return this.refuse(id, 'panic');
    if (this.queuePos(id) >= 0) return false; // already queued
    if (this.queue.length >= this.rules.commandQueue.max) {
      this.events.push({ type: 'queueFull', id });
      return 'full';
    }
    this.queue.push({ id, room });
    this.events.push({ type: 'queued', id, room, pos: this.queue.length });
    return 'queued';
  }

  /** Tap on a queued guest: remove the command; later ones move up. */
  cancelQueued(id: number): boolean {
    const i = this.queuePos(id);
    if (i < 0) return false;
    this.queue.splice(i, 1);
    this.events.push({ type: 'queueCancel', id });
    return true;
  }

  /** Each tick: drop commands whose guest left, panicked or is no longer waiting; then run the first runnable ones. */
  private runQueue() {
    for (const c of [...this.queue]) {
      const g = this.guest(c.id);
      if (!g || g.phase !== 'waiting' || g.panic) {
        this.queue.splice(this.queue.indexOf(c), 1);
        this.events.push({ type: 'queueDrop', id: c.id });
      }
    }
    for (let i = this.queue.findIndex((c) => !this.canDispatch(c.id, c.room)); i >= 0; i = this.queue.findIndex((c) => !this.canDispatch(c.id, c.room))) {
      const [c] = this.queue.splice(i, 1);
      this.dispatch(c.id, c.room);
    }
  }

  canReassure(id: number): boolean {
    const g = this.guest(id);
    return !!g && this.has('reassure') && this.reassureCd <= 0 && (g.phase === 'waiting' || g.phase === 'toCheckout' || g.phase === 'checkout');
  }

  reassure(id: number): boolean {
    if (this.ended) return false;
    if (!this.canReassure(id)) return this.refuse(id, this.reassureCd > 0 ? 'cooldown' : 'notReady');
    const g = this.guest(id)!;
    g.op = clamp100(g.op + this.city.reassure.ownerPatience);
    this.reassureCd = this.city.reassure.cooldownSec;
    this.events.push({ type: 'reassure', id });
    return true;
  }

  useToy(id: number): boolean {
    if (this.ended) return false;
    const g = this.guest(id);
    if (!this.has('comfortToy')) return this.refuse(id, 'noTool');
    if (this.toy.state !== 'ready') return this.refuse(id, 'cooldown');
    if (!g || g.phase !== 'waiting') return this.refuse(id, 'notReady');
    const T = this.city.comfortToy;
    g.pm = clamp100(g.pm + T.moodBoost);
    g.toyLeft = T.durationSec;
    if (g.panic && g.pm >= this.city.links.panicResumeAt) {
      g.panic = false;
      this.events.push({ type: 'calm', id });
    }
    this.toy = { state: 'active', left: T.durationSec, target: id };
    this.events.push({ type: 'toy', id });
    return true;
  }

  /** Drain queued events (the scene animates them). */
  takeEvents(): SimEvent[] {
    const e = this.events;
    this.events = [];
    return e;
  }

  result(): LevelResult {
    const served = this.servedS.length;
    const avgS = served ? this.servedS.reduce((a, b) => a + b, 0) / served : 0;
    const { earn, maxLost } = this.level.goal;
    const passed = this.earned >= earn && this.lost <= maxLost;
    return {
      earned: this.earned,
      lost: this.lost,
      served,
      avgS,
      passed,
      stars: levelStars(this.rules, passed, this.lost, avgS),
      failReason: this.lost > maxLost ? 'lost' : this.earned < earn ? 'earn' : null,
    };
  }
}
