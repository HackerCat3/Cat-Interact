import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import {
  fetchLiveShelterData,
  lookupPetfinderOrganization,
} from './scripts/syncMeowCats.mjs';

const ALLOWED_PHOTO_HOSTS = new Set([
  'dbw3zep4prcju.cloudfront.net',
  'dl5zpyw5k3jeb.cloudfront.net',
  'photos.petfinder.com',
  'meowcatrescue.org',
  'www.meowcatrescue.org',
]);

type ShelterPayload = Awaited<ReturnType<typeof fetchLiveShelterData>>;

function shelterLiveSyncPlugin(): Plugin {
  const cache = new Map<string, { payload: ShelterPayload; cachedAt: number }>();
  const inflight = new Map<string, Promise<ShelterPayload>>();

  async function getShelterPayload(displayId: string, force: boolean): Promise<ShelterPayload> {
    const key = displayId.trim().toUpperCase();
    const now = Date.now();
    const hit = cache.get(key);
    if (!hit || force || now - hit.cachedAt > 60_000) {
      let pending = inflight.get(key);
      if (!pending) {
        pending = fetchLiveShelterData(key)
          .then((data) => {
            cache.set(key, { payload: data, cachedAt: Date.now() });
            return data;
          })
          .finally(() => {
            inflight.delete(key);
          });
        inflight.set(key, pending);
      }
      return pending;
    }
    return hit.payload;
  }

  return {
    name: 'shelter-live-sync',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (!req.url) return next();

        if (req.url.startsWith('/api/meow-cats') || req.url.startsWith('/api/shelter-cats')) {
          try {
            const urlObj = new URL(req.url, 'http://localhost');
            const force = urlObj.searchParams.get('force') === '1';
            const displayId = req.url.startsWith('/api/meow-cats')
              ? 'WA119'
              : (urlObj.searchParams.get('id') || 'WA119').trim().toUpperCase();
            const payload = await getShelterPayload(displayId, force);
            res.setHeader('Content-Type', 'application/json');
            res.setHeader('Cache-Control', 'no-store');
            res.end(JSON.stringify(payload));
          } catch (err) {
            res.statusCode = 502;
            res.setHeader('Content-Type', 'application/json');
            res.end(
              JSON.stringify({
                error: err instanceof Error ? err.message : 'Failed to sync shelter',
              })
            );
          }
          return;
        }

        if (req.url.startsWith('/api/shelter-lookup')) {
          try {
            const urlObj = new URL(req.url, 'http://localhost');
            const id = (urlObj.searchParams.get('id') || '').trim();
            if (!id) {
              res.statusCode = 400;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ error: 'Missing id parameter' }));
              return;
            }
            const info = await lookupPetfinderOrganization(id);
            res.setHeader('Content-Type', 'application/json');
            res.setHeader('Cache-Control', 'no-store');
            res.end(JSON.stringify(info));
          } catch (err) {
            res.statusCode = 404;
            res.setHeader('Content-Type', 'application/json');
            res.end(
              JSON.stringify({
                error: err instanceof Error ? err.message : 'Shelter lookup failed',
              })
            );
          }
          return;
        }

        if (req.url.startsWith('/api/meow-photo')) {
          try {
            const urlObj = new URL(req.url, 'http://localhost');
            const target = urlObj.searchParams.get('url');
            if (!target) {
              res.statusCode = 400;
              res.end('Missing url param');
              return;
            }
            const parsed = new URL(target);
            if (parsed.protocol !== 'https:' || !ALLOWED_PHOTO_HOSTS.has(parsed.hostname)) {
              res.statusCode = 403;
              res.end('Host or protocol not allowed');
              return;
            }
            const upstream = await fetch(target, { signal: AbortSignal.timeout(12_000) });
            if (!upstream.ok) {
              res.statusCode = upstream.status;
              res.end('Upstream photo error');
              return;
            }
            const contentType = upstream.headers.get('content-type') || '';
            if (!contentType.toLowerCase().startsWith('image/')) {
              res.statusCode = 415;
              res.end('Upstream response is not an image');
              return;
            }
            const buf = Buffer.from(await upstream.arrayBuffer());
            res.setHeader('Content-Type', contentType);
            res.setHeader('Access-Control-Allow-Origin', '*');
            res.setHeader('Cache-Control', 'public, max-age=3600');
            res.end(buf);
          } catch {
            res.statusCode = 502;
            res.end('Photo proxy failed');
          }
          return;
        }

        next();
      });
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [react(), shelterLiveSyncPlugin()],
  server: {
    port: 5173,
    host: true,
  },
});
