import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  discoverSheltersWithinOneHour,
  estimateDriveMinutes,
  formatDriveTime,
  haversineMiles,
  normalizePetfinderPublicUrl,
} from '../locationService';
import {
  clearNearbyLocation,
  getAvailableShelters,
  getNearbySearchState,
  getPixelatorPhotoUrls,
  getSelectedShelterId,
  saveNearbySearchResult,
} from '../catStore';
import type { UserLocation } from '../../types/cat';

const KIRKLAND: UserLocation = {
  lat: 47.6769,
  lon: -122.206,
  label: 'Kirkland, WA',
  source: 'gps',
  updatedAt: '2026-12-22T00:00:00.000Z',
};

describe('1-Hour Shelter Locator & Discovery Service', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    clearNearbyLocation();
  });

  it('computes accurate haversine distances and road-estimated drive times', () => {
    expect(haversineMiles(47.6769, -122.206, 47.6769, -122.206)).toBeCloseTo(0, 5);
    // Kirkland to Shoreline (~8-10 mi straight line)
    const toShoreline = haversineMiles(47.6769, -122.206, 47.756, -122.345);
    expect(toShoreline).toBeGreaterThan(7);
    expect(toShoreline).toBeLessThan(11);

    // Kirkland to Tacoma (~30-35 mi straight line)
    const toTacoma = haversineMiles(47.6769, -122.206, 47.2529, -122.4443);
    expect(toTacoma).toBeGreaterThan(28);
    expect(toTacoma).toBeLessThan(36);

    expect(estimateDriveMinutes(0)).toBe(1);
    expect(estimateDriveMinutes(36)).toBe(60); // 36 * 1.25 = 45 road mi @ 45 mph = 60 min
  });

  it('formats driving durations and normalizes Petfinder URLs', () => {
    expect(formatDriveTime(14)).toBe('14 min');
    expect(formatDriveTime(60)).toBe('1 hr');
    expect(formatDriveTime(75)).toBe('1 hr 15 min');
    expect(formatDriveTime(undefined)).toBe('');

    expect(normalizePetfinderPublicUrl('member/us/wa/kirkland/meow-wa119', 'WA119')).toBe(
      'https://www.petfinder.com/member/us/wa/kirkland/meow-wa119'
    );
    expect(normalizePetfinderPublicUrl('https://example.org/cats', 'WA119')).toBe(
      'https://example.org/cats'
    );
    expect(normalizePetfinderPublicUrl(null, 'WA119')).toContain('shelter_id=WA119');
  });

  it('discovers ALL cat shelters within 60 min using OSRM driving durations, filters >60 min AND 0-cat shelters', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes('psl.petfinder.com/graphql')) {
        const body = JSON.parse(String(init?.body ?? '{}'));
        const q = String(body.query ?? '');
        if (q.includes('SearchOrganizationsNearby')) {
          return new Response(
            JSON.stringify({
              data: {
                searchOrganization: {
                  totalCount: 4,
                  organizations: [
                    {
                      organizationId: 'org-tacoma',
                      organizationName: 'Tacoma Humane',
                      displayId: 'WA117',
                      city: 'Tacoma',
                      state: 'WA',
                      country: 'US',
                      postalCode: '98406',
                      point: { lat: 47.253, lon: -122.444 },
                      publicUrl: { url: 'member/us/wa/tacoma/humane-wa117' },
                    },
                    {
                      organizationId: 'org-dog-only',
                      organizationName: 'Dog Only Rescue',
                      displayId: 'WA777',
                      city: 'Bellevue',
                      state: 'WA',
                      country: 'US',
                      postalCode: '98004',
                      point: { lat: 47.61, lon: -122.2 },
                      publicUrl: { url: 'member/us/wa/bellevue/dog-only-wa777' },
                    },
                    {
                      organizationId: 'org-meow',
                      organizationName: 'MEOW Cat Rescue',
                      displayId: 'WA119',
                      city: 'Kirkland',
                      state: 'WA',
                      country: 'US',
                      postalCode: '98033',
                      point: { lat: 47.681, lon: -122.192 },
                      publicUrl: { url: 'member/us/wa/kirkland/meow-wa119' },
                    },
                    {
                      organizationId: 'org-far',
                      organizationName: 'Far Island Rescue',
                      displayId: 'WA999',
                      city: 'Bellingham',
                      state: 'WA',
                      country: 'US',
                      postalCode: '98225',
                      point: { lat: 48.75, lon: -122.48 },
                      publicUrl: { url: 'member/us/wa/bellingham/far-wa999' },
                    },
                  ],
                },
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        // Batched cat counts for the 3 shelters within 60 min (order: Tacoma=18, DogOnly=0, MEOW=11)
        return new Response(
          JSON.stringify({
            data: {
              o0: { totalCount: 18 },
              o1: { totalCount: 0 },
              o2: { totalCount: 11 },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (url.includes('router.project-osrm.org/table/v1/driving')) {
        // Durations in seconds: [origin=0, Tacoma=3180s (53m), DogOnly=600s (10m), MEOW=420s (7m), Far=4800s (80m -> excluded!)]
        return new Response(
          JSON.stringify({
            code: 'Ok',
            durations: [[0, 3180, 600, 420, 4800]],
            distances: [[0, 64373, 8046, 3218, 128000]],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      throw new Error(`Unexpected fetch URL in test: ${url}`);
    });

    const result = await discoverSheltersWithinOneHour(KIRKLAND, { maxDriveMinutes: 60 });

    expect(fetchMock).toHaveBeenCalled();
    expect(result.totalScanned).toBe(4);
    expect(result.driveTimeSource).toBe('osrm');
    // Only the 2 shelters within 60 min that actually have adoptable cats (Dog Only Rescue with 0 cats excluded!)
    expect(result.shelters).toHaveLength(2);
    expect(result.shelters[0].displayId).toBe('WA119');
    expect(result.shelters[0].driveMinutes).toBe(7);
    expect(result.shelters[0].adoptableCatCount).toBe(11);
    expect(result.shelters[1].displayId).toBe('WA117');
    expect(result.shelters[1].driveMinutes).toBe(53);
    expect(result.shelters[1].adoptableCatCount).toBe(18);
    expect(result.withCatsCount).toBe(2);
  });

  it('gracefully falls back to estimated drive times when OSRM is unavailable', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes('psl.petfinder.com/graphql')) {
        const body = JSON.parse(String(init?.body ?? '{}'));
        if (String(body.query ?? '').includes('SearchOrganizationsNearby')) {
          return new Response(
            JSON.stringify({
              data: {
                searchOrganization: {
                  totalCount: 2,
                  organizations: [
                    {
                      organizationId: 'org-near',
                      organizationName: 'Nearby Cat Haven',
                      displayId: 'WA501',
                      city: 'Bellevue',
                      state: 'WA',
                      point: { lat: 47.6101, lon: -122.2015 },
                      publicUrl: { url: 'member/us/wa/bellevue/nearby-wa501' },
                    },
                    {
                      organizationId: 'org-distant',
                      organizationName: 'Distant Mountain Rescue',
                      displayId: 'WA502',
                      city: 'Yakima',
                      state: 'WA',
                      point: { lat: 46.6021, lon: -120.5059 },
                      publicUrl: { url: 'member/us/wa/yakima/distant-wa502' },
                    },
                  ],
                },
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response(JSON.stringify({ data: { o0: { totalCount: 5 } } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('router.project-osrm.org')) {
        return new Response('Service Unavailable', { status: 503 });
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    const result = await discoverSheltersWithinOneHour(KIRKLAND);
    expect(result.driveTimeSource).toBe('estimated');
    expect(result.shelters).toHaveLength(1);
    expect(result.shelters[0].displayId).toBe('WA501');
    expect(result.shelters[0].driveTimeSource).toBe('estimated');
    expect(result.shelters[0].driveMinutes).toBeLessThanOrEqual(60);
  });

  it('persists discovered nearby shelters in catStore and cleanly clears location', () => {
    const store = new Map<string, string>();
    const mockWindow = {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => {
          store.set(k, v);
        },
        removeItem: (k: string) => {
          store.delete(k);
        },
      },
    };
    vi.stubGlobal('window', mockWindow);
    try {
      saveNearbySearchResult({
        location: KIRKLAND,
        totalScanned: 2,
        withCatsCount: 1,
        maxDriveMinutes: 60,
        driveTimeSource: 'osrm',
        searchedAt: '2026-12-22T00:00:00.000Z',
        shelters: [
          {
            id: 'wa701',
            displayId: 'WA701',
            organizationId: 'uuid-701',
            name: 'Zero Cat Dog Rescue',
            shortName: 'Zero Cat Dog',
            location: 'Kirkland, WA',
            websiteUrl: 'https://www.petfinder.com/',
            driveMinutes: 5,
            adoptableCatCount: 0,
            isNearbyDiscovered: true,
          },
          {
            id: 'wa702',
            displayId: 'WA702',
            organizationId: 'uuid-702',
            name: 'Eastside Feline Friends',
            shortName: 'Eastside Feline',
            location: 'Bellevue, WA',
            websiteUrl: 'https://www.petfinder.com/',
            driveMinutes: 12,
            adoptableCatCount: 9,
            isNearbyDiscovered: true,
          },
        ],
      });

      const saved = getNearbySearchState();
      expect(saved?.location.label).toBe('Kirkland, WA');
      // 0-cat shelter wa701 is automatically filtered out on read
      expect(getAvailableShelters().map((s) => s.id)).toEqual(['wa702']);
      // Automatically picks the closest shelter that actually has adoptable cats
      expect(getSelectedShelterId()).toBe('wa702');

      clearNearbyLocation();
      expect(getNearbySearchState()).toBeNull();
      expect(getSelectedShelterId()).toBe('wa119');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('orders CORS-safe pixelator photo URLs with dev proxy first and ?cors=1 fallback', () => {
    const urls = getPixelatorPhotoUrls(
      'https://dbw3zep4prcju.cloudfront.net/animal/abc/image/def.jpg'
    );
    expect(urls.length).toBeGreaterThanOrEqual(2);
    expect(urls.some((u) => u.includes('cors=1'))).toBe(true);
    expect(urls[0]).toMatch(/^(\/api\/meow-photo\?url=|https:\/\/dbw3zep4prcju\.cloudfront\.net\/.*\?cors=1)/);
  });
});
