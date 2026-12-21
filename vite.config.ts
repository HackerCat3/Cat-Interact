import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { fetchLiveMeowRescueData } from './scripts/syncMeowCats.mjs';

const ALLOWED_PHOTO_HOSTS = new Set([
  'dbw3zep4prcju.cloudfront.net',
  'meowcatrescue.org',
  'www.meowcatrescue.org',
]);

function meowRescueLiveSyncPlugin(): Plugin {
  let cachedPayload: Awaited<ReturnType<typeof fetchLiveMeowRescueData>> | null = null;
  let cachedAt = 0;
  let inflightFetch: Promise<Awaited<ReturnType<typeof fetchLiveMeowRescueData>>> | null = null;

  return {
    name: 'meow-cat-rescue-live-sync',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (!req.url) return next();

        if (req.url.startsWith('/api/meow-cats')) {
          try {
            const urlObj = new URL(req.url, 'http://localhost');
            const force = urlObj.searchParams.get('force') === '1';
            const now = Date.now();
            if (!cachedPayload || force || now - cachedAt > 60_000) {
              if (!inflightFetch) {
                inflightFetch = fetchLiveMeowRescueData()
                  .then((data) => {
                    cachedPayload = data;
                    cachedAt = Date.now();
                    return data;
                  })
                  .finally(() => {
                    inflightFetch = null;
                  });
              }
              await inflightFetch;
            }
            res.setHeader('Content-Type', 'application/json');
            res.setHeader('Cache-Control', 'no-store');
            res.end(JSON.stringify(cachedPayload));
          } catch (err) {
            res.statusCode = 502;
            res.setHeader('Content-Type', 'application/json');
            res.end(
              JSON.stringify({
                error: err instanceof Error ? err.message : 'Failed to sync MEOW Cat Rescue',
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
  plugins: [react(), meowRescueLiveSyncPlugin()],
  server: {
    port: 5173,
    host: true,
  },
});
