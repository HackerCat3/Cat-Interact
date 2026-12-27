import { describe, expect, it } from 'vitest';
import { PERSONALITY_MAP, PERSONALITY_TRAITS } from '../../data/personalities';
import {
  FOOD_CATALOG,
  getBundledCatsForShelter,
  getBundledMeowCats,
  TOY_CATALOG,
} from '../../data/starterCats';
import {
  ALL_SHELTERS_ID,
  BUILT_IN_SHELTERS,
  parsePetfinderDisplayId,
} from '../../data/shelters';
import {
  adaptMeowListingToCats,
  adaptShelterListingToCats,
  computeAgeSizeScale,
  getAgeLifeStage,
  inferAdaptiveProfile,
  linkCrossReferencedBondedPairs,
  parseAgeMonths,
} from '../catProfileAdapter';
import {
  deleteCat,
  getAutoSyncEnabled,
  getAvailableShelters,
  getCachedCatsForShelter,
  getCachedMeowCats,
  getSelectedShelterId,
  reconcileMeowRoster,
  saveCatVisualOverride,
  setAutoSyncEnabled,
  setSelectedShelterId,
  upsertManualCat,
} from '../../lib/catStore';
import { buildShadedRamp, hexToRgb, rgbToHex, rgbToHsl } from '../spriteCompositor';
import { buildModularSpriteLayers, SPRITE_SIZE } from '../../assets/sprites/pixelLayers';
import {
  applyFastDartReaction,
  applyHandFeed,
  applyPetGesture,
  applyWandWave,
  createCatRuntimeEntity,
  createInitialMischiefProps,
  evaluatePickupAttempt,
  resolveRoomCollisions,
  ROOM_LANDMARKS,
  ROOM_PERCHES,
  tickCatAI,
  triggerPerchJump,
  triggerSnapCall,
} from '../behaviorEngine';
import { updateBondedDynamics } from '../bondedSystem';
import { GestureDetector, resolvePetZone } from '../gestureDetector';
import { soundEngine } from '../soundEngine';
import {
  analyzeCatPixels,
  applyMaskBrushStroke,
  buildExactCatPixelGrid,
  decontaminateEdgeColors,
  getContainedImageNormPoint,
  labToRgb,
  refineNeuralCatMask,
  resetSessionMask,
  rgbToLab,
  type PreparedCatSession,
} from '../catPixelator';
import { analyzeImagePixels } from '../../components/admin/PhotoColorAnalyzer';

const OLD_REMOVED_CAT_NAMES = [
  'Needo',
  'Onyx',
  'Nicholas',
  'Garfield',
  'Amos',
  'Peaches',
  'Jessie',
  'Laura',
  'Winnie',
];

describe('MEOW Cat Rescue Live Roster, Age Resizing & Automatic Adaptation', () => {
  const meowCats = getBundledMeowCats();

  it('defines all 52 unique personality traits and completely removes all old starter cats', () => {
    expect(PERSONALITY_TRAITS).toHaveLength(52);
    expect(Object.keys(PERSONALITY_MAP)).toHaveLength(52);
    expect(meowCats.length).toBeGreaterThanOrEqual(14);

    const names = new Set(meowCats.map((c) => c.name));
    for (const oldName of OLD_REMOVED_CAT_NAMES) {
      expect(names.has(oldName), `Old cat ${oldName} must be removed`).toBe(false);
    }

    // Verify real MEOW Cat Rescue cats are present
    expect(names.has('Tucker')).toBe(true);
    expect(names.has('Dolly Purrton')).toBe(true);
    expect(names.has('Reeses')).toBe(true);
    expect(names.has('Milky Way')).toBe(true);
    expect(names.has('Peanut Butter')).toBe(true);
    expect(names.has('Natasha')).toBe(true);
    expect(names.has('Vera')).toBe(true);
    expect(names.has('Sailor')).toBe(true);
    expect(names.has('Cady')).toBe(true);
    expect(names.has('Regina')).toBe(true);
    expect(names.has('Dewey')).toBe(true);
    expect(names.has('Louie')).toBe(true);
    expect(names.has('Mario')).toBe(true);
    expect(names.has('Luigi')).toBe(true);

    for (const cat of meowCats) {
      expect(cat.source).toBe('meow_rescue');
      for (const traitId of cat.personalities) {
        expect(PERSONALITY_MAP[traitId], `Unknown trait ${traitId} on ${cat.name}`).toBeDefined();
      }
    }
  });

  it('automatically links all MEOW Cat Rescue bonded pairs symmetrically and supports cross-listing auto-linking', () => {
    const byName = new Map(meowCats.map((c) => [c.name, c]));
    const expectedPairs: [string, string][] = [
      ['Natasha', 'Vera'],
      ['Cady', 'Regina'],
      ['Dewey', 'Louie'],
      ['Luigi', 'Mario'],
      ['Princess Peach', 'Rosalina'],
    ];

    for (const [nameA, nameB] of expectedPairs) {
      const a = byName.get(nameA);
      const b = byName.get(nameB);
      expect(a, `Missing ${nameA}`).toBeDefined();
      expect(b, `Missing ${nameB}`).toBeDefined();
      expect(a?.bonded_partner_id).toBe(b?.id);
      expect(b?.bonded_partner_id).toBe(a?.id);
      // Same-age bonded pairs must have matched visual size scales!
      expect(a?.visual_config.size_scale).toBe(b?.visual_config.size_scale);
    }

    // Cross-referenced solo listings mentioning a bonded partner auto-link too!
    const soloA = adaptMeowListingToCats({
      animalId: 'solo-a',
      animalName: 'Biscuit',
      primaryPhotoId: null,
      description: 'Biscuit is a 2-year-old tabby bonded with Gravy and must be adopted with Gravy.',
      physical: { sex: 'Male', age: { label: 'Adult' }, breed: { primary: 'Domestic Short Hair' } },
    })[0];
    const soloB = adaptMeowListingToCats({
      animalId: 'solo-b',
      animalName: 'Gravy',
      primaryPhotoId: null,
      description: 'Gravy is a 2-year-old tabby bonded with Biscuit.',
      physical: { sex: 'Female', age: { label: 'Adult' }, breed: { primary: 'Domestic Short Hair' } },
    })[0];
    const linked = linkCrossReferencedBondedPairs([soloA, soloB]);
    expect(linked[0].bonded_partner_id).toBe('solo-b');
    expect(linked[1].bonded_partner_id).toBe('solo-a');
  });

  it('automatically resizes cats strictly according to their age in months', () => {
    expect(computeAgeSizeScale(2)).toBeLessThan(computeAgeSizeScale(5));
    expect(computeAgeSizeScale(5)).toBeLessThan(computeAgeSizeScale(12));
    expect(computeAgeSizeScale(12)).toBeLessThan(computeAgeSizeScale(36));
    expect(getAgeLifeStage(3)).toBe('Tiny Kitten');
    expect(getAgeLifeStage(6)).toBe('Kitten');
    expect(getAgeLifeStage(12)).toBe('Junior');
    expect(getAgeLifeStage(18)).toBe('Young Adult');
    expect(getAgeLifeStage(36)).toBe('Adult');
    expect(getAgeLifeStage(132)).toBe('Senior');

    const byName = new Map(meowCats.map((c) => [c.name, c]));
    const dewey = byName.get('Dewey')!; // ~5 mo kitten
    const dolly = byName.get('Dolly Purrton')!; // 7 mo kitten
    const tucker = byName.get('Tucker')!; // 36 mo adult
    const natasha = byName.get('Natasha')!; // 132 mo senior

    expect(dewey.visual_config.size_scale).toBeLessThan(tucker.visual_config.size_scale);
    expect(dolly.visual_config.size_scale).toBeLessThan(natasha.visual_config.size_scale);
  });

  it('automatically adapts to every cat-specific need, quirk, eye color & Key', () => {
    const byName = new Map(meowCats.map((c) => [c.name, c]));

    const dolly = byName.get('Dolly Purrton')!;
    expect(dolly.special_needs).toContain('wobbly_ch');
    expect(dolly.special_needs).toContain('kitten_antics');
    expect(dolly.special_needs).toContain('foster_home');
    expect(dolly.age_months).toBe(7);

    const sailor = byName.get('Sailor')!;
    expect(sailor.special_needs).toContain('wobbly_ch');
    expect(sailor.special_needs).toContain('happy_drooler');
    expect(sailor.special_needs).toContain('anxiety_meds');
    expect(sailor.special_needs).toContain('catio_window_lover');
    expect(sailor.visual_config.eye_hex).toBe('#6ED691'); // Bright green eyes!

    const reeses = byName.get('Reeses')!;
    expect(reeses.special_needs).toContain('social_eater');
    expect(reeses.special_needs).toContain('hoarding_survivor');

    const natasha = byName.get('Natasha')!;
    const vera = byName.get('Vera')!;
    expect(natasha.age_months).toBe(132);
    expect(natasha.special_needs).toContain('senior_gentle');
    expect(natasha.personalities).toContain('pickup_hater');
    expect(natasha.bonded_role).toBe('calm_anchor');
    expect(vera.bonded_role).toBe('shy_follower');

    const tucker = byName.get('Tucker')!;
    expect(tucker.special_needs).toContain('kinked_tail');
    expect(tucker.personalities).toContain('play_bitey_rascal');
  });

  it('automatically adds newly arrived MEOW Cat Rescue cats and removes adopted cats on sync', () => {
    const initial = reconcileMeowRoster(meowCats, null, '2026-12-21T00:00:00Z');
    expect(initial.newlyAdded).toHaveLength(0);

    // Simulate a brand-new deaf kitten arriving at MEOW Cat Rescue while Tucker gets adopted!
    const newArrival = adaptMeowListingToCats({
      animalId: 'new-meow-arrival-999',
      animalName: 'Marshmallow',
      primaryPhotoId: null,
      description:
        'Marshmallow is a 4-month-old white deaf kitten who loves wand toys and gentle tummy wet food.',
      physical: {
        sex: 'Female',
        age: { label: 'Kitten' },
        breed: { primary: 'Domestic Short Hair' },
        color: { primary: 'White' },
      },
    });

    const nextLiveRoster = [
      ...meowCats.filter((c) => c.name !== 'Tucker'),
      ...newArrival,
    ];
    const synced = reconcileMeowRoster(nextLiveRoster, initial.nextState, '2026-12-21T01:00:00Z');
    expect(synced.newlyAdded.map((c) => c.name)).toEqual(['Marshmallow']);
    expect(synced.adoptedCount).toBe(1);
    const marsh = synced.mergedCats.find((c) => c.name === 'Marshmallow')!;
    expect(marsh.special_needs).toContain('deaf');
    expect(marsh.special_needs).toContain('kitten_antics');
    expect(marsh.visual_config.size_scale).toBeLessThanOrEqual(0.68);
  });
});

describe('User 30x30 Pixilart Modular Compositor', () => {
  it('generates distinct highlight/mid/shadow ramps even for near-black coats', () => {
    const ramp = buildShadedRamp('#1A1A1D');
    const hl = rgbToHsl(ramp.highlight).l;
    const ml = rgbToHsl(ramp.mid).l;
    const sl = rgbToHsl(ramp.shadow).l;
    expect(hl).toBeGreaterThan(ml);
    expect(ml).toBeGreaterThan(sl);
    expect(rgbToHex(hexToRgb('#E3A82B'))).toBe('#E3A82B');
  });

  it('builds crisp 30x30 layers with solid filled fur interior for every animation pose', () => {
    expect(SPRITE_SIZE).toBe(30);
    const allPoses = [
      'sit',
      'loaf',
      'sleep',
      'stretch',
      'cuddle',
      'groom',
      'hide',
      'walk',
      'pounce',
      'eat',
      'play',
      'knead',
      'dig',
      'purr_lean',
      'belly_up',
      'hiss',
      'jump',
    ] as const;

    for (const pose of allPoses) {
      const pLayers = buildModularSpriteLayers('sleek_shorthair', 'solid', pose, 'normal', 0);
      const furCount = pLayers.baseLuminance.filter((v) => v > 42).length;
      expect(furCount, `pose ${pose} should have filled fur interior`).toBeGreaterThan(85);
    }
  });
});

describe('Adaptive Feline Simulation, Special Needs & Bonded Pair Dynamics', () => {
  const noopEmote = () => {};
  const meowCats = getBundledMeowCats();
  const byName = new Map(meowCats.map((c) => [c.name, c]));

  it('keeps real cats realistically still, grows trust gradually, and does NOT purr instantly at Trust 0', () => {
    const milky = createCatRuntimeEntity(byName.get('Milky Way')!, 0);
    expect(milky.stats.trust).toBe(0);

    const startX = milky.x;
    const startZ = milky.z;
    for (let i = 0; i < 50; i++) {
      tickCatAI(
        milky,
        {
          player: { x: 0, z: 5.5, yaw: 0, crouching: true, speed: 0 },
          allCats: [milky],
          floorObjects: [],
          emitEmote: noopEmote,
        },
        0.1
      );
    }
    expect(milky.x).toBe(startX);
    expect(milky.z).toBe(startZ);
    expect(milky.stats.trust).toBeGreaterThan(0);
    expect(milky.stats.trust).toBeLessThan(3);

    const tucker = createCatRuntimeEntity(byName.get('Tucker')!, 0);
    applyPetGesture(tucker, 'chin', 'STROKE', 0.5, noopEmote);
    expect(tucker.isPurring).toBe(false);
    expect(tucker.stats.trust).toBeLessThan(3.5);
  });

  it('simulates Dolly Purrton CH wobble, Sailor anxiety boundary, Reeses social eating, and deaf visual cues', () => {
    // 1. Dolly Purrton (CH): wobblePhase advances while walking!
    const dolly = createCatRuntimeEntity(byName.get('Dolly Purrton')!, 0);
    expect(dolly.brain.isWobblyCH).toBe(true);
    const initPhase = dolly.wobblePhase;
    dolly.state = 'APPROACHING';
    dolly.targetX = dolly.x + 2.5;
    dolly.targetZ = dolly.z;
    tickCatAI(
      dolly,
      {
        player: { x: 0, z: 2, yaw: 0, crouching: true, speed: 0 },
        allCats: [dolly],
        floorObjects: [],
        emitEmote: noopEmote,
      },
      0.2
    );
    expect(dolly.wobblePhase).toBeGreaterThan(initPhase);

    // 2. Sailor (Anxiety Care): triggers early tail-flick warning before 65 overstimulation!
    const sailor = createCatRuntimeEntity(byName.get('Sailor')!, 0);
    expect(sailor.brain.hasAnxietyMeds).toBe(true);
    expect(sailor.brain.isHappyDrooler).toBe(true);
    sailor.stats.overstimulation = 46;
    applyPetGesture(sailor, 'back', 'SCRATCH', 0.5, noopEmote);
    expect(sailor.tailFlickWarning).toBe(true);

    // 3. Reeses (Social Eater): gains more trust eating when player is calmly nearby than far away
    const reesesNear = createCatRuntimeEntity(byName.get('Reeses')!, 0);
    const reesesFar = createCatRuntimeEntity(byName.get('Reeses')!, 0);
    reesesNear.state = 'EATING';
    reesesFar.state = 'EATING';
    reesesNear.x = -2.0;
    reesesNear.z = 8.6;
    reesesFar.x = -2.0;
    reesesFar.z = 8.6;
    const bowlNear = { kind: 'food_bowl' as const, id: 'b1', x: -2.0, z: 8.6, foodId: 'wet_pate' as const, active: true };
    const bowlFar = { kind: 'food_bowl' as const, id: 'b2', x: -2.0, z: 8.6, foodId: 'wet_pate' as const, active: true };
    tickCatAI(reesesNear, { player: { x: -1.5, z: 6.5, yaw: 0, crouching: true, speed: 0 }, allCats: [reesesNear], floorObjects: [bowlNear], emitEmote: noopEmote }, 1.0);
    tickCatAI(reesesFar, { player: { x: 8.0, z: 1.0, yaw: 0, crouching: true, speed: 0 }, allCats: [reesesFar], floorObjects: [bowlFar], emitEmote: noopEmote }, 1.0);
    expect(reesesNear.stats.trust).toBeGreaterThan(reesesFar.stats.trust);

    // 4. Deaf cat ignores snap from far away, responds when player waves nearby
    const deafProfile = adaptMeowListingToCats({
      animalId: 'deaf-test',
      animalName: 'Cloud',
      primaryPhotoId: null,
      description: 'Cloud is a 2-year-old deaf white cat who loves quiet company.',
      physical: { sex: 'Female', age: { label: 'Adult' }, breed: { primary: 'Domestic Short Hair' } },
    })[0];
    const cloud = createCatRuntimeEntity(deafProfile, 0);
    cloud.x = 0;
    cloud.z = 11;
    triggerSnapCall([cloud], { x: 0, z: 2, yaw: 0, crouching: false, speed: 0 }, noopEmote);
    expect(cloud.state).not.toBe('APPROACHING');
    triggerSnapCall([cloud], { x: 0, z: 7.5, yaw: 0, crouching: false, speed: 0 }, noopEmote);
    expect(cloud.state).toBe('APPROACHING');
  });

  it('supports Natasha & Vera bonded buffering/grooming, senior cat bed comfort, pickup hate, litter box, and mischief', () => {
    expect(FOOD_CATALOG).toHaveLength(8);
    expect(TOY_CATALOG).toHaveLength(7);

    const natasha = createCatRuntimeEntity(byName.get('Natasha')!, 0);
    const vera = createCatRuntimeEntity(byName.get('Vera')!, 1);
    // Senior Natasha starts cozily on the elevated cat bed
    expect(natasha.state).toBe('ON_CAT_BED');
    expect(natasha.y).toBeGreaterThan(0.2);

    // Natasha hates being held (low-trust pickup fails!)
    expect(evaluatePickupAttempt(natasha, noopEmote)).toBe(false);

    // Bonded social buffering & mutual grooming/cuddling
    natasha.state = 'WATCHING';
    natasha.stats.trust = 40;
    natasha.stats.stress = 10;
    vera.stats.stress = 16;
    natasha.x = 0;
    natasha.z = 8;
    vera.x = 1.2;
    vera.z = 8.2;
    natasha.bondedActionCooldown = 0;
    vera.bondedActionCooldown = 0;
    updateBondedDynamics([natasha, vera], 0, 2, 0.1, noopEmote);
    expect(vera.socialBuffActive).toBe(true);
    expect([natasha.state, vera.state].sort()).toEqual(['CUDDLING_PARTNER', 'GROOMING_PARTNER']);

    // Hand-feeding respects stress > 60
    vera.stats.stress = 72;
    expect(applyHandFeed(vera, 'wet_pate', noopEmote)).toBe(false);
    vera.stats.stress = 15;
    expect(applyHandFeed(vera, 'wet_pate', noopEmote)).toBe(true);

    // Litter box & Mischief
    const tucker = createCatRuntimeEntity(byName.get('Tucker')!, 0);
    tucker.stats.litterNeed = 85;
    tickCatAI(
      tucker,
      {
        player: { x: 0, z: 2, yaw: 0, crouching: false, speed: 0 },
        allCats: [tucker],
        floorObjects: [],
        emitEmote: noopEmote,
      },
      0.1
    );
    expect(tucker.state).toBe('USING_LITTER');
    expect(ROOM_LANDMARKS.litterTray.x).toBeLessThan(0);

    const props = createInitialMischiefProps();
    tucker.state = 'MISCHIEF';
    tucker.mischiefTargetId = 'mug';
    tucker.x = props[0].tableX;
    tucker.z = props[0].tableZ - 0.85;
    tucker.stateTimer = 0.7;
    tickCatAI(
      tucker,
      {
        player: { x: 0, z: 2, yaw: 0, crouching: false, speed: 0 },
        allCats: [tucker],
        floorObjects: [],
        mischiefProps: props,
        emitEmote: noopEmote,
      },
      0.1
    );
    expect(props[0].knocked).toBe(true);
  });

  it('detects STROKE vs SCRATCH and resolves anatomical pet zones', () => {
    const detector = new GestureDetector();
    detector.beginPress('cat-1', 100, 100, 0);
    detector.recordMove(118, 100, 80);
    expect(detector.recordMove(138, 100, 160).gesture).toBe('STROKE');

    detector.beginPress('cat-1', 100, 100, 500);
    detector.recordMove(116, 100, 550);
    detector.recordMove(98, 100, 600);
    expect(detector.recordMove(118, 100, 650).gesture).toBe('SCRATCH');

    const bounds = { left: 100, top: 100, width: 100, height: 100, bellyUp: false };
    expect(resolvePetZone(150, 120, bounds)).toBe('ears');
    expect(resolvePetZone(150, 150, bounds)).toBe('chin');
    expect(resolvePetZone(150, 168, bounds)).toBe('belly');
  });
});

describe('Exact Cat-Only Pixelator (Cat Isolation, Eye Extraction & Zero BG Bleed)', () => {
  const makeImg = (paint: (x: number, y: number) => [number, number, number]) => {
    const buf = new Uint8ClampedArray(100 * 100 * 4);
    for (let y = 0; y < 100; y++) {
      for (let x = 0; x < 100; x++) {
        const [r, g, b] = paint(x, y);
        const i = (y * 100 + x) * 4;
        buf[i] = r;
        buf[i + 1] = g;
        buf[i + 2] = b;
        buf[i + 3] = 255;
      }
    }
    return buf;
  };

  it('pixelates ONLY the cat silhouette with transparent background, zero green bleed, and extracts green eyes', () => {
    const img = makeImg((x, y) => {
      const dx = (x - 50) / 24;
      const dy = (y - 52) / 28;
      if (dx * dx + dy * dy <= 1) {
        // Emerald green cat eyes in upper face region
        if (y >= 38 && y <= 42 && ((x >= 41 && x <= 45) || (x >= 55 && x <= 59))) {
          return [95, 210, 130];
        }
        // Black cat with smooth sunlit specular highlight
        const glare = Math.max(0, 1 - Math.hypot(x - 42, y - 42) / 18);
        const v = Math.round(22 + glare * 62);
        return [v, v, v + 3];
      }
      return [52, 168, 66]; // Bright green background!
    });

    const res = analyzeCatPixels(img, 100, 100);
    const primaryRgb = hexToRgb(res.primary_hex);
    const primaryHsl = rgbToHsl(primaryRgb);

    expect(res.pattern_type).toBe('solid');
    expect(res.backgroundRemovedRatio).toBeGreaterThan(0.5);
    expect(primaryHsl.l).toBeLessThan(0.28);
    expect(primaryRgb.g - primaryRgb.r).toBeLessThan(15);
    expect(res.eye_hex).toBeDefined();

    // Build 32x32 exact cat-only pixel sprite and verify corners are transparent & interior has zero green bg!
    const grid = buildExactCatPixelGrid(img, 100, 100, res.catMask, 32, 8, 'ink', res.eyeMask, res.noseMask);
    expect(grid).toHaveLength(32 * 32 * 4);
    // Corner pixel (0,0) must be completely transparent
    expect(grid[3]).toBe(0);
    // Count opaque pixels & verify none have bright green background chroma (except small eyes)
    let opaqueCount = 0;
    let greenBgLeak = 0;
    for (let i = 0; i < 32 * 32; i++) {
      const p = i * 4;
      if (grid[p + 3] > 0) {
        opaqueCount++;
        if (grid[p + 1] > 140 && grid[p] < 70 && grid[p + 2] < 85) greenBgLeak++;
      }
    }
    expect(opaqueCount).toBeGreaterThan(220);
    expect(greenBgLeak).toBe(0);
  });

  it('preserves CIELAB round-trip, detects upside-down cat eyes, prunes neon rope protrusions, decontaminates green fringe & supports brush edits', () => {
    // 1. Perceptual CIELAB round-trip fidelity
    for (const sample of [
      { r: 24, g: 24, b: 28 },
      { r: 224, g: 122, b: 46 },
      { r: 110, g: 214, b: 145 },
      { r: 246, g: 242, b: 235 },
    ]) {
      const back = labToRgb(rgbToLab(sample));
      expect(Math.abs(back.r - sample.r)).toBeLessThanOrEqual(2);
      expect(Math.abs(back.g - sample.g)).toBeLessThanOrEqual(2);
      expect(Math.abs(back.b - sample.b)).toBeLessThanOrEqual(2);
    }

    // 2. Upside-down black cat (like Dolly Purrton!) with bright yellow-green eyes at BOTTOM + dark pupils!
    const upsideDown = makeImg((x, y) => {
      const inside = ((x - 50) / 26) ** 2 + ((y - 50) / 30) ** 2 <= 1;
      if (!inside) return [218, 214, 206];
      // Eyes located near the BOTTOM (y 64..70)
      if (y >= 64 && y <= 69) {
        if ((x >= 40 && x <= 46) || (x >= 54 && x <= 60)) {
          if (x === 43 || x === 57) return [15, 14, 16]; // dark slit pupil
          return [195, 208, 72]; // bright yellow-green iris
        }
      }
      return [24, 22, 26];
    });
    const udMask = new Uint8Array(100 * 100);
    for (let y = 0; y < 100; y++) {
      for (let x = 0; x < 100; x++) {
        if (((x - 50) / 26) ** 2 + ((y - 50) / 30) ** 2 <= 1) udMask[y * 100 + x] = 1;
      }
    }
    const udRes = analyzeCatPixels(upsideDown, 100, 100, 54, udMask);
    expect(udRes.eyesDetectedCount).toBe(2);
    expect(udRes.eye_hex).toBeDefined();

    // 3. Synthetic neon-red hanging rope touching outer mask edge (like Cady & Regina) gets pruned!
    const ropeImg = makeImg((x, y) => {
      if (x >= 72 && x <= 84 && y >= 10 && y <= 50) return [232, 28, 34]; // neon red braided rope
      if (((x - 48) / 26) ** 2 + ((y - 52) / 28) ** 2 <= 1) return [136, 112, 84]; // brown cat
      return [210, 210, 208];
    });
    const rawAlpha = new Uint8Array(100 * 100);
    for (let y = 0; y < 100; y++) {
      for (let x = 0; x < 100; x++) {
        const isCat = ((x - 48) / 26) ** 2 + ((y - 52) / 28) ** 2 <= 1;
        const isRope = x >= 72 && x <= 84 && y >= 10 && y <= 50;
        rawAlpha[y * 100 + x] = isCat || isRope ? 255 : 0;
      }
    }
    const cleaned = refineNeuralCatMask(ropeImg, rawAlpha, 100, 100, true);
    expect(cleaned[20 * 100 + 78]).toBe(0); // neon red rope removed!
    expect(cleaned[52 * 100 + 48]).toBe(1); // cat preserved!

    // 4. Edge green-screen spill decontamination cleans semi-transparent green border on black fur!
    const fringeImg = makeImg((x, y) => {
      const d = Math.hypot(x - 50, y - 50);
      if (d <= 22) return [20, 20, 24]; // pure black interior
      if (d <= 24) return [42, 145, 58]; // ugly green-screen halo on outer 2px edge!
      return [48, 175, 62];
    });
    const fringeMask = new Uint8Array(100 * 100);
    const fringeAlpha = new Uint8Array(100 * 100);
    for (let y = 0; y < 100; y++) {
      for (let x = 0; x < 100; x++) {
        const d = Math.hypot(x - 50, y - 50);
        if (d <= 24) {
          fringeMask[y * 100 + x] = 1;
          fringeAlpha[y * 100 + x] = d <= 22 ? 255 : 180;
        }
      }
    }
    const decontam = decontaminateEdgeColors(fringeImg, fringeMask, fringeAlpha, 100, 100);
    const edgeIdx = (50 * 100 + 73) * 4;
    expect(decontam[edgeIdx + 1]).toBeLessThan(40); // green fringe completely neutralized!

    // 5. Clinging beige blanket corner on dark cat gets trimmed while preserving core black cat!
    const blanketImg = makeImg((x, y) => {
      const inCat = ((x - 45) / 28) ** 2 + ((y - 52) / 36) ** 2 <= 1;
      if (y >= 76 && x >= 56) return [205, 198, 186]; // beige quilted blanket across bottom-right
      if (inCat) return [20, 19, 22]; // black cat
      return [202, 196, 184]; // beige blanket exterior
    });
    const blanketAlpha = new Uint8Array(100 * 100);
    for (let y = 0; y < 100; y++) {
      for (let x = 0; x < 100; x++) {
        const inCat = ((x - 45) / 28) ** 2 + ((y - 52) / 36) ** 2 <= 1;
        const clingingWedge = y >= 78 && y <= 99 && x >= 58 && x <= 74;
        blanketAlpha[y * 100 + x] = inCat || clingingWedge ? 255 : 0;
      }
    }
    const trimmedBlanket = refineNeuralCatMask(blanketImg, blanketAlpha, 100, 100, true);
    expect(trimmedBlanket[92 * 100 + 68]).toBe(0); // clinging beige blanket wedge trimmed!
    expect(trimmedBlanket[52 * 100 + 45]).toBe(1); // core black cat preserved!

    // 6. Interactive Keep/Erase mask brush modifies mask cleanly & resetSessionMask restores BOTH mask + alphaMatte
    const mockSession: PreparedCatSession = {
      width: 100,
      height: 100,
      originalRgba: fringeImg,
      initialAlphaMatte: new Uint8Array(fringeAlpha),
      alphaMatte: new Uint8Array(fringeAlpha),
      initialCatMask: new Uint8Array(fringeMask),
      catMask: new Uint8Array(fringeMask),
      previewDataUrl: '',
      usedNeuralAI: true,
      modelUsed: 'isnet_fp16',
    };
    expect(mockSession.alphaMatte[5 * 100 + 5]).toBe(0);
    applyMaskBrushStroke(mockSession, 0.05, 0.05, 0.06, true);
    expect(mockSession.catMask[5 * 100 + 5]).toBe(1);
    expect(mockSession.alphaMatte[5 * 100 + 5]).toBe(255);
    applyMaskBrushStroke(mockSession, 0.5, 0.5, 0.08, false);
    expect(mockSession.catMask[50 * 100 + 50]).toBe(0);
    resetSessionMask(mockSession);
    expect(mockSession.catMask[5 * 100 + 5]).toBe(0);
    expect(mockSession.alphaMatte[5 * 100 + 5]).toBe(0);
    expect(mockSession.catMask[50 * 100 + 50]).toBe(1);
  });

  it('classifies striped tabby and 3-color calico accurately via compatibility wrapper', () => {
    const tabby = analyzeImagePixels(
      makeImg((x, y) => {
        const inside = ((x - 50) / 26) ** 2 + ((y - 50) / 30) ** 2 <= 1;
        if (!inside) return [70, 165, 95];
        return x % 6 < 3 ? [224, 122, 46] : [130, 58, 14];
      }),
      100,
      100
    );
    expect(tabby.pattern_type).toBe('stripes_tabby');

    const calico = analyzeImagePixels(
      makeImg((x, y) => {
        const inside = ((x - 50) / 28) ** 2 + ((y - 50) / 32) ** 2 <= 1;
        if (!inside) return [65, 160, 88];
        if (x < 44) return [245, 240, 232];
        if (y < 52) return [218, 118, 45];
        return [30, 28, 32];
      }),
      100,
      100
    );
    expect(calico.pattern_type).toBe('blotchy_calico');
  });

  it('prevents orange-and-white calico misclassification, rejects black-fur blue glare, preserves tuxedo white paws, prunes dangling straws, detects heterochromia & dark noses, and protects bottom-edge cats', () => {
    // 1. Orange & White cat with warm pinkish-tan shading (Milky Way) -> bicolor, NOT blotchy_calico!
    const orangeWhite = makeImg((x, y) => {
      const inside = ((x - 50) / 28) ** 2 + ((y - 52) / 32) ** 2 <= 1;
      if (!inside) return [60, 155, 82];
      if (y < 36) return [188, 154, 116]; // warm orange ears/crown
      if (x > 64 && y > 50) return [162, 135, 129]; // warm pinkish-tan shaded fur (NOT cool gray!)
      return [196, 192, 184]; // soft indoor white body
    });
    const owRes = analyzeCatPixels(orangeWhite, 100, 100);
    expect(owRes.pattern_type).toBe('bicolor');

    // 2. Jet-black cat with cool blue-gray specular glare (#62727C) AND bright green eyes (Sailor!)
    // Must detect the green eyes, NEVER the blue-gray specular glare, and never tag exterior black fur corners as pupil!
    const blackGlare = makeImg((x, y) => {
      const inside = ((x - 50) / 28) ** 2 + ((y - 52) / 32) ** 2 <= 1;
      if (!inside) return [212, 206, 198];
      // Two cool blue-gray specular reflections on glossy black chest (NO enclosed pupil!)
      if (y >= 64 && y <= 70 && ((x >= 38 && x <= 44) || (x >= 56 && x <= 62))) {
        return [98, 114, 124];
      }
      // Real bright green eyes with dark vertical slit pupils!
      if (y >= 36 && y <= 42 && ((x >= 39 && x <= 46) || (x >= 54 && x <= 61))) {
        if (x === 42 || x === 43 || x === 57 || x === 58) return [14, 14, 16];
        return [102, 208, 132];
      }
      return [18, 18, 22];
    });
    const bgMask = new Uint8Array(100 * 100);
    for (let y = 0; y < 100; y++) {
      for (let x = 0; x < 100; x++) {
        if (((x - 50) / 28) ** 2 + ((y - 52) / 32) ** 2 <= 1) bgMask[y * 100 + x] = 1;
      }
    }
    const sailorRes = analyzeCatPixels(blackGlare, 100, 100, 54, bgMask);
    expect(sailorRes.eyesDetectedCount).toBe(2);
    expect(sailorRes.eye_hex).toBeDefined();
    const sailorEyeRgb = hexToRgb(sailorRes.eye_hex!);
    expect(sailorEyeRgb.g).toBeGreaterThan(sailorEyeRgb.b + 30); // Vivid green, NOT blue-gray glare!
    // Exterior corner outside the eye must NOT be tagged as pupil (2)
    expect(sailorRes.eyeMask[35 * 100 + 38]).toBe(0);

    // 3. Tuxedo cat white paws sitting on beige blanket MUST be protected by multi-coat core modeling,
    // while a dangling yellow straw on a narrow 2px neck on a black cat MUST be pruned!
    const tuxImg = makeImg((x, y) => {
      const inCat = ((x - 50) / 26) ** 2 + ((y - 54) / 36) ** 2 <= 1;
      if (inCat) {
        // White chest + white bottom paws (touches bottom edge!)
        if (x >= 40 && x <= 60 && y >= 50) return [240, 236, 228];
        return [20, 20, 24];
      }
      return [222, 214, 200]; // light beige blanket
    });
    const tuxAlpha = new Uint8Array(100 * 100);
    for (let y = 0; y < 100; y++) {
      for (let x = 0; x < 100; x++) {
        if (((x - 50) / 26) ** 2 + ((y - 54) / 36) ** 2 <= 1) tuxAlpha[y * 100 + x] = 255;
      }
    }
    const tuxClean = refineNeuralCatMask(tuxImg, tuxAlpha, 100, 100, true);
    expect(tuxClean[84 * 100 + 50]).toBe(1); // White paws preserved!

    // Dangling yellow straw attached by a thin 2px bridge to a black cat
    const strawImg = makeImg((x, y) => {
      const inCat = ((x - 42) / 22) ** 2 + ((y - 52) / 30) ** 2 <= 1;
      if (inCat) return [20, 19, 22];
      const inBridge = y >= 72 && y <= 73 && x >= 62 && x <= 68;
      const inStraw = y >= 70 && y <= 78 && x >= 69 && x <= 77;
      if (inBridge || inStraw) return [218, 186, 86]; // bright yellow straw
      return [225, 222, 216];
    });
    const strawAlpha = new Uint8Array(100 * 100);
    for (let y = 0; y < 100; y++) {
      for (let x = 0; x < 100; x++) {
        const inCat = ((x - 42) / 22) ** 2 + ((y - 52) / 30) ** 2 <= 1;
        const inBridge = y >= 72 && y <= 73 && x >= 62 && x <= 68;
        const inStraw = y >= 70 && y <= 78 && x >= 69 && x <= 77;
        strawAlpha[y * 100 + x] = inCat || inBridge || inStraw ? 255 : 0;
      }
    }
    const strawClean = refineNeuralCatMask(strawImg, strawAlpha, 100, 100, true);
    expect(strawClean[74 * 100 + 73]).toBe(0); // Dangling yellow straw pruned!
    expect(strawClean[52 * 100 + 42]).toBe(1); // Black cat intact!

    // 4. Odd-eyed (heterochromia) white cat with dark nose below eyes!
    const oddEyed = makeImg((x, y) => {
      const inside = ((x - 50) / 28) ** 2 + ((y - 52) / 32) ** 2 <= 1;
      if (!inside) return [72, 165, 92];
      // Left eye: ice blue with dark pupil
      if (y >= 36 && y <= 43 && x >= 37 && x <= 45) {
        if (x >= 40 && x <= 42 && y >= 37 && y <= 42) return [16, 16, 18];
        return [122, 178, 228];
      }
      // Right eye: emerald green with dark pupil
      if (y >= 36 && y <= 43 && x >= 55 && x <= 63) {
        if (x >= 58 && x <= 60 && y >= 37 && y <= 42) return [16, 16, 18];
        return [112, 206, 134];
      }
      // Dark leather nose centered below eyes
      if (y >= 49 && y <= 52 && x >= 48 && x <= 52) {
        return [32, 28, 30];
      }
      return [238, 234, 228];
    });
    const oddRes = analyzeCatPixels(oddEyed, 100, 100);
    expect(oddRes.eyesDetectedCount).toBe(2);
    expect(oddRes.nose_hex).toBeDefined();

    // 5. Cat touching bottom-center edge in algorithmic BG removal is NOT eroded!
    const bottomCat = makeImg((x, y) => {
      const inBody = x >= 28 && x <= 72 && y >= 35; // touches y = 99!
      if (inBody) return [165, 118, 72];
      return [215, 222, 228];
    });
    const botRes = analyzeCatPixels(bottomCat, 100, 100);
    expect(botRes.catMask[80 * 100 + 50]).toBe(1);
    expect(botRes.catMask[98 * 100 + 50]).toBe(1);
    expect(botRes.catMask[10 * 100 + 10]).toBe(0);
  });
});

describe('Realistic Multi-Cat Separation, Obstacle Avoidance & Anti-Glitch Play', () => {
  const noopEmote = () => {};
  const meowCats = getBundledMeowCats();
  const byName = new Map(meowCats.map((c) => [c.name, c]));

  it('prevents two playful cats chasing the same wand from stacking on top of each other or glitch-flipping', () => {
    const mario = createCatRuntimeEntity(byName.get('Mario')!, 0);
    const luigi = createCatRuntimeEntity(byName.get('Luigi')!, 1);
    mario.stats.stress = 5;
    luigi.stats.stress = 5;
    mario.stats.energy = 90;
    luigi.stats.energy = 90;

    const cats = [mario, luigi];
    const floorObjects = [
      { kind: 'food_bowl' as const, id: 'main-bowl', x: ROOM_LANDMARKS.foodBowl.x, z: ROOM_LANDMARKS.foodBowl.z, active: false },
    ];

    let marioFlips = 0;
    let luigiFlips = 0;
    let prevMarioFacing = mario.facing;
    let prevLuigiFacing = luigi.facing;

    for (let i = 0; i < 60; i++) {
      applyWandWave(cats, 0.2, 7.2, 1.5, 0.1, noopEmote, 'wand');
      for (const c of cats) {
        tickCatAI(
          c,
          {
            player: { x: 0, z: 2.0, yaw: 0, crouching: false, speed: 0 },
            allCats: cats,
            floorObjects,
            activeHandToy: { kind: 'wand', x: 0.2, z: 7.2, speed: 1.5 },
            emitEmote: noopEmote,
          },
          0.1
        );
      }
      resolveRoomCollisions(cats, floorObjects, 0.1);
      if (mario.facing !== prevMarioFacing) {
        marioFlips++;
        prevMarioFacing = mario.facing;
      }
      if (luigi.facing !== prevLuigiFacing) {
        luigiFlips++;
        prevLuigiFacing = luigi.facing;
      }
    }

    const finalDist = Math.hypot(mario.x - luigi.x, mario.z - luigi.z);
    expect(finalDist).toBeGreaterThanOrEqual(1.65);
    expect(marioFlips).toBeLessThanOrEqual(3);
    expect(luigiFlips).toBeLessThanOrEqual(3);
  });

  it('separates overlapping cats and keeps them off solid obstacles like the food bowl and pantry', () => {
    const dewey = createCatRuntimeEntity(byName.get('Dewey')!, 0);
    const louie = createCatRuntimeEntity(byName.get('Louie')!, 1);
    // Force both cats onto the exact same point inside the food bowl
    dewey.x = ROOM_LANDMARKS.foodBowl.x;
    dewey.z = ROOM_LANDMARKS.foodBowl.z;
    louie.x = ROOM_LANDMARKS.foodBowl.x;
    louie.z = ROOM_LANDMARKS.foodBowl.z;

    const floorObjects = [
      { kind: 'food_bowl' as const, id: 'main-bowl', x: ROOM_LANDMARKS.foodBowl.x, z: ROOM_LANDMARKS.foodBowl.z, active: false },
    ];

    for (let i = 0; i < 15; i++) {
      resolveRoomCollisions([dewey, louie], floorObjects, 0.1);
    }

    expect(Math.hypot(dewey.x - louie.x, dewey.z - louie.z)).toBeGreaterThanOrEqual(1.85);
    expect(Math.hypot(dewey.x - ROOM_LANDMARKS.foodBowl.x, dewey.z - ROOM_LANDMARKS.foodBowl.z)).toBeGreaterThanOrEqual(0.88);
    expect(Math.hypot(louie.x - ROOM_LANDMARKS.foodBowl.x, louie.z - ROOM_LANDMARKS.foodBowl.z)).toBeGreaterThanOrEqual(0.88);
  });

  it('walks to base, crouches, and climbs tier-by-tier onto the coffee table and cat tree without floor clipping', () => {
    const mario = createCatRuntimeEntity(byName.get('Mario')!, 0);
    const luigi = createCatRuntimeEntity(byName.get('Luigi')!, 1);
    mario.stats.stress = 5;
    luigi.stats.stress = 5;
    mario.stats.energy = 90;
    luigi.stats.energy = 90;

    // 1. Tap the Coffee Table — closest cat walks to table front, crouches, then hops up!
    const startedTable = triggerPerchJump([mario, luigi], 'table_top', noopEmote);
    expect(startedTable).toBe(true);
    const climber1 = mario.state === 'CLIMBING' ? mario : luigi;
    let sawCrouch = false;
    let sawJump = false;
    for (let i = 0; i < 45; i++) {
      tickCatAI(
        climber1,
        {
          player: { x: 0, z: 2, yaw: 0, crouching: false, speed: 0 },
          allCats: [mario, luigi],
          floorObjects: [],
          emitEmote: noopEmote,
        },
        0.1
      );
      if (climber1.animState === 'pounce') sawCrouch = true;
      if (climber1.state === 'JUMPING') sawJump = true;
    }
    expect(sawCrouch).toBe(true);
    expect(sawJump).toBe(true);
    expect(climber1.state).toBe('ON_PERCH');
    expect(climber1.perchId).toBe('table_top');
    expect(climber1.y).toBeCloseTo(ROOM_PERCHES.table_top.y, 2);

    // 2. Tap the Cat Tree Top Perch — second cat walks to base and climbs tier-by-tier (lower -> mid -> top)!
    const startedTree = triggerPerchJump([mario, luigi], 'cat_tree_top', noopEmote);
    expect(startedTree).toBe(true);
    const climber2 = climber1 === mario ? luigi : mario;
    const visitedPerches = new Set<string>();
    for (let i = 0; i < 80; i++) {
      tickCatAI(
        climber2,
        {
          player: { x: 0, z: 2, yaw: 0, crouching: false, speed: 0 },
          allCats: [mario, luigi],
          floorObjects: [],
          emitEmote: noopEmote,
        },
        0.1
      );
      if (climber2.perchId) visitedPerches.add(climber2.perchId);
    }
    expect(visitedPerches.has('cat_tree_lower')).toBe(true);
    expect(visitedPerches.has('cat_tree_mid')).toBe(true);
    expect(climber2.state).toBe('ON_PERCH');
    expect(climber2.perchId).toBe('cat_tree_top');

    // 3. Floor cat cannot clip through cat tree base or walk onto back wallpaper
    const tucker = createCatRuntimeEntity(byName.get('Tucker')!, 0);
    tucker.state = 'WATCHING';
    tucker.x = 6.5;
    tucker.z = 12.5;
    resolveRoomCollisions([tucker], [], 0.1);
    expect(tucker.z).toBeLessThanOrEqual(8.36);
  });
});

describe('Bug-Audit Regression Suite (Logic, State Machines, Store & Pixelator Geometry)', () => {
  const noopEmote = () => {};
  const meowCats = getBundledMeowCats();
  const byName = new Map(meowCats.map((c) => [c.name, c]));

  it('triggers pickup hold cleanly even after the 450ms sample window evicts earlier samples', () => {
    const detector = new GestureDetector();
    detector.beginPress('cat-1', 200, 300, 0);
    detector.recordMove(201, 300, 200);
    detector.recordMove(199, 301, 450);
    detector.recordMove(200, 300, 620);
    const lift = detector.recordMove(204, 260, 680);
    expect(lift.pickupTriggered).toBe(true);
  });

  it('does NOT mistake foster/residence durations for cat age and falls back to physical.color for bonded pairs without color text', () => {
    expect(parseAgeMonths('She spent 3 months in foster care and lived with dogs for 2 years.', 'Senior')).toBe(120);
    expect(parseAgeMonths('Has waited 5 months for a home.', 'Adult')).toBe(36);
    expect(parseAgeMonths('Meet Whiskers, a 7-month-old tabby.', 'Kitten')).toBe(7);
    expect(parseAgeMonths('Mittens is about 9 months and very sweet.', 'Kitten')).toBe(9);
    expect(parseAgeMonths('They are 11 years old.', 'Adult')).toBe(132);

    const pair = adaptMeowListingToCats({
      animalId: 'pair-color-fallback',
      animalName: 'Salt & Pepper',
      primaryPhotoId: null,
      description: 'Salt and Pepper are sweet 2-year-old bonded best friends who love naps.',
      physical: {
        sex: 'Female',
        age: { label: 'Adult' },
        breed: { primary: 'Domestic Short Hair' },
        color: { primary: 'White', secondary: 'Black' },
      },
    });
    expect(pair).toHaveLength(2);
    expect(pair[0].visual_config.primary_hex).toBe('#F1EDE6');
    expect(pair[1].visual_config.primary_hex).toBe('#1D1D22');

    expect(byName.get('Natasha')!.visual_config.primary_hex).toBe('#8B8D92');
    expect(byName.get('Vera')!.visual_config.primary_hex).toBe('#F4EFE6');
  });

  it('allows a solo cat to walk to and actually eat from the food bowl without colliding with minBowlDist', () => {
    const tucker = createCatRuntimeEntity(byName.get('Tucker')!, 0);
    tucker.x = 2.0;
    tucker.z = 7.6;
    tucker.stats.hunger = 65;
    tucker.stats.stress = 5;
    const bowl = {
      kind: 'food_bowl' as const,
      id: 'main-bowl',
      x: ROOM_LANDMARKS.foodBowl.x,
      z: ROOM_LANDMARKS.foodBowl.z,
      foodId: 'wet_pate' as const,
      active: true,
    };

    for (let i = 0; i < 80; i++) {
      tickCatAI(
        tucker,
        {
          player: { x: 0, z: 2, yaw: 0, crouching: true, speed: 0 },
          allCats: [tucker],
          floorObjects: [bowl],
          emitEmote: noopEmote,
        },
        0.1
      );
      resolveRoomCollisions([tucker], [bowl], 0.1);
    }

    expect(tucker.stats.hunger).toBeLessThan(40);
    expect(Math.hypot(tucker.x - bowl.x, tucker.z - bowl.z)).toBeGreaterThanOrEqual(0.88);
  });

  it('pauses USING_LITTER / ON_CAT_BED / MISCHIEF timers while cat is still walking to the landmark', () => {
    const tucker = createCatRuntimeEntity(byName.get('Tucker')!, 0);
    tucker.state = 'USING_LITTER';
    tucker.x = 6.0;
    tucker.z = 4.0;
    tucker.targetX = ROOM_LANDMARKS.litterTray.x;
    tucker.targetZ = ROOM_LANDMARKS.litterTray.z;
    tucker.stateTimer = 5.0;

    for (let i = 0; i < 30; i++) {
      tickCatAI(
        tucker,
        {
          player: { x: 0, z: 2, yaw: 0, crouching: false, speed: 0 },
          allCats: [tucker],
          floorObjects: [],
          emitEmote: noopEmote,
        },
        0.1
      );
    }
    expect(tucker.state).toBe('USING_LITTER');
    expect(tucker.stateTimer).toBeGreaterThanOrEqual(5.0);
    expect(tucker.animState).toBe('walk');
  });

  it('blocks petting during OVERSTIMULATED & USING_LITTER, preserves ON_CAT_BED height, and enforces voice cue for visually impaired cats', () => {
    const tucker = createCatRuntimeEntity(byName.get('Tucker')!, 0);
    tucker.state = 'OVERSTIMULATED';
    tucker.stats.trust = 20;
    applyPetGesture(tucker, 'chin', 'STROKE', 0.5, noopEmote);
    expect(tucker.state).toBe('OVERSTIMULATED');
    expect(tucker.stats.trust).toBe(20);

    tucker.state = 'USING_LITTER';
    tucker.stats.trust = 20;
    applyPetGesture(tucker, 'back', 'STROKE', 0.5, noopEmote);
    expect(tucker.state).toBe('USING_LITTER');
    expect(tucker.stats.trust).toBe(20);

    const natasha = createCatRuntimeEntity(byName.get('Natasha')!, 0);
    expect(natasha.state).toBe('ON_CAT_BED');
    const bedY = natasha.y;
    applyPetGesture(natasha, 'chin', 'STROKE', 0.4, noopEmote);
    expect(natasha.state).toBe('ON_CAT_BED');
    expect(natasha.y).toBe(bedY);

    const blindProfile = adaptMeowListingToCats({
      animalId: 'blind-test',
      animalName: 'Starlight',
      primaryPhotoId: null,
      description: 'Starlight is a 4-year-old blind gentle tabby who loves calm voices.',
      physical: { sex: 'Female', age: { label: 'Adult' }, breed: { primary: 'Domestic Short Hair' } },
    })[0];
    const starlight = createCatRuntimeEntity(blindProfile, 0);
    starlight.state = 'WATCHING';
    const stressBefore = starlight.stats.stress;
    applyPetGesture(starlight, 'chin', 'STROKE', 0.3, noopEmote);
    expect(starlight.stats.stress).toBeGreaterThan(stressBefore);
    expect(starlight.isBeingPetted).toBe(false);

    starlight.stats.stress = 10;
    triggerSnapCall([starlight], { x: 0, z: 4, yaw: 0, crouching: true, speed: 0 }, noopEmote);
    expect((starlight.heardVoiceUntil ?? 0) > Date.now()).toBe(true);
    const trustBefore = starlight.stats.trust;
    applyPetGesture(starlight, 'chin', 'STROKE', 0.4, noopEmote);
    expect(starlight.stats.trust).toBeGreaterThan(trustBefore);
    expect(starlight.isBeingPetted).toBe(true);

    starlight.state = 'HELD';
    const heldStress = starlight.stats.stress;
    applyFastDartReaction(starlight, noopEmote);
    expect(starlight.state).toBe('HELD');
    expect(starlight.stats.stress).toBe(heldStress);
  });

  it('keeps food bowl active while bonded partner is still eating, aborts grooming if partner leaves, and avoids social-buff spam', () => {
    const natasha = createCatRuntimeEntity(byName.get('Natasha')!, 0);
    const vera = createCatRuntimeEntity(byName.get('Vera')!, 1);
    const bowl = {
      kind: 'food_bowl' as const,
      id: 'main-bowl',
      x: ROOM_LANDMARKS.foodBowl.x,
      z: ROOM_LANDMARKS.foodBowl.z,
      foodId: 'wet_pate' as const,
      active: true,
    };

    natasha.state = 'EATING';
    natasha.x = bowl.x - 1.12;
    natasha.z = bowl.z;
    natasha.stats.hunger = 5;
    vera.state = 'EATING';
    vera.x = bowl.x + 1.12;
    vera.z = bowl.z;
    vera.stats.hunger = 45;

    tickCatAI(
      natasha,
      {
        player: { x: 0, z: 2, yaw: 0, crouching: true, speed: 0 },
        allCats: [natasha, vera],
        floorObjects: [bowl],
        emitEmote: noopEmote,
      },
      0.2
    );
    expect(natasha.state).toBe('WATCHING');
    expect(bowl.active).toBe(true);

    natasha.state = 'GROOMING_PARTNER';
    natasha.stateTimer = 8;
    vera.state = 'USING_LITTER';
    tickCatAI(
      natasha,
      {
        player: { x: 0, z: 2, yaw: 0, crouching: true, speed: 0 },
        allCats: [natasha, vera],
        floorObjects: [bowl],
        emitEmote: noopEmote,
      },
      0.1
    );
    expect(natasha.state).toBe('WATCHING');

    natasha.state = 'WATCHING';
    vera.state = 'WATCHING';
    natasha.stats.trust = 40;
    natasha.stats.stress = 10;
    vera.stats.stress = 20;
    natasha.x = 0;
    natasha.z = 8;
    vera.x = 1.0;
    vera.z = 8;
    natasha.socialBuffActive = false;
    vera.socialBuffActive = false;
    natasha.bondedActionCooldown = 99;
    vera.bondedActionCooldown = 99;

    const braverEmotes: string[] = [];
    const captureEmote = (_id: string, _sym: string, caption?: string) => {
      if (caption?.includes('braver')) braverEmotes.push(caption);
    };
    updateBondedDynamics([natasha, vera], 0, 2, 0.1, captureEmote);
    updateBondedDynamics([natasha, vera], 0, 2, 0.1, captureEmote);
    updateBondedDynamics([natasha, vera], 0, 2, 0.1, captureEmote);
    expect(vera.socialBuffActive).toBe(true);
    expect(braverEmotes).toHaveLength(1);
  });

  it('maintains symmetric 1-to-1 bonded links on edit/delete and keeps deleted MEOW cats dismissed across syncs', async () => {
    const store = new Map<string, string>();
    const prevWindow = (globalThis as { window?: unknown }).window;
    (globalThis as { window?: unknown }).window = {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => store.set(k, v),
        removeItem: (k: string) => store.delete(k),
      },
    };
    try {
      const tucker = byName.get('Tucker')!;
      const reeses = byName.get('Reeses')!;

      const { cat: catA } = await upsertManualCat({
        ...tucker,
        id: 'manual-test-a',
        name: 'TestA',
        source: 'manual',
        bonded_partner_id: tucker.id,
        bonded_role: 'mutual_pair',
      });
      let roster = getCachedMeowCats();
      expect(roster.find((c) => c.id === tucker.id)?.bonded_partner_id).toBe(catA.id);

      await upsertManualCat({
        ...catA,
        bonded_partner_id: reeses.id,
        bonded_role: 'mutual_pair',
      });
      roster = getCachedMeowCats();
      expect(roster.find((c) => c.id === tucker.id)?.bonded_partner_id).toBeNull();
      expect(roster.find((c) => c.id === reeses.id)?.bonded_partner_id).toBe(catA.id);

      await deleteCat(catA.id);
      roster = getCachedMeowCats();
      expect(roster.find((c) => c.id === catA.id)).toBeUndefined();
      expect(roster.find((c) => c.id === reeses.id)?.bonded_partner_id).toBeNull();

      await deleteCat(tucker.id);
      const rawV4 = JSON.parse(store.get('cat_interact_shelters_v4')!);
      const wa119 = rawV4.byShelter.wa119;
      const reconciled = reconcileMeowRoster(
        meowCats,
        {
          meowCats: wa119.cats,
          manualCats: rawV4.manualCats,
          overrides: wa119.overrides,
          knownMeowIds: wa119.knownIds,
          dismissedMeowIds: wa119.dismissedIds,
          lastSyncedAt: wa119.lastSyncedAt,
        },
        '2026-12-21T02:00:00Z'
      );
      expect(reconciled.mergedCats.find((c) => c.id === tucker.id)).toBeUndefined();
      expect(reconciled.newlyAdded).toHaveLength(0);
    } finally {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  });

  it('computes exact letterboxed coordinates for object-fit:contain images and syncs soundEngine mute state', () => {
    const portraitImg = {
      naturalWidth: 100,
      naturalHeight: 200,
      getBoundingClientRect: () => ({ left: 10, top: 20, width: 100, height: 100 }),
    };
    expect(getContainedImageNormPoint(20, 70, portraitImg)).toBeNull();
    const mid = getContainedImageNormPoint(60, 70, portraitImg);
    expect(mid).not.toBeNull();
    expect(mid!.nx).toBeCloseTo(0.5, 4);
    expect(mid!.ny).toBeCloseTo(0.5, 4);
    const leftEdge = getContainedImageNormPoint(35, 20, portraitImg);
    expect(leftEdge!.nx).toBeCloseTo(0, 4);
    expect(leftEdge!.ny).toBeCloseTo(0, 4);

    soundEngine.setMuted(true);
    expect(soundEngine.isMuted()).toBe(true);
    soundEngine.setMuted(false);
    expect(soundEngine.isMuted()).toBe(false);
  });
});

describe('Multi-Shelter Pulling, Shelter Switcher & Auto-Sync Store', () => {
  it('parses Petfinder shelter IDs from both raw codes and Petfinder member URLs', () => {
    expect(parsePetfinderDisplayId('WA119')).toBe('WA119');
    expect(parsePetfinderDisplayId('  wa40  ')).toBe('WA40');
    expect(
      parsePetfinderDisplayId(
        'https://www.petfinder.com/member/us/wa/shoreline/seattle-area-feline-rescue-wa40/'
      )
    ).toBe('WA40');
    expect(
      parsePetfinderDisplayId('https://www.petfinder.com/member/us/or/hood-river/columbia-or20?tab=cats')
    ).toBe('OR20');
    expect(parsePetfinderDisplayId('not-a-shelter')).toBeNull();
    expect(parsePetfinderDisplayId('')).toBeNull();
  });

  it('loads real bundled snapshots for multiple shelters and attaches accurate shelter metadata', () => {
    expect(BUILT_IN_SHELTERS.length).toBeGreaterThanOrEqual(6);

    const safeCats = getBundledCatsForShelter('wa40');
    const kitsapCats = getBundledCatsForShelter('wa41');
    const allCats = getBundledCatsForShelter(ALL_SHELTERS_ID);

    expect(safeCats.length).toBeGreaterThan(0);
    expect(kitsapCats.length).toBeGreaterThan(0);
    expect(allCats.length).toBeGreaterThan(safeCats.length + kitsapCats.length);

    expect(safeCats[0].shelter_id).toBe('wa40');
    expect(safeCats[0].shelter_name).toBe('Seattle Area Feline Rescue');
    expect(safeCats[0].source).toBe('shelter_sync');

    const adaptedCustom = adaptShelterListingToCats(
      {
        animalId: 'custom-cat-1',
        animalName: 'Mochi',
        primaryPhotoId: null,
        description: 'Mochi is a 1-year-old calico sweetheart who loves wand toys.',
        physical: { sex: 'Female', age: { label: 'Young' }, breed: { primary: 'Domestic Short Hair' } },
      },
      {},
      {
        id: 'or20',
        name: 'Columbia Gorge Humane Society',
        location: 'Hood River, OR',
      }
    );
    expect(adaptedCustom).toHaveLength(1);
    expect(adaptedCustom[0].shelter_id).toBe('or20');
    expect(adaptedCustom[0].shelter_name).toBe('Columbia Gorge Humane Society');
    expect(adaptedCustom[0].source).toBe('shelter_sync');
  });

  it('persists selected shelter, supports All Shelters view, and toggles auto-sync state', () => {
    const store = new Map<string, string>();
    const prevWindow = (globalThis as { window?: unknown }).window;
    (globalThis as { window?: unknown }).window = {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => store.set(k, v),
        removeItem: (k: string) => store.delete(k),
      },
    };
    try {
      expect(getAvailableShelters().length).toBe(BUILT_IN_SHELTERS.length);
      expect(getSelectedShelterId()).toBe('wa119');
      expect(getAutoSyncEnabled()).toBe(true);

      setSelectedShelterId('wa40');
      expect(getSelectedShelterId()).toBe('wa40');
      const safeRoster = getCachedCatsForShelter('wa40');
      expect(safeRoster.length).toBeGreaterThan(0);
      expect(safeRoster.every((c) => c.shelter_id === 'wa40')).toBe(true);

      setSelectedShelterId(ALL_SHELTERS_ID);
      expect(getSelectedShelterId()).toBe(ALL_SHELTERS_ID);
      const allRoster = getCachedCatsForShelter(ALL_SHELTERS_ID);
      expect(allRoster.length).toBeGreaterThan(safeRoster.length);

      setAutoSyncEnabled(false);
      expect(getAutoSyncEnabled()).toBe(false);
      setAutoSyncEnabled(true);
      expect(getAutoSyncEnabled()).toBe(true);

      // Visual pixelator override persists even for a bundled non-MEOW shelter cat before live sync!
      const kitsapCat = getBundledCatsForShelter('wa41')[0];
      expect(kitsapCat).toBeDefined();
      saveCatVisualOverride(kitsapCat.id, {
        pixelated_cutout_url: 'data:image/png;base64,iVBORw0KGgo=',
        use_pixelated_cutout: true,
      });
      const kitsapAfter = getCachedCatsForShelter('wa41').find((c) => c.id === kitsapCat.id);
      expect(kitsapAfter?.visual_config.use_pixelated_cutout).toBe(true);
      expect(kitsapAfter?.visual_config.pixelated_cutout_url).toBe('data:image/png;base64,iVBORw0KGgo=');
    } finally {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  });
});

describe('100% Bio-Faithful Personality Inference, Negation & Zero-Contradiction Audit', () => {
  it('assigns exact bio-accurate traits to every MEOW Cat Rescue cat without false positives', () => {
    const byName = new Map(getBundledMeowCats().map((c) => [c.name, c]));

    // Dolly Purrton: lovebug, loves being held, lap cuddler, motorboat purr, diva — NOT defensive/spicy!
    const dolly = byName.get('Dolly Purrton')!;
    expect(dolly.personalities).toContain('affection_sponge');
    expect(dolly.personalities).toContain('hold_tolerant');
    expect(dolly.personalities).toContain('lap_seeker');
    expect(dolly.personalities).toContain('calming_purrer');
    expect(dolly.personalities).toContain('toy_fanatic');
    expect(dolly.personalities).toContain('sassy_fickle');
    expect(dolly.personalities).not.toContain('defensive_spicy');
    expect(dolly.personalities).not.toContain('abrupt_boundary');

    // Sailor: Velcro cuddler, loves being held, laps, loud purr AND clear abrupt overstimulation boundary
    const sailor = byName.get('Sailor')!;
    expect(sailor.personalities).toContain('affection_sponge');
    expect(sailor.personalities).toContain('lap_seeker');
    expect(sailor.personalities).toContain('hold_tolerant');
    expect(sailor.personalities).toContain('calming_purrer');
    expect(sailor.personalities).toContain('abrupt_boundary');
    expect(sailor.personalities).toContain('play_bitey_rascal');

    // Tucker: loves lots of pets & soft bedding, food-motivated, play-bitey love nips
    const tucker = byName.get('Tucker')!;
    expect(tucker.personalities).toContain('affection_sponge');
    expect(tucker.personalities).toContain('play_bitey_rascal');
    expect(tucker.personalities).toContain('tail_flick_warner');
    expect(tucker.personalities).toContain('kneading_baker');
    expect(tucker.personalities).toContain('food_motivated');

    // Natasha & Vera: Natasha hates being held, settles in quickly, lap seeker, social anchor;
    // Vera is slow to warm, headbutt greeter, bonded dependent, NOT a lap seeker!
    const natasha = byName.get('Natasha')!;
    const vera = byName.get('Vera')!;
    expect(natasha.personalities).toContain('pickup_hater');
    expect(natasha.personalities).toContain('instant_trust');
    expect(natasha.personalities).toContain('lap_seeker');
    expect(natasha.personalities).toContain('social_anchor');
    expect(natasha.personalities).not.toContain('hold_tolerant');
    expect(vera.personalities).toContain('slow_to_warm');
    expect(vera.personalities).toContain('headbutt_greeter');
    expect(vera.personalities).toContain('bonded_dependent');
    expect(vera.personalities).toContain('partner_mirror');
    expect(vera.personalities).not.toContain('lap_seeker');

    // Reeses: vocal, neck/rump scratches, bossy/sassy, curious, social eater — NOT a lap seeker
    const reeses = byName.get('Reeses')!;
    expect(reeses.personalities).toContain('affection_sponge');
    expect(reeses.personalities).toContain('vocal_extrovert');
    expect(reeses.personalities).toContain('chin_scratch_addict');
    expect(reeses.personalities).toContain('sassy_fickle');
    expect(reeses.personalities).not.toContain('lap_seeker');

    // Cady & Regina: Cady is shy trill-leader follower; Regina is bold playful anchor
    const cady = byName.get('Cady')!;
    const regina = byName.get('Regina')!;
    expect(cady.personalities).toContain('shy_gentle');
    expect(cady.personalities).toContain('slow_to_warm');
    expect(cady.personalities).toContain('trill_leader');
    expect(cady.personalities).toContain('bonded_dependent');
    expect(regina.personalities).toContain('bold_adventurer');
    expect(regina.personalities).toContain('social_anchor');
    expect(regina.personalities).toContain('zoomie_sprinter');
  });

  it('enforces zero personality contradictions across all 160+ bundled shelter cats', () => {
    const allCats = getBundledCatsForShelter(ALL_SHELTERS_ID);
    expect(allCats.length).toBeGreaterThanOrEqual(150);

    for (const cat of allCats) {
      const s = new Set(cat.personalities);
      expect(cat.personalities.length, `${cat.name} trait count`).toBeGreaterThanOrEqual(3);
      expect(cat.personalities.length, `${cat.name} trait count`).toBeLessThanOrEqual(8);

      // Every trait ID must be a valid catalog trait
      for (const tid of cat.personalities) {
        expect(PERSONALITY_MAP[tid], `Unknown trait ${tid} on ${cat.name}`).toBeDefined();
      }

      // Zero contradictory pairs
      expect(s.has('hold_tolerant') && s.has('pickup_hater'), `${cat.name}: hold+pickup_hater`).toBe(false);
      expect(
        s.has('ultra_lazy') && (s.has('zoomie_sprinter') || s.has('toy_fanatic')),
        `${cat.name}: lazy+hyper`
      ).toBe(false);
      expect(
        s.has('gentle_softie') && s.has('defensive_spicy'),
        `${cat.name}: gentle+spicy`
      ).toBe(false);
      expect(
        (s.has('shy_gentle') || s.has('slow_to_warm') || s.has('skittish_hider')) &&
          (s.has('instant_trust') || s.has('puppy_extrovert')),
        `${cat.name}: shy+extrovert`
      ).toBe(false);
      expect(
        s.has('affection_sponge') && s.has('independent_aloof'),
        `${cat.name}: affection+aloof`
      ).toBe(false);
      expect(
        (s.has('bonded_dependent') || s.has('partner_mirror') || s.has('social_anchor')) &&
          !cat.bonded_partner_id,
        `${cat.name}: bonded trait without partner`
      ).toBe(false);
    }

    // Verify shelter kennel age parsing ignores "children over the age of 10 years old"
    expect(
      parseAgeMonths(
        'Meet Rupaul! Rupaul may do best in a home with children over the age of 10 years old. Age: 2yrs 0mths 2wks',
        'Adult'
      )
    ).toBe(24);
    expect(
      parseAgeMonths(
        'Pepper Jack may do best in a home with children over the age of 10 years old.',
        'Kitten'
      )
    ).toBe(5);
  });

  it('respects negations (including smart apostrophes) and detects specialty traits like floppy_ragdoll, paw_sensitive & picky_gourmet', () => {
    const negated = inferAdaptiveProfile(
      'Dari',
      'She is not a lap cat, doesn\u2019t chatter much, doesn\u2019t flee from fear, and prefers petting over being held. She loves soft purrs and back rubs.',
      120,
      null
    );
    expect(negated.personalities).toContain('pickup_hater');
    expect(negated.personalities).toContain('bold_adventurer');
    expect(negated.personalities).toContain('calming_purrer');
    expect(negated.personalities).not.toContain('lap_seeker');
    expect(negated.personalities).not.toContain('chatter_chirper');
    expect(negated.personalities).not.toContain('vocal_extrovert');
    expect(negated.personalities).not.toContain('hold_tolerant');

    const specialty = inferAdaptiveProfile(
      'Mochi',
      'Mochi is a floppy Ragdoll who goes limp in your arms, is a picky eater who prefers gourmet wet food, and doesn\u2019t like her paws touched.',
      36,
      null,
      'Ragdoll'
    );
    expect(specialty.personalities).toContain('floppy_ragdoll');
    expect(specialty.personalities).toContain('picky_gourmet');
    expect(specialty.personalities).toContain('paw_sensitive');
  });

  it('cross-links shelter-annotated bonded pairs accurately without matching unrelated cats', () => {
    const wa41 = getBundledCatsForShelter('wa41');
    const byName = new Map(wa41.map((c) => [c.name, c]));
    const dayle = byName.get('Dayle - Bonded W/ Maggie')!;
    const maggie = byName.get('Maggie - Bonded W/ Dayle')!;
    const peppers = byName.get('Peppers')!;
    const pepperJack = byName.get('Pepper Jack - Bonded W/ Muenster')!;
    const muenster = byName.get('Muenster - Bonded W/ Pepper Jack')!;

    expect(dayle.bonded_partner_id).toBe(maggie.id);
    expect(maggie.bonded_partner_id).toBe(dayle.id);
    expect(pepperJack.bonded_partner_id).toBe(muenster.id);
    expect(muenster.bonded_partner_id).toBe(pepperJack.id);
    expect(peppers.bonded_partner_id).toBeNull();
  });
});
