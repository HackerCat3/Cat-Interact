import type { CatProfile, VisualConfig } from '../types/cat';
import {
  adaptMeowListingToCats,
  computeAgeSizeScale,
  getAgeLifeStage,
  linkCrossReferencedBondedPairs,
  type RawMeowAnimal,
} from '../engine/catProfileAdapter';
import { getBundledMeowCats, getBundledMeowSyncedAt } from '../data/starterCats';

const STORAGE_KEY = 'cat_interact_meow_roster_v3';
const LEGACY_STORAGE_KEY = 'purrhaven_meow_roster_v3';

export interface StoredRosterState {
  meowCats: CatProfile[];
  manualCats: CatProfile[];
  overrides: Record<string, Partial<CatProfile>>;
  knownMeowIds: string[];
  dismissedMeowIds?: string[];
  lastSyncedAt: string;
}

export interface MeowSyncResult {
  cats: CatProfile[];
  syncMode: 'live' | 'snapshot';
  syncedAt: string;
  newlyAdded: CatProfile[];
  adoptedCount: number;
  listingCount: number;
}

interface LiveMeowApiResponse {
  organization?: string;
  syncedAt?: string;
  animals?: RawMeowAnimal[];
  featuredPhotos?: Record<string, string>;
}

/**
 * Proxies MEOW Cat Rescue / Petfinder CloudFront photos through the Vite
 * allowlisted proxy so client-side neural pixelation never hits CORS canvas taint!
 */
export function getProxiedPhotoUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  if (url.startsWith('data:') || url.startsWith('/') || url.startsWith('blob:')) {
    return url;
  }
  // Only route through Vite's dev middleware proxy during local development;
  // static hosts like GitHub Pages do not have /api/meow-photo.
  if (!import.meta.env.DEV) {
    return url;
  }
  try {
    const parsed = new URL(url);
    if (
      parsed.hostname === 'dbw3zep4prcju.cloudfront.net' ||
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

function readStoredState(): StoredRosterState | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw =
      window.localStorage.getItem(STORAGE_KEY) ??
      window.localStorage.getItem(LEGACY_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredRosterState;
    if (!parsed || !Array.isArray(parsed.meowCats)) return null;
    return {
      meowCats: parsed.meowCats,
      manualCats: Array.isArray(parsed.manualCats) ? parsed.manualCats : [],
      overrides: parsed.overrides ?? {},
      knownMeowIds: Array.isArray(parsed.knownMeowIds)
        ? parsed.knownMeowIds
        : parsed.meowCats.map((c) => c.id),
      dismissedMeowIds: Array.isArray(parsed.dismissedMeowIds) ? parsed.dismissedMeowIds : [],
      lastSyncedAt: parsed.lastSyncedAt ?? new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

function writeStoredState(state: StoredRosterState): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota issues when large base64 cutouts are saved
  }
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

/**
 * Pure roster reconciliation engine:
 * - Auto-adds any newly arrived MEOW Cat Rescue cats with full inferred adaptation
 * - Auto-removes cats that have been adopted from MEOW Cat Rescue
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
  // Keep dismissed IDs that are still listed upstream so deleted MEOW cats stay dismissed across syncs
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
  // Clean overrides for cats no longer on MEOW Cat Rescue or dismissed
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

/**
 * Returns the immediate cached/bundled MEOW Cat Rescue roster synchronously
 * so the UI never flashes empty while live sync runs.
 */
export function getCachedMeowCats(): CatProfile[] {
  const stored = readStoredState();
  if (stored && stored.meowCats.length > 0) {
    const mergedMeow = stored.meowCats.map((c) => mergeOverride(c, stored.overrides[c.id]));
    return [...mergedMeow, ...stored.manualCats];
  }
  return getBundledMeowCats();
}

/**
 * Automatically fetches live adoptable cats from MEOW Cat Rescue via `/api/meow-cats`.
 * Whenever MEOW Cat Rescue posts a new cat, it is automatically parsed, resized by age,
 * adapted to its specific needs/Keys/bonded pair, and added into the site!
 */
export async function syncMeowRescueCats(force = false): Promise<MeowSyncResult> {
  const prev = readStoredState();
  let incomingCats: CatProfile[] = [];
  let syncMode: 'live' | 'snapshot' = 'snapshot';
  let syncedAt = getBundledMeowSyncedAt();
  let listingCount = 0;

  if (import.meta.env.DEV) {
    try {
      const endpoint = force ? '/api/meow-cats?force=1' : '/api/meow-cats';
      const resp = await fetch(endpoint, { headers: { Accept: 'application/json' } });
      if (resp.ok) {
        const data = (await resp.json()) as LiveMeowApiResponse;
        if (Array.isArray(data.animals) && data.animals.length > 0) {
          const featured = data.featuredPhotos ?? {};
          const expanded = data.animals.flatMap((a) => adaptMeowListingToCats(a, featured));
          incomingCats = linkCrossReferencedBondedPairs(expanded);
          syncMode = 'live';
          syncedAt = data.syncedAt ?? new Date().toISOString();
          listingCount = data.animals.length;
        }
      }
    } catch {
      // Graceful offline / static build fallback to bundled MEOW Cat Rescue snapshot
    }
  }

  if (incomingCats.length === 0) {
    incomingCats = getBundledMeowCats();
    listingCount = new Set(incomingCats.map((c) => c.source_listing_id ?? c.id)).size;
  }

  const { nextState, mergedCats, newlyAdded, adoptedCount } = reconcileMeowRoster(
    incomingCats,
    prev,
    syncedAt
  );
  writeStoredState(nextState);

  return {
    cats: mergedCats,
    syncMode,
    syncedAt,
    newlyAdded,
    adoptedCount,
    listingCount,
  };
}

function unlinkAnyPartnerPointingTo(
  stored: StoredRosterState,
  targetId: string,
  exceptCatId?: string | null
): void {
  for (const cat of stored.manualCats) {
    if (cat.id !== exceptCatId && cat.bonded_partner_id === targetId) {
      cat.bonded_partner_id = null;
      cat.bonded_role = null;
    }
  }
  for (const baseMeow of stored.meowCats) {
    if (baseMeow.id === exceptCatId) continue;
    const effectivePartner =
      stored.overrides[baseMeow.id] && 'bonded_partner_id' in stored.overrides[baseMeow.id]
        ? stored.overrides[baseMeow.id].bonded_partner_id
        : baseMeow.bonded_partner_id;
    if (effectivePartner === targetId) {
      stored.overrides[baseMeow.id] = {
        ...(stored.overrides[baseMeow.id] ?? {}),
        bonded_partner_id: null,
        bonded_role: null,
      };
    }
  }
}

export async function upsertManualCat(
  input: Omit<CatProfile, 'id' | 'created_at'> & { id?: string }
): Promise<{ cat: CatProfile }> {
  const stored: StoredRosterState = readStoredState() ?? {
    meowCats: getBundledMeowCats(),
    manualCats: [],
    overrides: {},
    knownMeowIds: getBundledMeowCats().map((c) => c.id),
    dismissedMeowIds: [],
    lastSyncedAt: getBundledMeowSyncedAt(),
  };

  const ageMonths = Math.max(1, Number(input.age_months) || 12);
  const lifeStage = input.life_stage ?? getAgeLifeStage(ageMonths);
  const sizeScale =
    input.visual_config.size_scale || computeAgeSizeScale(ageMonths, input.visual_config.base_body);

  const id =
    input.id ||
    (typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? `manual-${crypto.randomUUID()}`
      : `manual-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);

  const isExistingMeow = stored.meowCats.some((c) => c.id === id);
  const cleanPartnerId =
    input.bonded_partner_id && input.bonded_partner_id !== id ? input.bonded_partner_id : null;

  const savedCat: CatProfile = {
    ...input,
    id,
    bonded_partner_id: cleanPartnerId,
    bonded_role: cleanPartnerId ? input.bonded_role : null,
    age_months: ageMonths,
    life_stage: lifeStage,
    source: isExistingMeow ? 'meow_rescue' : 'manual',
    visual_config: {
      ...input.visual_config,
      size_scale: sizeScale,
    },
    special_needs: input.special_needs ?? [],
    created_at: new Date().toISOString(),
  };

  // Unlink any previous partner whose bonded_partner_id pointed to this cat (prevents stale/3-way links!)
  unlinkAnyPartnerPointingTo(stored, id, cleanPartnerId);

  if (isExistingMeow) {
    stored.overrides[id] = savedCat;
  } else {
    const idx = stored.manualCats.findIndex((c) => c.id === id);
    if (idx >= 0) stored.manualCats[idx] = savedCat;
    else stored.manualCats.unshift(savedCat);
  }

  // Keep bidirectional bonded partner links consistent across MEOW + manual cats (strict 1-to-1)
  if (savedCat.bonded_partner_id) {
    const pid = savedCat.bonded_partner_id;
    // Also unlink anyone else who was previously bonded to the new partner `pid`
    unlinkAnyPartnerPointingTo(stored, pid, id);

    const mirrorRole =
      savedCat.bonded_role === 'calm_anchor'
        ? 'shy_follower'
        : savedCat.bonded_role === 'shy_follower'
          ? 'calm_anchor'
          : 'mutual_pair';
    const manualPartner = stored.manualCats.find((c) => c.id === pid);
    if (manualPartner) {
      manualPartner.bonded_partner_id = id;
      manualPartner.bonded_role = manualPartner.bonded_role || mirrorRole;
    } else if (stored.meowCats.some((c) => c.id === pid)) {
      stored.overrides[pid] = {
        ...(stored.overrides[pid] ?? {}),
        bonded_partner_id: id,
        bonded_role: stored.overrides[pid]?.bonded_role || mirrorRole,
      };
    }
  }

  writeStoredState(stored);
  return { cat: savedCat };
}

export function saveCatVisualOverride(
  catId: string,
  visualPatch: Partial<VisualConfig>
): CatProfile[] {
  const stored: StoredRosterState = readStoredState() ?? {
    meowCats: getBundledMeowCats(),
    manualCats: [],
    overrides: {},
    knownMeowIds: getBundledMeowCats().map((c) => c.id),
    lastSyncedAt: getBundledMeowSyncedAt(),
  };

  const manualIdx = stored.manualCats.findIndex((c) => c.id === catId);
  if (manualIdx >= 0) {
    stored.manualCats[manualIdx] = {
      ...stored.manualCats[manualIdx],
      visual_config: {
        ...stored.manualCats[manualIdx].visual_config,
        ...visualPatch,
      },
    };
  } else {
    const baseMeow = stored.meowCats.find((c) => c.id === catId);
    if (baseMeow) {
      const prevOv = stored.overrides[catId] ?? {};
      stored.overrides[catId] = {
        ...prevOv,
        visual_config: {
          ...baseMeow.visual_config,
          ...(prevOv.visual_config ?? {}),
          ...visualPatch,
        },
      };
    }
  }

  writeStoredState(stored);
  const mergedMeow = stored.meowCats.map((c) => mergeOverride(c, stored.overrides[c.id]));
  return [...mergedMeow, ...stored.manualCats];
}

export async function deleteCat(catId: string): Promise<void> {
  const stored = readStoredState();
  if (!stored) return;
  const wasMeowCat =
    stored.meowCats.some((c) => c.id === catId) || stored.knownMeowIds.includes(catId);
  if (wasMeowCat) {
    const dismissed = new Set(stored.dismissedMeowIds ?? []);
    dismissed.add(catId);
    stored.dismissedMeowIds = [...dismissed];
  }
  stored.manualCats = stored.manualCats.filter((c) => c.id !== catId);
  stored.meowCats = stored.meowCats.filter((c) => c.id !== catId);
  delete stored.overrides[catId];
  // Never leave a dangling bonded_partner_id pointing to a deleted cat!
  unlinkAnyPartnerPointingTo(stored, catId);
  writeStoredState(stored);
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
          // Compress large camera photos so localStorage never hits QuotaExceededError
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
