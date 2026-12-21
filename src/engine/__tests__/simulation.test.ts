import { describe, expect, it } from 'vitest';
import { PERSONALITY_MAP, PERSONALITY_TRAITS } from '../../data/personalities';
import { FOOD_CATALOG, getBundledMeowCats, TOY_CATALOG } from '../../data/starterCats';
import {
  adaptMeowListingToCats,
  computeAgeSizeScale,
  getAgeLifeStage,
  linkCrossReferencedBondedPairs,
} from '../catProfileAdapter';
import { reconcileMeowRoster } from '../../lib/catStore';
import { buildShadedRamp, hexToRgb, rgbToHex, rgbToHsl } from '../spriteCompositor';
import { buildModularSpriteLayers, SPRITE_SIZE } from '../../assets/sprites/pixelLayers';
import {
  applyHandFeed,
  applyPetGesture,
  applyWandWave,
  createCatRuntimeEntity,
  createInitialMischiefProps,
  evaluatePickupAttempt,
  resolveRoomCollisions,
  ROOM_LANDMARKS,
  tickCatAI,
  triggerSnapCall,
} from '../behaviorEngine';
import { updateBondedDynamics } from '../bondedSystem';
import { GestureDetector, resolvePetZone } from '../gestureDetector';
import {
  analyzeCatPixels,
  applyMaskBrushStroke,
  buildExactCatPixelGrid,
  decontaminateEdgeColors,
  labToRgb,
  refineNeuralCatMask,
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

    // 6. Interactive Keep/Erase mask brush modifies mask cleanly
    const mockSession: PreparedCatSession = {
      width: 100,
      height: 100,
      originalRgba: fringeImg,
      initialAlphaMatte: new Uint8Array(fringeAlpha),
      alphaMatte: fringeAlpha,
      initialCatMask: new Uint8Array(fringeMask),
      catMask: new Uint8Array(fringeMask),
      previewDataUrl: '',
      usedNeuralAI: true,
      modelUsed: 'isnet_fp16',
    };
    applyMaskBrushStroke(mockSession, 0.5, 0.5, 0.08, false);
    expect(mockSession.catMask[50 * 100 + 50]).toBe(0);
    applyMaskBrushStroke(mockSession, 0.5, 0.5, 0.08, true);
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
});
