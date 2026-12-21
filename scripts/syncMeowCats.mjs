import fs from 'node:fs';
import path from 'node:path';

const PETFINDER_GQL = 'https://psl.petfinder.com/graphql';
const MEOW_DISPLAY_ID = 'WA119';
const FEATURED_URL = 'https://meowcatrescue.org/adopt/featured-cats/';

export async function fetchLiveMeowRescueData() {
  // 1. Resolve MEOW Cat Rescue organization UUID dynamically from WA119
  const orgRes = await fetch(PETFINDER_GQL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      query: `query GetOrganization($organizationId: String!, $idType: String!) {
        organization(id: $organizationId, idType: $idType) {
          organizationName displayId organizationId
        }
      }`,
      variables: { organizationId: MEOW_DISPLAY_ID, idType: 'display_id' },
    }),
  });
  if (!orgRes.ok) throw new Error(`Organization lookup failed: ${orgRes.status}`);
  const orgJson = await orgRes.json();
  const orgUuid = orgJson?.data?.organization?.organizationId || 'ba9ae0a8-2062-408b-a913-cda183da253d';

  // 2. Fetch ALL adoptable cats (paginated up to 200 in case shelter grows)
  const animals = [];
  let page = 0;
  let totalCount = Infinity;
  while (animals.length < totalCount && page < 5) {
    const res = await fetch(PETFINDER_GQL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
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
    if (!res.ok) throw new Error(`Animal search failed: ${res.status}`);
    const json = await res.json();
    const batch = json?.data?.searchAnimal?.animals || [];
    totalCount = json?.data?.searchAnimal?.totalCount ?? batch.length;
    animals.push(...batch);
    if (batch.length === 0) break;
    page++;
  }

  // 3. Scrape individual featured solo photos if available on meowcatrescue.org/adopt/featured-cats/
  const featuredPhotos = {};
  try {
    const fRes = await fetch(FEATURED_URL);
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
          if (!featuredPhotos[nameKey] && !['logo', 'website', 'stained', 'charity', 'great'].includes(nameKey)) {
            featuredPhotos[nameKey] = url;
          }
        }
      }
    }
  } catch {
    // Non-fatal: primary Petfinder photos still work
  }

  return {
    organization: 'MEOW Cat Rescue (Kirkland, WA)',
    displayId: MEOW_DISPLAY_ID,
    syncedAt: new Date().toISOString(),
    totalListings: animals.length,
    animals,
    featuredPhotos,
  };
}

// CLI execution when run directly via `node scripts/syncMeowCats.mjs`
if (process.argv[1] && process.argv[1].endsWith('syncMeowCats.mjs')) {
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
