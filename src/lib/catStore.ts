import type {
  CatProfile,
  NearbySearchResult,
  ShelterConfig,
  UserLocation,
  VisualConfig,
} from '../types/cat';
import {
  adaptShelterListingToCats,
  computeAgeSizeScale,
  getAgeLifeStage,
  inferAdaptiveProfile,
  linkCrossReferencedBondedPairs,
  type RawMeowAnimal,
} from '../engine/catProfileAdapter';
import {
  getBundledCatsForShelter,
  getBundledSyncedAtForShelter,
} from '../data/starterCats';
import {
  ALL_SHELTERS_ID,
  BUILT_IN_SHELTERS,
  DEFAULT_SHELTER_ID,
  getShelterById,
  normalizeShelterId,
  parsePetfinderDisplayId,
} from '../data/shelters';

const STORAGE_KEY_V4 = 'cat_interact_shelters_v4';
const PROFILE_ADAPTER_VERSION = 2;
const LEGACY_STORAGE_KEY_V3 = 'cat_interact_meow_roster_v3';
const LEGACY_STORAGE_KEY_PURRHAVEN = 'purrhaven_meow_roster_v3';
const PETFINDER_GQL = 'https://psl.petfinder.com/graphql';

export interface StoredRosterState {
  meowCats: CatProfile[];
  manualCats: CatProfile[];
  overrides: Record<string, Partial<CatProfile>>;
  knownMeowIds: string[];
  dismissedMeowIds?: string[];
  lastSyncedAt: string;
}

export interface StoredShelterRoster {
  cats: CatProfile[];
  overrides: Record<string, Partial<CatProfile>>;
  knownIds: string[];
  dismissedIds: string[];
  lastSyncedAt: string;
}

export interface NearbySearchMeta {
  totalScanned: number;
  withCatsCount: number;
  maxDriveMinutes: number;
  driveTimeSource: 'osrm' | 'estimated' | 'mixed';
  searchedAt: string;
}

export interface MultiShelterState {
  profileAdapterVersion?: number;
  selectedShelterId: string;
  autoSyncEnabled: boolean;
  customShelters: ShelterConfig[];
  nearbyShelters?: ShelterConfig[];
  userLocation?: UserLocation | null;
  nearbyMeta?: NearbySearchMeta | null;
  byShelter: Record<string, StoredShelterRoster>;
  manualCats: CatProfile[];
}

export interface MeowSyncResult {
  shelterId: string;
  cats: CatProfile[];
  allCats: CatProfile[];
  syncMode: 'live' | 'snapshot';
  syncedAt: string;
  newlyAdded: CatProfile[];
  adoptedCount: number;
  listingCount: number;
}

export type ShelterSyncResult = MeowSyncResult;

interface LiveShelterApiResponse {
  shelterId?: string;
  organization?: string;
  organizationName?: string;
  organizationId?: string;
  displayId?: string;
  syncedAt?: string;
  animals?: RawMeowAnimal[];
  featuredPhotos?: Record<string, string>;
}

/**
 * Proxies non-CORS shelter photos (like meowcatrescue.org WordPress uploads) through the Vite
 * allowlisted proxy in local dev. Petfinder CloudFront (`dbw3zep4prcju.cloudfront.net`) already
 * serves `Access-Control-Allow-Origin: *`, so loading it directly avoids saturating the local
 * dev server when 100+ cats are displayed in All Shelters view.
 */
export function getProxiedPhotoUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  if (url.startsWith('data:') || url.startsWith('/') || url.startsWith('blob:')) {
    return url;
  }
  if (!import.meta.env.DEV) {
    return url;
  }
  try {
    const parsed = new URL(url);
    if (
      parsed.hostname === 'meowcatrescue.org' ||
      parsed.hostname === 'www.meowcatrescue.org'
    ) {
      return `/api/meow-photo?url=${encodeURIComponent(url)}`;
    }
  } catch {
    return url;
  }
  return url;
}

const DEV_PROXY_PHOTO_HOSTS = new Set([
  'dbw3zep4prcju.cloudfront.net',
  'dl5zpyw5k3jeb.cloudfront.net',
  'photos.petfinder.com',
  'meowcatrescue.org',
  'www.meowcatrescue.org',
]);

/**
 * Returns the dev proxy URL for any allowlisted external photo host (used by the pixelator).
 */
export function getDevPhotoProxyFallbackUrl(url: string | null | undefined): string | null {
  if (!url || !import.meta.env.DEV) return null;
  try {
    const parsed = new URL(url);
    if (DEV_PROXY_PHOTO_HOSTS.has(parsed.hostname)) {
      return `/api/meow-photo?url=${encodeURIComponent(url)}`;
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Returns ordered CORS-safe candidate URLs for canvas/pixelator pixel extraction:
 * 1. In local Vite dev, uses the same-origin `/api/meow-photo` proxy FIRST to completely avoid
 *    CloudFront non-CORS browser/edge cache mismatches.
 * 2. In production/static hosts (or as fallback), appends `?cors=1` to bypass non-CORS `<img>`
 *    cache entries so CloudFront returns `Access-Control-Allow-Origin: *`.
 */
export function getPixelatorPhotoUrls(url: string | null | undefined): string[] {
  if (!url) return [];
  if (url.startsWith('data:') || url.startsWith('blob:') || url.startsWith('/')) {
    return [url];
  }
  const candidates: string[] = [];
  const devProxy = getDevPhotoProxyFallbackUrl(url);
  if (devProxy) candidates.push(devProxy);

  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      parsed.searchParams.set('cors', '1');
      candidates.push(parsed.toString());
    }
  } catch {
    // ignore
  }
  candidates.push(url);
  return Array.from(new Set(candidates));
}

function createEmptyMultiShelterState(): MultiShelterState {
  return {
    profileAdapterVersion: PROFILE_ADAPTER_VERSION,
    selectedShelterId: DEFAULT_SHELTER_ID,
    autoSyncEnabled: true,
    customShelters: [],
    nearbyShelters: [],
    userLocation: null,
    nearbyMeta: null,
    byShelter: {},
    manualCats: [],
  };
}

function readMultiShelterState(): MultiShelterState {
  if (typeof window === 'undefined' || !window.localStorage) {
    return createEmptyMultiShelterState();
  }
  try {
    const rawV4 = window.localStorage.getItem(STORAGE_KEY_V4);
    if (rawV4) {
      const parsed = JSON.parse(rawV4) as Partial<MultiShelterState>;
      if (parsed && typeof parsed === 'object') {
        const byShelterRaw =
          parsed.byShelter && typeof parsed.byShelter === 'object' ? parsed.byShelter : {};
        const needsReAdapt = (parsed.profileAdapterVersion ?? 1) < PROFILE_ADAPTER_VERSION;
        const builtInIds = new Set(BUILT_IN_SHELTERS.map((s) => s.id));
        const byShelter: Record<string, StoredShelterRoster> = {};

        for (const [sid, roster] of Object.entries(byShelterRaw)) {
          if (!roster || typeof roster !== 'object') continue;
          if (needsReAdapt && Array.isArray(roster.cats) && roster.cats.length > 0) {
            if (builtInIds.has(normalizeShelterId(sid))) {
              // Refresh built-in shelter rosters from the upgraded bundled adapter while preserving overrides & dismissals
              byShelter[sid] = {
                ...roster,
                cats: [],
              };
            } else {
              // Re-infer personalities/keys/needs on cached custom/nearby shelter cats
              byShelter[sid] = {
                ...roster,
                cats: roster.cats.map((cat) => ({
                  ...cat,
                  ...inferAdaptiveProfile(
                    cat.name,
                    cat.bio,
                    cat.age_months,
                    cat.bonded_role,
                    cat.breed_description
                  ),
                })),
              };
            }
          } else {
            byShelter[sid] = roster;
          }
        }

        const hydrated: MultiShelterState = {
          profileAdapterVersion: PROFILE_ADAPTER_VERSION,
          selectedShelterId:
            typeof parsed.selectedShelterId === 'string' && parsed.selectedShelterId
              ? parsed.selectedShelterId
              : DEFAULT_SHELTER_ID,
          autoSyncEnabled: parsed.autoSyncEnabled !== false,
          customShelters: Array.isArray(parsed.customShelters) ? parsed.customShelters : [],
          nearbyShelters: Array.isArray(parsed.nearbyShelters)
            ? parsed.nearbyShelters.filter((s) => s.adoptableCatCount !== 0)
            : [],
          userLocation:
            parsed.userLocation && typeof parsed.userLocation === 'object'
              ? parsed.userLocation
              : null,
          nearbyMeta:
            parsed.nearbyMeta && typeof parsed.nearbyMeta === 'object'
              ? parsed.nearbyMeta
              : null,
          byShelter,
          manualCats: Array.isArray(parsed.manualCats) ? parsed.manualCats : [],
        };
        if (needsReAdapt) {
          writeMultiShelterState(hydrated);
        }
        return hydrated;
      }
    }

    // Seamless migration from v3 single-shelter MEOW storage
    const rawLegacy =
      window.localStorage.getItem(LEGACY_STORAGE_KEY_V3) ??
      window.localStorage.getItem(LEGACY_STORAGE_KEY_PURRHAVEN);
    if (rawLegacy) {
      const legacy = JSON.parse(rawLegacy) as StoredRosterState;
      if (legacy && Array.isArray(legacy.meowCats)) {
        const migrated: MultiShelterState = {
          selectedShelterId: DEFAULT_SHELTER_ID,
          autoSyncEnabled: true,
          customShelters: [],
          manualCats: Array.isArray(legacy.manualCats) ? legacy.manualCats : [],
          byShelter: {
            wa119: {
              cats: legacy.meowCats,
              overrides: legacy.overrides ?? {},
              knownIds: Array.isArray(legacy.knownMeowIds)
                ? legacy.knownMeowIds
                : legacy.meowCats.map((c) => c.id),
              dismissedIds: Array.isArray(legacy.dismissedMeowIds) ? legacy.dismissedMeowIds : [],
              lastSyncedAt: legacy.lastSyncedAt ?? new Date().toISOString(),
            },
          },
        };
        writeMultiShelterState(migrated);
        return migrated;
      }
    }
  } catch {
    // Fall back to clean state on corrupted storage
  }
  return createEmptyMultiShelterState();
}

function writeMultiShelterState(state: MultiShelterState): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(STORAGE_KEY_V4, JSON.stringify(state));
  } catch {
    // If many shelters' cached rosters exceed localStorage quota, keep location, nearby list,
    // custom shelters, manual cats, and only the currently selected shelter's roster.
    try {
      const activeId = normalizeShelterId(state.selectedShelterId || DEFAULT_SHELTER_ID);
      const compactByShelter: Record<string, StoredShelterRoster> = {};
      if (state.byShelter[activeId]) {
        compactByShelter[activeId] = state.byShelter[activeId];
      }
      window.localStorage.setItem(
        STORAGE_KEY_V4,
        JSON.stringify({
          ...state,
          byShelter: compactByShelter,
        })
      );
    } catch {
      // Ignore storage quota issues when large base64 cutouts are saved
    }
  }
}

function getAllKnownSheltersInState(state: MultiShelterState): ShelterConfig[] {
  const byId = new Map<string, ShelterConfig>();
  for (const s of state.nearbyShelters ?? []) {
    byId.set(s.id, s);
  }
  for (const s of state.customShelters) {
    if (!byId.has(s.id)) byId.set(s.id, s);
  }
  for (const s of BUILT_IN_SHELTERS) {
    if (!byId.has(s.id)) byId.set(s.id, s);
  }
  return [...byId.values()];
}

function findShelterInState(
  state: MultiShelterState,
  shelterId: string
): ShelterConfig | undefined {
  const norm = normalizeShelterId(shelterId);
  return (
    state.nearbyShelters?.find((s) => s.id === norm) ??
    getShelterById(norm, state.customShelters)
  );
}

function mergeOverride(base: CatProfile, patch?: Partial<CatProfile>): CatProfile {
  if (!patch) return base;
  return {
    ...base,
    ...patch,
    id: base.id,
    visual_config: {
      ...base.visual_config,
      ...(patch.visual_config ?? {}),
    },
  };
}

export function getAvailableShelters(): ShelterConfig[] {
  const state = readMultiShelterState();
  const nearby = state.nearbyShelters ?? [];
  if (nearby.length > 0) {
    const seen = new Set(nearby.map((s) => s.id));
    const custom = state.customShelters.filter((s) => !seen.has(s.id));
    return [...nearby, ...custom];
  }
  const seen = new Set(BUILT_IN_SHELTERS.map((s) => s.id));
  const custom = state.customShelters.filter((s) => !seen.has(s.id));
  return [...BUILT_IN_SHELTERS, ...custom];
}

export function getSavedUserLocation(): UserLocation | null {
  return readMultiShelterState().userLocation ?? null;
}

export function getNearbySearchState(): NearbySearchResult | null {
  const state = readMultiShelterState();
  if (!state.userLocation || !state.nearbyMeta) return null;
  return {
    location: state.userLocation,
    shelters: state.nearbyShelters ?? [],
    totalScanned: state.nearbyMeta.totalScanned,
    withCatsCount: state.nearbyMeta.withCatsCount,
    maxDriveMinutes: state.nearbyMeta.maxDriveMinutes,
    driveTimeSource: state.nearbyMeta.driveTimeSource,
    searchedAt: state.nearbyMeta.searchedAt,
  };
}

export function saveNearbySearchResult(result: NearbySearchResult): void {
  const state = readMultiShelterState();
  state.userLocation = result.location;
  state.nearbyShelters = result.shelters;
  state.nearbyMeta = {
    totalScanned: result.totalScanned,
    withCatsCount: result.withCatsCount,
    maxDriveMinutes: result.maxDriveMinutes,
    driveTimeSource: result.driveTimeSource,
    searchedAt: result.searchedAt,
  };

  if (result.shelters.length > 0) {
    const currentNorm = normalizeShelterId(state.selectedShelterId || '');
    const stillValid =
      currentNorm === ALL_SHELTERS_ID ||
      result.shelters.some((s) => s.id === currentNorm) ||
      state.customShelters.some((s) => s.id === currentNorm);
    if (!stillValid) {
      const closestWithCats = result.shelters.find((s) => (s.adoptableCatCount ?? 0) > 0);
      state.selectedShelterId = closestWithCats?.id ?? result.shelters[0].id;
    }
  }

  writeMultiShelterState(state);
}

export function clearNearbyLocation(): void {
  const state = readMultiShelterState();
  state.userLocation = null;
  state.nearbyShelters = [];
  state.nearbyMeta = null;
  const currentNorm = normalizeShelterId(state.selectedShelterId || DEFAULT_SHELTER_ID);
  if (
    currentNorm !== ALL_SHELTERS_ID &&
    !getShelterById(currentNorm, state.customShelters)
  ) {
    state.selectedShelterId = DEFAULT_SHELTER_ID;
  }
  writeMultiShelterState(state);
}

export function getSelectedShelterId(): string {
  const state = readMultiShelterState();
  const id = normalizeShelterId(state.selectedShelterId || DEFAULT_SHELTER_ID);
  if (id === ALL_SHELTERS_ID) return ALL_SHELTERS_ID;
  const exists = findShelterInState(state, id);
  if (exists) return exists.id;
  if (state.nearbyShelters && state.nearbyShelters.length > 0) {
    return state.nearbyShelters[0].id;
  }
  return DEFAULT_SHELTER_ID;
}

export function setSelectedShelterId(shelterId: string): void {
  const state = readMultiShelterState();
  const norm = normalizeShelterId(shelterId);
  if (norm === ALL_SHELTERS_ID || findShelterInState(state, norm)) {
    state.selectedShelterId = norm;
    writeMultiShelterState(state);
  }
}

export function getAutoSyncEnabled(): boolean {
  return readMultiShelterState().autoSyncEnabled;
}

export function setAutoSyncEnabled(enabled: boolean): void {
  const state = readMultiShelterState();
  state.autoSyncEnabled = enabled;
  writeMultiShelterState(state);
}

/**
 * Pure roster reconciliation engine:
 * - Auto-adds any newly arrived shelter cats with full inferred adaptation
 * - Auto-removes cats that have been adopted from the shelter
 * - Preserves per-cat local overrides (e.g. saved exact pixelated cutouts) & custom manual cats
 */
export function reconcileMeowRoster(
  incomingMeowCats: CatProfile[],
  previousState: StoredRosterState | null,
  syncedAt: string
): {
  nextState: StoredRosterState;
  mergedCats: CatProfile[];
  newlyAdded: CatProfile[];
  adoptedCount: number;
} {
  const prevKnown = new Set(previousState?.knownMeowIds ?? []);
  const hadPriorSync = Boolean(previousState && previousState.knownMeowIds.length > 0);
  const incomingIds = new Set(incomingMeowCats.map((c) => c.id));
  const prevDismissed = new Set(previousState?.dismissedMeowIds ?? []);
  const activeDismissedIds = [...prevDismissed].filter((id) => incomingIds.has(id));
  const dismissedSet = new Set(activeDismissedIds);

  const visibleIncomingMeow = incomingMeowCats.filter((c) => !dismissedSet.has(c.id));

  const newlyAdded = hadPriorSync
    ? visibleIncomingMeow.filter((c) => !prevKnown.has(c.id))
    : [];
  const adoptedCount = hadPriorSync
    ? [...prevKnown].filter((id) => !incomingIds.has(id)).length
    : 0;

  const prevOverrides = previousState?.overrides ?? {};
  const activeOverrides: Record<string, Partial<CatProfile>> = {};
  for (const cat of visibleIncomingMeow) {
    if (prevOverrides[cat.id]) {
      activeOverrides[cat.id] = prevOverrides[cat.id];
    }
  }

  const manualCats = previousState?.manualCats ?? [];
  const nextState: StoredRosterState = {
    meowCats: visibleIncomingMeow,
    manualCats,
    overrides: activeOverrides,
    knownMeowIds: incomingMeowCats.map((c) => c.id),
    dismissedMeowIds: activeDismissedIds,
    lastSyncedAt: syncedAt,
  };

  const mergedMeow = visibleIncomingMeow.map((cat) => mergeOverride(cat, activeOverrides[cat.id]));
  const mergedCats = [...mergedMeow, ...manualCats];

  return { nextState, mergedCats, newlyAdded, adoptedCount };
}

function getShelterRosterMerged(
  state: MultiShelterState,
  shelterId: string
): CatProfile[] {
  const norm = normalizeShelterId(shelterId);
  const stored = state.byShelter[norm];
  if (stored && stored.cats.length > 0) {
    return stored.cats.map((c) => mergeOverride(c, stored.overrides[c.id]));
  }
  const bundled = getBundledCatsForShelter(norm, getAllKnownSheltersInState(state));
  if (!stored) return bundled;
  const dismissed = new Set(stored.dismissedIds ?? []);
  return bundled
    .filter((c) => !dismissed.has(c.id))
    .map((c) => mergeOverride(c, stored.overrides[c.id]));
}

/**
 * Returns the immediate cached/bundled roster synchronously for a specific shelter
 * (or all shelters when `shelterId === 'all'`) so the UI never flashes empty while live sync runs.
 */
export function getCachedCatsForShelter(shelterId?: string): CatProfile[] {
  const state = readMultiShelterState();
  const target = normalizeShelterId(shelterId || state.selectedShelterId || DEFAULT_SHELTER_ID);

  if (target === ALL_SHELTERS_ID) {
    const shelters = getAvailableShelters();
    const seen = new Set<string>();
    const combined: CatProfile[] = [];
    for (const s of shelters) {
      for (const cat of getShelterRosterMerged(state, s.id)) {
        if (!seen.has(cat.id)) {
          seen.add(cat.id);
          combined.push(cat);
        }
      }
    }
    for (const m of state.manualCats) {
      if (!seen.has(m.id)) {
        seen.add(m.id);
        combined.push(m);
      }
    }
    return combined;
  }

  const shelterCats = getShelterRosterMerged(state, target);
  const manualForShelter = state.manualCats.filter(
    (m) => !m.shelter_id || normalizeShelterId(m.shelter_id) === target
  );
  return [...shelterCats, ...manualForShelter];
}

export function getAllKnownCats(): CatProfile[] {
  return getCachedCatsForShelter(ALL_SHELTERS_ID);
}

export function getCachedMeowCats(): CatProfile[] {
  return getCachedCatsForShelter(DEFAULT_SHELTER_ID);
}

/**
 * Direct browser-side Petfinder GraphQL fetch (works in production/GitHub Pages too,
 * since psl.petfinder.com/graphql returns Access-Control-Allow-Origin: *).
 */
async function fetchShelterDirectlyFromPetfinder(
  shelter: ShelterConfig
): Promise<LiveShelterApiResponse> {
  let orgUuid = shelter.organizationId || '';
  let orgName = shelter.name;

  if (!orgUuid) {
    const orgRes = await fetch(PETFINDER_GQL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(10_000),
      body: JSON.stringify({
        query: `query GetOrganization($organizationId: String!, $idType: String!) {
          organization(id: $organizationId, idType: $idType) {
            organizationName displayId organizationId
          }
        }`,
        variables: { organizationId: shelter.displayId.toUpperCase(), idType: 'display_id' },
      }),
    });
    if (!orgRes.ok) throw new Error(`Petfinder lookup failed (${orgRes.status})`);
    const orgJson = await orgRes.json();
    const org = orgJson?.data?.organization;
    if (!org?.organizationId) {
      throw new Error(`Shelter ${shelter.displayId} not found on Petfinder`);
    }
    orgUuid = org.organizationId;
    if (org.organizationName) orgName = org.organizationName;
  }

  const animals: RawMeowAnimal[] = [];
  let page = 0;
  let totalCount = Infinity;
  while (animals.length < totalCount && page < 2) {
    const res = await fetch(PETFINDER_GQL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(10_000),
      body: JSON.stringify({
        query: `query SearchAnimal($pagination: PaginationInfoInput!, $filters: AnimalSearchFiltersInput!) {
          searchAnimal(
            pagination: $pagination,
            sort: { field: "animal_type", order: "desc" },
            filters: $filters
          ) {
            totalCount
            animals {
              animalId
              animalName
              primaryPhotoId
              description
              physical {
                size { label }
                breed { primary secondary mixed }
                age { label value }
                sex
                color { primary secondary tertiary }
              }
              publicUrl { url }
            }
          }
        }`,
        variables: {
          pagination: { fromPage: page, pageSize: 50 },
          filters: {
            organization_id: [orgUuid],
            animal_type: ['cat'],
            adoption_status: 'adoptable',
          },
        },
      }),
    });
    if (!res.ok) throw new Error(`Petfinder animal search failed (${res.status})`);
    const json = await res.json();
    const batch: RawMeowAnimal[] = json?.data?.searchAnimal?.animals || [];
    totalCount = json?.data?.searchAnimal?.totalCount ?? batch.length;
    animals.push(...batch);
    if (batch.length === 0) break;
    page++;
  }

  return {
    shelterId: shelter.id,
    organizationName: orgName,
    organizationId: orgUuid,
    displayId: shelter.displayId,
    syncedAt: new Date().toISOString(),
    animals,
    featuredPhotos: {},
  };
}

async function fetchSingleShelterLive(
  shelter: ShelterConfig,
  force: boolean
): Promise<LiveShelterApiResponse | null> {
  // 1. In local Vite dev, use the local middleware for MEOW (featured solo photos) & built-in shelters.
  // For newly discovered nearby shelters, query Petfinder GraphQL directly (CORS *) so bulk sync stays fast.
  const isBuiltIn = BUILT_IN_SHELTERS.some((s) => s.id === shelter.id);
  if (import.meta.env.DEV && isBuiltIn) {
    try {
      const endpoint = `/api/shelter-cats?id=${encodeURIComponent(shelter.displayId)}${force ? '&force=1' : ''}`;
      const resp = await fetch(endpoint, { headers: { Accept: 'application/json' } });
      if (resp.ok) {
        const data = (await resp.json()) as LiveShelterApiResponse;
        if (Array.isArray(data.animals)) {
          return data;
        }
      }
    } catch {
      // Fall through to direct Petfinder GraphQL fetch
    }
  }

  // 2. Direct browser-side Petfinder GraphQL live sync (works on GitHub Pages / static hosts!)
  try {
    const data = await fetchShelterDirectlyFromPetfinder(shelter);
    if (Array.isArray(data.animals)) {
      return data;
    }
  } catch {
    // Graceful offline fallback to bundled snapshot
  }

  return null;
}

async function syncOneShelterInternal(
  state: MultiShelterState,
  shelter: ShelterConfig,
  force: boolean
): Promise<{
  syncMode: 'live' | 'snapshot';
  syncedAt: string;
  newlyAdded: CatProfile[];
  adoptedCount: number;
  listingCount: number;
}> {
  let incomingCats: CatProfile[] = [];
  let syncMode: 'live' | 'snapshot' = 'snapshot';
  let syncedAt = getBundledSyncedAtForShelter(shelter.id);
  let listingCount = 0;

  const liveData = await fetchSingleShelterLive(shelter, force);
  if (liveData && Array.isArray(liveData.animals)) {
    const featured = liveData.featuredPhotos ?? {};
    const expanded = liveData.animals.flatMap((a) =>
      adaptShelterListingToCats(a, featured, shelter)
    );
    incomingCats = linkCrossReferencedBondedPairs(expanded);
    syncMode = 'live';
    syncedAt = liveData.syncedAt ?? new Date().toISOString();
    listingCount = liveData.animals.length;
  }

  if (syncMode !== 'live' && incomingCats.length === 0) {
    incomingCats = getBundledCatsForShelter(shelter.id, getAllKnownSheltersInState(state));
    listingCount = new Set(incomingCats.map((c) => c.source_listing_id ?? c.id)).size;
  }

  const prevShelter = state.byShelter[shelter.id];
  const prevAsLegacy: StoredRosterState | null = prevShelter
    ? {
        meowCats: prevShelter.cats,
        manualCats: [],
        overrides: prevShelter.overrides,
        knownMeowIds: prevShelter.knownIds,
        dismissedMeowIds: prevShelter.dismissedIds,
        lastSyncedAt: prevShelter.lastSyncedAt,
      }
    : null;

  const { nextState, newlyAdded, adoptedCount } = reconcileMeowRoster(
    incomingCats,
    prevAsLegacy,
    syncedAt
  );

  state.byShelter[shelter.id] = {
    cats: nextState.meowCats,
    overrides: nextState.overrides,
    knownIds: nextState.knownMeowIds,
    dismissedIds: nextState.dismissedMeowIds ?? [],
    lastSyncedAt: nextState.lastSyncedAt,
  };

  return { syncMode, syncedAt, newlyAdded, adoptedCount, listingCount };
}

/**
 * Live auto-sync for any selected shelter (or all shelters when `shelterId === 'all'`).
 * Works both in local dev (`/api/shelter-cats`) AND in production/GitHub Pages (direct Petfinder GraphQL).
 */
export async function syncShelterCats(
  shelterId?: string,
  force = false
): Promise<ShelterSyncResult> {
  const state = readMultiShelterState();
  const target = normalizeShelterId(shelterId || state.selectedShelterId || DEFAULT_SHELTER_ID);
  const allShelters = getAvailableShelters();

  if (target === ALL_SHELTERS_ID) {
    // Skip shelters already known to have 0 adoptable cats so syncing 50+ nearby shelters stays fast
    const sheltersToSync = allShelters.filter(
      (s) => s.adoptableCatCount === undefined || s.adoptableCatCount > 0
    );
    const settled: Array<Awaited<ReturnType<typeof syncOneShelterInternal>>> = [];
    const concurrency = 6;
    let cursor = 0;
    const worker = async () => {
      while (cursor < sheltersToSync.length) {
        const idx = cursor++;
        const res = await syncOneShelterInternal(state, sheltersToSync[idx], force);
        settled.push(res);
      }
    };
    await Promise.all(
      Array.from({ length: Math.min(concurrency, sheltersToSync.length) }, () => worker())
    );
    writeMultiShelterState(state);

    const anyLive = settled.some((r) => r.syncMode === 'live');
    const newlyAdded = settled.flatMap((r) => r.newlyAdded);
    const adoptedCount = settled.reduce((sum, r) => sum + r.adoptedCount, 0);
    const listingCount = settled.reduce((sum, r) => sum + r.listingCount, 0);
    const syncedAt = new Date().toISOString();
    const allCats = getCachedCatsForShelter(ALL_SHELTERS_ID);

    return {
      shelterId: ALL_SHELTERS_ID,
      cats: allCats,
      allCats,
      syncMode: anyLive ? 'live' : 'snapshot',
      syncedAt,
      newlyAdded,
      adoptedCount,
      listingCount,
    };
  }

  const shelter = findShelterInState(state, target) ?? BUILT_IN_SHELTERS[0];
  const res = await syncOneShelterInternal(state, shelter, force);
  writeMultiShelterState(state);

  return {
    shelterId: shelter.id,
    cats: getCachedCatsForShelter(shelter.id),
    allCats: getCachedCatsForShelter(ALL_SHELTERS_ID),
    syncMode: res.syncMode,
    syncedAt: res.syncedAt,
    newlyAdded: res.newlyAdded,
    adoptedCount: res.adoptedCount,
    listingCount: res.listingCount,
  };
}

export async function syncMeowRescueCats(force = false): Promise<MeowSyncResult> {
  return syncShelterCats(DEFAULT_SHELTER_ID, force);
}

/**
 * Looks up any Petfinder shelter by display ID (e.g. "OR20", "WA735") or Petfinder shelter URL,
 * adds it to the user's custom shelters, and returns its metadata + adoptable cat count.
 */
export async function addCustomShelter(
  displayIdOrUrl: string
): Promise<{ shelter: ShelterConfig; catCount: number }> {
  const displayId = parsePetfinderDisplayId(displayIdOrUrl);
  if (!displayId) {
    throw new Error(
      'Enter a valid Petfinder shelter ID (like WA40 or OR20) or paste a Petfinder shelter URL.'
    );
  }

  const normId = normalizeShelterId(displayId);
  const state = readMultiShelterState();
  const existing = getShelterById(normId, state.customShelters);
  if (existing) {
    const cached = getCachedCatsForShelter(existing.id);
    return { shelter: existing, catCount: cached.length };
  }

  let orgName = displayId;
  let orgUuid = '';
  let catCount = 0;

  let resolvedViaMiddleware = false;
  if (import.meta.env.DEV) {
    try {
      const resp = await fetch(`/api/shelter-lookup?id=${encodeURIComponent(displayId)}`, {
        headers: { Accept: 'application/json' },
      });
      if (resp.ok) {
        const info = (await resp.json()) as {
          organizationId: string;
          organizationName: string;
          catCount: number;
        };
        orgUuid = info.organizationId;
        orgName = info.organizationName;
        catCount = info.catCount ?? 0;
        resolvedViaMiddleware = true;
      }
    } catch {
      // Fall back to direct Petfinder GraphQL lookup
    }
  }

  if (!resolvedViaMiddleware) {
    const orgRes = await fetch(PETFINDER_GQL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(10_000),
      body: JSON.stringify({
        query: `query GetOrganization($organizationId: String!, $idType: String!) {
          organization(id: $organizationId, idType: $idType) {
            organizationName displayId organizationId
          }
        }`,
        variables: { organizationId: displayId, idType: 'display_id' },
      }),
    });
    if (!orgRes.ok) throw new Error(`Petfinder lookup failed (${orgRes.status})`);
    const orgJson = await orgRes.json();
    const org = orgJson?.data?.organization;
    if (!org?.organizationId) {
      throw new Error(`No Petfinder shelter found for ID "${displayId}".`);
    }
    orgUuid = org.organizationId;
    orgName = org.organizationName || displayId;

    const countRes = await fetch(PETFINDER_GQL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(10_000),
      body: JSON.stringify({
        query: `query CountCats($pagination: PaginationInfoInput!, $filters: AnimalSearchFiltersInput!) {
          searchAnimal(pagination: $pagination, sort: { field: "animal_type", order: "desc" }, filters: $filters) {
            totalCount
          }
        }`,
        variables: {
          pagination: { fromPage: 0, pageSize: 1 },
          filters: {
            organization_id: [orgUuid],
            animal_type: ['cat'],
            adoption_status: 'adoptable',
          },
        },
      }),
    });
    if (countRes.ok) {
      const countJson = await countRes.json();
      catCount = countJson?.data?.searchAnimal?.totalCount ?? 0;
    }
  }

  const shortName = orgName.length > 22 ? `${orgName.slice(0, 20).trim()}…` : orgName;
  const shelter: ShelterConfig = {
    id: normId,
    displayId,
    organizationId: orgUuid,
    name: orgName,
    shortName,
    location: `Petfinder ${displayId}`,
    websiteUrl: `https://www.petfinder.com/search/cats-for-adoption/?shelter_id=${displayId}`,
    description: `Live-synced adoptable cats from ${orgName} via Petfinder (${displayId}).`,
    isCustom: true,
  };

  state.customShelters.push(shelter);
  writeMultiShelterState(state);
  return { shelter, catCount };
}

export function removeCustomShelter(shelterId: string): void {
  const norm = normalizeShelterId(shelterId);
  const state = readMultiShelterState();
  state.customShelters = state.customShelters.filter((s) => s.id !== norm);
  delete state.byShelter[norm];
  if (normalizeShelterId(state.selectedShelterId) === norm) {
    state.selectedShelterId = DEFAULT_SHELTER_ID;
  }
  writeMultiShelterState(state);
}

function findShelterForCat(state: MultiShelterState, catId: string): string | null {
  for (const [sid, roster] of Object.entries(state.byShelter)) {
    if (roster.cats.some((c) => c.id === catId)) {
      return sid;
    }
  }
  // Hydrate any built-in shelter snapshot on demand so overrides/edits work even before live sync persists
  for (const shelter of BUILT_IN_SHELTERS) {
    if (state.byShelter[shelter.id]) continue;
    const bundled = getBundledCatsForShelter(shelter.id, state.customShelters);
    if (bundled.some((c) => c.id === catId)) {
      state.byShelter[shelter.id] = {
        cats: bundled,
        overrides: {},
        knownIds: bundled.map((c) => c.id),
        dismissedIds: [],
        lastSyncedAt: getBundledSyncedAtForShelter(shelter.id),
      };
      return shelter.id;
    }
  }
  return null;
}

function unlinkAnyPartnerPointingTo(
  state: MultiShelterState,
  targetId: string,
  exceptCatId?: string | null
): void {
  for (const cat of state.manualCats) {
    if (cat.id !== exceptCatId && cat.bonded_partner_id === targetId) {
      cat.bonded_partner_id = null;
      cat.bonded_role = null;
    }
  }
  for (const roster of Object.values(state.byShelter)) {
    for (const baseCat of roster.cats) {
      if (baseCat.id === exceptCatId) continue;
      const effectivePartner =
        roster.overrides[baseCat.id] && 'bonded_partner_id' in roster.overrides[baseCat.id]
          ? roster.overrides[baseCat.id].bonded_partner_id
          : baseCat.bonded_partner_id;
      if (effectivePartner === targetId) {
        roster.overrides[baseCat.id] = {
          ...(roster.overrides[baseCat.id] ?? {}),
          bonded_partner_id: null,
          bonded_role: null,
        };
      }
    }
  }
}

export async function upsertManualCat(
  input: Omit<CatProfile, 'id' | 'created_at'> & { id?: string }
): Promise<{ cat: CatProfile }> {
  const state = readMultiShelterState();

  const ageMonths = Math.max(1, Number(input.age_months) || 12);
  const lifeStage = input.life_stage ?? getAgeLifeStage(ageMonths);
  const sizeScale =
    input.visual_config.size_scale || computeAgeSizeScale(ageMonths, input.visual_config.base_body);

  const id =
    input.id ||
    (typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? `manual-${crypto.randomUUID()}`
      : `manual-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);

  const existingShelterId = findShelterForCat(state, id);
  const cleanPartnerId =
    input.bonded_partner_id && input.bonded_partner_id !== id ? input.bonded_partner_id : null;

  const activeShelterId =
    existingShelterId ??
    input.shelter_id ??
    (state.selectedShelterId !== ALL_SHELTERS_ID ? state.selectedShelterId : DEFAULT_SHELTER_ID);
  const activeShelter = findShelterInState(state, activeShelterId);

  const savedCat: CatProfile = {
    ...input,
    id,
    bonded_partner_id: cleanPartnerId,
    bonded_role: cleanPartnerId ? input.bonded_role : null,
    age_months: ageMonths,
    life_stage: lifeStage,
    source: existingShelterId
      ? existingShelterId === DEFAULT_SHELTER_ID
        ? 'meow_rescue'
        : 'shelter_sync'
      : 'manual',
    shelter_id: activeShelter?.id ?? activeShelterId,
    shelter_name: input.shelter_name ?? activeShelter?.name ?? 'Custom Rescue',
    shelter_location: input.shelter_location ?? activeShelter?.location,
    visual_config: {
      ...input.visual_config,
      size_scale: sizeScale,
    },
    special_needs: input.special_needs ?? [],
    created_at: new Date().toISOString(),
  };

  unlinkAnyPartnerPointingTo(state, id, cleanPartnerId);

  if (existingShelterId && state.byShelter[existingShelterId]) {
    state.byShelter[existingShelterId].overrides[id] = savedCat;
  } else {
    const idx = state.manualCats.findIndex((c) => c.id === id);
    if (idx >= 0) state.manualCats[idx] = savedCat;
    else state.manualCats.unshift(savedCat);
  }

  if (savedCat.bonded_partner_id) {
    const pid = savedCat.bonded_partner_id;
    unlinkAnyPartnerPointingTo(state, pid, id);

    const mirrorRole =
      savedCat.bonded_role === 'calm_anchor'
        ? 'shy_follower'
        : savedCat.bonded_role === 'shy_follower'
          ? 'calm_anchor'
          : 'mutual_pair';
    const manualPartner = state.manualCats.find((c) => c.id === pid);
    if (manualPartner) {
      manualPartner.bonded_partner_id = id;
      manualPartner.bonded_role = manualPartner.bonded_role || mirrorRole;
    } else {
      const partnerShelterId = findShelterForCat(state, pid);
      if (partnerShelterId && state.byShelter[partnerShelterId]) {
        const roster = state.byShelter[partnerShelterId];
        roster.overrides[pid] = {
          ...(roster.overrides[pid] ?? {}),
          bonded_partner_id: id,
          bonded_role: roster.overrides[pid]?.bonded_role || mirrorRole,
        };
      }
    }
  }

  writeMultiShelterState(state);
  return { cat: savedCat };
}

export function saveCatVisualOverride(
  catId: string,
  visualPatch: Partial<VisualConfig>
): CatProfile[] {
  const state = readMultiShelterState();

  const manualIdx = state.manualCats.findIndex((c) => c.id === catId);
  if (manualIdx >= 0) {
    state.manualCats[manualIdx] = {
      ...state.manualCats[manualIdx],
      visual_config: {
        ...state.manualCats[manualIdx].visual_config,
        ...visualPatch,
      },
    };
  } else {
    const shelterId = findShelterForCat(state, catId);
    if (shelterId && state.byShelter[shelterId]) {
      const roster = state.byShelter[shelterId];
      const baseCat = roster.cats.find((c) => c.id === catId);
      if (baseCat) {
        const prevOv = roster.overrides[catId] ?? {};
        roster.overrides[catId] = {
          ...prevOv,
          visual_config: {
            ...baseCat.visual_config,
            ...(prevOv.visual_config ?? {}),
            ...visualPatch,
          },
        };
      }
    }
  }

  writeMultiShelterState(state);
  return getCachedCatsForShelter(state.selectedShelterId);
}

export async function deleteCat(catId: string): Promise<void> {
  const state = readMultiShelterState();
  const shelterId = findShelterForCat(state, catId);
  if (shelterId && state.byShelter[shelterId]) {
    const roster = state.byShelter[shelterId];
    const dismissed = new Set(roster.dismissedIds ?? []);
    dismissed.add(catId);
    roster.dismissedIds = [...dismissed];
    roster.cats = roster.cats.filter((c) => c.id !== catId);
    delete roster.overrides[catId];
  }
  state.manualCats = state.manualCats.filter((c) => c.id !== catId);
  unlinkAnyPartnerPointingTo(state, catId);
  writeMultiShelterState(state);
}

export function readPhotoFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const rawUrl = String(reader.result);
      if (typeof document === 'undefined' || typeof Image === 'undefined') {
        resolve(rawUrl);
        return;
      }
      const img = new Image();
      img.onload = () => {
        try {
          const maxDim = 720;
          const natW = img.naturalWidth || maxDim;
          const natH = img.naturalHeight || maxDim;
          if (Math.max(natW, natH) <= maxDim && rawUrl.length <= 260_000) {
            resolve(rawUrl);
            return;
          }
          const scale = Math.min(1, maxDim / Math.max(natW, natH));
          const w = Math.max(64, Math.round(natW * scale));
          const h = Math.max(64, Math.round(natH * scale));
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(rawUrl);
            return;
          }
          ctx.drawImage(img, 0, 0, w, h);
          const compressed = canvas.toDataURL('image/jpeg', 0.85);
          resolve(compressed.length < rawUrl.length ? compressed : rawUrl);
        } catch {
          resolve(rawUrl);
        }
      };
      img.onerror = () => resolve(rawUrl);
      img.src = rawUrl;
    };
    reader.onerror = () => reject(reader.error ?? new Error('Failed to read image file'));
    reader.readAsDataURL(file);
  });
}
