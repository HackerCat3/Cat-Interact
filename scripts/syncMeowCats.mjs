import fs from 'node:fs';
import path from 'node:path';

const PETFINDER_GQL = 'https://psl.petfinder.com/graphql';
const MEOW_DISPLAY_ID = 'WA119';
const MEOW_FEATURED_URL = 'https://meowcatrescue.org/adopt/featured-cats/';

export const BUILT_IN_SHELTER_SPECS = [
  {
    id: 'wa119',
    displayId: 'WA119',
    organizationId: 'ba9ae0a8-2062-408b-a913-cda183da253d',
    name: 'MEOW Cat Rescue',
    location: 'Kirkland, WA',
  },
  {
    id: 'wa40',
    displayId: 'WA40',
    organizationId: '56421fb4-52b4-4276-b0fb-4fb51c5b1c31',
    name: 'Seattle Area Feline Rescue',
    location: 'Shoreline, WA',
  },
  {
    id: 'wa41',
    displayId: 'WA41',
    organizationId: 'f0c500cf-014b-4769-9c45-5ef84c5263cf',
    name: 'Kitsap Humane Society',
    location: 'Silverdale, WA',
  },
  {
    id: 'wa56',
    displayId: 'WA56',
    organizationId: '48b4512b-b15d-427a-a2d4-b6e5ded7f2e5',
    name: 'SPOT (Saving Pets One at a Time)',
    location: 'Burlington, WA',
  },
  {
    id: 'wa117',
    displayId: 'WA117',
    organizationId: '78aef3c2-547c-426f-a025-e2a29b797628',
    name: 'Humane Society for Tacoma & Pierce County',
    location: 'Tacoma, WA',
  },
  {
    id: 'wa48',
    displayId: 'WA48',
    organizationId: '569556e3-fa48-4377-860a-0828b4de2f11',
    name: 'SpokAnimal',
    location: 'Spokane, WA',
  },
];

async function queryPetfinder(query, variables, timeoutMs = 12_000) {
  const res = await fetch(PETFINDER_GQL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(timeoutMs),
    body: JSON.stringify({ query, variables }),
  });
  if (!res.ok) throw new Error(`Petfinder request failed: ${res.status}`);
  return res.json();
}

export async function lookupPetfinderOrganization(displayId) {
  const cleanId = String(displayId || '').trim().toUpperCase();
  if (!/^[A-Z]{2}\d{1,5}$/.test(cleanId)) {
    throw new Error(`Invalid Petfinder shelter ID: "${displayId}" (expected format like WA119 or OR20)`);
  }

  const orgJson = await queryPetfinder(
    `query GetOrganization($organizationId: String!, $idType: String!) {
      organization(id: $organizationId, idType: $idType) {
        organizationName displayId organizationId
      }
    }`,
    { organizationId: cleanId, idType: 'display_id' }
  );

  const org = orgJson?.data?.organization;
  if (!org?.organizationId) {
    throw new Error(`No Petfinder shelter found for ID "${cleanId}"`);
  }

  const countJson = await queryPetfinder(
    `query CountCats($pagination: PaginationInfoInput!, $filters: AnimalSearchFiltersInput!) {
      searchAnimal(
        pagination: $pagination,
        sort: { field: "animal_type", order: "desc" },
        filters: $filters
      ) {
        totalCount
      }
    }`,
    {
      pagination: { fromPage: 0, pageSize: 1 },
      filters: {
        organization_id: [org.organizationId],
        animal_type: ['cat'],
        adoption_status: 'adoptable',
      },
    }
  );

  return {
    id: cleanId.toLowerCase(),
    displayId: org.displayId || cleanId,
    organizationId: org.organizationId,
    organizationName: org.organizationName || cleanId,
    catCount: countJson?.data?.searchAnimal?.totalCount ?? 0,
  };
}

export async function fetchLiveShelterData(displayId = MEOW_DISPLAY_ID, options = {}) {
  const cleanId = String(displayId || MEOW_DISPLAY_ID).trim().toUpperCase();
  const knownSpec = BUILT_IN_SHELTER_SPECS.find((s) => s.displayId === cleanId);
  const maxPages = options.maxPages ?? 3; // Up to 150 cats per shelter

  // 1. Resolve organization UUID dynamically from Petfinder display_id
  let orgName = knownSpec?.name || cleanId;
  let orgUuid = options.organizationId || knownSpec?.organizationId || null;

  try {
    const orgJson = await queryPetfinder(
      `query GetOrganization($organizationId: String!, $idType: String!) {
        organization(id: $organizationId, idType: $idType) {
          organizationName displayId organizationId
        }
      }`,
      { organizationId: cleanId, idType: 'display_id' }
    );
    const org = orgJson?.data?.organization;
    if (org?.organizationId) {
      orgUuid = org.organizationId;
      if (org.organizationName) orgName = org.organizationName;
    }
  } catch (err) {
    if (!orgUuid) throw err;
  }

  if (!orgUuid) {
    throw new Error(`No Petfinder organization found for shelter ID "${cleanId}"`);
  }

  // 2. Fetch adoptable cats (paginated)
  const animals = [];
  let page = 0;
  let totalCount = Infinity;
  while (animals.length < totalCount && page < maxPages) {
    const json = await queryPetfinder(
      `query SearchAnimal($pagination: PaginationInfoInput!, $filters: AnimalSearchFiltersInput!) {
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
      {
        pagination: { fromPage: page, pageSize: 50 },
        filters: {
          organization_id: [orgUuid],
          animal_type: ['cat'],
          adoption_status: 'adoptable',
        },
      }
    );
    const batch = json?.data?.searchAnimal?.animals || [];
    totalCount = json?.data?.searchAnimal?.totalCount ?? batch.length;
    animals.push(...batch);
    if (batch.length === 0) break;
    page++;
  }

  // 3. For MEOW Cat Rescue (WA119), scrape featured solo photos if available
  const featuredPhotos = {};
  if (cleanId === MEOW_DISPLAY_ID) {
    try {
      const fRes = await fetch(MEOW_FEATURED_URL, { signal: AbortSignal.timeout(6_000) });
      if (fRes.ok) {
        const html = await fRes.text();
        const imgs = [
          ...html.matchAll(
            /(?:data-src|src)=["'](https:\/\/meowcatrescue\.org\/wp-content\/uploads\/[^"']+\.(?:jpg|jpeg|png|webp))["']/gi
          ),
        ].map((m) => m[1]);
        for (const url of imgs) {
          const file = url.split('/').pop() || '';
          const m = file.match(/^([A-Za-z]+)\d*\.(?:jpg|jpeg|png|webp)$/i);
          if (m) {
            const nameKey = m[1].toLowerCase();
            if (
              !featuredPhotos[nameKey] &&
              !['logo', 'website', 'stained', 'charity', 'great'].includes(nameKey)
            ) {
              featuredPhotos[nameKey] = url;
            }
          }
        }
      }
    } catch {
      // Non-fatal: primary Petfinder photos still work
    }
  }

  const label = knownSpec?.location ? `${orgName} (${knownSpec.location})` : orgName;

  return {
    shelterId: cleanId.toLowerCase(),
    organization: label,
    organizationName: orgName,
    organizationId: orgUuid,
    displayId: cleanId,
    syncedAt: new Date().toISOString(),
    totalListings: animals.length,
    animals,
    featuredPhotos,
  };
}

export async function fetchLiveMeowRescueData() {
  return fetchLiveShelterData(MEOW_DISPLAY_ID);
}

export async function fetchAllBuiltInShelters(options = {}) {
  const maxPages = options.maxPages ?? 1; // 50 cats/shelter keeps bundled snapshot fast & compact
  const results = {};
  for (const spec of BUILT_IN_SHELTER_SPECS) {
    try {
      const payload = await fetchLiveShelterData(spec.displayId, {
        organizationId: spec.organizationId,
        maxPages,
      });
      results[spec.id] = payload;
    } catch (err) {
      console.warn(`Warning: failed to sync ${spec.name} (${spec.displayId}):`, err.message);
    }
  }
  return {
    syncedAt: new Date().toISOString(),
    shelters: results,
  };
}

// CLI execution when run directly via `node scripts/syncMeowCats.mjs [--all]`
if (process.argv[1] && process.argv[1].endsWith('syncMeowCats.mjs')) {
  const syncAll = process.argv.includes('--all');
  if (syncAll) {
    fetchAllBuiltInShelters({ maxPages: 1 })
      .then((bundle) => {
        const snapshotPath = path.resolve(process.cwd(), 'src', 'data', 'sheltersSnapshot.json');
        fs.writeFileSync(snapshotPath, JSON.stringify(bundle, null, 2));
        const counts = Object.entries(bundle.shelters)
          .map(([id, s]) => `${id.toUpperCase()}:${s.animals.length}`)
          .join(', ');
        console.log(`Synced built-in shelters to ${snapshotPath} (${counts}) at ${bundle.syncedAt}`);
      })
      .catch((err) => {
        console.error('Failed to sync shelters:', err);
        process.exit(1);
      });
  } else {
    fetchLiveMeowRescueData()
      .then((payload) => {
        const outPath = path.resolve(process.cwd(), 'src', 'data', 'meowCatsRaw.json');
        fs.writeFileSync(outPath, JSON.stringify(payload, null, 2));
        console.log(
          `Synced ${payload.animals.length} live MEOW Cat Rescue listings to ${outPath} at ${payload.syncedAt}`
        );
      })
      .catch((err) => {
        console.error('Failed to sync MEOW Cat Rescue:', err);
        process.exit(1);
      });
  }
}
