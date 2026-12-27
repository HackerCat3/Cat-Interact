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

  // Explicit shelter kennel metadata: "Age: 2yrs 0mths 2wks" or "Age: 10yrs 8mths"
  const kennelAge = lower.match(/\bage\s*:\s*(\d{1,2})\s*yrs?(?:\s+(\d{1,2})\s*mths?)?/);
  if (kennelAge) {
    const yrs = parseInt(kennelAge[1], 10);
    const mths = kennelAge[2] ? parseInt(kennelAge[2], 10) : 0;
    const total = yrs * 12 + mths;
    if (total >= 1 && total <= 300) return total;
  }

  // Strip "children/kids over/under the age of X years old" phrases so human child ages
  // are never mistaken for the cat's age!
  const catAgeText = lower.replace(
    /\b(?:children|kids)\s+(?:over|under|older\s+than|younger\s+than|at\s+least|aged?|of)\s+[^.!?\n]{0,35}/g,
    ' '
  );

  // Months (numeric or word) — require "old" or an explicit age-phrasing prefix so duration phrases
  // like "spent 3 months in foster care" are never mistaken for the cat's age.
  const monthNum = catAgeText.match(
    /\b(\d{1,2})\s*-?\s*months?\s*-?\s*old\b|\b(?:is|are|about|approx\.?|approximately|around|aged)\s+(\d{1,2})\s*-?\s*months?\b/
  );
  if (monthNum) {
    const n = parseInt(monthNum[1] ?? monthNum[2], 10);
    if (n >= 1 && n <= 24) return n;
  }
  const monthWord = catAgeText.match(
    /\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s*-?\s*months?\s*-?\s*old\b/
  );
  if (monthWord && WORD_NUMS[monthWord[1]]) return WORD_NUMS[monthWord[1]];

  // Weeks
  const weekNum = catAgeText.match(/\b(\d{1,2})\s*-?\s*weeks?\s*-?\s*old\b/);
  if (weekNum) {
    return Math.max(1, Math.round(parseInt(weekNum[1], 10) / 4));
  }

  // Years (numeric or word) — require "old" or an explicit age-phrasing prefix so duration phrases
  // like "lived with dogs for 2 years" are never mistaken for the cat's age.
  const yrNum = catAgeText.match(
    /\b(\d{1,2}(?:\.\d)?)\s*-?\s*years?\s*-?\s*old\b|\b(?:is|are|about|approx\.?|approximately|around|aged)\s+(\d{1,2}(?:\.\d)?)\s*-?\s*years?\b/
  );
  if (yrNum) {
    const y = parseFloat(yrNum[1] ?? yrNum[2]);
    if (y >= 0.5 && y <= 25) return Math.round(y * 12);
  }
  const yrWord = catAgeText.match(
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
 * Extracts a cat's clean base name by stripping shelter annotations like
 * "(and Luna)", "- Bonded W/ Maggie", "bonded to Jessa -LC", "- (bk)", "-md", "-CH", "U1728", etc.
 */
export function extractCleanCatName(rawName: string): string {
  let name = rawName.trim();
  // Remove leading "Working Cat - " or "Working Cat "
  name = name.replace(/^working\s+cat\s*[-–:]?\s*/i, '');
  // Remove parenthetical partner / shelter codes e.g. "(and Luna)", "(bk)", "(md)", "(ch)"
  name = name.replace(/\s*\([^)]*\)\s*/g, ' ');
  // Remove "- Bonded W/ ...", "- Bonded to ...", "bonded to ...", "- In Foster"
  name = name.replace(/\s*[-–]?\s*\bbonded\s+(?:w\/|(?:with|to)\b).*$/i, '');
  name = name.replace(/\s*[-–]\s*in\s+foster\b.*$/i, '');
  // Remove trailing shelter initials/codes like "-LC", "-md", "-CH", "- TSW", "-ks", "- ssb", "U1728"
  name = name.replace(/\s*[-–]\s*(?:[a-z]{1,4})\s*$/i, '');
  name = name.replace(/\s+(?:TSW|LC|CH|SSB|MD|BK|KS|U\d{3,6})\s*$/i, '');
  // Strip nickname quotes e.g. Tammy "Tam Tam" -> Tammy
  name = name.replace(/\s*"[^"]*"\s*/g, ' ');
  // Strip any leftover trailing punctuation/dashes e.g. "Tucker -" -> "Tucker"
  name = name.replace(/[\s\-–:]+$/g, '');
  return name.replace(/\s+/g, ' ').trim() || rawName.trim();
}

/**
 * Strips shelter-wide adoption boilerplate, policies, fees, contact lines, and kennel metadata
 * so personality NLP only reads text that actually describes THIS cat.
 */
export function stripBioBoilerplateForNlp(bio: string): string {
  let text = bio
    .replace(/&nbsp;/gi, ' ')
    .replace(/\u00a0/g, ' ')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\r\n/g, '\n');

  // Remove SAFe kitten pair policy & generic thank-you block
  text = text.replace(
    /kittens under 6 months old are adopted in pairs\.[\s\S]*?well-adjusted adult cat\./gi,
    ''
  );
  text = text.replace(
    /thank you for choosing adoption[\s\S]*?(?:https?:\/\/\S+|$)/gi,
    ''
  );
  text = text.replace(/learn more about adopting[\s\S]*?(?:\n|$)/gi, '');

  // Remove Kitsap generic kitten template ("Meet our kittens! Typical Kitten Needs Include: ...")
  text = text.replace(
    /meet our kittens![\s\S]*?(?:paw-fect match for you!|bonded pair)/gi,
    (m) => (m.toLowerCase().endsWith('bonded pair') ? 'bonded pair' : '')
  );

  // Remove foster-location header disclaimer (foster_home need is checked on raw bio first)
  text = text.replace(
    /\*{0,3}\s*please note that [^\n]*not at the shelter[^\n]*/gi,
    ''
  );
  text = text.replace(
    /[^\n]*is in a foster home and is not available to visit[^\n]*/gi,
    ''
  );

  // Remove trailing kennel metadata ("Primary Color: ... Weight: ... Age: ... Animal has been ...")
  text = text.replace(/primary\s+color\s*:[\s\S]*$/i, '');

  // Remove adoption fee, application, contact, and medical-only sentences
  const lines = text.split('\n');
  const filteredLines = lines.filter((line) => {
    const l = line.trim();
    if (!l) return false;
    if (/^(?:if\s+interested|submit\s+applications|to\s+reserve\s+an\s+appointment|please\s+complete\s+an\s+application|if\s+you\s+(?:are\s+interested|would\s+like\s+to\s+meet|want\s+to\s+meet))/i.test(l)) {
      return false;
    }
    if (/^(?:the\s+adoption\s+fee|my\s+adoption\s+fee|spay\/neuter\s+is\s+included|stop\s+by\s+and\s+say\s+hello)/i.test(l)) {
      return false;
    }
    if (/^(?:[a-z &]+)\s+(?:has|have)\s+been\s+(?:spayed|neutered|vaccinated|dewormed|microchipped)/i.test(l)) {
      return false;
    }
    return true;
  });

  return filteredLines.join('\n').replace(/\s+/g, ' ').trim();
}

function splitClauses(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+|\s*[\n•*]+\s*|\s+-\s*|\s*-\s+(?=[a-z])/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

const NEGATION_PREFIX_RE =
  /(?:\b(?:not|never|no\s+longer|doesn't|does\s+not|don't|do\s+not|isn't|is\s+not|aren't|are\s+not|wasn't|won't|wouldn't|rarely|hardly|seldom|without|no)\s+(?:a\s+|an\s+|very\s+|really\s+|too\s+|much\s+|at\s+all\s+|a\s+fan\s+of\s+)?(?:\w+\s+){0,2})$/i;

/**
 * Counts how many clauses match `pattern` positively (without a negation immediately
 * preceding the match, and without matching an optional `excludeClauseRe`).
 */
function countPositiveMatches(
  clauses: string[],
  pattern: RegExp,
  excludeClauseRe?: RegExp
): number {
  let hits = 0;
  const flags = pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`;
  const globalRe = new RegExp(pattern.source, flags);

  for (const clause of clauses) {
    if (excludeClauseRe && excludeClauseRe.test(clause)) continue;
    globalRe.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = globalRe.exec(clause)) !== null) {
      const before = clause.slice(Math.max(0, m.index - 42), m.index);
      if (!NEGATION_PREFIX_RE.test(before)) {
        hits++;
        break;
      }
    }
  }
  return hits;
}

/**
 * Checks whether a single-cat listing's bio actually has dedicated paragraphs for
 * multiple cats (e.g. "Ginger & Paisley" listed under "Paisley", or "Luna and Winter"
 * listed under "Winter (and Luna)"), and if so returns only THIS cat's own context.
 */
function sliceOwnBioIfMultiCat(rawName: string, fullBio: string): string {
  const myClean = extractCleanCatName(rawName);
  if (!myClean || myClean.length < 2) return fullBio;

  // Check if name itself hints at a partner: "Winter (and Luna)", "Dayle - Bonded W/ Maggie", "Hannah bonded to Jessa"
  const namePartnerMatch = rawName.match(
    /(?:\(\s*and\s+([A-Za-z][A-Za-z '-]{1,22})\s*\)|\bbonded\s+(?:w\/|with|to)\s+([A-Za-z][A-Za-z '-]{1,22}))/i
  );
  let otherName = (namePartnerMatch?.[1] || namePartnerMatch?.[2] || '')
    .replace(/\s+(?:TSW|LC|CH|SSB|MD|BK|KS)$/i, '')
    .trim();

  // Or check if the bio opens with "OtherName & MyName" / "MyName & OtherName" / "OtherName and MyName"
  if (!otherName) {
    const esc = myClean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const head = fullBio.slice(0, 260);
    const pairBefore = head.match(
      new RegExp(`\\b([A-Z][a-z]{2,16})\\s*(?:&|and)\\s*${esc}\\b`)
    );
    const pairAfter = head.match(
      new RegExp(`\\b${esc}\\s*(?:&|and)\\s*([A-Z][a-z]{2,16})\\b`)
    );
    const candidate = pairBefore?.[1] || pairAfter?.[1];
    if (
      candidate &&
      !/^(?:Meet|The|Our|Her|His|She|He|They|Two|Both|Sweet|Little|Bonded)$/i.test(candidate)
    ) {
      otherName = candidate;
    }
  }

  if (!otherName || otherName.toLowerCase() === myClean.toLowerCase()) {
    return fullBio;
  }

  const escOther = otherName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const escMe = myClean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // Only slice when the bio has a dedicated paragraph/section for the OTHER cat
  // (so a solo bio that merely mentions a BFF like "I like to outshine my BFF: Ivy" is kept whole!).
  const paras = fullBio.split(/\n+/).map((p) => p.trim()).filter(Boolean);
  const startsWithOther = new RegExp(`^["']?${escOther}\\b(?!\\s*(?:&|and)\\s*${escMe}\\b)`, 'i');
  if (
    new RegExp(`\\b${escMe}\\b`, 'i').test(fullBio) &&
    paras.some((p) => startsWithOther.test(p))
  ) {
    return extractIndividualBioContext(fullBio, myClean, otherName);
  }
  return fullBio;
}

/**
 * Automatically derives all 5 Core Keys, 52-Trait Personality Stack, Special Needs,
 * Favorites, Petting Zones, and Care Notes strictly from the cat's real bio, age, and breed.
 * Uses negation-aware clause matching, evidence-weighted scoring, and contradiction resolution
 * so every cat's top traits are 100% faithful to their real shelter profile.
 */
export function inferAdaptiveProfile(
  name: string,
  bio: string,
  ageMonths: number,
  bondedRole: string | null,
  breedHint = ''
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
  const rawLower = bio.toLowerCase();
  const nlpBio = stripBioBoilerplateForNlp(bio);
  const t = nlpBio.toLowerCase();
  const clauses = splitClauses(t);
  const breedLower = breedHint.toLowerCase();
  const nameLower = name.toLowerCase();

  const scores = new Map<string, number>();
  const addScore = (traitId: string, pts: number) => {
    const cur = scores.get(traitId) ?? 0;
    if (cur <= -50) return; // Already explicitly vetoed
    scores.set(traitId, cur + pts);
  };
  const veto = (traitId: string) => {
    scores.set(traitId, -100);
  };
  const match = (re: RegExp, excludeRe?: RegExp) => countPositiveMatches(clauses, re, excludeRe);

  const needs = new Set<CatSpecialNeed>();
  const careNotes: string[] = [];

  // Age-calibrated baseline Keys
  let intelligence = 6;
  let energy = ageMonths <= 9 ? 8 : ageMonths <= 24 ? 7 : ageMonths >= 96 ? 4 : 6;
  let health = ageMonths >= 96 ? 7 : 9;
  let vocal = 5;
  let neediness = 5;
  let giSensitive = false;

  // --- 1. Detect Specific Real-World Needs & Quirks ---
  if (ageMonths <= 9) {
    needs.add('kitten_antics');
    careNotes.push('Growing kitten: bursts of playful energy followed by deep naps.');
  }
  if (ageMonths >= 96) {
    needs.add('senior_gentle');
    addScore('nap_champion', 5);
    careNotes.push('Senior sweetheart: prefers soft beds and calm, gentle handling.');
  }

  if (/cerebellar\s+hypoplasia|\bch\b|wobble|wobbly|balance\s+and\s+coordination/.test(t)) {
    needs.add('wobbly_ch');
    addScore('bold_adventurer', 6);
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
  if (/social\s+eater|company\s+at\s+meal(?:time|s)|dinners\s+in\s+the\s+form\s+of\s+dates/.test(t)) {
    needs.add('social_eater');
    addScore('food_motivated', 6);
    careNotes.push('Social eater: enjoys having you sit calmly nearby while eating.');
  }
  if (/catio|fresh\s+air|watching\s+the\s+world|sunny\s+window|window\s+screen|windowsill|cat\s+tv/.test(t)) {
    needs.add('catio_window_lover');
    careNotes.push('Window & catio lover: enjoys gazing out the sunny window.');
  }
  if (/hoarding|awful\s+situation|skin\s+and\s+bones|displaced|displacement/.test(t)) {
    needs.add('hoarding_survivor');
    addScore('food_motivated', 5);
    careNotes.push('Appreciates clean bowls, soft beds, and patient reassurance.');
  }
  if (/sensitive\s+stomach|prescription\s+diet|gastrointestinal|renal|gi\s+sensitive|diarrhea|digestive/.test(t)) {
    needs.add('gi_sensitive');
    giSensitive = true;
    addScore('nervous_tummy', 10);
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
  if (
    /loves\s+(?:the\s+company\s+of\s+)?other\s+cats|adopted\s+with\s+one\s+of\s+them|feline\s+friend|littermate|cat\s+friend|another\s+(?:young,?\s+friendly\s+)?cat/.test(t)
  ) {
    needs.add('needs_cat_friend');
  }
  if (
    /\b(?:not\s+at\s+the\s+shelter|currently\s+(?:in|living\s+in)\s+a?\s*foster\s+home|is\s+in\s+a\s+foster\s+home|residing\s+in\s+a\s+foster\s+home|went\s+to\s+foster)\b/.test(
      rawLower
    ) ||
    /\bin\s+foster\b/.test(nameLower)
  ) {
    needs.add('foster_home');
  }
  if (/kinked\s+tail/.test(t)) {
    needs.add('kinked_tail');
  }

  // --- 2. Explicit Negation Vetoes ---
  if (/\b(?:not\s+a\s+lap\s+cat|doesn't\s+like\s+laps|no\s+laps)\b/.test(t)) {
    veto('lap_seeker');
  }
  if (/\b(?:doesn't|does\s+not|don't|never|not\s+a\s+fan\s+of)\s+(?:like\s+)?(?:to\s+be\s+|being\s+)?(?:held|picked\s+up|grabbed|carried)\b|\bhates\s+being\s+(?:held|picked\s+up)\b|\bprefers\s+petting\s+over\s+being\s+held\b/.test(t)) {
    addScore('pickup_hater', 12);
    veto('hold_tolerant');
    veto('floppy_ragdoll');
  }
  if (/\b(?:doesn't|does\s+not|rarely|not\s+very|never)\s+(?:chatter|meow|talk|vocal)/i.test(t)) {
    veto('vocal_extrovert');
    veto('chatter_chirper');
  }

  // --- 3. Social & Trust (10 traits) ---
  const isWorkingCat =
    /\bworking\s+cat\b|\bsemi-social\b|\bbarn\s+cat\b|\bnot\s+suited\s+to\s+life\s+as\s+a\s+house\s+pet\b|\bexisting\s+colony\b/.test(t) ||
    /\bworking\s+cat\b/.test(nameLower);
  if (isWorkingCat) {
    addScore('independent_aloof', 12);
    addScore('suspicious_skeptic', 10);
    addScore('pickup_hater', 9);
    addScore('skittish_hider', 7);
    veto('affection_sponge');
    veto('lap_seeker');
    veto('instant_trust');
    veto('puppy_extrovert');
    veto('hold_tolerant');
    neediness = 2;
  }

  // Shy & Gentle / Slow to Warm
  const shyHits = match(/\b(?:shy|timid|bashful|reserved|tentative|uncertain|introvert(?:ed)?)\b/);
  const slowWarmHits = match(
    /\b(?:slow\s+to\s+(?:warm|come\s+around)|warm(?:s)?\s+up\s+(?:at\s+(?:his|her|their)\s+own\s+pace|with\s+(?:time|patience|gentle)|once\s+they\s+get\s+to\s+know)|once\s+(?:she|he|they)\s+(?:comes?\s+around|feels?\s+safe|trusts?\s+you|starts?\s+to\s+open\s+up)|takes?\s+(?:a\s+minute|some\s+time|time|longer)\s+to\s+(?:feel\s+safe|warm\s+up|trust|become)|needs?\s+(?:a\s+few\s+weeks|patience|time\s+and\s+space)|still\s+learning\s+to\s+trust|at\s+(?:his|her|their)\s+own\s+pace|shy\s+at\s+first|reserved\s+at\s+first|tentative\s+at\s+first)\b/
  );
  if (shyHits > 0) {
    addScore('shy_gentle', 8 + Math.min(3, shyHits));
    neediness = Math.max(3, neediness - 1);
  }
  if (slowWarmHits > 0) {
    addScore('slow_to_warm', 8 + Math.min(3, slowWarmHits));
    neediness = Math.max(3, neediness - 1);
  }

  // Skittish Hider
  const skittishHits = match(
    /\b(?:skittish|very\s+nervous|nervous|frightened|cowardly|retreats\s+when|hides?\s+at\s+first|darts|zip\s+around\s+the\s+room\s+if\s+you\s+move\s+too\s+quickly|easily\s+startled)\b/,
    /doesn't\s+flee\s+from\s+fear/i
  );
  if (skittishHits > 0) {
    addScore('skittish_hider', 9 + Math.min(2, skittishHits));
    addScore('slow_to_warm', 4);
  }

  // Under-Bed Lurker (hiding spots)
  const hideyHits = match(/\b(?:hidey\s+(?:spots?|places?|beds?)|hiding\s+spots?|cozy\s+hideouts?|retreat\s+to|under\s+the\s+bed|may\s+hide\s+at\s+first)\b/);
  if (hideyHits > 0) {
    addScore('under_bed_lurker', 9);
  }

  // Past-Trauma Guarded
  const traumaHits = match(
    /\b(?:dangerous\s+and\s+lonely|terrible\s+wounds|healing\s+to\s+do|past\s+trauma|lash\s+out\s+at\s+people|abuse[d]?|neglect(?:ed)?)\b/
  );
  if (traumaHits > 0) {
    addScore('trauma_guarded', 9);
    addScore('slow_to_warm', 4);
  }

  // Suspicious Skeptic
  const skepticHits = match(/\b(?:wary\s+of\s+(?:people|humans|hands)|suspicious|skeptic(?:al)?|cautious\s+curiosity|cautious,\s+curious|keep\s+a\s+foot\s+or\s+two\s+of\s+space)\b/, /hasn't\s+let\s+his\s+past/i);
  if (skepticHits > 0) {
    addScore('suspicious_skeptic', 8);
  }

  // Instant Trust & Puppy-Like Extrovert
  const instantTrustHits = match(
    /\b(?:settle\s+in\s+quickly|warms?\s+up\s+quickly|outgoing\s+friendly|immediately\s+friendly|meets?\s+no\s+strangers|loves?\s+everyone|adores?\s+people|sweetest\s+most\s+friendly|get\s+on\s+your\s+lap\s+immediately|packed\s+with\s+friendliness|loves\s+people\s+as\s+much\s+as)\b/
  );
  if (instantTrustHits > 0) {
    addScore('instant_trust', 9);
  }

  const puppyHits = match(
    /\b(?:puppy-?like|like\s+a\s+dog|bit\s+of\s+a\s+dog|follow(?:s)?\s+you\s+(?:everywhere|anywhere)|greets?\s+(?:you|everyone)\s+at\s+the\s+door|all\s+up\s+in\s+your\s+business|by\s+your\s+side\s+no\s+matter|wants\s+to\s+do\s+absolutely\s+everything\s+with\s+you|wants\s+to\s+be\s+part\s+of\s+what\s+you're\s+doing|best\s+sidekick)\b/
  );
  if (puppyHits > 0) {
    addScore('puppy_extrovert', 9);
    neediness = Math.min(10, neediness + 2);
  }

  // Quiet Shadow
  const quietShadowHits = match(
    /\b(?:quiet\s+kind\s+of\s+guy|quiet\s+shadow|practically\s+the\s+shadow|doesn't\s+ask\s+for\s+much|doesn't\s+need\s+a\s+lot\s+of\s+fanfare|introvert(?:ed)?\s+personality|sharing\s+his\s+space)\b/
  );
  if (quietShadowHits > 0) {
    addScore('quiet_shadow', 8);
  }

  // Bold Adventurer
  const boldHits = match(
    /\b(?:bold|fearless|brave(?:r)?|unfazed|doesn't\s+flee\s+from\s+fear|not\s+bothered\s+by|first\s+to\s+climb|leader\s+from\s+an\s+early\s+age|confident|spunky|takes\s+.*\s+under\s+her\s+wing|adventurous|no\s+respect\s+for\s+gravity)\b/
  );
  if (boldHits > 0) {
    addScore('bold_adventurer', 8 + Math.min(2, boldHits));
  }

  // Independent & Aloof
  const indepHits = match(
    /\b(?:independent|independence|prefers\s+(?:their|his|her)\s+own\s+space|on\s+(?:his|her|their)\s+own\s+terms|aloof|prefers\s+other\s+cats\s+so\s+it\s+takes\s+me\s+longer)\b/
  );
  if (indepHits > 0) {
    addScore('independent_aloof', 8);
    neediness = Math.max(2, neediness - 2);
  }

  // --- 4. Energy & Play (9 traits) ---
  const lazyHits = match(/\b(?:ultra-?lazy|couch\s+potato|slow\s+easy\s+going|lounging\s+locations|loves?\s+lounging|lazy\s+day)\b/);
  if (lazyHits > 0) {
    addScore('ultra_lazy', 8);
    energy = Math.max(2, energy - 2);
  }

  const zoomieHits = match(
    /\b(?:zoomies|zooming\s+around|zoom\s+around|skittering|antics|shenanigans|bouncy|rambunctious|energetic|spunky|bundle\s+of\s+energy|playful\s+energy)\b/
  );
  if (zoomieHits > 0) {
    addScore('zoomie_sprinter', 8 + Math.min(2, zoomieHits));
    energy = Math.min(10, energy + 2);
  }

  const toyHits = match(
    /\b(?:toy\s+fanatic|wand\s+toy(?:s)?|feather\s+wand|string\s+toys?|spring\s+toys?|crinkle\s+balls?|ping-?pong\s+balls?|ball\s+towers?|fuzzy\s+mice|rattling\s+mice|ribbon\s+toy|play\s+with\s+(?:any\s+toy|anything|toys|her\s+toys)|happily\s+play|play\s+session|loves?\s+to\s+play|plenty\s+of\s+toys|chasing\s+toys|plays\s+so\s+much)\b/
  );
  if (toyHits > 0) {
    addScore('toy_fanatic', 8 + Math.min(3, toyHits));
    energy = Math.min(10, energy + 1);
  }

  const smartToyHits = match(/\b(?:puzzle\s+toys?|enrichment|interactive\s+toys?|cat\s+tv|obstacle\s+course|smart\s+toy)\b/);
  if (smartToyHits > 0) {
    addScore('smart_toy_lover', 8);
    intelligence = Math.min(10, intelligence + 1);
  }

  const napHits = match(/\b(?:napping\s+in\s+the\s+sun|comfy\s+bed\s+to\s+nap|loves?\s+her\s+cat\s+bed|taking\s+a\s+quick\s+nap|nap\s+champion|catnaps?|sleep\s+on\s+a\s+lap|loves?\s+to\s+sleep)\b/);
  if (napHits > 0) {
    addScore('nap_champion', 7);
  }

  const pounceHits = match(/\b(?:pounce|stalks?|ambush|acrobatics\s+in\s+pursuit|leaping\s+over|hunter|chasing\s+springs)\b/);
  if (pounceHits > 0) {
    addScore('ambush_pouncer', 8);
    energy = Math.min(10, energy + 1);
  }

  const treatHits = match(/\b(?:loves?\s+treats|yummy\s+treats|treat\s+drawer|tube\s+treat|churu|soft\s+spot\s+for\s+treats|taking\s+treats|snacks\s+are\s+on\s+offer)\b/);
  if (treatHits > 0) {
    addScore('treat_acrobat', 7);
    addScore('food_motivated', 7);
  }

  const calmHits = match(
    /\b(?:mellow|chill\s+guy|calm(?:ness)?|easy\s+going|prefers?\s+to\s+watch|low-?key|gentle\s+and\s+calm|peaceful|relaxed)\b/,
    /quiet,?\s+calm\s+household|calm\s+home|calm\s+environment/i
  );
  if (calmHits > 0) {
    addScore('calm_observer', 8);
    energy = Math.max(3, energy - 2);
  }

  // Play-Bitey Rascal (distinguish human play-biting from rough play with other pets!)
  const humanPlayBiteHits = match(
    /\b(?:love\s+nips?|may\s+bite|overstimulated\s+during\s+play|play-?bite|nippy|amateur\s+menace|chew\s+on\s+your\s+hair)\b/
  );
  if (humanPlayBiteHits > 0) {
    addScore('play_bitey_rascal', 9);
  }

  // --- 5. Touch & Boundaries (11 traits) ---
  const affectionHits = match(
    /\b(?:affectionate|soak(?:s)?\s+up\s+all\s+the\s+(?:love|affection)|loves?\s+attention|loves?\s+pets|lots\s+of\s+pets|plenty\s+of\s+love|love\s*bug|cuddler|velcro\s+cat|adores?\s+people|adores?\s+pets|full\s+of\s+love|cuddle\s+with|loves?\s+snuggles|snuggling\s+with|snuggle\s+near|and\s+snuggles|gentle\s+cuddles|total\s+sweetheart|loving\s+cuddly|pushy\s+for\s+love|loves?\s+to\s+snuggle|very\s+receptive\s+to\s+pets|sleep\s+next\s+to\s+you)\b/
  );
  if (affectionHits > 0) {
    addScore('affection_sponge', 9 + Math.min(3, affectionHits));
    neediness = Math.min(10, neediness + 2);
  }

  // Lap Seeker — ONLY when bio actually mentions laps, couch cuddles, or sleeping pressed against you!
  const lapHits = match(
    /\b(?:lap\b|laps\b|lap\s+time|lap\s+warming|warm\s+lap|sit\s+on\s+the\s+couch\s+and\s+cuddle|snuggle\s+in\s+bed|sleep\s+with\s+his\s+person|pressed\s+up\s+against\s+you|tucked\s+under\s+your\s+arm|smooshed\s+up\s+against\s+your\s+legs)\b/
  );
  if (lapHits > 0) {
    addScore('lap_seeker', 9 + Math.min(2, lapHits));
    neediness = Math.min(10, neediness + 1);
  }

  // Hold Tolerant / Floppy Ragdoll
  const holdHits = match(
    /\b(?:loves?\s+(?:being|to\s+be)\s+held|cuddling\s+in\s+your\s+lap\s+or\s+arms|purrs?\s+when\s+held|moment\s+you\s+scoop\s+her\s+up|world-?class\s+cuddler)\b/
  );
  if (holdHits > 0) {
    addScore('hold_tolerant', 10);
    neediness = Math.min(10, neediness + 1);
  }
  const floppyHits = match(/\b(?:floppy|goes?\s+limp|melts?\s+in\s+your\s+arms|ragdoll\s+flop)\b/);
  if (floppyHits > 0) {
    addScore('floppy_ragdoll', 10);
  }

  // Belly Trust Earned
  const bellyHits = match(/\b(?:show\s+you\s+(?:her|his)\s+belly|belly\s+rubs?|tummy\s+rubs?|happy\s+rolls?\s+over\s+during\s+snuggle|rolls?\s+over\s+for\s+belly)\b/);
  if (bellyHits > 0) {
    addScore('belly_trust_earned', 10);
  }

  // Cheek & Chin Melter
  const cheekHits = match(/\b(?:cheek\s+(?:rubs?|rubbins?|pets?|scratches?)|lean(?:s)?\s+into\s+your\s+hand|face\s+rubs?)\b/);
  if (cheekHits > 0) {
    addScore('cheek_rub_melter', 10);
  }

  // Chin Scratch Addict
  const chinHits = match(/\b(?:chin\s+(?:scratch(?:es|ed)?|scritches?)|neck\s+scratch(?:es|ed)?|ear\s+(?:rubs?|massages?)|head\s+rubs?|forehead\s+rubs?|scritches)\b/);
  if (chinHits > 0) {
    addScore('chin_scratch_addict', 8 + Math.min(2, chinHits));
  }

  // Abrupt Petting Limit & Tail Flick Warner
  const overstimHits = match(
    /\b(?:overstimulated|may\s+bite\s+when\s+she's\s+had\s+enough|personal\s+space,\s+please|reading\s+her\s+signals|cat\s+body\s+language|space\s+when\s+needed)\b/
  );
  if (overstimHits > 0) {
    addScore('tail_flick_warner', 9);
    if (/\b(?:may\s+bite|had\s+enough|personal\s+space|space\s+when\s+needed|cat\s+body\s+language)\b/.test(t)) {
      addScore('abrupt_boundary', 11);
    }
  }

  // Defensive & Spicy — ONLY for actual human-directed spiciness/hissing/swatting/cantankerousness!
  // Explicitly excludes Dolly's "rough play and unsolicited swats" with other cats/dogs!
  const spicyHits = match(
    /\b(?:cantankerous|hisses?\s+at|spicy|grumpy|defensive|lash\s+out\s+at\s+people|swats?\s+at\s+(?:people|humans|hands))\b/,
    /other\s+cats|cats\s+or\s+dogs|other\s+pets|version\s+of\s+friendship/i
  );
  if (spicyHits > 0) {
    addScore('defensive_spicy', 9);
  }

  // Gentle Softie
  const gentleHits = match(
    /\b(?:gentle\s+(?:soul|pets|companion|nature|approach|attention|cuddles)|sweet\s+nature|heart\s+of\s+gold|sweetest,?\s+happiest|soft-?natured|gentle\s+way\s+of\s+asking|sweet,\s+gentle)\b/
  );
  if (gentleHits > 0) {
    addScore('gentle_softie', 7 + Math.min(2, gentleHits));
  }

  // Paw Sensitive
  const pawHits = match(/\b(?:doesn't\s+like\s+(?:his|her|their)\s+paws|paw\s+sensitive|sensitive\s+paws|no\s+paws)\b/);
  if (pawHits > 0) {
    addScore('paw_sensitive', 10);
  }

  // --- 6. Vocal & Expressive (8 traits) ---
  const vocalHits = match(
    /\b(?:very\s+vocal|vocal\s+kitty|chatty|talker(?:s)?|full\s+conversation|have\s+a\s+conversation|have\s+conversations|started\s+talking|meowing\s+in\s+approval|meow\s+when\s+he\s+wants|isn't\s+afraid\s+to\s+let\s+you\s+know|loud\s+meow|narrates)\b/
  );
  if (vocalHits > 0) {
    addScore('vocal_extrovert', 9 + Math.min(2, vocalHits));
    vocal = Math.min(10, vocal + 3);
  }

  const trillHits = match(/\b(?:trill(?:s|ing)?|morning\s+trill|bring(?:s)?\s+(?:her|his)\s+toys\s+to\s+you|drag\s+his\s+ribbon\s+toy\s+over)\b/);
  if (trillHits > 0) {
    addScore('trill_leader', 10);
    vocal = Math.min(10, vocal + 2);
  }

  const purrHits = match(
    /\b(?:motorboat\s+purr|loud(?:est)?\s+purr(?:s)?|rumbly\s+purr|purr\s+motor|purr\s+machine|purrs?\s+(?:loudly|super\s+loudly|mightily|at\s+full\s+volume|up\s+a\s+storm|in\s+delighted\s+anticipation)|puts\s+the\s+purr\s+in|soft\s+purrs?)\b/
  );
  if (purrHits > 0) {
    addScore('calming_purrer', 9 + Math.min(2, purrHits));
    vocal = Math.min(10, vocal + 1);
  }

  const headbuttHits = match(/\b(?:headbutt(?:s|ing)?|headbonk(?:s)?|bunts?\s+your\s+hand)\b/);
  if (headbuttHits > 0) {
    addScore('headbutt_greeter', 10);
  }

  const slowBlinkHits = match(/\b(?:slow-?\s*blink(?:s|ing)?|direct\s+eye\s+contact|squint(?:s)?\s+(?:his|her)\s+eyes\s+in\s+bliss)\b/);
  if (slowBlinkHits > 0) {
    addScore('slow_blinker', 9);
  } else if (shyHits > 0 && vocalHits === 0) {
    addScore('slow_blinker', 4);
  }

  const snapHits = match(/\b(?:responds?\s+to\s+(?:the\s+shortened\s+)?name|comes?\s+when\s+called)\b/);
  if (snapHits > 0) {
    addScore('snap_responder', 9);
  }

  const chatterHits = match(/\b(?:chatter(?:s|ing)?|chirp(?:s|ing)?|watching\s+birds)\b/);
  if (chatterHits > 0) {
    addScore('chatter_chirper', 9);
    vocal = Math.min(10, vocal + 1);
  }

  // --- 7. Quirks & Intellect (8 traits) ---
  const puzzleHits = match(/\b(?:puzzle\s+genius|smart\s+cookie|clever|intelligent|opens?\s+doors|deep\s+thought)\b/);
  if (puzzleHits > 0) {
    addScore('puzzle_genius', 8);
    intelligence = Math.min(10, intelligence + 2);
  }

  const sassyHits = match(
    /\b(?:bossy|sassy|diva|judgemental|judgmental|attitude|star\s+power|main\s+character|has\s+opinions|strong\s+opinions|big\s+fan\s+of\s+having\s+his\s+way|bullied\s+by\s+a\s+cat|big\s+personality)\b/
  );
  if (sassyHits > 0) {
    addScore('sassy_fickle', 8 + Math.min(2, sassyHits));
    intelligence = Math.min(10, intelligence + 2);
  }

  const kneadHits = match(
    /\b(?:makes?\s+biscuits|knead(?:s|ing)?|soft\s+bedding|soft\s+beds?|soft\s+places\s+to\s+sleep|soft\s+blank(?:ies|et)|donut\s+in)\b/
  );
  if (kneadHits > 0) {
    addScore('kneading_baker', 8);
  }

  const foodHits = match(
    /\b(?:foodie|wet\s+food|appreciative\s+of\s+food|nutritious\s+food|heart\s+is\s+won\s+right\s+through\s+his\s+stomach|full\s+food\s+bowls|belly\s+full\s+of\s+food|food,\s+comfort)\b/
  );
  if (foodHits > 0) {
    addScore('food_motivated', 8);
  }

  const pickyHits = match(/\b(?:picky\s+eater|finicky\s+eater|gourmet)\b/);
  if (pickyHits > 0) {
    addScore('picky_gourmet', 9);
  }

  const curiousHits = match(
    /\b(?:curious|explores?|wants?\s+to\s+explore|investigate\s+every\s+nook|desk\s+supervision|seeing\s+whatever\s+it\s+is\s+you're\s+doing|always\s+alert)\b/
  );
  if (curiousHits > 0) {
    addScore('curious_explorer', 8 + Math.min(2, curiousHits));
    intelligence = Math.min(10, intelligence + 2);
  }

  const deepStrokeHits = match(
    /\b(?:gentle\s+slow\s+pets|rubs?\s+on\s+her\s+back|rump\s+scratch|being\s+brushed|good\s+brushing|long\s+slow\s+strokes)\b/
  );
  if (deepStrokeHits > 0) {
    addScore('deep_stroke_lover', 8);
  }

  // --- 8. Bonded & Spotlight Dynamics (6 traits) ---
  const jealousHits = match(/\b(?:outshine\s+my\s+bff|center\s+of\s+your\s+universe|demands?\s+your\s+life\s+revolve|jealous\s+of)\b/);
  if (jealousHits > 0) {
    addScore('jealous_spotlight', 9);
  }

  if (bondedRole === 'calm_anchor') {
    addScore('social_anchor', 10);
    addScore('bold_adventurer', 6);
  } else if (
    bondedRole !== null &&
    /emotional\s+support|braver\s+of\s+the\s+pair|under\s+her\s+wing|more\s+outgoing\s+of\s+the\s+two/.test(t)
  ) {
    addScore('social_anchor', 9);
    addScore('bold_adventurer', 5);
  }

  if (bondedRole === 'shy_follower') {
    addScore('bonded_dependent', 9);
    addScore('partner_mirror', 8);
  } else if (
    bondedRole !== null &&
    /looks\s+to\s+(?:her|his)\s+(?:sister|brother)|for\s+(?:guidance|encouragement)|prefers?\s+letting\s+(?:her|him)\s+take\s+the\s+lead|takes?\s+their\s+cues\s+from/.test(
      t
    )
  ) {
    addScore('bonded_dependent', 9);
    addScore('partner_mirror', 8);
  }

  // --- 9. Contradiction Resolution (Zero Conflicting Traits!) ---
  const scoreOf = (id: string) => scores.get(id) ?? 0;
  const resolveConflict = (a: string, b: string, preferAOnTie = true) => {
    const sa = scoreOf(a);
    const sb = scoreOf(b);
    if (sa > 0 && sb > 0) {
      if (sa > sb || (sa === sb && preferAOnTie)) {
        scores.delete(b);
      } else {
        scores.delete(a);
      }
    }
  };

  // Pickup boundaries
  if (scoreOf('pickup_hater') > 0) {
    scores.delete('hold_tolerant');
    scores.delete('floppy_ragdoll');
  }
  // Shy/guarded vs instant trust
  const shyStrength = Math.max(
    scoreOf('shy_gentle'),
    scoreOf('slow_to_warm'),
    scoreOf('skittish_hider'),
    scoreOf('trauma_guarded'),
    scoreOf('suspicious_skeptic')
  );
  if (shyStrength >= 6 && scoreOf('instant_trust') > 0) {
    // If bio explicitly says "shy at first, warms up quickly", keep slow_to_warm and drop instant_trust
    scores.delete('instant_trust');
  }
  if (shyStrength >= 7 && scoreOf('puppy_extrovert') > 0) {
    // A shy/slow-to-warm cat who bonds deeply later is an affection_sponge, not a boundary-free puppy extrovert
    scores.delete('puppy_extrovert');
    addScore('affection_sponge', 4);
  }
  // Energy conflicts
  resolveConflict('zoomie_sprinter', 'ultra_lazy', true);
  resolveConflict('toy_fanatic', 'ultra_lazy', true);
  // Temperament conflicts
  resolveConflict('defensive_spicy', 'gentle_softie', true);
  // Independent vs affection sponge
  resolveConflict('independent_aloof', 'affection_sponge', false);
  if (scoreOf('independent_aloof') > scoreOf('lap_seeker') && scoreOf('independent_aloof') >= 8) {
    scores.delete('lap_seeker');
  }
  // Vocal vs quiet slow-blinker
  if (scoreOf('vocal_extrovert') >= 8 && slowBlinkHits === 0) {
    scores.delete('slow_blinker');
  }
  // Bonded role conflicts
  resolveConflict('social_anchor', 'bonded_dependent', true);
  if (scoreOf('social_anchor') > 0) {
    scores.delete('partner_mirror');
  }
  if (bondedRole === null) {
    scores.delete('bonded_dependent');
    scores.delete('partner_mirror');
    scores.delete('social_anchor');
  }

  // --- 10. Rank by Evidence Score & Honest Age/Breed Defaults for Sparse Bios ---
  let ranked = [...scores.entries()]
    .filter(([, s]) => s > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([id]) => id);

  if (ranked.length < 3) {
    const fallbackPool: string[] = [];
    const isSpicyOrBitey = scoreOf('defensive_spicy') > 0 || scoreOf('play_bitey_rascal') > 0;
    if (ageMonths <= 9) {
      fallbackPool.push('curious_explorer', 'zoomie_sprinter', 'toy_fanatic');
    } else if (ageMonths >= 96) {
      fallbackPool.push('nap_champion', 'calm_observer', isSpicyOrBitey ? 'independent_aloof' : 'gentle_softie');
    } else {
      if (/\bsiamese|oriental|bengal\b/.test(breedLower)) {
        fallbackPool.push('vocal_extrovert', 'curious_explorer');
      } else if (/\bragdoll|persian|himalayan\b/.test(breedLower)) {
        fallbackPool.push(isSpicyOrBitey ? 'calm_observer' : 'gentle_softie', 'calm_observer');
      } else if (/\brussian\s+blue\b/.test(breedLower)) {
        fallbackPool.push('quiet_shadow', isSpicyOrBitey ? 'calm_observer' : 'gentle_softie');
      }
      fallbackPool.push(
        'curious_explorer',
        isSpicyOrBitey ? 'independent_aloof' : 'gentle_softie',
        'calm_observer'
      );
    }
    const existing = new Set(ranked);
    for (const fb of fallbackPool) {
      if (ranked.length >= 3) break;
      if (!existing.has(fb) && scoreOf(fb) > -50) {
        ranked.push(fb);
        existing.add(fb);
      }
    }
  }

  const finalTraits = ranked.slice(0, 8);
  const traitSet = new Set(finalTraits);

  // Calibrate vocal/energy/neediness keys for consistency with final traits
  if (traitSet.has('vocal_extrovert')) vocal = Math.max(vocal, 8);
  if (traitSet.has('slow_blinker') && !traitSet.has('vocal_extrovert') && !traitSet.has('trill_leader')) {
    vocal = Math.min(vocal, 4);
  }
  if (traitSet.has('ultra_lazy')) energy = Math.min(energy, 3);
  if (traitSet.has('affection_sponge')) neediness = Math.max(neediness, 7);
  if (traitSet.has('independent_aloof')) neediness = Math.min(neediness, 3);

  // --- 11. Adaptive Favorite Foods, Toys & Pet Zones ---
  const favFoods = new Set<FoodId>();
  if (/wet\s+food|pate/.test(t)) favFoods.add('wet_pate');
  if (traitSet.has('shy_gentle') || traitSet.has('slow_to_warm') || /churu|tube\s+treat/.test(t)) {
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
  if (/playful|zoomies|diva|catnip/.test(t)) favFoods.add('catnip_drops');
  if (favFoods.size === 0) {
    favFoods.add('wet_pate');
    favFoods.add('salmon_treats');
  }

  const favToys = new Set<ToyId>();
  if (/fuzzy\s+mice|rattling\s+mice|mouse/.test(t)) favToys.add('catnip_mouse');
  if (/crinkle|tunnel|box|hidey/.test(t) || traitSet.has('shy_gentle') || traitSet.has('under_bed_lurker')) {
    favToys.add('crinkle_tunnel');
  }
  if (/wand|string\s+toy|ribbon|play/.test(t) || energy >= 6) favToys.add('feather_wand');
  if (/zoomies|ball|spring|kitten/.test(t) || energy >= 7) {
    favToys.add('rolling_ball');
    favToys.add('laser_pointer');
  }
  if (intelligence >= 7 || traitSet.has('smart_toy_lover') || traitSet.has('puzzle_genius')) {
    favToys.add('leaf_puzzle');
    favToys.add('treat_maze');
  }
  if (favToys.size === 0) favToys.add('feather_wand');

  const likedZones = new Set<PetZone>(['chin', 'head', 'ears']);
  const dislikedZones = new Set<PetZone>(['paws']);
  if (/rump\s+scratch|back|scritches|pets|brushing|brushed/.test(t)) likedZones.add('back');
  if (
    (traitSet.has('belly_trust_earned') || /belly|cuddler|lovebug|lap/.test(t)) &&
    !traitSet.has('defensive_spicy') &&
    !isWorkingCat
  ) {
    likedZones.add('belly_high_trust');
    dislikedZones.add('belly_low_trust');
  } else {
    dislikedZones.add('belly');
  }

  const isShy =
    traitSet.has('shy_gentle') ||
    traitSet.has('slow_to_warm') ||
    traitSet.has('skittish_hider') ||
    traitSet.has('trauma_guarded') ||
    traitSet.has('suspicious_skeptic');
  const trust_thresholds = isWorkingCat
    ? { warm: 72, deep: 92 }
    : isShy
      ? { warm: 58, deep: 82 }
      : { warm: 35, deep: 72 };

  return {
    key_intelligence: Math.max(1, Math.min(10, intelligence)),
    key_energy: Math.max(1, Math.min(10, energy)),
    key_health_baseline: Math.max(1, Math.min(10, health)),
    key_vocal: Math.max(1, Math.min(10, vocal)),
    key_neediness: Math.max(1, Math.min(10, neediness)),
    stress_gi_sensitive: giSensitive,
    special_needs: [...needs],
    care_notes: careNotes,
    personalities: finalTraits,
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
      const adapted = inferAdaptiveProfile(
        memberName,
        `${memberDesc}\n${fullBio}`,
        ageMonths,
        'mutual_pair',
        memberDesc
      );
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

  // Case 2: Bonded Pair Listing ("Natasha & Vera", "Cady & Regina", "Dewey & Louie", "Arti & Sable -CH")
  const pairMatch = raw.animalName.match(/^([^&]+?)\s*&\s*([^&]+)$/);
  if (pairMatch) {
    const nameA = extractCleanCatName(pairMatch[1].trim());
    const nameB = extractCleanCatName(pairMatch[2].trim());
    const idA = `${raw.animalId}-a`;
    const idB = `${raw.animalId}-b`;

    // Handle listing alias (e.g., Dewey & Louie listing refers to "Huey & Dewey" in bio)
    const bioAliasB =
      nameB.toLowerCase() === 'louie' && /\bhuey\b/i.test(fullBio) && !/\blouie\b/i.test(fullBio)
        ? 'Huey'
        : nameB;

    const ctxA = extractIndividualBioContext(fullBio, nameA, bioAliasB);
    const ctxB = extractIndividualBioContext(fullBio, bioAliasB, nameA);

    const aIsShy = /shy|reserved|timid|uncertain|slow\s+to\s+come\s+around|guidance|encouragement/i.test(ctxA);
    const bIsShy = /shy|reserved|timid|uncertain|slow\s+to\s+come\s+around|guidance|encouragement/i.test(ctxB);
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

    const adaptA = inferAdaptiveProfile(nameA, ctxA, ageMonths, roleA, baseBreed);
    const adaptB = inferAdaptiveProfile(nameB, ctxB, ageMonths, roleB, baseBreed);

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
  const ownBio = sliceOwnBioIfMultiCat(raw.animalName, fullBio);
  const visual = inferVisualFromText(
    raw.animalName,
    ownBio,
    baseBreed,
    raw.physical?.color?.primary || '',
    raw.physical?.color?.secondary || '',
    ageMonths
  );
  const adapted = inferAdaptiveProfile(raw.animalName, ownBio, ageMonths, null, baseBreed);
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

function nameMatchesText(cleanName: string, text: string): boolean {
  if (!cleanName || cleanName.length < 2) return false;
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (new RegExp(`\\b${esc(cleanName)}\\b`, 'i').test(text)) return true;
  // Tolerate trailing silent 'h' spelling variants in shelter listings (e.g. Delilah/Delila, Hannah/Hanna)
  if (cleanName.length >= 5 && /h$/i.test(cleanName)) {
    const withoutH = cleanName.slice(0, -1);
    if (new RegExp(`\\b${esc(withoutH)}\\b`, 'i').test(text)) return true;
  }
  return false;
}

/**
 * Cross-links solo cats whose names or bios mention being bonded with another cat on the roster
 * (e.g. "Winter (and Luna)" + "Luna (and Winter)", "Dayle - Bonded W/ Maggie" + "Maggie - Bonded W/ Dayle"),
 * determines their anchor/follower bonded roles, and re-adapts their individual personalities accordingly!
 */
export function linkCrossReferencedBondedPairs(cats: CatProfile[]): CatProfile[] {
  const result = cats.map((c) => ({ ...c }));
  for (const cat of result) {
    if (cat.bonded_partner_id) continue;
    const combined = `${cat.name}\n${cat.bio}`;
    const combinedLower = combined.toLowerCase();

    // Respect explicit negations like "they aren't a bonded pair" / "not a bonded pair"
    const explicitlyNotBonded = /\b(?:aren't|are\s+not|not)\s+a\s+bonded\s+pair\b/i.test(combinedLower);
    const hasBondedSignal =
      !explicitlyNotBonded &&
      /\bbonded\s+(?:(?:with|to|pair)\b|w\/)|\bmust\s+(?:be\s+adopted|go\s+home)\s+(?:with|together)\b|\(\s*and\s+[a-z]/i.test(
        combinedLower
      );
    if (!hasBondedSignal) continue;

    const myClean = extractCleanCatName(cat.name);
    const eligible = result.filter(
      (candidate) =>
        candidate.id !== cat.id &&
        !candidate.bonded_partner_id &&
        !(cat.shelter_id && candidate.shelter_id && cat.shelter_id !== candidate.shelter_id) &&
        extractCleanCatName(candidate.name).toLowerCase() !== myClean.toLowerCase()
    );
    // Prefer a partner explicitly named in `cat.name` (e.g. "Sammy (and Eddie)", "Dayle - Bonded W/ Maggie")
    // before falling back to bio mentions (e.g. littermate list in intro paragraph).
    const matchedCandidate =
      eligible.find((c) => nameMatchesText(extractCleanCatName(c.name), cat.name)) ??
      eligible.find((c) => nameMatchesText(extractCleanCatName(c.name), cat.bio));

    if (matchedCandidate) {
      const candidate = matchedCandidate;
      cat.bonded_partner_id = candidate.id;
      candidate.bonded_partner_id = cat.id;

      const ctxA = sliceOwnBioIfMultiCat(cat.name, cat.bio);
      const ctxB = sliceOwnBioIfMultiCat(candidate.name, candidate.bio);

      const aIsShy =
        /shy|reserved|timid|uncertain|nervous|slow\s+to\s+come\s+around|retreats\s+when|guidance/i.test(ctxA) &&
        !/more\s+outgoing\s+of\s+the\s+two|outgoing\s+friendly/i.test(ctxA);
      const bIsShy =
        /shy|reserved|timid|uncertain|nervous|slow\s+to\s+come\s+around|retreats\s+when|guidance/i.test(ctxB) &&
        !/more\s+outgoing\s+of\s+the\s+two|outgoing\s+friendly/i.test(ctxB);

      const roleA = aIsShy && !bIsShy ? 'shy_follower' : !aIsShy && bIsShy ? 'calm_anchor' : 'mutual_pair';
      const roleB = bIsShy && !aIsShy ? 'shy_follower' : !bIsShy && aIsShy ? 'calm_anchor' : 'mutual_pair';

      cat.bonded_role = roleA;
      candidate.bonded_role = roleB;

      // Re-adapt each linked partner with their resolved bondedRole & individual bio slice
      const reA = inferAdaptiveProfile(cat.name, ctxA, cat.age_months, roleA, cat.breed_description);
      const reB = inferAdaptiveProfile(candidate.name, ctxB, candidate.age_months, roleB, candidate.breed_description);
      Object.assign(cat, reA);
      Object.assign(candidate, reB);
    }
  }
  return result;
}
