import type {
  CatBrain,
  CatProfile,
  CatRuntimeEntity,
  FoodId,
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
  hideTable: { x: 0.4, z: 12.6 },
  bedLeft: { x: -5.4, z: 11.8 },
  bedRight: { x: 5.4, z: 11.8 },
  litterTray: { x: -7.8, z: 12.9 },
  foodBowl: { x: -2.0, z: 8.6 },
  cupboard: { x: -9.4, z: 6.8 },
  toyBox: { x: 9.4, z: 6.8 },
  catTree: { x: 7.7, z: 12.8 },
  windowSpot: { x: 0.4, z: 12.9 },
};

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
      tableX: -0.6,
      tableY: 1.48,
      tableZ: 12.0,
      x: -0.6,
      y: 1.48,
      z: 12.0,
      knocked: false,
      color: '#D96B43',
      accent: '#FFF5E6',
    },
    {
      id: 'plant',
      label: 'Catnip Pot',
      tableX: 1.4,
      tableY: 1.48,
      tableZ: 12.2,
      x: 1.4,
      y: 1.48,
      z: 12.2,
      knocked: false,
      color: '#5EA86A',
      accent: '#B7724B',
    },
    {
      id: 'yarn',
      label: 'Wool Yarn Ball',
      tableX: 0.4,
      tableY: 1.48,
      tableZ: 12.5,
      x: 0.4,
      y: 1.48,
      z: 12.5,
      knocked: false,
      color: '#E3A82B',
      accent: '#FFF0B8',
    },
  ];
}

export interface RoomTickContext {
  player: PlayerRoomState;
  allCats: CatRuntimeEntity[];
  floorObjects: ActiveFloorObject[];
  mischiefProps?: RoomMischiefProp[];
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

export function createCatRuntimeEntity(
  profile: CatProfile,
  slotIndex = 0
): CatRuntimeEntity {
  const brain = compileCatBrain(profile);
  const startLazy = profile.personalities.includes('ultra_lazy');
  const startHiding = brain.isUnderBedLurker;

  let startX = slotIndex === 0 ? -1.8 : 2.3;
  let startY = 0;
  let startZ = slotIndex === 0 ? 9.6 : 9.1;
  let state: CatRuntimeEntity['state'] = 'WATCHING';
  let animState: CatRuntimeEntity['animState'] = 'sit';
  let initialTimer = 18 + slotIndex * 6;

  if (startHiding) {
    startX = ROOM_LANDMARKS.hideTable.x + (slotIndex === 0 ? -0.45 : 0.65);
    startZ = ROOM_LANDMARKS.hideTable.z - 0.1;
    state = 'HIDING';
    animState = 'hide';
    initialTimer = 24;
  } else if (startLazy || (brain.isSeniorGentle && slotIndex === 0)) {
    startX = ROOM_LANDMARKS.bedLeft.x;
    startY = 0.36;
    startZ = ROOM_LANDMARKS.bedLeft.z;
    state = 'ON_CAT_BED';
    animState = startLazy ? 'sleep' : 'loaf';
    initialTimer = startLazy ? 65 : 36;
  } else if (brain.isWindowLover) {
    startX = ROOM_LANDMARKS.windowSpot.x;
    startZ = 10.6;
    state = 'WATCHING';
    animState = 'sit';
    initialTimer = 14;
  } else if (brain.approachBias > 0.65) {
    startZ = 7.6;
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
    vocalCooldown: 10 + slotIndex * 4,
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
    if (cat.pettedDuration <= 0.1) cat.isPurring = false;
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
    soundEngine.playMeow(false);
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
    if (Math.random() < 0.18 * cat.brain.vocalFreq) {
      if (cat.brain.isTrillLeader && cat.stats.trust >= 55) {
        soundEngine.playTrill();
        emitEmote(cat.profile.id, '🎵', '*soft trill*');
      } else if (cat.brain.vocalKey >= 7) {
        soundEngine.playMeow(false);
        emitEmote(cat.profile.id, '🎵', '*meow*');
      }
    }
    cat.vocalCooldown = 11 + Math.random() * 10;
  }

  // 6. Finite State Machine
  switch (cat.state) {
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
      moveToward(cat, ROOM_LANDMARKS.litterTray.x, ROOM_LANDMARKS.litterTray.z, 1.5, dt);
      const d = Math.hypot(cat.x - ROOM_LANDMARKS.litterTray.x, cat.z - ROOM_LANDMARKS.litterTray.z);
      if (d <= 0.6) {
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
        cat.y = 0;
        cat.animState = 'walk';
      }
      break;
    }

    case 'ON_CAT_BED': {
      const d = Math.hypot(cat.x - cat.targetX, cat.z - cat.targetZ);
      if (d > 0.5) {
        cat.y = 0;
        moveToward(cat, cat.targetX, cat.targetZ, 1.35, dt);
        cat.animState = 'walk';
      } else {
        cat.y = 0.36; // Perched right up inside the plush 3D cat bed!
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
            soundEngine.playSnap();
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
      if (!partner || partner.state === 'HELD' || partner.state === 'FLEEING') {
        cat.state = 'WATCHING';
        cat.targetX = cat.x;
        cat.targetZ = cat.z;
        cat.stateTimer = 18;
        break;
      }
      const d = Math.hypot(cat.x - partner.x, cat.z - partner.z);
      if (d > 1.15) {
        cat.y = 0;
        moveToward(cat, partner.x + (cat.x < partner.x ? -0.85 : 0.85), partner.z, 1.35, dt);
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
      if (!partner || partner.state === 'HELD' || partner.state === 'FLEEING') {
        cat.state = 'WATCHING';
        cat.targetX = cat.x;
        cat.targetZ = cat.z;
        cat.stateTimer = 18;
        break;
      }
      const d = Math.hypot(cat.x - partner.x, cat.z - partner.z);
      if (d > 1.25) {
        cat.y = 0;
        moveToward(cat, partner.x + (cat.x < partner.x ? -0.9 : 0.9), partner.z, 1.3, dt);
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
      moveToward(cat, ROOM_LANDMARKS.hideTable.x, ROOM_LANDMARKS.hideTable.z, 1.4, dt);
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
      const eatOffsetX = ctx.allCats.length > 1 ? (slotIdx === 0 ? -1.15 : 1.15) : 0;
      const eatTargetX = foodObj.x + eatOffsetX;
      moveToward(cat, eatTargetX, foodObj.z, 1.5, dt);
      const d = Math.hypot(cat.x - eatTargetX, cat.z - foodObj.z);
      if (d < 0.6) {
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
          foodObj.active = false;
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
      if (puzzleObj && Math.hypot(cat.x - puzzleObj.x, cat.z - puzzleObj.z) < 6.0) {
        moveToward(cat, puzzleObj.x, puzzleObj.z, 1.45, dt);
        if (Math.hypot(cat.x - puzzleObj.x, cat.z - puzzleObj.z) < 0.9) {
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
        moveToward(cat, ballObj.x, ballObj.z, 2.5 * Math.min(1.25, cat.brain.playDrive), dt);
        cat.animState = dBall < 1.0 ? 'play' : dBall < 2.8 ? 'pounce' : 'walk';
        if (dBall < 0.85) {
          ballObj.vx = (Math.random() - 0.5) * 4.2;
          ballObj.vz = (Math.random() - 0.5) * 4.2;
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
        moveToward(cat, tunnelObj.x, tunnelObj.z, 1.8, dt);
        const dtun = Math.hypot(cat.x - tunnelObj.x, cat.z - tunnelObj.z);
        cat.animState = dtun < 0.8 ? 'hide' : 'walk';
        if (dtun < 0.8 && Math.random() < 0.35 * dt) {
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
          soundEngine.playTrill();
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

        // Autonomous Cat Bed nap (extra cozy for senior cats!)
        if (
          cat.stats.energy < 46 ||
          (cat.brain.isSeniorGentle && Math.random() < 0.55) ||
          (cat.profile.personalities.includes('ultra_lazy') && Math.random() < 0.7)
        ) {
          const bed = Math.random() < 0.5 ? ROOM_LANDMARKS.bedLeft : ROOM_LANDMARKS.bedRight;
          cat.state = 'ON_CAT_BED';
          cat.targetX = bed.x;
          cat.targetZ = bed.z;
          cat.stateTimer = 55;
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
          // Occasional calm wander or hop onto a cat bed
          if (Math.random() < 0.45) {
            const bed = Math.random() < 0.5 ? ROOM_LANDMARKS.bedLeft : ROOM_LANDMARKS.bedRight;
            cat.state = 'ON_CAT_BED';
            cat.targetX = bed.x;
            cat.targetZ = bed.z;
            cat.stateTimer = 50;
          } else {
            cat.targetX = clamp(cat.x + (Math.random() - 0.5) * 3.0, -7.0, 7.0);
            cat.targetZ = clamp(cat.z + (Math.random() - 0.5) * 2.4, 5.2, 12.0);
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
  cat.x = clamp(cat.x + (dx / dist) * step, -8.8, 8.8);
  cat.z = clamp(cat.z + (dz / dist) * step, 2.2, 13.8);
  if (cat.brain.isWobblyCH) {
    cat.wobblePhase += dt * 11.5;
  }
  if (Math.abs(dx) > 0.05) {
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

  cat.isBeingPetted = true;
  cat.pettedDuration += dt;
  cat.state = 'INTERACTING';
  cat.stateTimer = 14;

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
      soundEngine.playPurr();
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
    if (Math.random() < 0.3 * dt) {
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
      soundEngine.playMeow(false);
      emitEmote(cat.profile.id, '💢', '*cheeky play-nip!*');
    } else if (cat.brain.isSpicy || cat.brain.aggressionBias > 0.6) {
      soundEngine.playHiss();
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
    soundEngine.playHiss();
    emitEmote(cat.profile.id, '💢', '*squirms & protests pickup!*');
  } else {
    emitEmote(cat.profile.id, '💨', '*wiggles down — not ready to be held*');
  }
  return false;
}

export function applyHandFeed(
  cat: CatRuntimeEntity,
  foodId: FoodId,
  emitEmote: (catId: string, symbol: string, caption?: string) => void
): boolean {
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
  cat.animState = food.catnipEffect ? 'belly_up' : 'eat';
  cat.eyeExpression = food.catnipEffect ? 'half_closed_happy' : 'normal';
  cat.state = 'INTERACTING';
  cat.stateTimer = 6.0;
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
      cat.stats.stress = clamp(cat.stats.stress - 6, 0, 100);
      cat.facing = player.x >= cat.x ? 1 : -1;
      emitEmote(cat.profile.id, '🎵', '*hears your gentle voice & turns toward you*');
      if (cat.stats.trust >= 25 || cat.brain.approachBias > 0.2) {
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
      soundEngine.playMeow(cat.brain.vocalKey >= 7);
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
  toyKind: 'wand' | 'laser' = 'wand'
): void {
  for (const cat of cats) {
    if (
      cat.state === 'HELD' ||
      cat.state === 'STRESSED_DIARRHEA' ||
      cat.state === 'USING_LITTER' ||
      cat.stats.stress > 65
    ) {
      continue;
    }
    const dist = Math.hypot(cat.x - wandX, cat.z - wandZ);
    if (dist > 7.5) continue;

    if (cat.profile.personalities.includes('ultra_lazy') && wandSpeed > 1.2) {
      if (Math.random() < 0.25 * dt) {
        emitEmote(cat.profile.id, '💤', '*ignores it lazily*');
      }
      continue;
    }

    if (cat.brain.playDrive > 0.5 && cat.stats.energy > 15) {
      cat.y = 0;
      cat.state = 'PLAYING';
      cat.stateTimer = 3.0;
      moveToward(cat, wandX, wandZ, (toyKind === 'laser' ? 2.8 : 2.3) * Math.min(1.3, cat.brain.playDrive), dt);
      if (dist < 1.5) {
        cat.animState = 'play';
        const trustMult = cat.brain.trustGainMult * (cat.socialBuffActive ? 1.35 : 1.0);
        const favId: ToyId = toyKind === 'laser' ? 'laser_pointer' : 'feather_wand';
        const favBoost = cat.profile.favorite_toys.includes(favId) ? 1.35 : 1.0;
        cat.stats.trust = clamp(cat.stats.trust + 1.15 * trustMult * favBoost * dt, 0, 100);
        cat.stats.stress = clamp(cat.stats.stress - 2.5 * dt, 0, 100);
        if (Math.random() < 0.45 * dt) {
          emitEmote(
            cat.profile.id,
            '✨',
            toyKind === 'laser' ? '*pounces at the red dot!*' : '*bats at the feathers!*'
          );
        }
      } else if (dist < 3.6) {
        cat.animState = 'pounce';
      } else {
        cat.animState = 'walk';
      }
    }
  }
}
