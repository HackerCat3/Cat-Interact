import type { NearbySearchResult, ShelterConfig, UserLocation } from '../types/cat';
import { BUILT_IN_SHELTERS, normalizeShelterId } from '../data/shelters';

const PETFINDER_GQL = 'https://psl.petfinder.com/graphql';
const OSRM_TABLE_BASE = 'https://router.project-osrm.org/table/v1/driving';
const BIGDATACLOUD_REVERSE = 'https://api.bigdatacloud.net/data/reverse-geocode-client';
const GEOJS_IP_URL = 'https://get.geojs.io/v1/ip/geo.json';
const PHOTON_SEARCH_URL = 'https://photon.komoot.io/api/';
const OPEN_METEO_GEO_URL = 'https://geocoding-api.open-meteo.com/v1/search';

export const DEFAULT_MAX_DRIVE_MINUTES = 60;
/**
 * 68 miles straight-line captures virtually every shelter reachable within a 60-minute drive
 * (even on 70 mph interstate corridors) before exact road routing filters to <= 60 min.
 */
const INITIAL_SEARCH_RADIUS_MILES = 68;
const MAX_ORG_PAGES = 6; // Up to 600 organizations in dense metro areas
const ORG_PAGE_SIZE = 100;
const OSRM_BATCH_SIZE = 75;
const CAT_COUNT_BATCH_SIZE = 25;

export interface RawPetfinderOrg {
  organizationId: string;
  organizationName: string;
  displayId: string;
  city?: string | null;
  state?: string | null;
  country?: string | null;
  postalCode?: string | null;
  point?: { lat?: number | null; lon?: number | null } | null;
  publicUrl?: { url?: string | null } | null;
}

export interface DiscoverNearbyOptions {
  maxDriveMinutes?: number;
  searchRadiusMiles?: number;
  onProgress?: (stage: string) => void;
  signal?: AbortSignal;
}

/**
 * Great-circle Haversine distance in statute miles.
 */
export function haversineMiles(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 3958.7613; // Earth mean radius in miles
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

/**
 * Fallback driving time estimate when OSRM road routing is unavailable.
 * Uses a 1.25x road-winding factor and 45 mph average speed.
 */
export function estimateDriveMinutes(straightLineMiles: number): number {
  if (!Number.isFinite(straightLineMiles) || straightLineMiles <= 0) return 1;
  const roadMiles = straightLineMiles * 1.25;
  return Math.max(1, Math.round((roadMiles / 45) * 60));
}

export function formatDriveTime(minutes: number | undefined): string {
  if (minutes === undefined || !Number.isFinite(minutes)) return '';
  const rounded = Math.max(1, Math.round(minutes));
  if (rounded >= 60) {
    const hrs = Math.floor(rounded / 60);
    const rem = rounded % 60;
    return rem === 0 ? `${hrs} hr` : `${hrs} hr ${rem} min`;
  }
  return `${rounded} min`;
}

export function normalizePetfinderPublicUrl(
  rawUrl: string | null | undefined,
  displayId: string
): string {
  const clean = (rawUrl || '').trim();
  if (clean) {
    if (clean.startsWith('http://') || clean.startsWith('https://')) {
      return clean;
    }
    return `https://www.petfinder.com/${clean.replace(/^\/+/, '')}`;
  }
  return `https://www.petfinder.com/search/cats-for-adoption/?shelter_id=${encodeURIComponent(displayId)}`;
}

function makeShortName(name: string): string {
  const trimmed = name.trim();
  if (trimmed.length <= 22) return trimmed;
  return `${trimmed.slice(0, 20).trim()}…`;
}

function combineSignals(
  external: AbortSignal | undefined,
  timeoutMs: number
): AbortSignal {
  const timeout = AbortSignal.timeout(timeoutMs);
  if (!external) return timeout;
  if ('any' in AbortSignal && typeof AbortSignal.any === 'function') {
    return AbortSignal.any([external, timeout]);
  }
  return external;
}

function extractUsStateCode(subdivisionCode?: string | null, subdivision?: string | null): string {
  if (subdivisionCode && subdivisionCode.includes('-')) {
    return subdivisionCode.split('-').pop() || subdivision || '';
  }
  return subdivision || '';
}

/**
 * Reverse-geocodes latitude/longitude into a human-friendly "City, State" label.
 * Uses BigDataCloud's free client-side CORS endpoint without sending extra PII.
 */
export async function reverseGeocodeCoords(lat: number, lon: number): Promise<string> {
  try {
    const url = `${BIGDATACLOUD_REVERSE}?latitude=${encodeURIComponent(lat.toFixed(4))}&longitude=${encodeURIComponent(lon.toFixed(4))}&localityLanguage=en`;
    const res = await fetch(url, { signal: AbortSignal.timeout(6_000) });
    if (res.ok) {
      const data = (await res.json()) as {
        city?: string;
        locality?: string;
        principalSubdivisionCode?: string;
        principalSubdivision?: string;
        countryCode?: string;
      };
      const city = data.city || data.locality || '';
      const region = extractUsStateCode(data.principalSubdivisionCode, data.principalSubdivision);
      if (city && region) return `${city}, ${region}`;
      if (city) return city;
      if (region) return region;
    }
  } catch {
    // Graceful coordinate fallback
  }
  return `${lat.toFixed(2)}, ${lon.toFixed(2)}`;
}

/**
 * Checks browser Geolocation permission state if supported by the Permissions API.
 */
export async function queryGeolocationPermission(): Promise<PermissionState | 'unsupported'> {
  if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
    return 'unsupported';
  }
  try {
    if ('permissions' in navigator && typeof navigator.permissions.query === 'function') {
      const status = await navigator.permissions.query({ name: 'geolocation' });
      return status.state;
    }
  } catch {
    // Permissions API not supported for geolocation in some browsers (e.g. Safari)
  }
  return 'prompt';
}

/**
 * Requests the user's current position via the browser Geolocation API.
 * Uses city/neighborhood accuracy (`enableHighAccuracy: false`) for privacy minimization & speed.
 */
export async function locateUserViaBrowser(): Promise<UserLocation> {
  if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
    throw new Error('Geolocation is not supported in this browser.');
  }

  const position = await new Promise<GeolocationPosition>((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(resolve, reject, {
      enableHighAccuracy: false,
      timeout: 10_000,
      maximumAge: 300_000,
    });
  });

  const lat = Number(position.coords.latitude.toFixed(5));
  const lon = Number(position.coords.longitude.toFixed(5));
  const label = await reverseGeocodeCoords(lat, lon);

  return {
    lat,
    lon,
    label,
    source: 'gps',
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Approximate IP-based location fallback when browser GPS is unavailable or denied.
 */
export async function locateUserViaIp(): Promise<UserLocation> {
  try {
    const res = await fetch(GEOJS_IP_URL, { signal: AbortSignal.timeout(7_000) });
    if (res.ok) {
      const data = (await res.json()) as {
        latitude?: string;
        longitude?: string;
        city?: string;
        region?: string;
        country?: string;
      };
      const lat = Number(data.latitude);
      const lon = Number(data.longitude);
      if (Number.isFinite(lat) && Number.isFinite(lon)) {
        const label =
          data.city && data.region
            ? `${data.city}, ${data.region}`
            : data.city || data.region || data.country || `${lat.toFixed(2)}, ${lon.toFixed(2)}`;
        return {
          lat,
          lon,
          label,
          source: 'ip',
          updatedAt: new Date().toISOString(),
        };
      }
    }
  } catch {
    // Try BigDataCloud IP fallback
  }

  const bdc = await fetch(`${BIGDATACLOUD_REVERSE}?localityLanguage=en`, {
    signal: AbortSignal.timeout(7_000),
  });
  if (!bdc.ok) {
    throw new Error('Could not determine approximate location from your network.');
  }
  const data = (await bdc.json()) as {
    latitude?: number;
    longitude?: number;
    city?: string;
    locality?: string;
    principalSubdivisionCode?: string;
    principalSubdivision?: string;
  };
  if (typeof data.latitude !== 'number' || typeof data.longitude !== 'number') {
    throw new Error('Approximate location did not return coordinates.');
  }
  const city = data.city || data.locality || '';
  const region = extractUsStateCode(data.principalSubdivisionCode, data.principalSubdivision);
  return {
    lat: data.latitude,
    lon: data.longitude,
    label: city && region ? `${city}, ${region}` : city || region || 'Your Area',
    source: 'ip',
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Geocodes a user-entered US ZIP code, Canadian postal code, or "City, State" query.
 */
export async function geocodeLocationQuery(rawQuery: string): Promise<UserLocation> {
  const query = rawQuery.trim();
  if (!query) {
    throw new Error('Enter a ZIP code, city, or address to find shelters within 1 hour.');
  }

  // 1. Direct US 5-digit ZIP code lookup via Zippopotam.us (instant & exact)
  const usZipMatch = query.match(/^(\d{5})(?:-\d{4})?$/);
  if (usZipMatch) {
    try {
      const zip = usZipMatch[1];
      const res = await fetch(`https://api.zippopotam.us/us/${zip}`, {
        signal: AbortSignal.timeout(6_000),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          places?: Array<{
            'place name'?: string;
            'state abbreviation'?: string;
            latitude?: string;
            longitude?: string;
          }>;
        };
        const place = data.places?.[0];
        const lat = Number(place?.latitude);
        const lon = Number(place?.longitude);
        if (Number.isFinite(lat) && Number.isFinite(lon)) {
          const city = place?.['place name'] || '';
          const state = place?.['state abbreviation'] || '';
          const label = city && state ? `${city}, ${state} (${zip})` : zip;
          return {
            lat,
            lon,
            label,
            source: 'manual',
            updatedAt: new Date().toISOString(),
          };
        }
      }
    } catch {
      // Fall through to Photon / Open-Meteo
    }
  }

  // 2. Photon (OpenStreetMap) forward geocode — handles "City, State", addresses, international
  try {
    const res = await fetch(
      `${PHOTON_SEARCH_URL}?q=${encodeURIComponent(query)}&limit=3&lang=en`,
      { signal: AbortSignal.timeout(7_000) }
    );
    if (res.ok) {
      const data = (await res.json()) as {
        features?: Array<{
          geometry?: { coordinates?: [number, number] };
          properties?: {
            name?: string;
            city?: string;
            state?: string;
            countrycode?: string;
          };
        }>;
      };
      const feat = data.features?.[0];
      const coords = feat?.geometry?.coordinates;
      if (coords && Number.isFinite(coords[0]) && Number.isFinite(coords[1])) {
        const props = feat.properties ?? {};
        const name = props.city || props.name || query;
        const state = props.state || '';
        const label = state && !name.includes(state) ? `${name}, ${state}` : name;
        return {
          lat: coords[1],
          lon: coords[0],
          label,
          source: 'manual',
          updatedAt: new Date().toISOString(),
        };
      }
    }
  } catch {
    // Fall through to Open-Meteo
  }

  // 3. Open-Meteo geocoding fallback
  const cityToken = query.split(',')[0].trim();
  const omRes = await fetch(
    `${OPEN_METEO_GEO_URL}?name=${encodeURIComponent(cityToken)}&count=5&language=en&format=json`,
    { signal: AbortSignal.timeout(7_000) }
  );
  if (omRes.ok) {
    const omJson = (await omRes.json()) as {
      results?: Array<{
        name?: string;
        admin1?: string;
        country_code?: string;
        latitude?: number;
        longitude?: number;
      }>;
    };
    const results = omJson.results ?? [];
    // If the user typed a state/region after comma, prefer matching admin1
    const regionHint = query.split(',')[1]?.trim().toLowerCase();
    const match =
      (regionHint
        ? results.find(
            (r) =>
              r.admin1?.toLowerCase().includes(regionHint) ||
              r.country_code?.toLowerCase() === regionHint
          )
        : undefined) ?? results[0];

    if (match && typeof match.latitude === 'number' && typeof match.longitude === 'number') {
      const label = match.admin1 ? `${match.name}, ${match.admin1}` : match.name || query;
      return {
        lat: match.latitude,
        lon: match.longitude,
        label,
        source: 'manual',
        updatedAt: new Date().toISOString(),
      };
    }
  }

  throw new Error(`Could not find location "${query}". Try a ZIP code or "City, State" (e.g. Seattle, WA).`);
}

async function fetchOrganizationsInRadius(
  lat: number,
  lon: number,
  radiusMiles: number,
  signal?: AbortSignal
): Promise<RawPetfinderOrg[]> {
  const all: RawPetfinderOrg[] = [];
  const seenIds = new Set<string>();
  let totalCount = Infinity;
  let page = 0;

  while (all.length < totalCount && page < MAX_ORG_PAGES) {
    const res = await fetch(PETFINDER_GQL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: combineSignals(signal, 12_000),
      body: JSON.stringify({
        query: `query SearchOrganizationsNearby(
          $pagination: OrganizationPaginationInfoInput!,
          $sort: OrganizationSortInput!,
          $filters: OrganizationSearchInput!
        ) {
          searchOrganization(pagination: $pagination, sort: $sort, filters: $filters) {
            totalCount
            organizations {
              organizationId
              organizationName
              displayId
              city
              state
              country
              postalCode
              point { lat lon }
              publicUrl { url }
            }
          }
        }`,
        variables: {
          pagination: { fromPage: page, pageSize: ORG_PAGE_SIZE },
          sort: { field: 'organization_name', order: 'asc' },
          filters: {
            point: { lat, lon, distance: `${Math.round(radiusMiles)}mi` },
          },
        },
      }),
    });

    if (!res.ok) {
      throw new Error(`Petfinder shelter search failed (${res.status})`);
    }
    const json = await res.json();
    const payload = json?.data?.searchOrganization;
    const batch: RawPetfinderOrg[] = payload?.organizations ?? [];
    totalCount = typeof payload?.totalCount === 'number' ? payload.totalCount : batch.length;

    for (const org of batch) {
      if (!org?.organizationId || !org?.displayId) continue;
      if (seenIds.has(org.organizationId)) continue;
      seenIds.add(org.organizationId);
      all.push(org);
    }

    if (batch.length < ORG_PAGE_SIZE) break;
    page++;
  }

  return all;
}

interface DriveMetrics {
  driveMinutes: number;
  driveDistanceMiles: number;
  source: 'osrm' | 'estimated';
}

/**
 * Computes real road driving durations & distances from `(originLat, originLon)` to every
 * shelter using OSRM's public Table API in parallel batches, with automatic Haversine fallback.
 */
async function computeDriveMetrics(
  originLat: number,
  originLon: number,
  orgs: RawPetfinderOrg[],
  signal?: AbortSignal
): Promise<{ metrics: Map<string, DriveMetrics>; usedOsrm: boolean; usedFallback: boolean }> {
  const metrics = new Map<string, DriveMetrics>();
  const withCoords: Array<{ org: RawPetfinderOrg; lat: number; lon: number }> = [];

  for (const org of orgs) {
    const lat = org.point?.lat;
    const lon = org.point?.lon;
    if (typeof lat === 'number' && typeof lon === 'number' && Number.isFinite(lat) && Number.isFinite(lon)) {
      withCoords.push({ org, lat, lon });
    }
  }

  let usedOsrm = false;
  let usedFallback = false;

  const chunks: Array<typeof withCoords> = [];
  for (let i = 0; i < withCoords.length; i += OSRM_BATCH_SIZE) {
    chunks.push(withCoords.slice(i, i + OSRM_BATCH_SIZE));
  }

  // Run up to 3 OSRM table requests in parallel (each handles up to 75 shelters in ~0.5s)
  await Promise.all(
    chunks.map(async (chunk) => {
      const coordList = [
        `${originLon.toFixed(5)},${originLat.toFixed(5)}`,
        ...chunk.map((item) => `${item.lon.toFixed(5)},${item.lat.toFixed(5)}`),
      ].join(';');

      try {
        const res = await fetch(
          `${OSRM_TABLE_BASE}/${coordList}?sources=0&annotations=duration,distance`,
          { signal: combineSignals(signal, 10_000) }
        );
        if (!res.ok) throw new Error(`OSRM status ${res.status}`);
        const json = (await res.json()) as {
          code?: string;
          durations?: Array<Array<number | null>>;
          distances?: Array<Array<number | null>>;
        };
        const durations = json.durations?.[0];
        const distances = json.distances?.[0];
        if (json.code !== 'Ok' || !Array.isArray(durations)) {
          throw new Error(`OSRM unexpected response: ${json.code}`);
        }

        usedOsrm = true;
        for (let idx = 0; idx < chunk.length; idx++) {
          const item = chunk[idx];
          const sec = durations[idx + 1];
          const meters = distances?.[idx + 1];
          if (typeof sec === 'number' && Number.isFinite(sec)) {
            const driveMinutes = Math.max(1, Math.round(sec / 60));
            const driveDistanceMiles =
              typeof meters === 'number' && Number.isFinite(meters)
                ? Number((meters / 1609.344).toFixed(1))
                : Number(haversineMiles(originLat, originLon, item.lat, item.lon).toFixed(1));
            metrics.set(item.org.organizationId, {
              driveMinutes,
              driveDistanceMiles,
              source: 'osrm',
            });
          } else {
            // Unroutable (e.g. island without ferry route) — fall back to straight-line estimate
            usedFallback = true;
            const miles = haversineMiles(originLat, originLon, item.lat, item.lon);
            metrics.set(item.org.organizationId, {
              driveMinutes: estimateDriveMinutes(miles),
              driveDistanceMiles: Number(miles.toFixed(1)),
              source: 'estimated',
            });
          }
        }
      } catch {
        // OSRM unavailable or rate-limited — gracefully fall back to Haversine road estimate
        usedFallback = true;
        for (const item of chunk) {
          const miles = haversineMiles(originLat, originLon, item.lat, item.lon);
          metrics.set(item.org.organizationId, {
            driveMinutes: estimateDriveMinutes(miles),
            driveDistanceMiles: Number(miles.toFixed(1)),
            source: 'estimated',
          });
        }
      }
    })
  );

  return { metrics, usedOsrm, usedFallback };
}

/**
 * Fetches live adoptable cat counts for a list of Petfinder organizations using
 * aliased GraphQL queries (25 shelters per HTTP request).
 */
async function fetchCatCountsForOrgs(
  orgs: RawPetfinderOrg[],
  signal?: AbortSignal
): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  const chunks: RawPetfinderOrg[][] = [];
  for (let i = 0; i < orgs.length; i += CAT_COUNT_BATCH_SIZE) {
    chunks.push(orgs.slice(i, i + CAT_COUNT_BATCH_SIZE));
  }

  // Process chunks with bounded concurrency of 4
  const concurrency = 4;
  let cursor = 0;
  const worker = async () => {
    while (cursor < chunks.length) {
      const idx = cursor++;
      const chunk = chunks[idx];
      const fields = chunk
        .map(
          (org, j) =>
            `o${j}: searchAnimal(pagination: { fromPage: 0, pageSize: 1 }, sort: { field: "animal_type", order: "desc" }, filters: { organization_id: [${JSON.stringify(org.organizationId)}], animal_type: ["cat"], adoption_status: "adoptable" }) { totalCount }`
        )
        .join('\n');

      try {
        const res = await fetch(PETFINDER_GQL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: combineSignals(signal, 12_000),
          body: JSON.stringify({ query: `query { ${fields} }` }),
        });
        if (!res.ok) continue;
        const json = await res.json();
        const data = json?.data ?? {};
        for (let j = 0; j < chunk.length; j++) {
          const val = data[`o${j}`]?.totalCount;
          if (typeof val === 'number') {
            counts.set(chunk[j].organizationId, val);
          }
        }
      } catch {
        // Non-fatal: shelter still appears in 1-hour directory even if count lookup fails
      }
    }
  };

  await Promise.all(Array.from({ length: Math.min(concurrency, chunks.length) }, () => worker()));
  return counts;
}

/**
 * Discovers ALL shelters within a 1-hour drive of `location`:
 * 1. Queries Petfinder GraphQL for all shelters within 68 miles.
 * 2. Computes real road driving times via OSRM Table API (with road-estimated fallback).
 * 3. Keeps EVERY shelter within `maxDriveMinutes` (default 60 min).
 * 4. Fetches live adoptable cat counts for each within-1-hour shelter.
 * 5. Returns shelters sorted by driving time (closest first).
 */
export async function discoverSheltersWithinOneHour(
  location: UserLocation,
  options: DiscoverNearbyOptions = {}
): Promise<NearbySearchResult> {
  const maxDriveMinutes = options.maxDriveMinutes ?? DEFAULT_MAX_DRIVE_MINUTES;
  const searchRadiusMiles = options.searchRadiusMiles ?? INITIAL_SEARCH_RADIUS_MILES;

  options.onProgress?.(`Scanning shelters near ${location.label}...`);
  const rawOrgs = await fetchOrganizationsInRadius(
    location.lat,
    location.lon,
    searchRadiusMiles,
    options.signal
  );

  options.onProgress?.(`Calculating 1-hour drive times for ${rawOrgs.length} shelters...`);
  const { metrics, usedOsrm, usedFallback } = await computeDriveMetrics(
    location.lat,
    location.lon,
    rawOrgs,
    options.signal
  );

  const withinOneHourOrgs: Array<{ org: RawPetfinderOrg; drive: DriveMetrics }> = [];
  for (const org of rawOrgs) {
    const drive = metrics.get(org.organizationId);
    if (!drive) continue;
    if (drive.driveMinutes <= maxDriveMinutes) {
      withinOneHourOrgs.push({ org, drive });
    }
  }

  options.onProgress?.(
    `Checking live adoptable cats across ${withinOneHourOrgs.length} shelters within 1 hour...`
  );
  const catCounts = await fetchCatCountsForOrgs(
    withinOneHourOrgs.map((item) => item.org),
    options.signal
  );

  const builtInById = new Map(BUILT_IN_SHELTERS.map((s) => [s.id, s]));

  // Only keep shelters that actually have adoptable cats right now (when cat counts were fetched)
  const catSheltersWithinOneHour =
    catCounts.size > 0
      ? withinOneHourOrgs.filter(({ org }) => (catCounts.get(org.organizationId) ?? 0) > 0)
      : withinOneHourOrgs;

  const shelters: ShelterConfig[] = catSheltersWithinOneHour.map(({ org, drive }) => {
    const normId = normalizeShelterId(org.displayId);
    const curated = builtInById.get(normId);
    const cityState = [org.city, org.state].filter(Boolean).join(', ');
    const catCount = catCounts.get(org.organizationId);

    return {
      id: normId,
      displayId: org.displayId.toUpperCase(),
      organizationId: org.organizationId,
      name: curated?.name ?? org.organizationName,
      shortName: curated?.shortName ?? makeShortName(org.organizationName),
      location: cityState || curated?.location || `Petfinder ${org.displayId.toUpperCase()}`,
      websiteUrl:
        curated?.websiteUrl ??
        normalizePetfinderPublicUrl(org.publicUrl?.url, org.displayId.toUpperCase()),
      description:
        curated?.description ??
        `${org.organizationName}${cityState ? ` in ${cityState}` : ''} — ${formatDriveTime(drive.driveMinutes)} drive away (${drive.driveDistanceMiles} mi).`,
      isCustom: false,
      isNearbyDiscovered: true,
      lat: org.point?.lat ?? undefined,
      lon: org.point?.lon ?? undefined,
      city: org.city ?? undefined,
      state: org.state ?? undefined,
      postalCode: org.postalCode ?? undefined,
      driveMinutes: drive.driveMinutes,
      driveDistanceMiles: drive.driveDistanceMiles,
      driveTimeSource: drive.source,
      adoptableCatCount: catCount,
    };
  });

  shelters.sort((a, b) => {
    const diff = (a.driveMinutes ?? 999) - (b.driveMinutes ?? 999);
    if (diff !== 0) return diff;
    const catDiff = (b.adoptableCatCount ?? -1) - (a.adoptableCatCount ?? -1);
    if (catDiff !== 0) return catDiff;
    return a.name.localeCompare(b.name);
  });

  const withCatsCount = shelters.filter((s) => (s.adoptableCatCount ?? 0) > 0).length;
  const driveTimeSource: 'osrm' | 'estimated' | 'mixed' =
    usedOsrm && usedFallback ? 'mixed' : usedOsrm ? 'osrm' : 'estimated';

  return {
    location,
    shelters,
    totalScanned: rawOrgs.length,
    withCatsCount,
    maxDriveMinutes,
    driveTimeSource,
    searchedAt: new Date().toISOString(),
  };
}
