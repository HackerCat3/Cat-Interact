import type {
  AgeLifeStage,
  BaseBodyType,
  CatProfile,
  CatSex,
  CatSpecialNeed,
  FoodId,
  PatternType,
  PetZone,
  ToyId,
  VisualConfig,
} from '../types/cat';

export interface RawMeowAnimal {
  animalId: string;
  animalName: string;
  primaryPhotoId: string | null;
  description: string | null;
  physical?: {
    size?: { label?: string | null } | null;
    breed?: { primary?: string | null; secondary?: string | null; mixed?: boolean | null } | null;
    age?: { label?: string | null; value?: string | null } | null;
    sex?: string | null;
    color?: { primary?: string | null; secondary?: string | null; tertiary?: string | null } | null;
  } | null;
  publicUrl?: { url?: string | null } | null;
}

export const MEOW_PHOTO_BASE = 'https://dbw3zep4prcju.cloudfront.net/';
export const MEOW_SITE_URL = 'https://www.petfinder.com/';

/**
 * Computes a biologically realistic visual size scale purely from a cat's age in months
 * (plus a tiny subtle coat-build modifier so fluffy/stocky adults feel gently fuller while
 * same-age kittens/twins stay identically sized!).
 */
export function computeAgeSizeScale(ageMonths: number, baseBody?: BaseBodyType): number {
  const m = Math.max(1, ageMonths);
  let base: number;
  if (m <= 2) base = 0.56;
  else if (m <= 4) base = 0.64;
  else if (m <= 6) base = 0.72;
  else if (m <= 8) base = 0.80;
  else if (m <= 11) base = 0.88;
  else if (m <= 15) base = 0.94;
  else if (m <= 22) base = 0.99;
  else if (m <= 95) base = 1.04;
  else base = 1.05; // Senior adult

  let buildMod = 0;
  if (baseBody === 'large_fluffy_longhair' || baseBody === 'stocky_round_shorthair') {
    buildMod = 0.04;
  } else if (baseBody === 'thin_small' || baseBody === 'petite_longhair') {
    buildMod = -0.03;
  }
  return Number(Math.max(0.54, Math.min(1.14, base + buildMod)).toFixed(2));
}

export function getAgeLifeStage(ageMonths: number): AgeLifeStage {
  if (ageMonths <= 4) return 'Tiny Kitten';
  if (ageMonths <= 9) return 'Kitten';
  if (ageMonths <= 14) return 'Junior';
  if (ageMonths <= 24) return 'Young Adult';
  if (ageMonths < 96) return 'Adult';
  return 'Senior';
}

const WORD_NUMS: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
};

/**
 * Extracts exact age in months from rescue bio text ("7-month-old", "11 years old",
 * "One year old", "3-year old"), falling back to Petfinder's age label.
 */
export function parseAgeMonths(bio: string, ageLabel?: string | null): number {
  const lower = bio.toLowerCase();

  // Months (numeric or word) — require "old" or an explicit age-phrasing prefix so duration phrases
  // like "spent 3 months in foster care" are never mistaken for the cat's age.
  const monthNum = lower.match(
    /\b(\d{1,2})\s*-?\s*months?\s*-?\s*old\b|\b(?:is|are|about|approx\.?|approximately|around|aged)\s+(\d{1,2})\s*-?\s*months?\b/
  );
  if (monthNum) {
    const n = parseInt(monthNum[1] ?? monthNum[2], 10);
    if (n >= 1 && n <= 24) return n;
  }
  const monthWord = lower.match(
    /\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s*-?\s*months?\s*-?\s*old\b/
  );
  if (monthWord && WORD_NUMS[monthWord[1]]) return WORD_NUMS[monthWord[1]];

  // Weeks
  const weekNum = lower.match(/\b(\d{1,2})\s*-?\s*weeks?\s*-?\s*old\b/);
  if (weekNum) {
    return Math.max(1, Math.round(parseInt(weekNum[1], 10) / 4));
  }

  // Years (numeric or word) — require "old" or an explicit age-phrasing prefix so duration phrases
  // like "lived with dogs for 2 years" are never mistaken for the cat's age.
  const yrNum = lower.match(
    /\b(\d{1,2}(?:\.\d)?)\s*-?\s*years?\s*-?\s*old\b|\b(?:is|are|about|approx\.?|approximately|around|aged)\s+(\d{1,2}(?:\.\d)?)\s*-?\s*years?\b/
  );
  if (yrNum) {
    const y = parseFloat(yrNum[1] ?? yrNum[2]);
    if (y >= 0.5 && y <= 25) return Math.round(y * 12);
  }
  const yrWord = lower.match(
    /\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen)\s*-?\s*years?\s*-?\s*old\b/
  );
  if (yrWord && WORD_NUMS[yrWord[1]]) return WORD_NUMS[yrWord[1]] * 12;

  const lbl = (ageLabel ?? '').toLowerCase();
  if (lbl.includes('baby') || lbl.includes('kitten')) return 5;
  if (lbl.includes('young')) return 16;
  if (lbl.includes('senior')) return 120;
  return 36;
}

export interface ShelterMeta {
  id: string;
  name: string;
  location?: string;
  websiteUrl?: string;
}

const DEFAULT_MEOW_META: ShelterMeta = {
  id: 'wa119',
  name: 'MEOW Cat Rescue',
  location: 'Kirkland, WA',
  websiteUrl: 'https://meowcatrescue.org/adopt/available-cats/',
};

function cleanBioText(
  raw: string | null | undefined,
  animalName?: string,
  shelterMeta: ShelterMeta = DEFAULT_MEOW_META
): string {
  if (!raw) {
    return shelterMeta.location
      ? `Adoptable cat from ${shelterMeta.name} in ${shelterMeta.location}.`
      : `Adoptable cat from ${shelterMeta.name}.`;
  }
  // Strip repeated adoption hours boilerplate after "***"
  const parts = raw.split(/\n\s*\*{3,}\s*\n/);
  let text = parts[0].replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  // Strip redundant leading title line repeating the listing name (e.g. "Tucker\n\n..." or "MEET REESES!\n\n...")
  if (animalName) {
    const esc = animalName.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    text = text.replace(new RegExp(`^(?:MEET\\s+)?${esc}!?\\s*\\n+`, 'i'), '').trim();
  }
  return text;
}

function inferVisualFromText(
  name: string,
  bio: string,
  breedRaw: string,
  colorPrimary: string,
  colorSecondary: string,
  ageMonths: number
): VisualConfig {
  const txt = `${name} ${breedRaw} ${colorPrimary} ${colorSecondary} ${bio}`.toLowerCase();

  // Base body coat length
  let base_body: BaseBodyType = 'sleek_shorthair';
  if (/\blong\s*-?\s*hair|medium\s*-?\s*hair|fluffy|persian|ragdoll|maine coon/.test(txt)) {
    base_body = ageMonths <= 9 ? 'petite_longhair' : 'large_fluffy_longhair';
  } else if (/\bstocky|chubby|plump|round\b/.test(txt)) {
    base_body = 'stocky_round_shorthair';
  } else if (/\bathletic|zoomies|active|playful|kitten\b/.test(txt)) {
    base_body = 'athletic_shorthair';
  } else if (/\bpetite|tiny|small\b/.test(txt)) {
    base_body = 'thin_small';
  }

  // Coat colors & pattern
  let pattern_type: PatternType = 'solid';
  let primary_hex = '#3D3B40';
  let secondary_hex = '#26252A';
  let tertiary_hex: string | undefined;
  let eye_hex = '#D9B643';
  let accent_hex = '#D89A9E';

  if (/\bdilute\s+tort/i.test(txt)) {
    pattern_type = 'blotchy_calico';
    primary_hex = '#8B8D92';
    secondary_hex = '#D6B392';
    tertiary_hex = '#CFC9C0';
    eye_hex = '#97B882';
  } else if (/\bcalico\b/.test(txt)) {
    pattern_type = 'blotchy_calico';
    primary_hex = '#F4EFE6';
    secondary_hex = '#DC7F36';
    tertiary_hex = '#242328';
    eye_hex = '#A8C67B';
    accent_hex = '#EA9FA8';
  } else if (/\btortoiseshell|tortie\b/.test(txt)) {
    pattern_type = 'blotchy_calico';
    primary_hex = '#2A2628';
    secondary_hex = '#D07A34';
    tertiary_hex = '#E5BE8A';
    eye_hex = '#D4A53B';
  } else if (/\bflame\s*point\b/.test(txt)) {
    pattern_type = 'bicolor';
    primary_hex = '#F4ECE0';
    secondary_hex = '#E49D58';
    eye_hex = '#6BAEE8';
    accent_hex = '#E8A5AE';
  } else if (/\bsiamese|snowshoe\b/.test(txt)) {
    pattern_type = 'bicolor';
    primary_hex = '#45352C';
    secondary_hex = '#F5F1EA';
    eye_hex = '#5CA5E6';
    accent_hex = '#E8A3AB';
  } else if (/\borange\s*&\s*white|orange\s+and\s+white|ginger\s+and\s+white|buff\s*(?:&|and)\s*white\b/.test(txt)) {
    pattern_type = 'bicolor';
    primary_hex = '#E6984C';
    secondary_hex = '#F7F3EC';
    eye_hex = '#A6BA57';
    accent_hex = '#EC9FA8';
  } else if (/\bblue\s+tabby|gray\s*\/?\s*blue|silver\s+tabby|grey\s+tabby\b/.test(txt)) {
    pattern_type = 'stripes_tabby';
    primary_hex = '#7B848E';
    secondary_hex = '#495059';
    eye_hex = '#C7C968';
    accent_hex = '#C98A8E';
  } else if (/\bbrown\s+(?:classic\s+)?tabby|tabby\s*\(brown/.test(txt)) {
    pattern_type = 'stripes_tabby';
    primary_hex = '#8D7254';
    secondary_hex = '#3F3021';
    eye_hex = '#C4C954';
    accent_hex = '#C88078';
  } else if (/\borange\s+tabby|ginger\s+tabby|red\s+tabby|buff\s+tabby|cream\s+tabby|marmalade\b/.test(txt)) {
    pattern_type = 'stripes_tabby';
    primary_hex = '#DF7E34';
    secondary_hex = '#9E4C16';
    eye_hex = '#D9A034';
  } else if (/\b(?:orange|ginger|buff|cream|apricot|peach|tan)\b/.test(txt)) {
    pattern_type = 'stripes_tabby';
    primary_hex = '#DFA160';
    secondary_hex = '#B67232';
    eye_hex = '#D9B038';
  } else if (/\btorbie|caliby\b/.test(txt)) {
    pattern_type = 'blotchy_calico';
    primary_hex = '#6E5B4B';
    secondary_hex = '#D9853B';
    tertiary_hex = '#EAE3D8';
    eye_hex = '#B7C866';
  } else if (/\btabby\b/.test(txt)) {
    pattern_type = 'stripes_tabby';
    primary_hex = '#8D7254';
    secondary_hex = '#473728';
    eye_hex = '#C4C954';
  } else if (/\btuxedo|black\s*(?:&|and)\s*white\b/.test(txt)) {
    pattern_type = 'tuxedo';
    primary_hex = '#1E1E24';
    secondary_hex = '#F5F2EC';
    eye_hex = '#C8C55B';
  } else if (/\b(?:gray|grey|blue)\s*(?:&|and)\s*white\b/.test(txt)) {
    pattern_type = 'bicolor';
    primary_hex = '#7A818A';
    secondary_hex = '#F4F1EA';
    eye_hex = '#B4C768';
  } else if (/\bblack\s*\/?\s*smoke\b/.test(txt)) {
    pattern_type = 'solid';
    primary_hex = '#2B2B33';
    secondary_hex = '#464652';
    eye_hex = '#C8C962';
    accent_hex = '#383238';
  } else if (/\bblack\b|panther/.test(txt)) {
    pattern_type = 'solid';
    primary_hex = '#1D1D22';
    secondary_hex = '#2D2D35';
    eye_hex = '#C9CC58';
    accent_hex = '#322B30';
  } else if (/\bwhite\b/.test(txt)) {
    pattern_type = 'solid';
    primary_hex = '#F1EDE6';
    secondary_hex = '#DED8CE';
    eye_hex = '#6EB3E8';
  } else if (/\bgray|grey|blue\b/.test(txt)) {
    pattern_type = 'solid';
    primary_hex = '#6B7078';
    secondary_hex = '#4A4E56';
    eye_hex = '#9EC264';
  }

  // Override eye color when explicitly described in bio!
  if (/\bbright\s+green\s+eyes|emerald\s+eyes|green\s+eyes\b/.test(txt)) {
    eye_hex = '#6ED691';
  } else if (/\bblue\s+eyes\b/.test(txt)) {
    eye_hex = '#5EA9E8';
  } else if (/\bamber\s+eyes|copper\s+eyes|gold(?:en)?\s+eyes\b/.test(txt)) {
    eye_hex = '#E3A82B';
  } else if (/\byellow\s+eyes\b/.test(txt)) {
    eye_hex = '#DFC946';
  }

  return {
    base_body,
    size_scale: computeAgeSizeScale(ageMonths, base_body),
    pattern_type,
    primary_hex,
    secondary_hex,
    tertiary_hex,
    eye_hex,
    accent_hex,
  };
}

/**
 * Automatically derives all 5 Core Keys, 52-Trait Personality Stack, Special Needs,
 * Favorites, Petting Zones, and Care Notes strictly from the cat's real bio & age.
 */
export function inferAdaptiveProfile(
  _name: string,
  bio: string,
  ageMonths: number,
  bondedRole: string | null
): Pick<
  CatProfile,
  | 'key_intelligence'
  | 'key_energy'
  | 'key_health_baseline'
  | 'key_vocal'
  | 'key_neediness'
  | 'stress_gi_sensitive'
  | 'special_needs'
  | 'care_notes'
  | 'personalities'
  | 'favorite_foods'
  | 'favorite_toys'
  | 'liked_pet_zones'
  | 'disliked_pet_zones'
  | 'trust_thresholds'
> {
  const t = bio.toLowerCase();
  const traits = new Set<string>();
  const needs = new Set<CatSpecialNeed>();
  const careNotes: string[] = [];

  // Age-calibrated baseline Keys
  let intelligence = 6;
  let energy = ageMonths <= 9 ? 8 : ageMonths <= 24 ? 7 : ageMonths >= 96 ? 4 : 6;
  let health = ageMonths >= 96 ? 7 : 9;
  let vocal = 5;
  let neediness = 5;
  let giSensitive = false;

  // --- Detect Specific Real-World Needs & Quirks ---
  if (ageMonths <= 9) {
    needs.add('kitten_antics');
    careNotes.push('Growing kitten: bursts of playful energy followed by deep naps.');
  }
  if (ageMonths >= 96) {
    needs.add('senior_gentle');
    traits.add('nap_champion');
    careNotes.push('Senior sweetheart: prefers soft beds and calm, gentle handling.');
  }

  if (/cerebellar\s+hypoplasia|\bch\b|wobble|wobbly|balance\s+and\s+coordination/.test(t)) {
    needs.add('wobbly_ch');
    traits.add('bold_adventurer');
    careNotes.push('Cerebellar Hypoplasia (CH): adorable wobbly walk & playful tumbles on soft rugs.');
  }
  if (/drool|liquid appreciation/.test(t)) {
    needs.add('happy_drooler');
    careNotes.push('Happy drooler when deeply relaxed and purring.');
  }
  if (/medication|anxiety\s+and\s+behavioral|takes\s+meds/.test(t)) {
    needs.add('anxiety_meds');
    health = Math.min(health, 8);
    careNotes.push('Anxiety care: watch tail/ear signals closely and respect personal space.');
  }
  if (/social\s+eater|company\s+at\s+mealtime/.test(t)) {
    needs.add('social_eater');
    traits.add('food_motivated');
    careNotes.push('Social eater: enjoys having you sit calmly nearby while eating.');
  }
  if (/catio|fresh\s+air|watching\s+the\s+world/.test(t)) {
    needs.add('catio_window_lover');
    careNotes.push('Window & catio lover: enjoys gazing out the sunny window.');
  }
  if (/hoarding|awful\s+situation|skin\s+and\s+bones|displaced|displacement/.test(t)) {
    needs.add('hoarding_survivor');
    traits.add('food_motivated');
    careNotes.push('Appreciates clean bowls, soft beds, and patient reassurance.');
  }
  if (/sensitive\s+stomach|prescription\s+diet|renal|gi\s+sensitive|diarrhea|digestive/.test(t)) {
    needs.add('gi_sensitive');
    giSensitive = true;
    traits.add('nervous_tummy');
    careNotes.push('Gentle tummy: thrives on calm routines, wet food, or gentle kibble.');
  }
  if (/\bdeaf\b|hard\s+of\s+hearing/.test(t)) {
    needs.add('deaf');
    careNotes.push('Deaf / hard of hearing: approach visibly from the front instead of calling from behind.');
  }
  if (/\bblind\b|visually\s+impaired|one\s*-?\s*eyed/.test(t)) {
    needs.add('visually_impaired');
    careNotes.push('Visually impaired: call softly (Space / pspsps) before reaching in to pet.');
  }
  if (/no-feline-roommates|one\s+and\s+only|only\s+cat/.test(t)) {
    needs.add('solo_only');
  }
  if (/loves\s+(?:the\s+company\s+of\s+)?other\s+cats|adopted\s+with\s+one\s+of\s+them|feline\s+friend|littermate/.test(t)) {
    needs.add('needs_cat_friend');
  }
  if (/foster\s+home|not\s+at\s+the\s+shelter/.test(t)) {
    needs.add('foster_home');
  }
  if (/kinked\s+tail/.test(t)) {
    needs.add('kinked_tail');
  }

  // --- Personality & Keys NLP Mapping ---
  if (/overstimulated|love\s+nips?|may\s+bite|rough\s+play|unsolicited\s+swats/.test(t)) {
    traits.add('play_bitey_rascal');
    traits.add('tail_flick_warner');
    if (/may\s+bite|cat-savvy|personal\s+space/.test(t)) {
      traits.add('abrupt_boundary');
      traits.add('defensive_spicy');
    }
  }
  if (/zoomies|antics|bouncy|wild|energetic/.test(t)) {
    traits.add('zoomie_sprinter');
    energy = Math.min(10, energy + 2);
  }
  if (/toy\s+fanatic|wand\s+toys|crinkle\s+balls|fuzzy\s+mice|happily\s+play|play\s+session/.test(t)) {
    traits.add('toy_fanatic');
    energy = Math.min(10, energy + 1);
  }
  if (/motorboat\s+purr|loud(?:est)?\s+purr|rumbly\s+purr|purr\s+motor/.test(t)) {
    traits.add('calming_purrer');
    vocal = Math.min(10, vocal + 1);
  }
  if (/trill|conversation|let\s+you\s+know|vocal|chatty|talks/.test(t)) {
    traits.add('trill_leader');
    vocal = Math.min(10, vocal + 2);
  }
  if (/headbutt/.test(t)) {
    traits.add('headbutt_greeter');
  }
  if (/loves\s+being\s+held|cuddling\s+in\s+your\s+lap\s+or\s+arms|world-class\s+cuddler/.test(t)) {
    traits.add('hold_tolerant');
    traits.add('lap_seeker');
    neediness = Math.min(10, neediness + 2);
  }
  if (/doesn't\s+like\s+to\s+be\s+held|hates\s+being\s+held|not\s+a\s+fan\s+of\s+being\s+picked\s+up/.test(t)) {
    traits.add('pickup_hater');
  }
  if (/lap|snuggle|velcro|soak\s+up\s+all\s+the\s+love|loves\s+attention|affectionate|scritches/.test(t)) {
    traits.add('affection_sponge');
    traits.add('lap_seeker');
    neediness = Math.min(10, neediness + 2);
  }
  if (/shy|reserved|tentative|uncertain|slow\s+to\s+come\s+around|wary|patience|needs\s+a\s+few\s+weeks/.test(t)) {
    traits.add('shy_gentle');
    traits.add('slow_to_warm');
    traits.add('slow_blinker');
    neediness = Math.max(3, neediness - 1);
  }
  if (/mellow|quiet\s+kind\s+of\s+guy|calm|doesn't\s+ask\s+for\s+much/.test(t)) {
    traits.add('calm_observer');
    traits.add('quiet_shadow');
    energy = Math.max(3, energy - 2);
  }
  if (/bossy|sassy|diva|judgemental|judgmental|attitude|star\s+power/.test(t)) {
    traits.add('sassy_fickle');
    intelligence = Math.min(10, intelligence + 2);
  }
  if (/curious|explores|deep\s+thought|smart|clever|desk\s+supervision/.test(t)) {
    traits.add('curious_explorer');
    intelligence = Math.min(10, intelligence + 2);
  }
  if (/emotional\s+support|braver|under\s+her\s+wing|takes\s+.*\s+under/.test(t) || bondedRole === 'calm_anchor') {
    traits.add('social_anchor');
    traits.add('bold_adventurer');
  }
  if (/looks\s+to\s+her\s+sister|for\s+guidance|bonded/.test(t) || bondedRole === 'shy_follower') {
    traits.add('bonded_dependent');
    traits.add('partner_mirror');
  }
  if (/neck\s+scratches|chin\s+scratches|scritches/.test(t)) {
    traits.add('chin_scratch_addict');
  }
  if (/foodie|wet\s+food|appreciative\s+of\s+food|nutritious\s+food/.test(t)) {
    traits.add('food_motivated');
  }
  if (/soft\s+bedding|soft\s+beds|soft\s+places\s+to\s+sleep/.test(t)) {
    traits.add('kneading_baker');
  }
  if (/settle\s+in\s+quickly|adores\s+people|sweetheart/.test(t) && !traits.has('slow_to_warm')) {
    traits.add('instant_trust');
  }

  if (traits.size < 3) {
    traits.add('curious_explorer');
    traits.add('gentle_softie');
    traits.add('deep_stroke_lover');
  }

  // --- Adaptive Favorite Foods, Toys & Pet Zones ---
  const favFoods = new Set<FoodId>();
  if (/wet\s+food|pate/.test(t)) favFoods.add('wet_pate');
  if (traits.has('shy_gentle') || traits.has('slow_to_warm')) {
    favFoods.add('tuna_puree');
    favFoods.add('salmon_treats');
  }
  if (giSensitive || ageMonths >= 96 || needs.has('hoarding_survivor')) {
    favFoods.add('goat_milk');
    favFoods.add('calming_kibble');
  }
  if (energy >= 7) {
    favFoods.add('chicken_bites');
    favFoods.add('freeze_dried_minnows');
  }
  if (/playful|zoomies|diva/.test(t)) favFoods.add('catnip_drops');
  if (favFoods.size === 0) {
    favFoods.add('wet_pate');
    favFoods.add('salmon_treats');
  }

  const favToys = new Set<ToyId>();
  if (/fuzzy\s+mice|mouse/.test(t)) favToys.add('catnip_mouse');
  if (/crinkle|tunnel|box/.test(t) || traits.has('shy_gentle')) favToys.add('crinkle_tunnel');
  if (/wand|play/.test(t) || energy >= 6) favToys.add('feather_wand');
  if (/zoomies|ball|kitten/.test(t) || energy >= 7) {
    favToys.add('rolling_ball');
    favToys.add('laser_pointer');
  }
  if (intelligence >= 7) {
    favToys.add('leaf_puzzle');
    favToys.add('treat_maze');
  }
  if (favToys.size === 0) favToys.add('feather_wand');

  const likedZones = new Set<PetZone>(['chin', 'head', 'ears']);
  const dislikedZones = new Set<PetZone>(['paws']);
  if (/rump\s+scratch|back|scritches|pets/.test(t)) likedZones.add('back');
  if (/belly|cuddler|lovebug|lap/.test(t) && !traits.has('defensive_spicy')) {
    likedZones.add('belly_high_trust');
    dislikedZones.add('belly_low_trust');
  } else {
    dislikedZones.add('belly');
  }

  const isShy = traits.has('shy_gentle') || traits.has('slow_to_warm');
  const trust_thresholds = isShy ? { warm: 58, deep: 82 } : { warm: 35, deep: 72 };

  return {
    key_intelligence: Math.max(1, Math.min(10, intelligence)),
    key_energy: Math.max(1, Math.min(10, energy)),
    key_health_baseline: Math.max(1, Math.min(10, health)),
    key_vocal: Math.max(1, Math.min(10, vocal)),
    key_neediness: Math.max(1, Math.min(10, neediness)),
    stress_gi_sensitive: giSensitive,
    special_needs: [...needs],
    care_notes: careNotes,
    personalities: [...traits].slice(0, 8),
    favorite_foods: [...favFoods].slice(0, 4),
    favorite_toys: [...favToys].slice(0, 4),
    liked_pet_zones: [...likedZones],
    disliked_pet_zones: [...dislikedZones],
    trust_thresholds,
  };
}

/**
 * Extracts individual paragraph / sentence slices mentioning a specific partner name
 * from a combined bonded-pair bio so each partner gets THEIR OWN accurate traits & coat!
 */
function extractIndividualBioContext(fullBio: string, myName: string, otherName: string): string {
  const paras = fullBio.split(/\n+/).map((p) => p.trim()).filter(Boolean);
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const myRe = new RegExp(`\\b${esc(myName)}\\b`, 'i');
  const otherRe = new RegExp(`\\b${esc(otherName)}\\b`, 'i');
  const startsWithMe = new RegExp(`^["']?${esc(myName)}\\b(?!\\s*(?:&|and)\\s*${esc(otherName)}\\b)`, 'i');
  const startsWithOther = new RegExp(`^["']?${esc(otherName)}\\b(?!\\s*(?:&|and)\\s*${esc(myName)}\\b)`, 'i');

  const relevant: string[] = [];
  for (const p of paras) {
    // Dedicated paragraph specifically introducing this partner (even if it mentions the sibling later!)
    if (startsWithMe.test(p)) {
      relevant.push(p);
      continue;
    }
    if (startsWithOther.test(p)) {
      continue;
    }

    const hasMe = myRe.test(p);
    const hasOther = otherRe.test(p);
    if (hasMe && !hasOther) {
      relevant.push(p);
    } else if (hasMe && hasOther) {
      const sents = p.split(/(?<=[.!?])\s+/);
      for (const s of sents) {
        if (myRe.test(s) && !otherRe.test(s)) {
          relevant.push(s);
        } else if (myRe.test(s) && /\b(?:is a|are \d|years? old|months? old|bonded)\b/i.test(s)) {
          const clauses = s.split(/\s+and\s+/i);
          for (const c of clauses) {
            if (myRe.test(c) || /\b(?:years?|months?)\s+old\b/i.test(c)) {
              relevant.push(c);
            }
          }
        }
      }
    } else if (!hasMe && !hasOther && /\b(?:years?|months?)\s+old\b|foster|play|snuggle|lap/i.test(p)) {
      relevant.push(p);
    }
  }
  return relevant.length > 0 ? relevant.join('\n') : fullBio;
}

/**
 * Converts a live Petfinder shelter GraphQL animal listing into 1 or more CatProfile(s):
 * - Solo cats -> 1 CatProfile
 * - Bonded pairs ("Natasha & Vera", "Cady & Regina", "Dewey & Louie") -> 2 linked CatProfiles!
 * - Named litters ("The Mario Litter" with "Name - male/female ...") -> paired CatProfiles!
 */
export function adaptMeowListingToCats(
  raw: RawMeowAnimal,
  featuredPhotos: Record<string, string> = {},
  shelterMeta: ShelterMeta = DEFAULT_MEOW_META
): CatProfile[] {
  const fullBio = cleanBioText(raw.description, raw.animalName, shelterMeta);
  const ageMonths = parseAgeMonths(fullBio, raw.physical?.age?.label ?? raw.physical?.age?.value);
  const lifeStage = getAgeLifeStage(ageMonths);
  const photoUrl = raw.primaryPhotoId ? `${MEOW_PHOTO_BASE}${raw.primaryPhotoId}` : null;
  const externalUrl = raw.publicUrl?.url
    ? `${MEOW_SITE_URL}${raw.publicUrl.url.replace(/^\//, '')}/details`
    : shelterMeta.websiteUrl || 'https://www.petfinder.com/';
  const catSource: 'meow_rescue' | 'shelter_sync' =
    shelterMeta.id === 'wa119' ? 'meow_rescue' : 'shelter_sync';
  const baseBreed = raw.physical?.breed?.primary || 'Domestic Short Hair';
  const rawSex: CatSex =
    raw.physical?.sex?.toLowerCase() === 'male'
      ? 'male'
      : raw.physical?.sex?.toLowerCase() === 'female'
        ? 'female'
        : 'unknown';

  const makeSoloPhoto = (catName: string): string | null => {
    const key = catName.toLowerCase().trim();
    return featuredPhotos[key] ?? photoUrl;
  };

  // Case 1: Named Litter Listing (e.g. "The Mario Litter" with "Luigi - male ...", "Mario - male ...")
  const litterLines = [...fullBio.matchAll(/^([A-Z][A-Za-z ]{1,24})\s*-\s*(male|female)\s+(.+)$/gm)];
  if (litterLines.length >= 2) {
    const members = litterLines.map((m, idx) => {
      const memberName = m[1].trim();
      const memberSex = m[2].toLowerCase() as CatSex;
      const memberDesc = m[3].trim();
      const id = `${raw.animalId}-${idx + 1}`;
      const visual = inferVisualFromText(
        memberName,
        `${memberDesc}\n${fullBio}`,
        memberDesc,
        raw.physical?.color?.primary || '',
        raw.physical?.color?.secondary || '',
        ageMonths
      );
      const adapted = inferAdaptiveProfile(memberName, `${memberDesc}\n${fullBio}`, ageMonths, 'mutual_pair');
      return {
        id,
        name: memberName,
        sex: memberSex,
        age_months: ageMonths,
        life_stage: lifeStage,
        breed_description: memberDesc.replace(/^./, (c) => c.toUpperCase()),
        bio: `${memberName} (${raw.animalName}): ${fullBio}`,
        photo_url: makeSoloPhoto(memberName),
        external_url: externalUrl,
        source: catSource,
        source_listing_id: raw.animalId,
        shelter_id: shelterMeta.id,
        shelter_name: shelterMeta.name,
        shelter_location: shelterMeta.location,
        bonded_partner_id: null as string | null,
        bonded_role: 'mutual_pair' as string | null,
        visual_config: visual,
        ...adapted,
        created_at: new Date().toISOString(),
      };
    });

    // Pair littermates into bonded sibling pairs (0<->1, 2<->3, ...)
    for (let i = 0; i + 1 < members.length; i += 2) {
      members[i].bonded_partner_id = members[i + 1].id;
      members[i + 1].bonded_partner_id = members[i].id;
    }
    return members;
  }

  // Case 2: Bonded Pair Listing ("Natasha & Vera", "Cady & Regina", "Dewey & Louie")
  const pairMatch = raw.animalName.match(/^([^&]+?)\s*&\s*([^&]+)$/);
  if (pairMatch) {
    const nameA = pairMatch[1].trim();
    const nameB = pairMatch[2].trim();
    const idA = `${raw.animalId}-a`;
    const idB = `${raw.animalId}-b`;

    // Handle listing alias (e.g., Dewey & Louie listing refers to "Huey & Dewey" in bio)
    const bioAliasB =
      nameB.toLowerCase() === 'louie' && /\bhuey\b/i.test(fullBio) && !/\blouie\b/i.test(fullBio)
        ? 'Huey'
        : nameB;

    const ctxA = extractIndividualBioContext(fullBio, nameA, bioAliasB);
    const ctxB = extractIndividualBioContext(fullBio, bioAliasB, nameA);

    const aIsShy = /shy|reserved|uncertain|slow\s+to\s+come\s+around|guidance/i.test(ctxA);
    const bIsShy = /shy|reserved|uncertain|slow\s+to\s+come\s+around|guidance/i.test(ctxB);
    const roleA = aIsShy && !bIsShy ? 'shy_follower' : !aIsShy && bIsShy ? 'calm_anchor' : 'mutual_pair';
    const roleB = bIsShy && !aIsShy ? 'shy_follower' : !bIsShy && aIsShy ? 'calm_anchor' : 'mutual_pair';

    const hasCoatMention = (text: string) =>
      /\b(?:dilute\s+tort|calico|tortoiseshell|tortie|flame\s*point|siamese|snowshoe|orange|ginger|tabby|tuxedo|black|panther|white|gray|grey|blue|smoke)\b/i.test(
        text
      );
    const fallbackColorA = hasCoatMention(ctxA) ? '' : raw.physical?.color?.primary || '';
    const fallbackColorB = hasCoatMention(ctxB)
      ? ''
      : raw.physical?.color?.secondary || raw.physical?.color?.primary || '';

    const visA = inferVisualFromText(nameA, ctxA, baseBreed, fallbackColorA, '', ageMonths);
    const visB = inferVisualFromText(nameB, ctxB, baseBreed, fallbackColorB, '', ageMonths);
    // Keep same-age bonded pairs visually well matched in scale!
    const sharedScale = computeAgeSizeScale(ageMonths, visA.base_body);
    visA.size_scale = sharedScale;
    visB.size_scale = sharedScale;

    const adaptA = inferAdaptiveProfile(nameA, ctxA, ageMonths, roleA);
    const adaptB = inferAdaptiveProfile(nameB, ctxB, ageMonths, roleB);

    const breedA =
      ctxA.match(/domestic\s+(?:short|medium|long)\s*hair\s+[a-z/ ]{3,26}/i)?.[0]?.trim() ||
      `${baseBreed}${raw.physical?.color?.primary ? ` · ${raw.physical.color.primary}` : ''}`;
    const breedB =
      ctxB.match(/domestic\s+(?:short|medium|long)\s*hair\s+[a-z/ ]{3,26}/i)?.[0]?.trim() ||
      `${baseBreed}${raw.physical?.color?.secondary ? ` · ${raw.physical.color.secondary}` : ''}`;

    return [
      {
        id: idA,
        name: nameA,
        sex: rawSex,
        age_months: ageMonths,
        life_stage: lifeStage,
        breed_description: breedA.replace(/^./, (c) => c.toUpperCase()),
        bio: fullBio,
        photo_url: makeSoloPhoto(nameA),
        external_url: externalUrl,
        source: catSource,
        source_listing_id: raw.animalId,
        shelter_id: shelterMeta.id,
        shelter_name: shelterMeta.name,
        shelter_location: shelterMeta.location,
        bonded_partner_id: idB,
        bonded_role: roleA,
        visual_config: visA,
        ...adaptA,
        created_at: new Date().toISOString(),
      },
      {
        id: idB,
        name: nameB,
        sex: rawSex,
        age_months: ageMonths,
        life_stage: lifeStage,
        breed_description: breedB.replace(/^./, (c) => c.toUpperCase()),
        bio: fullBio,
        photo_url: makeSoloPhoto(nameB),
        external_url: externalUrl,
        source: catSource,
        source_listing_id: raw.animalId,
        shelter_id: shelterMeta.id,
        shelter_name: shelterMeta.name,
        shelter_location: shelterMeta.location,
        bonded_partner_id: idA,
        bonded_role: roleB,
        visual_config: visB,
        ...adaptB,
        created_at: new Date().toISOString(),
      },
    ];
  }

  // Case 3: Solo Cat Listing
  const visual = inferVisualFromText(
    raw.animalName,
    fullBio,
    baseBreed,
    raw.physical?.color?.primary || '',
    raw.physical?.color?.secondary || '',
    ageMonths
  );
  const adapted = inferAdaptiveProfile(raw.animalName, fullBio, ageMonths, null);
  const breedLabel = [baseBreed, raw.physical?.color?.primary].filter(Boolean).join(' · ');

  return [
    {
      id: raw.animalId,
      name: raw.animalName.trim(),
      sex: rawSex,
      age_months: ageMonths,
      life_stage: lifeStage,
      breed_description: breedLabel,
      bio: fullBio,
      photo_url: makeSoloPhoto(raw.animalName),
      external_url: externalUrl,
      source: catSource,
      source_listing_id: raw.animalId,
      shelter_id: shelterMeta.id,
      shelter_name: shelterMeta.name,
      shelter_location: shelterMeta.location,
      bonded_partner_id: null,
      bonded_role: null,
      visual_config: visual,
      ...adapted,
      created_at: new Date().toISOString(),
    },
  ];
}

export const adaptShelterListingToCats = adaptMeowListingToCats;

/**
 * Cross-links solo cats whose bios mention being bonded with another cat on the roster
 * (so if MEOW Cat Rescue ever posts two bonded cats as separate listings, they auto-link!).
 */
export function linkCrossReferencedBondedPairs(cats: CatProfile[]): CatProfile[] {
  const result = cats.map((c) => ({ ...c }));
  for (const cat of result) {
    if (cat.bonded_partner_id) continue;
    const bioLower = cat.bio.toLowerCase();
    if (!/\bbonded\s+(?:with|to|pair)\b|\bmust\s+be\s+adopted\s+with\b/.test(bioLower)) continue;
    for (const candidate of result) {
      if (candidate.id === cat.id || candidate.bonded_partner_id) continue;
      const re = new RegExp(`\\b${candidate.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
      if (re.test(cat.bio)) {
        cat.bonded_partner_id = candidate.id;
        cat.bonded_role = cat.bonded_role || 'mutual_pair';
        candidate.bonded_partner_id = cat.id;
        candidate.bonded_role = candidate.bonded_role || 'mutual_pair';
        break;
      }
    }
  }
  return result;
}
