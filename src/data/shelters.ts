import type { ShelterConfig } from '../types/cat';

export const ALL_SHELTERS_ID = 'all';
export const DEFAULT_SHELTER_ID = 'wa119';

/**
 * Curated list of real, active cat shelters verified on Petfinder GraphQL.
 * Users can switch between any of these, view All Shelters together, or add
 * any other Petfinder shelter by ID or Petfinder shelter URL!
 */
export const BUILT_IN_SHELTERS: ShelterConfig[] = [
  {
    id: 'wa119',
    displayId: 'WA119',
    organizationId: 'ba9ae0a8-2062-408b-a913-cda183da253d',
    name: 'MEOW Cat Rescue',
    shortName: 'MEOW Rescue',
    location: 'Kirkland, WA',
    websiteUrl: 'https://meowcatrescue.org/adopt/available-cats/',
    description:
      'A no-kill feline sanctuary in Kirkland, WA dedicated to rescuing and rehoming cats and kittens.',
  },
  {
    id: 'wa40',
    displayId: 'WA40',
    organizationId: '56421fb4-52b4-4276-b0fb-4fb51c5b1c31',
    name: 'Seattle Area Feline Rescue',
    shortName: 'SAFe Rescue',
    location: 'Shoreline, WA',
    websiteUrl: 'https://www.seattleareafelinerescue.org/adopt/',
    description:
      'Dedicated no-kill cat shelter and adoption center serving Seattle and the greater Puget Sound.',
  },
  {
    id: 'wa41',
    displayId: 'WA41',
    organizationId: 'f0c500cf-014b-4769-9c45-5ef84c5263cf',
    name: 'Kitsap Humane Society',
    shortName: 'Kitsap Humane',
    location: 'Silverdale, WA',
    websiteUrl: 'https://www.kitsap-humane.org/adopt/available-pets/',
    description:
      'Open-admission shelter caring for adoptable cats, kittens, and bonded companions across Kitsap County.',
  },
  {
    id: 'wa56',
    displayId: 'WA56',
    organizationId: '48b4512b-b15d-427a-a2d4-b6e5ded7f2e5',
    name: 'SPOT (Saving Pets One at a Time)',
    shortName: 'SPOT Rescue',
    location: 'Burlington, WA',
    websiteUrl: 'https://www.savingpetsoneatatime.org/',
    description:
      'Skagit Valley animal rescue finding loving homes for adoptable cats and kittens.',
  },
  {
    id: 'wa117',
    displayId: 'WA117',
    organizationId: '78aef3c2-547c-426f-a025-e2a29b797628',
    name: 'Humane Society for Tacoma & Pierce County',
    shortName: 'Tacoma Humane',
    location: 'Tacoma, WA',
    websiteUrl: 'https://www.thehumanesociety.org/adoptable-pet-category/cats/',
    description:
      'One of Washington’s largest open-admission shelters with dozens of adoptable cats and kittens.',
  },
  {
    id: 'wa48',
    displayId: 'WA48',
    organizationId: '569556e3-fa48-4377-860a-0828b4de2f11',
    name: 'SpokAnimal',
    shortName: 'SpokAnimal',
    location: 'Spokane, WA',
    websiteUrl: 'https://www.spokanimal.org/adopt/',
    description:
      'Eastern Washington rescue shelter helping hundreds of cats and kittens find forever homes.',
  },
];

export function normalizeShelterId(displayId: string): string {
  return displayId.trim().toLowerCase();
}

/**
 * Extracts a Petfinder organization display ID (e.g. "WA119", "OR20", "CA134")
 * from either a raw ID string or a Petfinder shelter member URL.
 */
export function parsePetfinderDisplayId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  // Direct ID like "WA119", "OR20", "NY1234"
  const direct = trimmed.match(/^([A-Za-z]{2}\d{1,5})$/);
  if (direct) return direct[1].toUpperCase();

  // Petfinder member URL like https://www.petfinder.com/member/us/wa/shoreline/seattle-area-feline-rescue-wa40/
  const fromUrl = trimmed.match(/-([A-Za-z]{2}\d{1,5})\/?(?:[?#].*)?$/);
  if (fromUrl) return fromUrl[1].toUpperCase();

  return null;
}

export function getShelterById(
  shelterId: string,
  customShelters: ShelterConfig[] = []
): ShelterConfig | undefined {
  const norm = normalizeShelterId(shelterId);
  return (
    BUILT_IN_SHELTERS.find((s) => s.id === norm) ??
    customShelters.find((s) => s.id === norm)
  );
}
