export type CatSex = 'male' | 'female' | 'unknown';

export type BaseBodyType =
  | 'sleek_shorthair'
  | 'athletic_shorthair'
  | 'stocky_round_shorthair'
  | 'petite_longhair'
  | 'large_fluffy_longhair'
  | 'thin_small';

export type PatternType =
  | 'solid'
  | 'stripes_tabby'
  | 'spots'
  | 'blotchy_calico'
  | 'tuxedo'
  | 'bicolor';

export type SpriteAnimState =
  | 'idle'
  | 'walk'
  | 'sit'
  | 'loaf'
  | 'sleep'
  | 'stretch'
  | 'hide'
  | 'hiss'
  | 'pounce'
  | 'play'
  | 'eat'
  | 'belly_up'
  | 'knead'
  | 'dig'
  | 'purr_lean'
  | 'groom'
  | 'cuddle'
  | 'jump';

export type EyeExpression =
  | 'normal'
  | 'blink'
  | 'slow_blink'
  | 'wide_scared'
  | 'half_closed_happy';

export type PetZone =
  | 'head'
  | 'chin'
  | 'ears'
  | 'back'
  | 'belly'
  | 'belly_high_trust'
  | 'belly_low_trust'
  | 'paws'
  | 'torso';

export type FoodId =
  | 'wet_pate'
  | 'salmon_treats'
  | 'chicken_bites'
  | 'calming_kibble'
  | 'tuna_puree'
  | 'freeze_dried_minnows'
  | 'catnip_drops'
  | 'goat_milk';

export type ToyId =
  | 'feather_wand'
  | 'rolling_ball'
  | 'leaf_puzzle'
  | 'laser_pointer'
  | 'catnip_mouse'
  | 'crinkle_tunnel'
  | 'treat_maze';

export type AgeLifeStage =
  | 'Tiny Kitten'
  | 'Kitten'
  | 'Junior'
  | 'Young Adult'
  | 'Adult'
  | 'Senior';

export type CatSpecialNeed =
  | 'wobbly_ch'          // Cerebellar hypoplasia — cute wobble & playful tumbles
  | 'happy_drooler'      // Drools happily when deeply purring
  | 'anxiety_meds'       // Anxiety / behavioral regulation meds — read boundaries carefully
  | 'social_eater'       // Prefers human company nearby while eating
  | 'catio_window_lover' // Loves watching outside through the sunny window
  | 'senior_gentle'      // Senior comfort — naps on cat beds, gentle strokes
  | 'kitten_antics'      // Young kitten burst energy & tiny age-scaled paws
  | 'hoarding_survivor'  // Grateful for soft bedding, fresh food & patience
  | 'gi_sensitive'       // Stress-sensitive tummy / special diet
  | 'deaf'               // Relies on visual cues instead of snapping/pspsps
  | 'visually_impaired'  // Relies more on sound cues & gentle voice before touch
  | 'solo_only'          // Prefers being the one-and-only cat
  | 'needs_cat_friend'   // Loves other cats / wants feline company
  | 'foster_home'        // Currently residing in a MEOW foster home
  | 'kinked_tail';       // Cute kinked tail quirk

export interface VisualConfig {
  base_body: BaseBodyType;
  size_scale: number;
  pattern_type: PatternType;
  primary_hex: string;
  secondary_hex: string;
  tertiary_hex?: string;
  eye_hex: string;
  accent_hex: string;
  pixelated_cutout_url?: string | null;
  use_pixelated_cutout?: boolean;
  photo_matched?: boolean;
}

export interface TrustThresholds {
  warm: number;
  deep: number;
}

export interface ShelterConfig {
  id: string;
  displayId: string;
  organizationId?: string;
  name: string;
  shortName: string;
  location: string;
  websiteUrl: string;
  description?: string;
  isCustom?: boolean;
  isNearbyDiscovered?: boolean;
  lat?: number;
  lon?: number;
  city?: string;
  state?: string;
  postalCode?: string;
  driveMinutes?: number;
  driveDistanceMiles?: number;
  driveTimeSource?: 'osrm' | 'estimated';
  adoptableCatCount?: number;
}

export interface UserLocation {
  lat: number;
  lon: number;
  label: string;
  source: 'gps' | 'ip' | 'manual';
  updatedAt: string;
}

export interface NearbySearchResult {
  location: UserLocation;
  shelters: ShelterConfig[];
  totalScanned: number;
  withCatsCount: number;
  maxDriveMinutes: number;
  driveTimeSource: 'osrm' | 'estimated' | 'mixed';
  searchedAt: string;
}

export interface CatProfile {
  id: string;
  name: string;
  sex: CatSex;
  age_months: number;
  life_stage?: AgeLifeStage;
  breed_description: string;
  bio: string;
  photo_url: string | null;
  external_url?: string | null;
  source?: 'meow_rescue' | 'shelter_sync' | 'manual';
  source_listing_id?: string | null;
  shelter_id?: string;
  shelter_name?: string;
  shelter_location?: string;
  bonded_partner_id: string | null;
  bonded_role: string | null;
  visual_config: VisualConfig;
  key_intelligence: number;
  key_energy: number;
  key_health_baseline: number;
  key_vocal: number;
  key_neediness: number;
  stress_gi_sensitive: boolean;
  special_needs: CatSpecialNeed[];
  care_notes?: string[];
  personalities: string[];
  favorite_foods: FoodId[];
  favorite_toys: ToyId[];
  liked_pet_zones: PetZone[];
  disliked_pet_zones: PetZone[];
  trust_thresholds: TrustThresholds;
  created_at: string;
}

export type TraitCategory =
  | 'Social & Trust'
  | 'Energy & Play'
  | 'Touch & Boundaries'
  | 'Vocal & Expressive'
  | 'Quirks & Intellect'
  | 'Bonded & Stress';

export interface TraitModifiers {
  id: string;
  label: string;
  category: TraitCategory;
  description: string;
  trustGainMult: number;
  startleRadius: number;
  petTolerance: number;
  overstimRate: number;
  aggressionBias: number;
  vocalFreq: number;
  playDrive: number;
  pickupTolerance: number;
  approachBias: number;
  jealousyTrigger?: boolean;
}

export interface CatBrain {
  trustGainMult: number;
  startleRadius: number;
  petTolerance: number;
  overstimRate: number;
  aggressionBias: number;
  vocalFreq: number;
  playDrive: number;
  pickupTolerance: number;
  approachBias: number;
  jealousyTrigger: boolean;
  intelligence: number;
  energyBaseline: number;
  healthBaseline: number;
  vocalKey: number;
  neediness: number;
  stressGiSensitive: boolean;
  isPlayBitey: boolean;
  isSpicy: boolean;
  isSlowBlinker: boolean;
  isSnapResponder: boolean;
  isTrillLeader: boolean;
  isUnderBedLurker: boolean;
  isFloppyPickup: boolean;
  isSocialAnchor: boolean;
  isBondedDependent: boolean;
  isAbruptBoundary: boolean;
  mischiefDrive: number;
  // Adaptive cat-specific needs flags
  isWobblyCH: boolean;
  isHappyDrooler: boolean;
  isSocialEater: boolean;
  isWindowLover: boolean;
  isSeniorGentle: boolean;
  isKittenAntics: boolean;
  isDeaf: boolean;
  isVisuallyImpaired: boolean;
  hasAnxietyMeds: boolean;
}

export type PerchId =
  | 'table_top'
  | 'cat_tree_lower'
  | 'cat_tree_mid'
  | 'cat_tree_top'
  | 'cat_tree_cubby';

export type CatAIState =
  | 'HIDING'
  | 'WATCHING'
  | 'APPROACHING'
  | 'INTERACTING'
  | 'LEADING'
  | 'OVERSTIMULATED'
  | 'FLEEING'
  | 'USING_LITTER'
  | 'SLEEPING'
  | 'ON_CAT_BED'
  | 'ON_PERCH'
  | 'CLIMBING'
  | 'JUMPING'
  | 'MISCHIEF'
  | 'CUDDLING_PARTNER'
  | 'GROOMING_PARTNER'
  | 'PLAYING'
  | 'EATING'
  | 'HELD'
  | 'STRESSED_DIARRHEA';

export interface CatStats {
  trust: number;
  hunger: number;
  energy: number;
  health: number;
  stress: number;
  overstimulation: number;
  litterNeed: number;
}

export interface FloatingEmote {
  id: string;
  catId: string;
  symbol: string;
  caption?: string;
  createdAt: number;
  durationMs: number;
  offsetX: number;
}

export interface CatRuntimeEntity {
  profile: CatProfile;
  brain: CatBrain;
  stats: CatStats;
  state: CatAIState;
  animState: SpriteAnimState;
  eyeExpression: EyeExpression;
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  targetX: number;
  targetZ: number;
  facing: -1 | 1;
  stateTimer: number;
  animFrame: number;
  vocalCooldown: number;
  isPurring: boolean;
  isBeingPetted: boolean;
  pettedDuration: number;
  socialBuffActive: boolean;
  jealousyActive: boolean;
  tailFlickWarning: boolean;
  puzzleProgress: number;
  mischiefTargetId: string | null;
  bondedActionCooldown: number;
  wobblePhase: number;
  perchId?: PerchId | null;
  climbPlan?: {
    approachX: number;
    approachZ: number;
    steps: { x: number; y: number; z: number; perchId: PerchId | null }[];
    nextState: CatAIState;
    crouchTimer: number;
    arrivedAtBase: boolean;
  } | null;
  jumpFrom?: { x: number; y: number; z: number } | null;
  jumpTo?: { x: number; y: number; z: number } | null;
  jumpProgress?: number;
  jumpDuration?: number;
  jumpArcHeight?: number;
  jumpNextState?: CatAIState;
  jumpNextPerchId?: PerchId | null;
  jumpCooldown?: number;
  heardVoiceUntil?: number;
  lastCaption: string | null;
  captionUntil: number;
}

export interface FoodDefinition {
  id: FoodId;
  name: string;
  shortName: string;
  description: string;
  color: string;
  accentColor: string;
  hungerRestore: number;
  trustBonus: number;
  stressRelief: number;
  catnipEffect?: boolean;
}

export interface ToyDefinition {
  id: ToyId;
  name: string;
  shortName: string;
  description: string;
  color: string;
  accentColor: string;
  kind: 'wand' | 'ball' | 'puzzle' | 'laser' | 'mouse' | 'tunnel';
}
