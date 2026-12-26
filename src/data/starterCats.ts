import type { CatProfile, FoodDefinition, ShelterConfig, ToyDefinition } from '../types/cat';
import meowSnapshot from './meowCatsRaw.json';
import sheltersSnapshotRaw from './sheltersSnapshot.json';
import {
  ALL_SHELTERS_ID,
  BUILT_IN_SHELTERS,
  getShelterById,
  normalizeShelterId,
} from './shelters';
import {
  adaptMeowListingToCats,
  adaptShelterListingToCats,
  linkCrossReferencedBondedPairs,
  type RawMeowAnimal,
} from '../engine/catProfileAdapter';

export const FOOD_CATALOG: FoodDefinition[] = [
  {
    id: 'wet_pate',
    name: 'Savory Wet Paté',
    shortName: 'Wet Paté',
    description: 'Rich, aromatic paté that tempts even cautious appetites.',
    color: '#D97B59',
    accentColor: '#F5C49E',
    hungerRestore: 42,
    trustBonus: 4,
    stressRelief: 8,
  },
  {
    id: 'salmon_treats',
    name: 'Wild Salmon Treats',
    shortName: 'Salmon',
    description: 'Soft flaky salmon bites — irresistible for shy cats.',
    color: '#F08C6D',
    accentColor: '#FFE0D4',
    hungerRestore: 22,
    trustBonus: 5,
    stressRelief: 10,
  },
  {
    id: 'tuna_puree',
    name: 'Creamy Tuna Lick Tube',
    shortName: 'Tuna Tube',
    description: 'Squeezable tuna puree — the ultimate shy-cat hand-feeding treat.',
    color: '#4CA3C2',
    accentColor: '#CBEBF7',
    hungerRestore: 18,
    trustBonus: 6,
    stressRelief: 12,
  },
  {
    id: 'chicken_bites',
    name: 'Roast Chicken Bites',
    shortName: 'Chicken',
    description: 'High-protein morsels loved by active extroverts.',
    color: '#E3B368',
    accentColor: '#FFF0C9',
    hungerRestore: 28,
    trustBonus: 4.5,
    stressRelief: 6,
  },
  {
    id: 'calming_kibble',
    name: 'Gentle Tummy Kibble',
    shortName: 'Kibble',
    description: 'Digestive-friendly kibble that soothes stress-sensitive stomachs.',
    color: '#9A7B56',
    accentColor: '#D6B892',
    hungerRestore: 34,
    trustBonus: 3,
    stressRelief: 16,
  },
  {
    id: 'freeze_dried_minnows',
    name: 'Crispy Minnow Crunch',
    shortName: 'Minnows',
    description: 'Whole freeze-dried minnows — huge hit with smart hunters.',
    color: '#6C8EAD',
    accentColor: '#D3E3F0',
    hungerRestore: 24,
    trustBonus: 5,
    stressRelief: 7,
  },
  {
    id: 'catnip_drops',
    name: 'Organic Catnip Drops',
    shortName: 'Catnip',
    description: 'Herbal crunchy drops that spark playful silliness & rolling.',
    color: '#67A866',
    accentColor: '#C9F0C8',
    hungerRestore: 12,
    trustBonus: 4,
    stressRelief: 14,
    catnipEffect: true,
  },
  {
    id: 'goat_milk',
    name: 'Warm Goat Milk Dish',
    shortName: 'Goat Milk',
    description: 'Lactose-safe warm milk that calms nerves & sensitive tummies.',
    color: '#EDE7DC',
    accentColor: '#FFFDF9',
    hungerRestore: 26,
    trustBonus: 4.5,
    stressRelief: 18,
  },
];

export const TOY_CATALOG: ToyDefinition[] = [
  {
    id: 'feather_wand',
    name: 'Feather Teaser Wand',
    shortName: 'Wand',
    description: 'Move mouse gently to dangle feathers for stalking & pounces.',
    color: '#5DB7DE',
    accentColor: '#FF8A5B',
    kind: 'wand',
  },
  {
    id: 'laser_pointer',
    name: 'Red Dot Laser',
    shortName: 'Laser',
    description: 'Aim with your mouse to project a glowing red dot across the floor!',
    color: '#D64545',
    accentColor: '#FF9E9E',
    kind: 'laser',
  },
  {
    id: 'rolling_ball',
    name: 'Jingle Felt Ball',
    shortName: 'Ball',
    description: 'Drag & flick across the floorboards for energetic chasing.',
    color: '#E85D75',
    accentColor: '#FFE066',
    kind: 'ball',
  },
  {
    id: 'catnip_mouse',
    name: 'Plush Catnip Mouse',
    shortName: 'Mouse',
    description: 'Toss on the rug — playful cats bat, kick, and carry it around.',
    color: '#9C8D9E',
    accentColor: '#F2BAC9',
    kind: 'mouse',
  },
  {
    id: 'leaf_puzzle',
    name: 'Interactive Leaf Puzzle',
    shortName: 'Leaf Puzzle',
    description: 'Place on the floor! High-IQ cats solve it for big confidence gains.',
    color: '#5EA86A',
    accentColor: '#B5E48C',
    kind: 'puzzle',
  },
  {
    id: 'treat_maze',
    name: 'Wooden Treat Maze',
    shortName: 'Treat Maze',
    description: 'Smart puzzle board that keeps clever cats deeply absorbed.',
    color: '#C98A4B',
    accentColor: '#F5D5A3',
    kind: 'puzzle',
  },
  {
    id: 'crinkle_tunnel',
    name: 'Crinkle Play Tunnel',
    shortName: 'Tunnel',
    description: 'Place on the floor — shy & playful cats dash inside and peek out.',
    color: '#7E6BB8',
    accentColor: '#D6CCF2',
    kind: 'tunnel',
  },
];

interface BundledMeowPayload {
  syncedAt?: string;
  animals: RawMeowAnimal[];
  featuredPhotos?: Record<string, string>;
}

interface BundledSheltersSnapshot {
  syncedAt?: string;
  shelters?: Record<string, BundledMeowPayload>;
}

const sheltersSnapshot = sheltersSnapshotRaw as BundledSheltersSnapshot;

/**
 * Parses the synced MEOW Cat Rescue (Kirkland, WA) snapshot into fully adapted,
 * age-resized, special-needs-aware, bonded-pair-linked CatProfiles.
 * Zero fictional starter cats remain!
 */
export function getBundledMeowCats(): CatProfile[] {
  const payload = meowSnapshot as BundledMeowPayload;
  const featured = payload.featuredPhotos ?? {};
  const meowMeta = getShelterById('wa119');
  const expanded = payload.animals.flatMap((raw) =>
    adaptMeowListingToCats(raw, featured, meowMeta)
  );
  return linkCrossReferencedBondedPairs(expanded);
}

export function getBundledMeowSyncedAt(): string {
  const payload = meowSnapshot as BundledMeowPayload;
  return payload.syncedAt ?? new Date().toISOString();
}

/**
 * Returns bundled snapshot cats for any built-in shelter (or all built-in shelters).
 */
export function getBundledCatsForShelter(
  shelterId: string,
  customShelters: ShelterConfig[] = []
): CatProfile[] {
  const norm = normalizeShelterId(shelterId);
  if (norm === ALL_SHELTERS_ID) {
    const all: CatProfile[] = [];
    for (const s of BUILT_IN_SHELTERS) {
      all.push(...getBundledCatsForShelter(s.id, customShelters));
    }
    return all;
  }
  if (norm === 'wa119') {
    return getBundledMeowCats();
  }
  const entry = sheltersSnapshot.shelters?.[norm];
  if (!entry || !Array.isArray(entry.animals)) return [];
  const meta = getShelterById(norm, customShelters);
  const featured = entry.featuredPhotos ?? {};
  const expanded = entry.animals.flatMap((raw) =>
    adaptShelterListingToCats(raw, featured, meta)
  );
  return linkCrossReferencedBondedPairs(expanded);
}

export function getBundledSyncedAtForShelter(shelterId: string): string {
  const norm = normalizeShelterId(shelterId);
  if (norm === 'wa119') return getBundledMeowSyncedAt();
  if (norm === ALL_SHELTERS_ID) {
    return sheltersSnapshot.syncedAt ?? getBundledMeowSyncedAt();
  }
  return (
    sheltersSnapshot.shelters?.[norm]?.syncedAt ??
    sheltersSnapshot.syncedAt ??
    getBundledMeowSyncedAt()
  );
}
