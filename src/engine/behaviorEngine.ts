import type {
  CatAIState,
  CatBrain,
  CatProfile,
  CatRuntimeEntity,
  FoodId,
  PerchId,
  PetZone,
  ToyId,
} from '../types/cat';
import { PERSONALITY_MAP } from '../data/personalities';
import { FOOD_CATALOG } from '../data/starterCats';
import { soundEngine } from './soundEngine';

export interface RoomLandmarks {
  hideTable: { x: number; z: number };
  bedLeft: { x: number; z: number };
  bedRight: { x: number; z: number };
  litterTray: { x: number; z: number };
  foodBowl: { x: number; z: number };
  cupboard: { x: number; z: number };
  toyBox: { x: number; z: number };
  catTree: { x: number; z: number };
  windowSpot: { x: number; z: number };
}

export const ROOM_LANDMARKS: RoomLandmarks = {
  hideTable: { x: 0.0, z: 9.75 },
  bedLeft: { x: -6.45, z: 2.95 },
  bedRight: { x: 6.35, z: 2.95 },
  litterTray: { x: -6.85, z: 9.6 },
  foodBowl: { x: -3.9, z: 6.8 },
  cupboard: { x: -8.2, z: 5.5 },
  toyBox: { x: 8.2, z: 5.5 },
  catTree: { x: 6.8, z: 9.6 },
  windowSpot: { x: 0.0, z: 9.35 },
};

export interface RoomPerch {
  id: PerchId;
  label: string;
  x: number;
  y: number;
  z: number;
  approachX: number;
  approachZ: number;
}

export const ROOM_PERCHES: Record<PerchId, RoomPerch> = {
  table_top: {
    id: 'table_top',
    label: 'Coffee Table',
    x: -0.05,
    y: 1.66,
    z: 9.35,
    approachX: -0.05,
    approachZ: 8.05,
  },
  cat_tree_lower: {
    id: 'cat_tree_lower',
    label: 'Cat Tree Lower Shelf',
    x: 5.55,
    y: 1.95,
    z: 9.6,
    approachX: 4.5,
    approachZ: 8.1,
  },
  cat_tree_mid: {
    id: 'cat_tree_mid',
    label: 'Cat Tree Mid Perch',
    x: 5.63,
    y: 4.28,
    z: 9.6,
    approachX: 4.5,
    approachZ: 8.1,
  },
  cat_tree_top: {
    id: 'cat_tree_top',
    label: 'Cat Tree Top Perch',
    x: 7.58,
    y: 5.52,
    z: 9.6,
    approachX: 4.8,
    approachZ: 8.1,
  },
  cat_tree_cubby: {
    id: 'cat_tree_cubby',
    label: 'Cat Tree Cubby',
    x: 7.82,
    y: 2.18,
    z: 9.6,
    approachX: 5.0,
    approachZ: 8.1,
  },
};

export const PERCH_LIST: RoomPerch[] = [
  ROOM_PERCHES.table_top,
  ROOM_PERCHES.cat_tree_mid,
  ROOM_PERCHES.cat_tree_top,
  ROOM_PERCHES.cat_tree_cubby,
];

export interface PlayerRoomState {
  x: number;
  z: number;
  yaw: number;
  crouching: boolean;
  speed: number;
}

export interface ActiveFloorObject {
  kind: 'food_bowl' | 'ball' | 'leaf_puzzle' | 'treat_maze' | 'catnip_mouse' | 'crinkle_tunnel' | 'wand';
  id: string;
  x: number;
  z: number;
  vx?: number;
  vz?: number;
  foodId?: FoodId;
  active: boolean;
}

export interface RoomMischiefProp {
  id: 'mug' | 'plant' | 'yarn';
  label: string;
  tableX: number;
  tableY: number;
  tableZ: number;
  x: number;
  y: number;
  z: number;
  knocked: boolean;
  color: string;
  accent: string;
}

export function createInitialMischiefProps(): RoomMischiefProp[] {
  return [
    {
      id: 'mug',
      label: 'Ceramic Mug',
      tableX: -1.5,
      tableY: 1.48,
      tableZ: 11.4,
      x: -1.5,
      y: 1.48,
      z: 11.4,
      knocked: false,
      color: '#D96B43',
      accent: '#FFF5E6',
    },
    {
      id: 'plant',
      label: 'Catnip Pot',
      tableX: 1.5,
      tableY: 1.48,
      tableZ: 11.4,
      x: 1.5,
      y: 1.48,
      z: 11.4,
      knocked: false,
      color: '#5EA86A',
      accent: '#B7724B',
    },
    {
      id: 'yarn',
      label: 'Wool Yarn Ball',
      tableX: 0.0,
      tableY: 1.48,
      tableZ: 11.4,
      x: 0.0,
      y: 1.48,
      z: 11.4,
      knocked: false,
      color: '#E3A82B',
      accent: '#FFF0B8',
    },
  ];
}

export interface ActiveHandToyState {
  kind: 'wand' | 'laser';
  x: number;
  y?: number;
  z: number;
  speed: number;
}

export interface RoomTickContext {
  player: PlayerRoomState;
  allCats: CatRuntimeEntity[];
  floorObjects: ActiveFloorObject[];
  mischiefProps?: RoomMischiefProp[];
  activeHandToy?: ActiveHandToyState | null;
  emitEmote: (catId: string, symbol: string, caption?: string) => void;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function compileCatBrain(profile: CatProfile): CatBrain {
  const traits = profile.personalities
    .map((id) => PERSONALITY_MAP[id])
    .filter(Boolean);

  const count = Math.max(1, traits.length);
  const avg = (getter: (t: (typeof traits)[number]) => number, fallback: number) =>
    traits.length === 0
      ? fallback
      : traits.reduce((sum, t) => sum + getter(t), 0) / count;

  const traitSet = new Set(profile.personalities);
  const needs = new Set(profile.special_needs ?? []);

  const isWobblyCH = needs.has('wobbly_ch');
  const isHappyDrooler = needs.has('happy_drooler');
  const isSocialEater = needs.has('social_eater');
  const isWindowLover = needs.has('catio_window_lover');
  const isSeniorGentle = needs.has('senior_gentle') || profile.age_months >= 96;
  const isKittenAntics = needs.has('kitten_antics') || profile.age_months <= 9;
  const isDeaf = needs.has('deaf');
  const isVisuallyImpaired = needs.has('visually_impaired');
  const hasAnxietyMeds = needs.has('anxiety_meds');

  const energyFactor = 0.55 + (profile.key_energy / 10) * 0.9;
  const vocalFactor = 0.45 + (profile.key_vocal / 10) * 1.1;
  const needinessFactor = (profile.key_neediness - 5) * 0.08;

  // Mischief tendency: sassy, playful, bold, rascal, and kittens love knocking things off tables!
  let mischiefDrive = 0.15 + (profile.key_energy / 10) * 0.25 + (profile.key_intelligence / 10) * 0.15;
  if (traitSet.has('sassy_fickle') || traitSet.has('play_bitey_rascal')) mischiefDrive += 0.35;
  if (traitSet.has('curious_explorer') || traitSet.has('bold_adventurer') || traitSet.has('zoomie_sprinter')) {
    mischiefDrive += 0.2;
  }
  if (isKittenAntics) mischiefDrive += 0.14;
  if (isSeniorGentle) mischiefDrive *= 0.35;
  if (traitSet.has('ultra_lazy') || traitSet.has('skittish_hider')) mischiefDrive *= 0.25;

  const playAgeMult = isKittenAntics ? 1.22 : isSeniorGentle ? 0.65 : 1.0;
  const overstimNeedMult = hasAnxietyMeds ? 1.18 : 1.0;

  return {
    trustGainMult: clamp(avg((t) => t.trustGainMult, 1.0), 0.45, 2.0),
    startleRadius: clamp(avg((t) => t.startleRadius, 2.8) * (isVisuallyImpaired ? 0.9 : 1.0), 0.9, 6.2),
    petTolerance: clamp(avg((t) => t.petTolerance, 1.1), 0.2, 2.1),
    overstimRate: clamp(avg((t) => t.overstimRate, 0.95) * overstimNeedMult, 0.3, 1.95),
    aggressionBias: clamp(avg((t) => t.aggressionBias, 0.2), 0.0, 1.0),
    vocalFreq: clamp(avg((t) => t.vocalFreq, 0.85) * vocalFactor, 0.15, 2.5),
    playDrive: clamp(avg((t) => t.playDrive, 1.0) * energyFactor * playAgeMult, 0.15, 2.5),
    pickupTolerance: clamp(avg((t) => t.pickupTolerance, 0.85), 0.05, 2.0),
    approachBias: clamp(avg((t) => t.approachBias, 0.1) + needinessFactor, -1.0, 1.0),
    jealousyTrigger: traits.some((t) => Boolean(t.jealousyTrigger)),
    intelligence: profile.key_intelligence,
    energyBaseline: profile.key_energy,
    healthBaseline: profile.key_health_baseline,
    vocalKey: profile.key_vocal,
    neediness: profile.key_neediness,
    stressGiSensitive:
      profile.stress_gi_sensitive || traitSet.has('nervous_tummy') || needs.has('gi_sensitive'),
    isPlayBitey: traitSet.has('play_bitey_rascal'),
    isSpicy: traitSet.has('defensive_spicy'),
    isSlowBlinker: traitSet.has('slow_blinker'),
    isSnapResponder: traitSet.has('snap_responder'),
    isTrillLeader: traitSet.has('trill_leader'),
    isUnderBedLurker: traitSet.has('under_bed_lurker') || traitSet.has('skittish_hider'),
    isFloppyPickup: traitSet.has('floppy_ragdoll') || traitSet.has('hold_tolerant'),
    isSocialAnchor: traitSet.has('social_anchor') || profile.bonded_role === 'calm_anchor',
    isBondedDependent:
      traitSet.has('bonded_dependent') ||
      traitSet.has('partner_mirror') ||
      profile.bonded_role === 'shy_follower',
    isAbruptBoundary: traitSet.has('abrupt_boundary'),
    mischiefDrive: clamp(mischiefDrive, 0.05, 1.0),
    isWobblyCH,
    isHappyDrooler,
    isSocialEater,
    isWindowLover,
    isSeniorGentle,
    isKittenAntics,
    isDeaf,
    isVisuallyImpaired,
    hasAnxietyMeds,
  };
}

function pickAvailableBed(
  cat: CatRuntimeEntity,
  allCats: CatRuntimeEntity[]
): { x: number; z: number } | null {
  const beds = [ROOM_LANDMARKS.bedLeft, ROOM_LANDMARKS.bedRight];
  const isBedTaken = (bed: { x: number; z: number }) =>
    allCats.some(
      (other) =>
        other.profile.id !== cat.profile.id &&
        other.state === 'ON_CAT_BED' &&
        (Math.hypot(other.x - bed.x, other.z - bed.z) < 1.8 ||
          Math.hypot(other.targetX - bed.x, other.targetZ - bed.z) < 1.8)
    );
  const freeBeds = beds.filter((b) => !isBedTaken(b));
  if (freeBeds.length === 0) return null;
  return freeBeds[Math.floor(Math.random() * freeBeds.length)];
}

function getHideSpotForCat(cat: CatRuntimeEntity, allCats: CatRuntimeEntity[]): { x: number; z: number } {
  const slotIdx = Math.max(0, allCats.findIndex((c) => c.profile.id === cat.profile.id));
  const offsetX = allCats.length > 1 ? (slotIdx % 2 === 0 ? -1.05 : 1.05) : 0;
  return {
    x: ROOM_LANDMARKS.hideTable.x + offsetX,
    z: ROOM_LANDMARKS.hideTable.z - 0.1,
  };
}

function getPlaySlotAround(
  targetX: number,
  targetZ: number,
  cat: CatRuntimeEntity,
  allCats: CatRuntimeEntity[],
  radius = 1.15
): { x: number; z: number } {
  if (allCats.length <= 1) {
    const dx = cat.x - targetX;
    const dz = cat.z - targetZ;
    const d = Math.hypot(dx, dz);
    if (d < 0.05) {
      return { x: clamp(targetX - radius, -7.2, 7.2), z: clamp(targetZ, 3.0, 12.6) };
    }
    return {
      x: clamp(targetX + (dx / d) * radius, -7.2, 7.2),
      z: clamp(targetZ + (dz / d) * radius, 3.0, 12.6),
    };
  }
  const slotIdx = Math.max(0, allCats.findIndex((c) => c.profile.id === cat.profile.id));
  // Spread multiple cats cleanly left/right/front around the toy so they never stack!
  const angle = slotIdx % 2 === 0 ? Math.PI * 0.88 : Math.PI * 0.12;
  const ringScale = 1 + Math.floor(slotIdx / 2) * 0.45;
  return {
    x: clamp(targetX + Math.cos(angle) * radius * ringScale, -7.2, 7.2),
    z: clamp(targetZ - Math.sin(angle) * (radius * 0.55) * ringScale, 3.0, 12.6),
  };
}

/**
 * Resolves realistic cat-to-cat personal space separation AND solid room furniture collisions
 * so cats never overlap/stack on top of each other or clip through solid props.
 */
function pickAvailablePerch(
  cat: CatRuntimeEntity,
  allCats: CatRuntimeEntity[],
  preferred?: PerchId[]
): RoomPerch | null {
  const candidates = preferred ? preferred.map((id) => ROOM_PERCHES[id]) : PERCH_LIST;
  const isTaken = (perch: RoomPerch) =>
    allCats.some(
      (other) =>
        other.profile.id !== cat.profile.id &&
        (other.perchId === perch.id ||
          other.jumpNextPerchId === perch.id ||
          other.climbPlan?.steps.some((s) => s.perchId === perch.id))
    );
  const free = candidates.filter((p) => !isTaken(p));
  if (free.length === 0) return null;
  return free[Math.floor(Math.random() * free.length)];
}

/**
 * Builds a realistic multi-hop climbing path (walk to base -> tier-by-tier short hops)
 * so cats never launch across the room like rockets straight to the top perch!
 */
export function beginRealisticClimb(
  cat: CatRuntimeEntity,
  targetPerchId: PerchId | null,
  finalState: CatAIState = targetPerchId ? 'ON_PERCH' : 'WATCHING'
): void {
  const steps: { x: number; y: number; z: number; perchId: PerchId | null }[] = [];
  const curPerch = cat.perchId ?? null;

  if (targetPerchId === null) {
    // Realistic step-down from elevated perch back to the floor
    if (curPerch === 'cat_tree_top') {
      steps.push({ ...ROOM_PERCHES.cat_tree_mid, perchId: 'cat_tree_mid' });
      steps.push({ ...ROOM_PERCHES.cat_tree_lower, perchId: 'cat_tree_lower' });
      steps.push({ x: ROOM_PERCHES.cat_tree_lower.approachX, y: 0, z: ROOM_PERCHES.cat_tree_lower.approachZ, perchId: null });
    } else if (curPerch === 'cat_tree_mid') {
      steps.push({ ...ROOM_PERCHES.cat_tree_lower, perchId: 'cat_tree_lower' });
      steps.push({ x: ROOM_PERCHES.cat_tree_lower.approachX, y: 0, z: ROOM_PERCHES.cat_tree_lower.approachZ, perchId: null });
    } else if (curPerch) {
      const p = ROOM_PERCHES[curPerch];
      steps.push({ x: p.approachX, y: 0, z: p.approachZ, perchId: null });
    } else {
      return;
    }
    cat.climbPlan = {
      approachX: cat.x,
      approachZ: cat.z,
      steps,
      nextState: finalState,
      crouchTimer: 0.26,
      arrivedAtBase: true,
    };
    cat.state = 'CLIMBING';
    return;
  }

  const dest = ROOM_PERCHES[targetPerchId];
  const alreadyOnTree =
    curPerch === 'cat_tree_lower' ||
    curPerch === 'cat_tree_mid' ||
    curPerch === 'cat_tree_top' ||
    curPerch === 'cat_tree_cubby';
  const destIsTree = targetPerchId !== 'table_top';

  // If moving between table and cat tree, hop down to floor first!
  if (curPerch && (!alreadyOnTree || !destIsTree)) {
    const p = ROOM_PERCHES[curPerch];
    steps.push({ x: p.approachX, y: 0, z: p.approachZ, perchId: null });
  }

  if (targetPerchId === 'table_top') {
    steps.push({ x: dest.x, y: dest.y, z: dest.z, perchId: 'table_top' });
  } else if (targetPerchId === 'cat_tree_cubby') {
    if (!alreadyOnTree) steps.push({ ...ROOM_PERCHES.cat_tree_lower, perchId: 'cat_tree_lower' });
    steps.push({ x: dest.x, y: dest.y, z: dest.z, perchId: 'cat_tree_cubby' });
  } else if (targetPerchId === 'cat_tree_mid') {
    if (!alreadyOnTree) steps.push({ ...ROOM_PERCHES.cat_tree_lower, perchId: 'cat_tree_lower' });
    steps.push({ x: dest.x, y: dest.y, z: dest.z, perchId: 'cat_tree_mid' });
  } else if (targetPerchId === 'cat_tree_top') {
    if (!alreadyOnTree) steps.push({ ...ROOM_PERCHES.cat_tree_lower, perchId: 'cat_tree_lower' });
    if (curPerch !== 'cat_tree_mid') steps.push({ ...ROOM_PERCHES.cat_tree_mid, perchId: 'cat_tree_mid' });
    steps.push({ x: dest.x, y: dest.y, z: dest.z, perchId: 'cat_tree_top' });
  } else {
    steps.push({ x: dest.x, y: dest.y, z: dest.z, perchId: targetPerchId });
  }

  cat.climbPlan = {
    approachX: dest.approachX,
    approachZ: dest.approachZ,
    steps,
    nextState: finalState,
    crouchTimer: 0.3,
    arrivedAtBase: Boolean(curPerch && alreadyOnTree && destIsTree),
  };
  cat.state = 'CLIMBING';
  cat.targetX = dest.approachX;
  cat.targetZ = dest.approachZ;
}

export function startCatJump(
  cat: CatRuntimeEntity,
  to: { x: number; y: number; z: number },
  nextState: CatAIState,
  nextPerchId: PerchId | null = null,
  arcHeight = 0.95,
  duration = 0.44
): void {
  cat.jumpFrom = { x: cat.x, y: cat.y, z: cat.z };
  cat.jumpTo = { x: to.x, y: to.y, z: to.z };
  cat.jumpProgress = 0;
  cat.jumpDuration = Math.max(0.3, duration);
  cat.jumpArcHeight = Math.max(0.45, arcHeight);
  cat.jumpNextState = nextState;
  cat.jumpNextPerchId = nextPerchId;
  cat.perchId = null;
  cat.state = 'JUMPING';
  cat.animState = 'jump';
  cat.vx = 0;
  cat.vz = 0;
  if (Math.abs(to.x - cat.x) > 0.25) {
    cat.facing = to.x >= cat.x ? 1 : -1;
  }
}

/**
 * Gently taps a surface (Coffee Table or Cat Tree) — a calm, curious cat will walk over
 * to the base, crouch, and climb up tier-by-tier (lazy or shy cats may just glance!).
 */
export function triggerPerchJump(
  cats: CatRuntimeEntity[],
  perchId: PerchId,
  emitEmote: (catId: string, symbol: string, caption?: string) => void
): boolean {
  const perch = ROOM_PERCHES[perchId];
  const alreadyThere = cats.find(
    (c) =>
      c.perchId === perchId ||
      c.jumpNextPerchId === perchId ||
      c.climbPlan?.steps.some((s) => s.perchId === perchId)
  );
  if (alreadyThere) return false;

  const eligible = cats.filter(
    (c) =>
      c.state !== 'HELD' &&
      c.state !== 'JUMPING' &&
      c.state !== 'CLIMBING' &&
      c.state !== 'HIDING' &&
      c.state !== 'USING_LITTER' &&
      c.state !== 'STRESSED_DIARRHEA' &&
      c.stats.stress < 52 &&
      c.stats.energy > 22 &&
      !c.brain.isWobblyCH
  );
  if (eligible.length === 0) return false;

  const chosen = [...eligible].sort(
    (a, b) =>
      Math.hypot(a.x - perch.approachX, a.z - perch.approachZ) -
      Math.hypot(b.x - perch.approachX, b.z - perch.approachZ)
  )[0];

  if (chosen.profile.personalities.includes('ultra_lazy') && chosen.stats.trust < 30) {
    emitEmote(chosen.profile.id, '💤', '*glances at the tap and stays comfy*');
    return false;
  }

  beginRealisticClimb(chosen, perchId, 'ON_PERCH');
  chosen.stateTimer = 28 + Math.random() * 16;
  emitEmote(chosen.profile.id, '🐾', `*trots over to climb the ${perch.label.toLowerCase()}*`);
  return true;
}

export function resolveRoomCollisions(
  cats: CatRuntimeEntity[],
  floorObjects: ActiveFloorObject[],
  dt: number
): void {
  const pushRate = Math.min(1, Math.max(0.22, dt * 8.5));

  // 1. Cat-to-cat personal space separation (never stack on top of each other!)
  for (let i = 0; i < cats.length; i++) {
    const a = cats[i];
    if (a.state === 'HELD' || a.state === 'JUMPING') continue;
    for (let j = i + 1; j < cats.length; j++) {
      const b = cats[j];
      if (b.state === 'HELD' || b.state === 'JUMPING') continue;
      if (Math.abs(a.y - b.y) > 1.0) continue;

      const bondedClose =
        a.profile.bonded_partner_id === b.profile.id &&
        (a.state === 'GROOMING_PARTNER' ||
          a.state === 'CUDDLING_PARTNER' ||
          b.state === 'GROOMING_PARTNER' ||
          b.state === 'CUDDLING_PARTNER');

      const minDist = bondedClose ? 1.38 : 1.95;
      let dx = b.x - a.x;
      let dz = b.z - a.z;
      let dist = Math.hypot(dx, dz);

      if (dist < minDist) {
        if (dist < 0.02) {
          dx = a.profile.id < b.profile.id ? 1 : -1;
          dz = 0.08;
          dist = Math.hypot(dx, dz);
        }
        const overlap = minDist - dist;
        const nx = (dx / dist) * 1.12;
        const nz = (dz / dist) * 0.72;
        const nLen = Math.hypot(nx, nz) || 1;
        const ux = nx / nLen;
        const uz = nz / nLen;

        const aStationary =
          a.state === 'ON_CAT_BED' || a.state === 'ON_PERCH' || a.state === 'SLEEPING' || a.state === 'USING_LITTER';
        const bStationary =
          b.state === 'ON_CAT_BED' || b.state === 'ON_PERCH' || b.state === 'SLEEPING' || b.state === 'USING_LITTER';

        const aShare = aStationary && !bStationary ? 0 : !aStationary && bStationary ? 1 : 0.5;
        const bShare = 1 - aShare;
        const step = overlap * pushRate;

        a.x = clamp(a.x - ux * step * aShare, -7.6, 7.6);
        a.z = clamp(a.z - uz * step * aShare, 2.6, 10.1);
        b.x = clamp(b.x + ux * step * bShare, -7.6, 7.6);
        b.z = clamp(b.z + uz * step * bShare, 2.6, 10.1);
      }
    }
  }

  // 2. Solid room furniture & baseboard boundaries (keeps floor cats 100% grounded on floorboards!)
  const bowl = floorObjects.find((o) => o.kind === 'food_bowl');

  for (const cat of cats) {
    if (cat.state === 'HELD' || cat.state === 'JUMPING' || cat.state === 'ON_PERCH') continue;

    // Never walk up onto the back wallpaper above the wooden baseboard!
    cat.z = clamp(cat.z, 2.6, 10.1);

    // Keep cats out of Left Pantry Cabinet & Right Woven Toy Basket
    if (cat.z < 8.4 && cat.x < -6.95) {
      cat.x = -6.95;
    }
    if (cat.z < 8.4 && cat.x > 6.95) {
      cat.x = 6.95;
    }

    // Keep cats from standing directly on top of the Food Bowl (sit cleanly beside it!)
    if (bowl) {
      const bdx = cat.x - bowl.x;
      const bdz = cat.z - bowl.z;
      const bDist = Math.hypot(bdx, bdz);
      const minBowlDist = 0.92;
      if (bDist < minBowlDist) {
        const nx = bDist < 0.02 ? (cat.x >= bowl.x ? 1 : -1) : bdx / bDist;
        const nz = bDist < 0.02 ? 0 : bdz / bDist;
        cat.x = clamp(bowl.x + nx * minBowlDist, -7.6, 7.6);
        cat.z = clamp(bowl.z + nz * minBowlDist, 2.6, 10.1);
      }
    }

    // Solid Pink Litter Box footprint (unless actively using it!)
    if (cat.state !== 'USING_LITTER' && cat.state !== 'STRESSED_DIARRHEA') {
      if (cat.x < -4.95 && cat.z > 8.35) {
        const dFront = cat.z - 8.35;
        const dRight = -4.95 - cat.x;
        if (dFront < dRight) cat.z = 8.35;
        else cat.x = -4.95;
      }
    }

    // Solid Multi-tier Cat Tree base footprint (walk around it OR jump up onto it!)
    if (cat.x > 4.25 && cat.z > 8.35) {
      const dFront = cat.z - 8.35;
      const dLeft = cat.x - 4.25;
      if (dFront < dLeft) cat.z = 8.35;
      else cat.x = 4.25;
    }

    // Solid Wooden Coffee Table footprint (unless hiding underneath it or doing mischief!)
    if (cat.state !== 'HIDING' && cat.state !== 'FLEEING' && cat.state !== 'MISCHIEF') {
      const inTableX = cat.x > -2.75 && cat.x < 2.75;
      const inTableZ = cat.z > 8.45 && cat.z < 10.2;
      if (inTableX && inTableZ) {
        const distFront = cat.z - 8.45;
        const distLeft = cat.x - -2.75;
        const distRight = 2.75 - cat.x;
        const minEdge = Math.min(distFront, distLeft, distRight);
        if (minEdge === distFront) cat.z = 8.45;
        else if (minEdge === distLeft) cat.x = -2.75;
        else cat.x = 2.75;
      }
    }
  }
}

export function createCatRuntimeEntity(
  profile: CatProfile,
  slotIndex = 0
): CatRuntimeEntity {
  const brain = compileCatBrain(profile);
  const startLazy = profile.personalities.includes('ultra_lazy');
  const startHiding = brain.isUnderBedLurker;

  let startX = slotIndex === 0 ? -1.8 : 2.3;
  let startY = 0;
  let startZ = slotIndex === 0 ? 7.2 : 6.8;
  let state: CatRuntimeEntity['state'] = 'WATCHING';
  let animState: CatRuntimeEntity['animState'] = 'sit';
  let initialTimer = 18 + slotIndex * 6;
  let startPerchId: PerchId | null = null;

  if (startHiding) {
    startX = ROOM_LANDMARKS.hideTable.x + (slotIndex === 0 ? -0.85 : 0.85);
    startZ = ROOM_LANDMARKS.hideTable.z;
    state = 'HIDING';
    animState = 'hide';
    initialTimer = 24;
  } else if (startLazy || (brain.isSeniorGentle && slotIndex === 0)) {
    const startBed = slotIndex % 2 === 0 ? ROOM_LANDMARKS.bedLeft : ROOM_LANDMARKS.bedRight;
    startX = startBed.x;
    startY = 0.4;
    startZ = startBed.z;
    state = 'ON_CAT_BED';
    animState = startLazy ? 'sleep' : 'loaf';
    initialTimer = startLazy ? 65 : 36;
  } else if (brain.isWindowLover) {
    const perch = slotIndex % 2 === 0 ? ROOM_PERCHES.table_top : ROOM_PERCHES.cat_tree_top;
    startX = perch.x;
    startY = perch.y;
    startZ = perch.z;
    startPerchId = perch.id;
    state = 'ON_PERCH';
    animState = 'sit';
    initialTimer = 24;
  } else if (brain.approachBias > 0.65) {
    startZ = 6.2;
    state = 'WATCHING';
    animState = 'sit';
    initialTimer = 12;
  }

  return {
    profile,
    brain,
    stats: {
      trust: 0,
      hunger: 26 + ((slotIndex * 9) % 14),
      energy: clamp(profile.key_energy * 10, 20, 100),
      health: clamp(profile.key_health_baseline * 10 + 10, 60, 100),
      stress: brain.startleRadius > 4.2 ? 38 : brain.startleRadius > 3.0 ? 22 : 10,
      overstimulation: 0,
      litterNeed: 22 + slotIndex * 18,
    },
    state,
    animState,
    eyeExpression: startLazy ? 'blink' : brain.startleRadius > 4.2 ? 'wide_scared' : 'normal',
    x: startX,
    y: startY,
    z: startZ,
    vx: 0,
    vz: 0,
    targetX: startX,
    targetZ: startZ,
    facing: slotIndex === 0 ? 1 : -1,
    stateTimer: initialTimer,
    animFrame: 0,
    vocalCooldown: 3 + slotIndex * 2,
    isPurring: false,
    isBeingPetted: false,
    pettedDuration: 0,
    socialBuffActive: false,
    jealousyActive: false,
    tailFlickWarning: false,
    puzzleProgress: 0,
    mischiefTargetId: null,
    bondedActionCooldown: 14 + slotIndex * 5,
    wobblePhase: slotIndex * 1.4,
    perchId: startPerchId,
    jumpFrom: null,
    jumpTo: null,
    jumpProgress: 0,
    jumpDuration: 0.6,
    jumpArcHeight: 1.5,
    jumpNextState: 'WATCHING',
    jumpNextPerchId: null,
    jumpCooldown: 0,
    lastCaption: null,
    captionUntil: 0,
  };
}

export function setCatCaption(cat: CatRuntimeEntity, caption: string, durationMs = 2800): void {
  cat.lastCaption = caption;
  cat.captionUntil = Date.now() + durationMs;
}

export function tickCatAI(
  cat: CatRuntimeEntity,
  ctx: RoomTickContext,
  dt: number
): void {
  const { player, floorObjects, mischiefProps = [], emitEmote } = ctx;
  const distToPlayer = Math.hypot(cat.x - player.x, cat.z - player.z);
  const trustMult = cat.brain.trustGainMult * (cat.socialBuffActive ? 1.35 : 1.0);

  const effectiveStartleRadius =
    cat.brain.startleRadius * (player.crouching ? 0.5 : 1.0) * (1 - cat.stats.trust * 0.004);

  // 1. Realistic stat drift
  cat.stats.hunger = clamp(cat.stats.hunger + 0.16 * dt, 0, 100);
  cat.stats.litterNeed = clamp(cat.stats.litterNeed + 0.35 * dt, 0, 100);
  cat.bondedActionCooldown = Math.max(0, cat.bondedActionCooldown - dt);
  cat.jumpCooldown = Math.max(0, (cat.jumpCooldown ?? 0) - dt);

  if (cat.state === 'SLEEPING' || cat.state === 'ON_CAT_BED' || cat.state === 'CUDDLING_PARTNER') {
    cat.stats.energy = clamp(cat.stats.energy + 1.8 * dt, 0, 100);
  } else if (cat.state === 'PLAYING' || cat.state === 'FLEEING' || cat.state === 'MISCHIEF') {
    cat.stats.energy = clamp(cat.stats.energy - 1.9 * dt, 0, 100);
  } else {
    cat.stats.energy = clamp(cat.stats.energy + 0.25 * dt, 0, 100);
  }

  if (cat.stats.hunger >= 95 || cat.stats.stress >= 85) {
    cat.stats.health = clamp(cat.stats.health - 0.9 * dt, 10, 100);
  } else if (cat.stats.hunger < 65 && cat.stats.stress < 45) {
    const cap = clamp(cat.brain.healthBaseline * 10 + 15, 70, 100);
    cat.stats.health = clamp(cat.stats.health + 0.2 * dt, 10, cap);
  }

  if (!cat.isBeingPetted) {
    cat.stats.overstimulation = clamp(cat.stats.overstimulation - 7.5 * dt, 0, 100);
    cat.pettedDuration = Math.max(0, cat.pettedDuration - dt * 1.2);
    if (cat.pettedDuration <= 0.1 || (cat.state !== 'INTERACTING' && cat.state !== 'HELD' && cat.state !== 'ON_CAT_BED' && cat.state !== 'CUDDLING_PARTNER')) {
      cat.isPurring = false;
    }
    if (cat.stats.overstimulation < 38) cat.tailFlickWarning = false;
  }

  // 2. Fast movement startle & calm stillness trust
  if (cat.state !== 'HELD' && cat.state !== 'STRESSED_DIARRHEA') {
    const rushing = player.speed > 2.2 && distToPlayer < effectiveStartleRadius;
    const loomingTooClose =
      !player.crouching && distToPlayer < effectiveStartleRadius * 0.65 && cat.stats.trust < 30;

    if ((rushing || loomingTooClose) && cat.stats.trust < 70) {
      const stressSpike = (player.crouching ? 5 : 14) * dt * (cat.brain.startleRadius / 2.6);
      cat.stats.stress = clamp(cat.stats.stress + stressSpike, 0, 100);
      if (cat.stats.stress > 42 && cat.state !== 'FLEEING' && cat.state !== 'HIDING') {
        cat.y = 0;
        cat.state = 'FLEEING';
        cat.targetX = ROOM_LANDMARKS.hideTable.x + (Math.random() - 0.5) * 0.9;
        cat.targetZ = ROOM_LANDMARKS.hideTable.z;
        cat.stateTimer = 4.0;
        cat.stats.trust = clamp(cat.stats.trust - 2.0, 0, 100);
        emitEmote(cat.profile.id, '💨', '*startled! slips under table*');
      }
    } else {
      const stressDecay = (player.crouching ? 2.4 : 0.9) * (cat.socialBuffActive ? 1.5 : 1.0);
      cat.stats.stress = clamp(cat.stats.stress - stressDecay * dt, 0, 100);

      if (distToPlayer < 5.6 && distToPlayer > 1.6 && player.speed < 0.4 && cat.stats.stress < 36) {
        const proximityGain = (player.crouching ? 0.28 : 0.06) * trustMult * dt;
        cat.stats.trust = clamp(cat.stats.trust + proximityGain, 0, 100);

        if (cat.brain.isSlowBlinker && cat.stats.trust > 8 && Math.random() < 0.04 * dt) {
          cat.eyeExpression = 'slow_blink';
          emitEmote(cat.profile.id, '💛', '*slow blink*');
        }
      }
    }
  }

  // 3. GI Stress sensitivity check
  if (
    cat.brain.stressGiSensitive &&
    cat.stats.stress > 75 &&
    cat.state !== 'STRESSED_DIARRHEA' &&
    cat.state !== 'HELD'
  ) {
    cat.y = 0;
    cat.state = 'STRESSED_DIARRHEA';
    cat.targetX = ROOM_LANDMARKS.litterTray.x;
    cat.targetZ = ROOM_LANDMARKS.litterTray.z;
    cat.stateTimer = 8.0;
    emitEmote(cat.profile.id, '💢', '*tummy upset — rushes to litter box!*');
    soundEngine.playMeow(false, {
      sizeScale: cat.profile.visual_config.size_scale,
      seed: cat.profile.id,
      mood: 'upset',
    });
  }

  // 4. Held state
  if (cat.state === 'HELD') {
    const comfortable = cat.brain.isFloppyPickup || cat.stats.trust >= 55;
    cat.animState = cat.brain.isFloppyPickup ? 'belly_up' : comfortable ? 'loaf' : 'sit';
    cat.eyeExpression = comfortable ? 'half_closed_happy' : 'wide_scared';
    cat.isPurring = comfortable && cat.stats.trust >= 18 && cat.stats.stress < 22;
    if (comfortable) {
      cat.stats.trust = clamp(cat.stats.trust + 0.45 * trustMult * dt, 0, 100);
    } else {
      cat.stats.stress = clamp(cat.stats.stress + 7 * dt, 0, 100);
    }
    return;
  }

  // 5. Floor objects
  const foodObj = floorObjects.find((o) => o.kind === 'food_bowl' && o.active && o.foodId);
  const puzzleObj = floorObjects.find(
    (o) => (o.kind === 'leaf_puzzle' || o.kind === 'treat_maze') && o.active
  );
  const ballObj = floorObjects.find(
    (o) => (o.kind === 'ball' || o.kind === 'catnip_mouse') && o.active
  );
  const tunnelObj = floorObjects.find((o) => o.kind === 'crinkle_tunnel' && o.active);

  cat.stateTimer -= dt;
  cat.vocalCooldown -= dt;

  if (
    cat.vocalCooldown <= 0 &&
    cat.state !== 'SLEEPING' &&
    cat.state !== 'HIDING' &&
    cat.state !== 'CUDDLING_PARTNER' &&
    cat.state !== 'GROOMING_PARTNER'
  ) {
    if (Math.random() < Math.min(0.85, 0.48 * cat.brain.vocalFreq)) {
      if (cat.brain.isTrillLeader && cat.stats.trust >= 55 && Math.random() < 0.45) {
        soundEngine.playTrill({
          sizeScale: cat.profile.visual_config.size_scale,
          seed: cat.profile.id,
        });
        emitEmote(cat.profile.id, '🎵', '*soft trill*');
      } else {
        const isHungry = cat.stats.hunger > 55;
        const isStressed = cat.stats.stress > 55;
        const isPlayful = cat.state === 'PLAYING' || cat.state === 'APPROACHING';
        const mood = isHungry
          ? 'demand'
          : isStressed
            ? 'upset'
            : isPlayful
              ? 'playful'
              : 'greeting';
        const loud = (isHungry && cat.stats.hunger > 75) || cat.brain.vocalKey >= 8;
        soundEngine.playMeow(loud, {
          sizeScale: cat.profile.visual_config.size_scale,
          seed: cat.profile.id,
          mood,
        });
        const caption = isHungry
          ? '*hungry meow!*'
          : isStressed
            ? '*worried meow*'
            : isPlayful
              ? '*chirp-meow!*'
              : '*meow!*';
        emitEmote(cat.profile.id, '🎵', caption);
      }
    }
    cat.vocalCooldown = 4.5 + Math.random() * 5.5;
  }

  // 6. Finite State Machine
  switch (cat.state) {
    case 'CLIMBING': {
      const plan = cat.climbPlan;
      if (!plan || plan.steps.length === 0) {
        cat.climbPlan = null;
        cat.state = 'WATCHING';
        break;
      }

      // 1. Walk naturally on the floor to the base of the furniture first!
      if (!plan.arrivedAtBase) {
        const dBase = Math.hypot(cat.x - plan.approachX, cat.z - plan.approachZ);
        if (dBase > 0.55) {
          cat.y = 0;
          moveToward(cat, plan.approachX, plan.approachZ, 1.65, dt);
          cat.animState = 'walk';
          cat.eyeExpression = 'normal';
          break;
        }
        plan.arrivedAtBase = true;
        plan.crouchTimer = 0.32;
      }

      // 2. Realistic crouch wind-up looking up at the next ledge before springing!
      const nextStep = plan.steps[0];
      if (Math.abs(nextStep.x - cat.x) > 0.25) {
        cat.facing = nextStep.x >= cat.x ? 1 : -1;
      }
      if (plan.crouchTimer > 0) {
        plan.crouchTimer -= dt;
        cat.vx = 0;
        cat.vz = 0;
        cat.animState = 'pounce';
        cat.eyeExpression = 'normal';
        break;
      }

      // 3. Execute one short, realistic tier-to-tier hop!
      plan.steps.shift();
      const dy = Math.abs(nextStep.y - cat.y);
      const hasMore = plan.steps.length > 0;
      const arc = Math.max(0.55, Math.min(1.15, 0.5 + dy * 0.25));
      const dur = Math.max(0.36, Math.min(0.48, 0.34 + dy * 0.045));
      startCatJump(
        cat,
        { x: nextStep.x, y: nextStep.y, z: nextStep.z },
        hasMore ? 'CLIMBING' : plan.nextState,
        nextStep.perchId,
        arc,
        dur
      );
      if (hasMore) {
        plan.crouchTimer = 0.22;
      } else {
        cat.climbPlan = null;
      }
      break;
    }

    case 'JUMPING': {
      const from = cat.jumpFrom ?? { x: cat.x, y: cat.y, z: cat.z };
      const to = cat.jumpTo ?? { x: cat.x, y: 0, z: cat.z };
      const dur = Math.max(0.3, cat.jumpDuration ?? 0.44);
      const prog = Math.min(1, (cat.jumpProgress ?? 0) + dt / dur);
      cat.jumpProgress = prog;

      const ease = prog < 0.5 ? 2 * prog * prog : 1 - Math.pow(-2 * prog + 2, 2) / 2;
      const arc = 4 * (cat.jumpArcHeight ?? 0.9) * prog * (1 - prog);
      cat.x = from.x + (to.x - from.x) * ease;
      cat.z = from.z + (to.z - from.z) * ease;
      cat.y = Math.max(0, from.y + (to.y - from.y) * prog + arc);
      cat.animState = 'jump';
      cat.eyeExpression = 'normal';

      if (prog >= 1) {
        cat.x = to.x;
        cat.y = to.y;
        cat.z = to.z;
        cat.targetX = to.x;
        cat.targetZ = to.z;
        cat.perchId = cat.jumpNextPerchId ?? null;
        cat.state = cat.jumpNextState ?? 'WATCHING';
        cat.jumpFrom = null;
        cat.jumpTo = null;
        cat.jumpNextPerchId = null;
        cat.jumpCooldown = 1.8;
        if (cat.state === 'ON_PERCH') {
          cat.animState = cat.perchId === 'cat_tree_cubby' ? 'hide' : 'sit';
        } else if (cat.state === 'CLIMBING') {
          cat.animState = 'pounce';
        } else if (cat.state === 'PLAYING') {
          cat.animState = 'play';
        } else {
          cat.animState = 'sit';
        }
      }
      break;
    }

    case 'ON_PERCH': {
      const perch = cat.perchId ? ROOM_PERCHES[cat.perchId] : ROOM_PERCHES.table_top;
      cat.x = perch.x;
      cat.y = perch.y;
      cat.z = perch.z;
      cat.vx = 0;
      cat.vz = 0;
      if (perch.id === 'cat_tree_cubby') {
        cat.animState = cat.stats.energy < 45 ? 'sleep' : 'hide';
        cat.eyeExpression = cat.animState === 'sleep' ? 'blink' : 'normal';
      } else if (cat.stats.energy < 40) {
        cat.animState = 'sleep';
        cat.eyeExpression = 'blink';
      } else if (cat.stateTimer > 18) {
        cat.animState = 'loaf';
        cat.eyeExpression = 'half_closed_happy';
      } else {
        cat.animState = 'sit';
        cat.eyeExpression = 'normal';
      }
      cat.stats.stress = clamp(cat.stats.stress - 1.4 * dt, 0, 100);
      cat.stats.energy = clamp(cat.stats.energy + 1.1 * dt, 0, 100);

      const wantsDown =
        (foodObj && cat.stats.hunger > 38 && cat.stats.stress <= 55) ||
        cat.stats.litterNeed >= 78 ||
        cat.stateTimer <= 0;
      if (wantsDown) {
        const nextSt: CatAIState =
          cat.stats.litterNeed >= 78
            ? 'USING_LITTER'
            : foodObj && cat.stats.hunger > 38
              ? 'EATING'
              : 'WATCHING';
        beginRealisticClimb(cat, null, nextSt);
        cat.stateTimer = nextSt === 'WATCHING' ? 20 : 14;
      }
      break;
    }

    case 'STRESSED_DIARRHEA': {
      moveToward(cat, ROOM_LANDMARKS.litterTray.x, ROOM_LANDMARKS.litterTray.z, 2.8, dt);
      const d = Math.hypot(cat.x - ROOM_LANDMARKS.litterTray.x, cat.z - ROOM_LANDMARKS.litterTray.z);
      cat.y = d < 0.65 ? 0.22 : 0;
      cat.animState = d > 0.5 ? 'walk' : 'hide';
      cat.eyeExpression = 'wide_scared';
      cat.stats.stress = clamp(cat.stats.stress - 5.5 * dt, 0, 100);
      if (cat.stateTimer <= 0 && cat.stats.stress < 55) {
        cat.y = 0;
        cat.stats.litterNeed = 0;
        cat.state = 'HIDING';
        cat.targetX = ROOM_LANDMARKS.hideTable.x;
        cat.targetZ = ROOM_LANDMARKS.hideTable.z;
        cat.stateTimer = 25;
        emitEmote(cat.profile.id, '💧', '*needs quiet space...*');
      }
      break;
    }

    case 'USING_LITTER': {
      // Wait politely outside if another cat is currently inside the litter box!
      const trayOccupied = ctx.allCats.some(
        (other) =>
          other.profile.id !== cat.profile.id &&
          (other.state === 'USING_LITTER' || other.state === 'STRESSED_DIARRHEA') &&
          Math.hypot(other.x - ROOM_LANDMARKS.litterTray.x, other.z - ROOM_LANDMARKS.litterTray.z) < 1.1
      );
      if (trayOccupied) {
        cat.y = 0;
        const waitX = ROOM_LANDMARKS.litterTray.x + 2.1;
        const waitZ = ROOM_LANDMARKS.litterTray.z - 1.3;
        const dWait = Math.hypot(cat.x - waitX, cat.z - waitZ);
        if (dWait > 0.45) {
          moveToward(cat, waitX, waitZ, 1.35, dt);
          cat.animState = 'walk';
        } else {
          cat.animState = 'sit';
        }
        cat.stateTimer = Math.max(cat.stateTimer, 6.0);
        break;
      }
      moveToward(cat, ROOM_LANDMARKS.litterTray.x, ROOM_LANDMARKS.litterTray.z, 1.5, dt);
      const d = Math.hypot(cat.x - ROOM_LANDMARKS.litterTray.x, cat.z - ROOM_LANDMARKS.litterTray.z);
      if (d <= 0.65) {
        cat.y = 0.22; // Inside the litter tray!
        cat.animState = cat.stateTimer > 4.2 || cat.stateTimer < 2.0 ? 'dig' : 'hide';
        cat.eyeExpression = 'normal';
        if (Math.abs(cat.stateTimer - 5.2) < 0.12) {
          emitEmote(cat.profile.id, '🐾', '*digs neatly in litter box*');
        } else if (Math.abs(cat.stateTimer - 1.5) < 0.12) {
          emitEmote(cat.profile.id, '✨', '*buries litter carefully*');
        }
        if (cat.stateTimer <= 0) {
          cat.y = 0;
          cat.stats.litterNeed = 0;
          cat.state = 'WATCHING';
          cat.targetX = ROOM_LANDMARKS.litterTray.x + 2.2;
          cat.targetZ = ROOM_LANDMARKS.litterTray.z - 1.8;
          cat.stateTimer = 22;
        }
      } else {
        // Keep full dig/bury duration intact while walking to the litter box!
        cat.stateTimer = Math.max(cat.stateTimer, 6.0);
        cat.y = 0;
        cat.animState = 'walk';
      }
      break;
    }

    case 'ON_CAT_BED': {
      const d = Math.hypot(cat.x - cat.targetX, cat.z - cat.targetZ);
      if (d > 0.5) {
        cat.stateTimer = Math.max(cat.stateTimer, 54);
        cat.y = 0;
        moveToward(cat, cat.targetX, cat.targetZ, 1.35, dt);
        cat.animState = 'walk';
      } else {
        cat.y = 0.24; // Nestled snugly inside the plush cushion cat bed!
        cat.vx = 0;
        cat.vz = 0;
        // Knead briefly on arrival, sleep peacefully, then stretch when waking up!
        if (cat.stateTimer > 48) {
          cat.animState = 'knead';
          cat.eyeExpression = 'half_closed_happy';
          if (Math.abs(cat.stateTimer - 52) < 0.12) {
            emitEmote(cat.profile.id, '🐾', '*kneads the cozy cat bed*');
          }
        } else if (cat.stateTimer <= 2.4 && !cat.profile.personalities.includes('ultra_lazy')) {
          cat.animState = 'stretch';
          cat.eyeExpression = 'half_closed_happy';
          if (Math.abs(cat.stateTimer - 2.3) < 0.12) {
            emitEmote(cat.profile.id, '✨', '*big cozy stretch!*');
          }
        } else {
          cat.animState = 'sleep';
          cat.eyeExpression = 'blink';
        }
        if (foodObj && cat.stats.hunger > 46 && cat.stats.stress <= 55) {
          cat.y = 0;
          cat.state = 'EATING';
          cat.stateTimer = 14;
        } else if (cat.stateTimer <= 0 && !cat.profile.personalities.includes('ultra_lazy')) {
          cat.y = 0;
          cat.state = 'WATCHING';
          cat.targetX = cat.x;
          cat.targetZ = cat.z - 1.5;
          cat.stateTimer = 22;
        }
      }
      break;
    }

    case 'MISCHIEF': {
      const prop = mischiefProps.find((p) => p.id === cat.mischiefTargetId && !p.knocked);
      if (!prop) {
        cat.y = 0;
        cat.mischiefTargetId = null;
        cat.state = 'WATCHING';
        cat.targetX = cat.x;
        cat.targetZ = cat.z;
        cat.stateTimer = 20;
        break;
      }

      const approachX = prop.tableX;
      const approachZ = prop.tableZ - 0.85;
      const d = Math.hypot(cat.x - approachX, cat.z - approachZ);
      if (d > 0.55) {
        // Keep full mischievous buildup timer until arriving at the table!
        cat.stateTimer = Math.max(cat.stateTimer, 4.0);
        cat.y = 0;
        moveToward(cat, approachX, approachZ, 1.55, dt);
        cat.animState = 'walk';
      } else {
        // Hop up beside/onto the table edge and deliberately bat the object off!
        cat.y = 0.5;
        cat.facing = prop.tableX >= cat.x ? 1 : -1;
        if (cat.stateTimer > 1.8) {
          cat.animState = 'sit';
          cat.eyeExpression = 'normal';
          if (Math.abs(cat.stateTimer - 3.6) < 0.12) {
            emitEmote(cat.profile.id, '😼', `*eyes the ${prop.label.toLowerCase()} mischievously...*`);
          }
        } else {
          cat.animState = 'play';
          if (cat.stateTimer <= 0.8) {
            prop.knocked = true;
            prop.x = prop.tableX + (Math.random() > 0.5 ? 0.9 : -0.9);
            prop.y = 0.14;
            prop.z = prop.tableZ - 1.35;
            soundEngine.playCrash();
            emitEmote(cat.profile.id, '💥', `*CRASH! knocked the ${prop.label.toLowerCase()} off!*`);
            cat.y = 0;
            cat.mischiefTargetId = null;
            cat.state = 'WATCHING';
            cat.targetX = prop.x + 0.8;
            cat.targetZ = prop.z - 0.8;
            cat.stateTimer = 22;
          }
        }
      }
      break;
    }

    case 'GROOMING_PARTNER': {
      const partner = ctx.allCats.find((c) => c.profile.id === cat.profile.bonded_partner_id);
      const partnerUnavailable =
        !partner ||
        partner.state === 'HELD' ||
        partner.state === 'FLEEING' ||
        partner.state === 'OVERSTIMULATED' ||
        partner.state === 'USING_LITTER' ||
        partner.state === 'STRESSED_DIARRHEA' ||
        partner.state === 'EATING' ||
        partner.state === 'MISCHIEF';
      if (partnerUnavailable) {
        cat.y = 0;
        cat.state = 'WATCHING';
        cat.targetX = cat.x;
        cat.targetZ = cat.z;
        cat.stateTimer = 18;
        break;
      }
      const sideSign = cat.x < partner.x ? -1 : 1;
      const groomSpotX = clamp(partner.x + sideSign * 1.45, -7.2, 7.2);
      const dSpot = Math.hypot(cat.x - groomSpotX, cat.z - partner.z);
      if (dSpot > 0.42) {
        cat.stateTimer = Math.max(cat.stateTimer, 7.5);
        cat.y = 0;
        moveToward(cat, groomSpotX, partner.z, 1.35, dt);
        cat.animState = 'walk';
      } else {
        cat.y = partner.y;
        cat.facing = partner.x >= cat.x ? 1 : -1;
        cat.animState = 'groom';
        cat.eyeExpression = 'blink';
        cat.stats.stress = clamp(cat.stats.stress - 3.0 * dt, 0, 100);
        partner.stats.stress = clamp(partner.stats.stress - 3.8 * dt, 0, 100);
        if (cat.stateTimer <= 0) {
          cat.bondedActionCooldown = 28 + Math.random() * 18;
          cat.state = 'CUDDLING_PARTNER';
          cat.stateTimer = 16;
          emitEmote(cat.profile.id, '💞', `*curls up cuddling ${partner.profile.name}*`);
        }
      }
      break;
    }

    case 'CUDDLING_PARTNER': {
      const partner = ctx.allCats.find((c) => c.profile.id === cat.profile.bonded_partner_id);
      const partnerUnavailable =
        !partner ||
        partner.state === 'HELD' ||
        partner.state === 'FLEEING' ||
        partner.state === 'OVERSTIMULATED' ||
        partner.state === 'USING_LITTER' ||
        partner.state === 'STRESSED_DIARRHEA' ||
        partner.state === 'EATING' ||
        partner.state === 'MISCHIEF';
      if (partnerUnavailable) {
        cat.y = 0;
        cat.state = 'WATCHING';
        cat.targetX = cat.x;
        cat.targetZ = cat.z;
        cat.stateTimer = 18;
        break;
      }
      const sideSign = cat.x < partner.x ? -1 : 1;
      const cuddleSpotX = clamp(partner.x + sideSign * 1.45, -7.2, 7.2);
      const d = Math.hypot(cat.x - partner.x, cat.z - partner.z);
      if (d > 1.75) {
        cat.y = 0;
        moveToward(cat, cuddleSpotX, partner.z, 1.3, dt);
        cat.animState = 'walk';
      } else {
        cat.y = partner.y;
        cat.animState = 'cuddle';
        cat.eyeExpression = 'blink';
        cat.stats.stress = clamp(cat.stats.stress - 3.2 * dt, 0, 100);
        if (cat.stateTimer <= 0) {
          cat.bondedActionCooldown = 30 + Math.random() * 20;
          cat.state = 'WATCHING';
          cat.targetX = cat.x;
          cat.targetZ = cat.z;
          cat.stateTimer = 22;
        }
      }
      break;
    }

    case 'FLEEING': {
      cat.y = 0;
      moveToward(cat, cat.targetX, cat.targetZ, 3.6, dt);
      cat.animState = 'walk';
      cat.eyeExpression = 'wide_scared';
      cat.isPurring = false;
      if (Math.hypot(cat.x - cat.targetX, cat.z - cat.targetZ) < 0.6 || cat.stateTimer <= 0) {
        cat.state = 'HIDING';
        cat.stateTimer = 22;
      }
      break;
    }

    case 'HIDING': {
      cat.y = 0;
      const hideSpot = getHideSpotForCat(cat, ctx.allCats);
      moveToward(cat, hideSpot.x, hideSpot.z, 1.4, dt);
      cat.animState = 'hide';
      cat.eyeExpression = cat.stats.stress > 34 ? 'wide_scared' : 'normal';
      cat.isPurring = false;
      if (
        cat.stateTimer <= 0 &&
        cat.stats.stress < 28 &&
        (player.crouching || distToPlayer > 4.2 || cat.socialBuffActive || cat.stats.trust >= 25)
      ) {
        cat.state = 'WATCHING';
        cat.targetX = clamp(cat.x + (Math.random() - 0.5) * 2.2, -5.5, 5.5);
        cat.targetZ = clamp(cat.z - 2.0, 6.2, 11.2);
        cat.stateTimer = 24;
        emitEmote(cat.profile.id, '👀', '*cautiously steps out to watch*');
      }
      break;
    }

    case 'SLEEPING': {
      if (cat.stats.energy > 86 && cat.stateTimer <= 2.2 && !cat.profile.personalities.includes('ultra_lazy')) {
        cat.animState = 'stretch';
        cat.eyeExpression = 'half_closed_happy';
      } else {
        cat.animState = 'sleep';
        cat.eyeExpression = 'blink';
      }
      cat.vx = 0;
      cat.vz = 0;
      if (cat.stats.energy > 92 && cat.stateTimer <= 0 && !cat.profile.personalities.includes('ultra_lazy')) {
        cat.state = 'WATCHING';
        cat.targetX = cat.x;
        cat.targetZ = cat.z;
        cat.stateTimer = 28;
      }
      if (foodObj && cat.stats.hunger > 48 && cat.stats.stress <= 55) {
        cat.state = 'EATING';
        cat.stateTimer = 14;
      }
      break;
    }

    case 'OVERSTIMULATED': {
      cat.y = 0;
      moveToward(cat, cat.targetX, cat.targetZ, 2.2, dt);
      const d = Math.hypot(cat.x - cat.targetX, cat.z - cat.targetZ);
      cat.animState = d > 0.4 ? 'walk' : cat.brain.isSpicy ? 'hiss' : 'sit';
      cat.eyeExpression = 'wide_scared';
      cat.isPurring = false;
      if (cat.stateTimer <= 0 && cat.stats.overstimulation < 40) {
        cat.state = 'WATCHING';
        cat.targetX = cat.x;
        cat.targetZ = cat.z;
        cat.stateTimer = 20;
      }
      break;
    }

    case 'EATING': {
      cat.y = 0;
      if (!foodObj || cat.stats.stress > 60) {
        if (cat.stats.stress > 60) emitEmote(cat.profile.id, '😰', '*too tense to eat right now*');
        cat.state = 'WATCHING';
        cat.targetX = cat.x;
        cat.targetZ = cat.z;
        cat.stateTimer = 18;
        break;
      }
      const slotIdx = ctx.allCats.findIndex((c) => c.profile.id === cat.profile.id);
      // Sit strictly outside minBowlDist (0.92) so resolveRoomCollisions never deadlocks solo or paired cats!
      const eatOffsetX = ctx.allCats.length > 1 ? (slotIdx % 2 === 0 ? -1.12 : 1.12) : 1.05;
      const eatTargetX = foodObj.x + eatOffsetX;
      const d = Math.hypot(cat.x - eatTargetX, cat.z - foodObj.z);
      const dBowl = Math.hypot(cat.x - foodObj.x, cat.z - foodObj.z);
      if (d > 0.35 && dBowl > 1.32) {
        moveToward(cat, eatTargetX, foodObj.z, 1.5, dt);
      }
      if (d < 0.6 || dBowl <= 1.32) {
        cat.vx = 0;
        cat.vz = 0;
        if (Math.abs(foodObj.x - cat.x) > 0.15) {
          cat.facing = foodObj.x >= cat.x ? 1 : -1;
        }
        cat.animState = 'eat';
        cat.eyeExpression = 'normal';
        const food = FOOD_CATALOG.find((f) => f.id === foodObj.foodId);
        const isFav = food ? cat.profile.favorite_foods.includes(food.id) : false;
        cat.stats.hunger = clamp(cat.stats.hunger - 9 * dt, 0, 100);
        cat.stats.litterNeed = clamp(cat.stats.litterNeed + 2.8 * dt, 0, 100);
        cat.stats.stress = clamp(cat.stats.stress - (food?.stressRelief ?? 5) * 0.25 * dt, 0, 100);
        const socialMealBoost =
          cat.brain.isSocialEater && distToPlayer < 5.0 && player.speed < 0.8 ? 1.65 : 1.0;
        cat.stats.trust = clamp(
          cat.stats.trust + (isFav ? 0.65 : 0.35) * trustMult * socialMealBoost * dt,
          0,
          100
        );
        if (socialMealBoost > 1.0 && Math.random() < 0.14 * dt) {
          emitEmote(cat.profile.id, '💛', '*loves having company at mealtime!*');
        }
        if (cat.stats.hunger < 14 || cat.stateTimer <= 0) {
          // Don't empty the bowl out from under a bonded partner who is still eating!
          const partnerStillEating = ctx.allCats.some(
            (other) =>
              other.profile.id !== cat.profile.id &&
              other.state === 'EATING' &&
              other.stats.hunger >= 18
          );
          if (!partnerStillEating) {
            foodObj.active = false;
          }
          emitEmote(
            cat.profile.id,
            food?.catnipEffect ? '✨' : '🐾',
            food?.catnipEffect
              ? '*catnip bliss! rolls happily*'
              : isFav
                ? '*finishes happily, licks lips*'
                : '*finishes eating*'
          );
          cat.state = 'WATCHING';
          cat.targetX = cat.x;
          cat.targetZ = cat.z;
          cat.stateTimer = 22;
        }
      } else {
        cat.animState = 'walk';
      }
      break;
    }

    case 'PLAYING': {
      cat.y = 0;

      // If the player is actively waving a hand wand/laser, let applyWandWave own movement & pose
      // cleanly without 10Hz AI ticks fighting or flickering the animation!
      if (ctx.activeHandToy) {
        if (cat.brain.isWobblyCH) {
          cat.wobblePhase += dt * 11;
        }
        if (cat.stateTimer <= 0) {
          cat.state = 'WATCHING';
          cat.targetX = cat.x;
          cat.targetZ = cat.z;
          cat.stateTimer = 18;
        }
        break;
      }

      if (puzzleObj && Math.hypot(cat.x - puzzleObj.x, cat.z - puzzleObj.z) < 6.0) {
        const slot = getPlaySlotAround(puzzleObj.x, puzzleObj.z, cat, ctx.allCats, 1.05);
        const dSlot = Math.hypot(cat.x - slot.x, cat.z - slot.z);
        if (dSlot > 0.35) {
          moveToward(cat, slot.x, slot.z, 1.45, dt);
        }
        if (Math.hypot(cat.x - puzzleObj.x, cat.z - puzzleObj.z) < 1.35) {
          if (Math.abs(puzzleObj.x - cat.x) > 0.25) {
            cat.facing = puzzleObj.x >= cat.x ? 1 : -1;
          }
          cat.animState = 'play';
          const smartEnough =
            cat.brain.intelligence >= 7 ||
            cat.profile.favorite_toys.includes('leaf_puzzle') ||
            cat.profile.favorite_toys.includes('treat_maze');
          if (smartEnough) {
            cat.puzzleProgress += 18 * dt;
            if (cat.puzzleProgress >= 100) {
              cat.puzzleProgress = 0;
              puzzleObj.active = false;
              cat.stats.trust = clamp(cat.stats.trust + 7.5 * trustMult, 0, 100);
              cat.stats.stress = clamp(cat.stats.stress - 10, 0, 100);
              soundEngine.playChime();
              emitEmote(
                cat.profile.id,
                '✨',
                puzzleObj.kind === 'treat_maze' ? '*solved the treat maze!*' : '*solved the leaf puzzle!*'
              );
              cat.state = 'WATCHING';
              cat.targetX = cat.x;
              cat.targetZ = cat.z;
              cat.stateTimer = 18;
            }
          } else {
            cat.puzzleProgress += 26 * dt;
            if (cat.puzzleProgress >= 65) {
              cat.puzzleProgress = 0;
              emitEmote(cat.profile.id, '❓', '*bats confusedly & loses interest*');
              cat.state = 'WATCHING';
              cat.targetX = cat.x;
              cat.targetZ = cat.z;
              cat.stateTimer = 22;
            }
          }
        } else {
          cat.animState = 'walk';
        }
        break;
      }

      if (ballObj && cat.brain.playDrive > 0.55) {
        const ballMoving = Math.hypot(ballObj.vx ?? 0, ballObj.vz ?? 0) > 0.35;
        const dBall = Math.hypot(cat.x - ballObj.x, cat.z - ballObj.z);
        if (!ballMoving && dBall > 2.2 && cat.stateTimer < 3.0) {
          cat.state = 'WATCHING';
          cat.targetX = cat.x;
          cat.targetZ = cat.z;
          cat.stateTimer = 20;
          break;
        }
        const slot = getPlaySlotAround(ballObj.x, ballObj.z, cat, ctx.allCats, 1.0);
        const dSlot = Math.hypot(cat.x - slot.x, cat.z - slot.z);
        if (dSlot > 0.32) {
          moveToward(cat, slot.x, slot.z, 2.35 * Math.min(1.22, cat.brain.playDrive), dt);
        } else if (Math.abs(ballObj.x - cat.x) > 0.25) {
          cat.facing = ballObj.x >= cat.x ? 1 : -1;
        }
        cat.animState = dBall < 1.35 ? 'play' : dBall < 2.9 ? 'pounce' : 'walk';
        if (dBall < 1.2 && Math.hypot(ballObj.vx ?? 0, ballObj.vz ?? 0) < 1.6) {
          // Bat the ball cleanly away from the cat (no chaotic jitter!)
          const awayX = ballObj.x - cat.x;
          const awayZ = ballObj.z - cat.z;
          const awayLen = Math.hypot(awayX, awayZ) || 1;
          const spread = (Math.random() - 0.5) * 1.4;
          ballObj.vx = clamp((awayX / awayLen) * 3.2 + spread, -4.2, 4.2);
          ballObj.vz = clamp((awayZ / awayLen) * 2.6 + (Math.random() - 0.5) * 1.2, -3.5, 3.5);
          cat.stats.trust = clamp(cat.stats.trust + 1.1 * trustMult, 0, 100);
          emitEmote(
            cat.profile.id,
            '✨',
            ballObj.kind === 'catnip_mouse' ? '*kicks the catnip mouse!*' : '*bats the ball!*'
          );
        }
        if (cat.stateTimer <= 0 || cat.stats.energy < 22) {
          cat.state = 'WATCHING';
          cat.targetX = cat.x;
          cat.targetZ = cat.z;
          cat.stateTimer = 22;
        }
        break;
      }

      if (tunnelObj && Math.hypot(cat.x - tunnelObj.x, cat.z - tunnelObj.z) < 5.0) {
        const slot = getPlaySlotAround(tunnelObj.x, tunnelObj.z, cat, ctx.allCats, 0.95);
        moveToward(cat, slot.x, slot.z, 1.8, dt);
        const dtun = Math.hypot(cat.x - tunnelObj.x, cat.z - tunnelObj.z);
        cat.animState = dtun < 1.15 ? 'hide' : 'walk';
        if (dtun < 1.15 && Math.random() < 0.35 * dt) {
          emitEmote(cat.profile.id, '👀', '*peeks playfully from tunnel!*');
        }
        if (cat.stateTimer <= 0) {
          cat.state = 'WATCHING';
          cat.targetX = cat.x;
          cat.targetZ = cat.z;
          cat.stateTimer = 20;
        }
        break;
      }

      cat.animState = 'play';
      if (cat.brain.isWobblyCH) {
        cat.wobblePhase += dt * 12;
        if (Math.random() < 0.16 * dt) {
          cat.stats.trust = clamp(cat.stats.trust + 0.9 * trustMult, 0, 100);
          cat.stats.stress = clamp(cat.stats.stress - 4, 0, 100);
          emitEmote(cat.profile.id, '✨', '*adorable CH wobble tumble — pops right back up!*');
        }
      }
      if (cat.stateTimer <= 0) {
        cat.state = 'WATCHING';
        cat.targetX = cat.x;
        cat.targetZ = cat.z;
        cat.stateTimer = 20;
      }
      break;
    }

    case 'LEADING': {
      cat.y = 0;
      moveToward(cat, cat.targetX, cat.targetZ, 1.5, dt);
      const d = Math.hypot(cat.x - cat.targetX, cat.z - cat.targetZ);
      cat.animState = d > 0.45 ? 'walk' : 'sit';
      cat.eyeExpression = 'half_closed_happy';
      if (d <= 0.45 || cat.stateTimer <= 0) {
        if (cat.stats.trust >= 80 && cat.profile.liked_pet_zones.includes('belly_high_trust')) {
          cat.animState = 'belly_up';
          emitEmote(cat.profile.id, '❤️', '*rolls over, showing belly*');
        }
        cat.state = 'INTERACTING';
        cat.targetX = cat.x;
        cat.targetZ = cat.z;
        cat.stateTimer = 16;
      }
      break;
    }

    case 'APPROACHING': {
      cat.y = 0;
      const desiredX = clamp(cat.targetX, -8.2, 8.2);
      const desiredZ = clamp(cat.targetZ, 3.0, 13.0);
      moveToward(cat, desiredX, desiredZ, cat.jealousyActive ? 2.4 : 1.45, dt);
      const d = Math.hypot(cat.x - desiredX, cat.z - desiredZ);
      cat.animState = d > 0.5 ? 'walk' : 'sit';
      cat.eyeExpression = cat.stats.trust > 45 ? 'half_closed_happy' : 'normal';
      if (d <= 0.5 || cat.stateTimer <= 0) {
        cat.jealousyActive = false;
        cat.state = 'INTERACTING';
        cat.targetX = cat.x;
        cat.targetZ = cat.z;
        cat.stateTimer = 18;
      }
      break;
    }

    case 'INTERACTING': {
      if (cat.stats.trust >= 80 && cat.profile.liked_pet_zones.includes('belly_high_trust') && cat.isBeingPetted) {
        cat.animState = 'belly_up';
      } else if (cat.isBeingPetted && cat.isPurring && cat.profile.personalities.includes('kneading_baker')) {
        cat.animState = 'knead';
      } else if (cat.isBeingPetted && cat.isPurring) {
        cat.animState = 'purr_lean';
      } else if (!cat.isBeingPetted && cat.stats.stress < 24 && cat.stats.trust >= 30) {
        cat.animState = 'loaf';
      } else {
        cat.animState = 'sit';
      }
      cat.eyeExpression = cat.isPurring ? 'half_closed_happy' : 'normal';
      if (!cat.isBeingPetted && cat.stateTimer <= 0) {
        if (cat.brain.isTrillLeader && cat.stats.trust >= 65 && Math.random() < 0.35) {
          cat.state = 'LEADING';
          cat.targetX = puzzleObj ? puzzleObj.x : ROOM_LANDMARKS.bedRight.x - 1.5;
          cat.targetZ = puzzleObj ? puzzleObj.z : ROOM_LANDMARKS.bedRight.z - 2.0;
          cat.stateTimer = 7.0;
          soundEngine.playTrill({
            sizeScale: cat.profile.visual_config.size_scale,
            seed: cat.profile.id,
          });
          emitEmote(cat.profile.id, '🎵', '*soft trill — glances toward spot*');
        } else {
          cat.state = 'WATCHING';
          cat.targetX = cat.x;
          cat.targetZ = cat.z;
          cat.stateTimer = 24;
        }
      }
      break;
    }

    case 'WATCHING':
    default: {
      // Priority 1: Natural Litter Box trip when litterNeed is high!
      if (cat.stats.litterNeed >= 78 && cat.stats.stress < 75) {
        cat.y = 0;
        cat.state = 'USING_LITTER';
        cat.targetX = ROOM_LANDMARKS.litterTray.x;
        cat.targetZ = ROOM_LANDMARKS.litterTray.z;
        cat.stateTimer = 6.8;
        break;
      }

      // Priority 2: Food bowl
      if (foodObj && cat.stats.stress <= 55 && (cat.stats.hunger > 20 || cat.profile.favorite_foods.includes(foodObj.foodId!))) {
        cat.y = 0;
        cat.state = 'EATING';
        cat.stateTimer = 14;
        break;
      }

      // Priority 3: Interactive puzzles / rolling toys / crinkle tunnel
      if (puzzleObj && (cat.brain.intelligence >= 6 || Math.random() < 0.12 * dt)) {
        cat.y = 0;
        cat.state = 'PLAYING';
        cat.targetX = puzzleObj.x;
        cat.targetZ = puzzleObj.z;
        cat.stateTimer = 12;
        break;
      }
      if (
        ballObj &&
        (Math.hypot(ballObj.vx ?? 0, ballObj.vz ?? 0) > 0.35 || ballObj.kind === 'catnip_mouse') &&
        cat.brain.playDrive > 0.6 &&
        cat.stats.energy > 28
      ) {
        cat.y = 0;
        cat.state = 'PLAYING';
        cat.targetX = ballObj.x;
        cat.targetZ = ballObj.z;
        cat.stateTimer = 8;
        break;
      }
      if (tunnelObj && Math.random() < 0.08 * dt) {
        cat.y = 0;
        cat.state = 'PLAYING';
        cat.targetX = tunnelObj.x;
        cat.targetZ = tunnelObj.z;
        cat.stateTimer = 9;
        break;
      }

      const dTarget = Math.hypot(cat.x - cat.targetX, cat.z - cat.targetZ);
      if (dTarget > 0.4) {
        cat.y = 0;
        moveToward(cat, cat.targetX, cat.targetZ, 1.35, dt);
        cat.animState = 'walk';
      } else {
        cat.vx = 0;
        cat.vz = 0;
        if (cat.stats.energy < 28) {
          cat.animState = 'sleep';
        } else if (
          cat.stats.stress < 22 &&
          (cat.stats.trust >= 25 || cat.profile.personalities.includes('calm_observer') || cat.profile.personalities.includes('nap_champion'))
        ) {
          cat.animState = 'loaf';
        } else {
          cat.animState = 'sit';
        }
        cat.facing = player.x >= cat.x ? 1 : -1;
      }

      if (cat.stateTimer <= 0) {
        const standingProps = mischiefProps.filter((p) => !p.knocked);
        const warmth = cat.brain.approachBias + cat.stats.trust / 90;

        // Autonomous Cat Tree / Coffee Table Jumping & Perching!
        if (
          cat.stats.stress < 45 &&
          cat.stats.energy > 32 &&
          !cat.brain.isWobblyCH &&
          Math.random() < (cat.brain.isWindowLover ? 0.52 : 0.34)
        ) {
          const pref: PerchId[] = cat.brain.isWindowLover
            ? ['table_top', 'cat_tree_top', 'cat_tree_mid', 'cat_tree_cubby']
            : cat.brain.startleRadius > 3.4
              ? ['cat_tree_cubby', 'cat_tree_top', 'cat_tree_mid', 'table_top']
              : ['cat_tree_top', 'table_top', 'cat_tree_mid', 'cat_tree_cubby'];
          const perch = pickAvailablePerch(cat, ctx.allCats, pref);
          if (perch) {
            beginRealisticClimb(cat, perch.id, 'ON_PERCH');
            cat.stateTimer = 28 + Math.random() * 18;
            break;
          }
        }

        // Autonomous Cat Bed nap (picks an UNOCCUPIED bed so cats never sleep on top of each other!)
        if (
          cat.stats.energy < 46 ||
          (cat.brain.isSeniorGentle && Math.random() < 0.55) ||
          (cat.profile.personalities.includes('ultra_lazy') && Math.random() < 0.7)
        ) {
          const bed = pickAvailableBed(cat, ctx.allCats);
          if (bed) {
            cat.state = 'ON_CAT_BED';
            cat.targetX = bed.x;
            cat.targetZ = bed.z;
            cat.stateTimer = 55;
          } else {
            cat.state = 'SLEEPING';
            cat.targetX = clamp(cat.x, -5.5, 5.5);
            cat.targetZ = clamp(cat.z, 5.2, 9.6);
            cat.stateTimer = 42;
          }
        }
        // Window & catio lovers periodically stroll to the sunny back window
        else if (cat.brain.isWindowLover && Math.random() < 0.36) {
          cat.targetX = ROOM_LANDMARKS.windowSpot.x + (Math.random() - 0.5) * 2.2;
          cat.targetZ = ROOM_LANDMARKS.windowSpot.z - 0.4;
          cat.stateTimer = 26;
          cat.stats.stress = clamp(cat.stats.stress - 5, 0, 100);
          emitEmote(cat.profile.id, '☀️', '*gazes happily out the sunny window*');
        }
        // Autonomous Mischief (knock mug / plant / yarn off the table!)
        else if (
          standingProps.length > 0 &&
          cat.stats.stress < 42 &&
          cat.stats.energy > 35 &&
          Math.random() < cat.brain.mischiefDrive * 0.48
        ) {
          const pick = standingProps[Math.floor(Math.random() * standingProps.length)];
          cat.mischiefTargetId = pick.id;
          cat.state = 'MISCHIEF';
          cat.stateTimer = 4.2;
        }
        // Calm approach when friendly/trusting
        else if (warmth > 0.55 && distToPlayer > 3.4 && cat.stats.stress < 32 && Math.random() < 0.4) {
          cat.state = 'APPROACHING';
          cat.targetX = clamp(player.x + (Math.random() - 0.5) * 1.4, -7.5, 7.5);
          cat.targetZ = clamp(player.z + 3.0, 3.5, 12.0);
          cat.stateTimer = 7.0;
        } else if (Math.random() < 0.25) {
          // Occasional calm wander or hop onto an unoccupied cat bed
          const freeBed = Math.random() < 0.45 ? pickAvailableBed(cat, ctx.allCats) : null;
          if (freeBed) {
            cat.state = 'ON_CAT_BED';
            cat.targetX = freeBed.x;
            cat.targetZ = freeBed.z;
            cat.stateTimer = 50;
          } else {
            cat.targetX = clamp(cat.x + (Math.random() - 0.5) * 3.0, -6.6, 6.6);
            cat.targetZ = clamp(cat.z + (Math.random() - 0.5) * 2.4, 5.0, 10.2);
            cat.stateTimer = 22 + Math.random() * 16;
          }
        } else {
          // Stay right where they are — realistic stillness!
          cat.stateTimer = 20 + Math.random() * 18;
        }
      }
      break;
    }
  }
}

function moveToward(
  cat: CatRuntimeEntity,
  tx: number,
  tz: number,
  speed: number,
  dt: number
): void {
  const dx = tx - cat.x;
  const dz = tz - cat.z;
  const dist = Math.hypot(dx, dz);
  if (dist < 0.05) {
    cat.vx = 0;
    cat.vz = 0;
    return;
  }
  const step = Math.min(dist, speed * dt);
  cat.vx = (dx / dist) * speed;
  cat.vz = (dz / dist) * speed;
  cat.x = clamp(cat.x + (dx / dist) * step, -7.6, 7.6);
  cat.z = clamp(cat.z + (dz / dist) * step, 2.6, 10.1);
  if (cat.brain.isWobblyCH) {
    cat.wobblePhase += dt * 11.5;
  }
  if (Math.abs(dx) > 0.28) {
    cat.facing = dx >= 0 ? 1 : -1;
  }
}

export function applyPetGesture(
  cat: CatRuntimeEntity,
  zone: PetZone,
  gesture: 'STROKE' | 'SCRATCH',
  dt: number,
  emitEmote: (catId: string, symbol: string, caption?: string) => void
): void {
  if (cat.state === 'FLEEING' || cat.state === 'STRESSED_DIARRHEA') return;
  if (cat.state === 'USING_LITTER') {
    if (Math.random() < 1.2 * dt) {
      emitEmote(cat.profile.id, '🐾', '*give them privacy in the litter box!*');
    }
    return;
  }
  if (cat.state === 'OVERSTIMULATED') {
    cat.isBeingPetted = false;
    cat.isPurring = false;
    if (Math.random() < 1.4 * dt) {
      emitEmote(cat.profile.id, '〰️', '*needs a moment of personal space*');
    }
    return;
  }

  // Visually impaired cats startle gently if touched without calling softly (Space) first!
  if (
    cat.brain.isVisuallyImpaired &&
    cat.stats.trust < 55 &&
    !cat.isBeingPetted &&
    Date.now() > (cat.heardVoiceUntil ?? 0)
  ) {
    cat.stats.stress = clamp(cat.stats.stress + 8 * dt, 0, 100);
    cat.eyeExpression = 'wide_scared';
    if (Math.random() < 2.0 * dt) {
      emitEmote(cat.profile.id, '🔊', '*startled — press Space to call gently first!*');
    }
    return;
  }

  const needsWarmup =
    cat.state === 'HIDING' ||
    cat.stats.stress > 42 ||
    (cat.brain.startleRadius > 3.6 && cat.stats.trust < 14 && cat.brain.approachBias < 0);

  if (needsWarmup) {
    cat.isBeingPetted = false;
    cat.isPurring = false;
    cat.stats.stress = clamp(cat.stats.stress + 12 * dt, 0, 100);
    cat.stats.trust = clamp(cat.stats.trust - 1.2 * dt, 0, 100);
    cat.eyeExpression = 'wide_scared';
    if (Math.random() < 1.5 * dt) {
      emitEmote(cat.profile.id, '👀', '*pulls back — crouch & give them time first*');
    }
    return;
  }

  const keepElevation = cat.state === 'ON_CAT_BED' || cat.state === 'HELD';
  if (!keepElevation) cat.y = 0;
  cat.isBeingPetted = true;
  cat.pettedDuration += dt;
  if (cat.state !== 'HELD' && cat.state !== 'ON_CAT_BED') {
    cat.state = 'INTERACTING';
    cat.stateTimer = 14;
  }

  const trustMult = cat.brain.trustGainMult * (cat.socialBuffActive ? 1.35 : 1.0);
  const deepTrustUnlocked = cat.stats.trust >= (cat.profile.trust_thresholds?.deep ?? 80);

  let zoneLiked = cat.profile.liked_pet_zones.includes(zone);
  let zoneDisliked = cat.profile.disliked_pet_zones.includes(zone);
  if (zone === 'belly') {
    if (cat.profile.liked_pet_zones.includes('belly_high_trust')) {
      if (deepTrustUnlocked) {
        zoneLiked = true;
        zoneDisliked = false;
      } else {
        zoneDisliked = true;
      }
    }
    if (cat.profile.disliked_pet_zones.includes('belly_low_trust') && !deepTrustUnlocked) {
      zoneDisliked = true;
    }
  }

  const isChinOrEars = zone === 'chin' || zone === 'ears' || zone === 'head';
  const isBackOrBelly = zone === 'back' || zone === 'belly';

  let trustDelta = 1.15 * trustMult * dt;
  let overstimDelta = 6.5 * cat.brain.overstimRate * dt;

  if (gesture === 'STROKE') {
    cat.stats.stress = clamp(cat.stats.stress - 3.8 * dt, 0, 100);
    overstimDelta *= 0.65;
    if (
      cat.profile.personalities.includes('deep_stroke_lover') ||
      cat.brain.startleRadius > 3.5 ||
      cat.brain.isSeniorGentle
    ) {
      trustDelta *= 1.35;
    }
  } else {
    if (isChinOrEars) {
      trustDelta *= 1.45;
      overstimDelta *= 0.78;
    } else if (isBackOrBelly) {
      overstimDelta *= 1.75;
    }
  }

  if (zoneLiked) {
    trustDelta *= 1.25;
    overstimDelta *= 0.82;
  }
  if (zoneDisliked) {
    trustDelta = -2.4 * dt;
    overstimDelta *= 2.5;
    cat.stats.stress = clamp(cat.stats.stress + 11 * dt, 0, 100);
    cat.isPurring = false;
  }

  cat.stats.trust = clamp(cat.stats.trust + trustDelta, 0, 100);
  cat.stats.overstimulation = clamp(cat.stats.overstimulation + overstimDelta, 0, 100);

  const isEasyPurrer =
    cat.profile.personalities.includes('calming_purrer') ||
    cat.profile.personalities.includes('instant_trust') ||
    cat.profile.personalities.includes('affection_sponge');
  const minPurrDuration = isEasyPurrer ? 2.0 : 3.5;
  const minPurrTrust = isEasyPurrer ? 16 : 36;

  if (
    trustDelta > 0 &&
    !zoneDisliked &&
    cat.pettedDuration >= minPurrDuration &&
    cat.stats.trust >= minPurrTrust &&
    cat.stats.stress < 24 &&
    cat.stats.overstimulation < 55
  ) {
    const justStartedPurring = !cat.isPurring;
    cat.isPurring = true;
    cat.eyeExpression = 'half_closed_happy';
    if (zone === 'belly' && deepTrustUnlocked) {
      cat.animState = 'belly_up';
    }
    if (justStartedPurring || Math.random() < 0.35 * dt) {
      soundEngine.playPurr({
        sizeScale: cat.profile.visual_config.size_scale,
        seed: cat.profile.id,
      });
      if (!justStartedPurring && cat.brain.isHappyDrooler && Math.random() < 0.48) {
        emitEmote(cat.profile.id, '💧', '*happy purr-drool!*');
      } else {
        emitEmote(
          cat.profile.id,
          '❤️',
          justStartedPurring
            ? '*begins to purr softly...*'
            : gesture === 'SCRATCH' && isChinOrEars
              ? '*leans into chin scritches*'
              : '*quiet purr*'
        );
      }
    }
  } else if (trustDelta > 0 && !zoneDisliked && cat.stats.overstimulation < 55) {
    cat.isPurring = false;
    cat.eyeExpression = 'normal';
    if (Math.random() < 0.24 * dt) {
      soundEngine.playMeow(false, {
        sizeScale: cat.profile.visual_config.size_scale,
        seed: cat.profile.id,
        mood: 'greeting',
      });
      emitEmote(cat.profile.id, '🎵', '*happy meow*');
    } else if (Math.random() < 0.3 * dt) {
      emitEmote(
        cat.profile.id,
        '🐾',
        cat.stats.trust < 15 ? '*stays still, testing your hand*' : '*relaxes slightly*'
      );
    }
  }

  const warningThreshold = cat.brain.hasAnxietyMeds ? 48 : 65;
  if (cat.stats.overstimulation >= warningThreshold && !cat.tailFlickWarning) {
    cat.tailFlickWarning = true;
    cat.isPurring = false;
    emitEmote(
      cat.profile.id,
      '〰️',
      cat.brain.hasAnxietyMeds
        ? '*tail flicks — needs a gentle pause for personal space*'
        : '*tail flicks — getting overstimulated*'
    );
  }

  if (cat.stats.overstimulation >= 96) {
    cat.isBeingPetted = false;
    cat.isPurring = false;
    cat.y = 0;
    cat.state = 'OVERSTIMULATED';
    cat.targetX = clamp(cat.x + (cat.x >= 0 ? -3.0 : 3.0), -7.5, 7.5);
    cat.targetZ = clamp(cat.z + 2.2, 5.5, 13.0);
    cat.stateTimer = 5.0;

    if (cat.brain.isPlayBitey) {
      soundEngine.playMeow(false, {
        sizeScale: cat.profile.visual_config.size_scale,
        seed: cat.profile.id,
        mood: 'playful',
      });
      emitEmote(cat.profile.id, '💢', '*cheeky play-nip!*');
    } else if (cat.brain.isSpicy || cat.brain.aggressionBias > 0.6) {
      soundEngine.playHiss({
        sizeScale: cat.profile.visual_config.size_scale,
        seed: cat.profile.id,
      });
      cat.stats.trust = clamp(cat.stats.trust - 4.5, 0, 100);
      emitEmote(cat.profile.id, '💢', '*HISS! swats hand away*');
    } else if (cat.brain.isAbruptBoundary) {
      emitEmote(cat.profile.id, '🐾', '*walks away abruptly — done being petted*');
    } else {
      emitEmote(cat.profile.id, '💨', '*steps away for personal space*');
    }
  }
}

export function applyFastDartReaction(
  cat: CatRuntimeEntity,
  emitEmote: (catId: string, symbol: string, caption?: string) => void
): void {
  if (
    cat.state === 'HELD' ||
    cat.state === 'STRESSED_DIARRHEA' ||
    cat.state === 'USING_LITTER' ||
    cat.state === 'FLEEING' ||
    cat.state === 'HIDING'
  ) {
    return;
  }
  if (cat.brain.startleRadius < 2.3 || cat.stats.trust > 75) return;
  cat.stats.stress = clamp(cat.stats.stress + 16, 0, 100);
  cat.stats.trust = clamp(cat.stats.trust - 3.0, 0, 100);
  cat.isPurring = false;
  cat.y = 0;
  cat.state = 'FLEEING';
  cat.targetX = ROOM_LANDMARKS.hideTable.x;
  cat.targetZ = ROOM_LANDMARKS.hideTable.z;
  cat.stateTimer = 4.0;
  cat.eyeExpression = 'wide_scared';
  emitEmote(cat.profile.id, '❗', '*flinches back from fast hand!*');
}

export function evaluatePickupAttempt(
  cat: CatRuntimeEntity,
  emitEmote: (catId: string, symbol: string, caption?: string) => void
): boolean {
  if (
    cat.state === 'HELD' ||
    cat.state === 'STRESSED_DIARRHEA' ||
    cat.state === 'USING_LITTER' ||
    cat.state === 'FLEEING'
  ) {
    return false;
  }
  if (cat.state === 'OVERSTIMULATED') {
    emitEmote(cat.profile.id, '〰️', '*too overstimulated to be held right now*');
    return false;
  }
  const hatesPickup = cat.profile.personalities.includes('pickup_hater');
  const comfortScore =
    cat.brain.pickupTolerance * 45 +
    cat.stats.trust * 0.65 +
    (cat.stats.health - 50) * 0.2 -
    cat.stats.stress * 0.55 -
    (hatesPickup ? 35 : 0);

  if ((!hatesPickup || cat.stats.trust >= 78) && (comfortScore >= 52 || cat.brain.isFloppyPickup)) {
    cat.state = 'HELD';
    cat.y = 1.6;
    soundEngine.playMeow(false, {
      sizeScale: cat.profile.visual_config.size_scale,
      seed: cat.profile.id,
      mood: 'greeting',
    });
    emitEmote(
      cat.profile.id,
      '🐾',
      cat.brain.isFloppyPickup ? '*goes limp & heavy in your arms*' : '*allows you to lift them*'
    );
    return true;
  }

  cat.stats.stress = clamp(cat.stats.stress + 20, 0, 100);
  cat.stats.trust = clamp(cat.stats.trust - 5, 0, 100);
  cat.isPurring = false;
  cat.y = 0;
  cat.state = 'FLEEING';
  cat.targetX = ROOM_LANDMARKS.hideTable.x;
  cat.targetZ = ROOM_LANDMARKS.hideTable.z;
  cat.stateTimer = 4.0;
  if (cat.brain.aggressionBias > 0.35) {
    soundEngine.playHiss({
      sizeScale: cat.profile.visual_config.size_scale,
      seed: cat.profile.id,
    });
    emitEmote(cat.profile.id, '💢', '*squirms & protests pickup!*');
  } else {
    soundEngine.playMeow(false, {
      sizeScale: cat.profile.visual_config.size_scale,
      seed: cat.profile.id,
      mood: 'upset',
    });
    emitEmote(cat.profile.id, '💨', '*wiggles down — not ready to be held*');
  }
  return false;
}

export function applyHandFeed(
  cat: CatRuntimeEntity,
  foodId: FoodId,
  emitEmote: (catId: string, symbol: string, caption?: string) => void
): boolean {
  if (
    cat.state === 'STRESSED_DIARRHEA' ||
    cat.state === 'USING_LITTER' ||
    cat.state === 'FLEEING'
  ) {
    emitEmote(cat.profile.id, '🐾', '*busy right now — try setting food in the bowl*');
    return false;
  }
  if (cat.stats.stress > 60) {
    emitEmote(cat.profile.id, '😰', '*too stressed to eat right now*');
    return false;
  }
  const food = FOOD_CATALOG.find((f) => f.id === foodId);
  if (!food) return false;

  const isFav = cat.profile.favorite_foods.includes(foodId);
  const trustMult = cat.brain.trustGainMult * (cat.socialBuffActive ? 1.35 : 1.0);
  cat.stats.hunger = clamp(cat.stats.hunger - food.hungerRestore, 0, 100);
  cat.stats.litterNeed = clamp(cat.stats.litterNeed + 12, 0, 100);
  cat.stats.stress = clamp(
    cat.stats.stress -
      food.stressRelief *
        0.7 *
        (cat.brain.stressGiSensitive && (foodId === 'calming_kibble' || foodId === 'goat_milk') ? 1.7 : 1.0),
    0,
    100
  );
  cat.stats.trust = clamp(
    cat.stats.trust + (isFav ? 4.5 : 2.2) * trustMult,
    0,
    100
  );
  cat.mischiefTargetId = null;
  if (cat.state !== 'HELD' && cat.state !== 'ON_CAT_BED') {
    cat.y = 0;
    cat.state = 'INTERACTING';
    cat.stateTimer = 6.0;
  }
  cat.animState = food.catnipEffect ? 'belly_up' : 'eat';
  cat.eyeExpression = food.catnipEffect ? 'half_closed_happy' : 'normal';
  soundEngine.playEatCrunch(foodId === 'wet_pate' || foodId === 'tuna_puree' || foodId === 'goat_milk');
  if (isFav || food.catnipEffect) {
    soundEngine.playMeow(false, {
      sizeScale: cat.profile.visual_config.size_scale,
      seed: cat.profile.id,
      mood: food.catnipEffect ? 'playful' : 'greeting',
    });
  }
  emitEmote(
    cat.profile.id,
    food.catnipEffect ? '✨' : '🐾',
    food.catnipEffect
      ? '*catnip bliss! rolls happily*'
      : isFav
        ? `*eats ${food.shortName} eagerly*`
        : `*cautiously nibbles ${food.shortName}*`
  );
  return true;
}

export function triggerSnapCall(
  cats: CatRuntimeEntity[],
  player: PlayerRoomState,
  emitEmote: (catId: string, symbol: string, caption?: string) => void
): void {
  soundEngine.playSnap();
  for (const cat of cats) {
    if (cat.state === 'HELD' || cat.state === 'STRESSED_DIARRHEA' || cat.state === 'USING_LITTER') continue;
    const dist = Math.hypot(cat.x - player.x, cat.z - player.z);
    if (cat.brain.isDeaf) {
      if (dist < 5.2) {
        cat.y = 0;
        cat.state = 'APPROACHING';
        cat.targetX = clamp(player.x + (Math.random() - 0.5) * 1.2, -7.5, 7.5);
        cat.targetZ = clamp(player.z + 2.8, 3.0, 13.0);
        cat.stateTimer = 7.0;
        emitEmote(cat.profile.id, '👀', '*spots your wave & trots over*');
      }
      continue;
    }
    if (cat.brain.isVisuallyImpaired) {
      cat.heardVoiceUntil = Date.now() + 18_000;
      cat.stats.stress = clamp(cat.stats.stress - 6, 0, 100);
      cat.facing = player.x >= cat.x ? 1 : -1;
      soundEngine.playMeow(false, {
        sizeScale: cat.profile.visual_config.size_scale,
        seed: cat.profile.id,
        mood: 'greeting',
      });
      emitEmote(cat.profile.id, '🎵', '*hears your gentle voice & turns toward you*');
      if (cat.stats.trust >= 25 || cat.brain.approachBias > 0.2) {
        cat.y = 0;
        cat.state = 'APPROACHING';
        cat.targetX = clamp(player.x, -7.5, 7.5);
        cat.targetZ = clamp(player.z + 2.8, 3.0, 13.0);
        cat.stateTimer = 7.0;
      }
      continue;
    }
    if (cat.brain.isSnapResponder || cat.stats.trust >= 45 || cat.brain.approachBias > 0.5) {
      cat.y = 0;
      cat.state = 'APPROACHING';
      cat.targetX = clamp(player.x + (Math.random() - 0.5) * 1.2, -7.5, 7.5);
      cat.targetZ = clamp(player.z + 2.8, 3.0, 13.0);
      cat.stateTimer = 7.0;
      soundEngine.playMeow(cat.brain.vocalKey >= 7, {
        sizeScale: cat.profile.visual_config.size_scale,
        seed: cat.profile.id,
        mood: 'greeting',
      });
      emitEmote(cat.profile.id, '🎵', '*perks up & walks over*');
    } else if (cat.state === 'HIDING' && player.crouching) {
      cat.stateTimer = Math.min(cat.stateTimer, 4.0);
      emitEmote(cat.profile.id, '👀', '*ears twitch toward sound*');
    }
  }
}

export function applyWandWave(
  cats: CatRuntimeEntity[],
  wandX: number,
  wandZ: number,
  wandSpeed: number,
  dt: number,
  emitEmote: (catId: string, symbol: string, caption?: string) => void,
  toyKind: 'wand' | 'laser' = 'wand',
  wandY = 0
): void {
  for (const cat of cats) {
    if (
      cat.state === 'HELD' ||
      cat.state === 'JUMPING' ||
      cat.state === 'CLIMBING' ||
      cat.state === 'STRESSED_DIARRHEA' ||
      cat.state === 'USING_LITTER' ||
      cat.state === 'OVERSTIMULATED' ||
      cat.state === 'FLEEING' ||
      cat.stats.stress > 65
    ) {
      continue;
    }
    const dist = Math.hypot(cat.x - wandX, cat.z - wandZ);
    if (dist > 7.8) continue;

    if (cat.profile.personalities.includes('ultra_lazy') && wandSpeed > 1.2) {
      if (Math.random() < 0.25 * dt) {
        emitEmote(cat.profile.id, '💤', '*ignores it lazily*');
      }
      continue;
    }

    if (cat.brain.playDrive > 0.5 && cat.stats.energy > 15) {
      // If the player waves the wand directly above a playful cat, it does a compact, realistic vertical hop!
      if (
        wandY >= 1.15 &&
        wandY <= 2.9 &&
        dist < 1.75 &&
        (cat.jumpCooldown ?? 0) <= 0 &&
        !cat.perchId &&
        cat.stats.energy > 22
      ) {
        const landX = clamp(cat.x + (wandX - cat.x) * 0.45, -6.2, 6.2);
        const landZ = clamp(cat.z + (wandZ - cat.z) * 0.35, 3.2, 8.2);
        startCatJump(cat, { x: landX, y: 0, z: landZ }, 'PLAYING', null, Math.min(1.5, wandY * 0.72), 0.42);
        cat.stateTimer = 3.2;
        cat.stats.trust = clamp(cat.stats.trust + 1.2 * cat.brain.trustGainMult, 0, 100);
        emitEmote(
          cat.profile.id,
          '✨',
          toyKind === 'laser' ? '*hops up at the red dot!*' : '*springs up to bat the feathers!*'
        );
        continue;
      }

      // If cat is currently perched and wand is waved down on the floor, climb down tier-by-tier!
      if (cat.perchId && wandY < 0.8 && dist > 1.8) {
        beginRealisticClimb(cat, null, 'PLAYING');
        cat.stateTimer = 3.5;
        continue;
      }

      if (!cat.perchId) cat.y = 0;
      cat.isPurring = false;
      cat.state = 'PLAYING';
      cat.stateTimer = 3.0;
      const slot = getPlaySlotAround(wandX, wandZ, cat, cats, 1.15);
      cat.targetX = slot.x;
      cat.targetZ = slot.z;
      const distToSlot = Math.hypot(cat.x - slot.x, cat.z - slot.z);

      if (!cat.perchId && distToSlot > 0.35 && dist > 1.05) {
        moveToward(cat, slot.x, slot.z, (toyKind === 'laser' ? 2.65 : 2.2) * Math.min(1.25, cat.brain.playDrive), dt);
      } else {
        cat.vx = 0;
        cat.vz = 0;
        if (Math.abs(wandX - cat.x) > 0.3) {
          cat.facing = wandX >= cat.x ? 1 : -1;
        }
      }

      if (dist < 1.75 || distToSlot <= 0.45) {
        cat.animState = 'play';
        const trustMult = cat.brain.trustGainMult * (cat.socialBuffActive ? 1.35 : 1.0);
        const favId: ToyId = toyKind === 'laser' ? 'laser_pointer' : 'feather_wand';
        const favBoost = cat.profile.favorite_toys.includes(favId) ? 1.35 : 1.0;
        cat.stats.trust = clamp(cat.stats.trust + 1.15 * trustMult * favBoost * dt, 0, 100);
        cat.stats.stress = clamp(cat.stats.stress - 2.5 * dt, 0, 100);
        if (Math.random() < 0.45 * dt) {
          if (Math.random() < 0.42) {
            soundEngine.playMeow(false, {
              sizeScale: cat.profile.visual_config.size_scale,
              seed: cat.profile.id,
              mood: 'playful',
            });
          }
          emitEmote(
            cat.profile.id,
            '✨',
            toyKind === 'laser' ? '*pounces at the red dot!*' : '*bats at the feathers!*'
          );
        }
      } else if (dist < 3.4) {
        cat.animState = 'pounce';
      } else {
        cat.animState = 'walk';
      }
    }
  }
}
