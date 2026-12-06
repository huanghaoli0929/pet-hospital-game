// Shapes of src/data/*.json. The city file is the design config (22-melbourne-config.json) verbatim.

export type RoomId = 'exam' | 'treatment' | 'pharmacy';

export interface LevelConfig {
  id: string;
  title: string;
  timeSec: number;
  seats: number;
  rooms: RoomId[];
  pets: Record<string, number>; // pet id -> spawn weight
  conditions: Record<string, string[]>; // pet id -> condition ids
  ownerDrain: number;
  spawn: { initial: number; initialGapSec: number; intervalSec: [number, number]; stopAtSec: number; max: number };
  goal: { earn: number; maxLost: number };
  tools: ('reassure' | 'comfortToy')[];
}

export type TreatMul = { moodGte?: number; moodLt?: number; mul: number };
export type TipTier = { sGte?: number; stars: number; tipPct: number };

export interface CityConfig {
  schemaVersion: number;
  city: { id: string; name: string; unlock: string };
  fees: Record<string, number>;
  treat: Record<RoomId | 'checkIn', number>;
  pets: Record<string, { mood: number; moodDrain: number }>;
  links: {
    petScaredBelow: number;
    ownerDrainMulWhenPetScared: number;
    ownerWorriedBelow: number;
    petDrainMulWhenOwnerWorried: number;
    panicResumeAt: number;
    ownerDrainMulWhilePanic: number;
    treatTimeMul: TreatMul[];
    afterTreatMood: number;
    doorQueueDrainMul: number;
    checkoutOwnerDrainMul: number;
  };
  tips: TipTier[];
  lostPenalty: number;
  reassure: { ownerPatience: number; cooldownSec: number };
  comfortToy: { moodBoost: number; durationSec: number; petDrainMul: number; ownerDrainMul: number; cooldownSec: number };
  levels: LevelConfig[];
}

export interface Rules {
  conditionRoom: Record<string, RoomId>;
  roomOrder: RoomId[];
  startOwnerPatience: number;
  levelStars: { twoStarAvgS: number; threeStarAvgS: number; threeStarMaxLost: number };
  unlockNeedsStars: number;
  faces: { petCalmGte: number; petUneasyGte: number; ownerWorriedBelow: number };
  lowBarWarnBelow: number;
  tutorial: { autoDismissSec: number; reassureTipBelow: number };
  bubbles: { minGapSec: number; maxGapSec: number; showSec: number };
  /** Spec 23 §1.1: max queued dispatch commands. */
  commandQueue: { max: number };
  /** Spec 23 feature flags. */
}

export interface CityIndexEntry {
  id: string;
  nameKey: string;
  country: string;
  mapPos: { x: number; y: number }; // 0..1 of the world map texture
  unlockedAtStart: boolean;
}

export interface CityIndex {
  cities: CityIndexEntry[];
}
