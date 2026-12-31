import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import solid from '@solidjs/vite-plugin';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import { GameFilesServer } from '../packages/cod2-web-core/packages/vfs/src/node.js';

const ROOT_DIR = resolve(import.meta.dirname, '..');
const ASSETS_DIST = join(ROOT_DIR, '.assets-dist');

const manifestGzipCache = new Map<
  string,
  { mtimeMs: number; etag: string; gz: Buffer; rawLen: number }
>();

const MIME: Record<string, string> = {
  '.json': 'application/json; charset=utf-8',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.gz': 'application/gzip',
};

function resolveCod2Main(envCod2Path?: string): string | null {
  const candidates = [
    process.env.COD2_PATH,
    envCod2Path,
    join(ROOT_DIR, 'game', 'main'),
    join(ROOT_DIR, 'game'),
    resolve(ROOT_DIR, '..', '..', 'main'),
  ].filter((p): p is string => Boolean(p && p.trim().length > 0));

  for (const raw of candidates) {
    const dir = resolve(raw);
    if (existsSync(join(dir, 'iw_00.iwd'))) return dir;
    if (existsSync(join(dir, 'main', 'iw_00.iwd'))) return join(dir, 'main');
  }
  return null;
}

function cod2DevAssetsPlugin(envCod2Path?: string): Plugin {
  return {
    name: 'cod2-web-dev-assets',
    configureServer(server) {
      const gameMain = resolveCod2Main(envCod2Path);
      if (gameMain) {
        console.log(`[cod2-web] Serving stock CoD2 game files from ${gameMain} at /game/`);
        server.middlewares.use('/game/', new GameFilesServer(gameMain).handle);
      } else {
        console.warn('[cod2-web] Set COD2_PATH to serve live stock CoD2 game files at /game/.');
      }

      server.middlewares.use('/assets-dist/', (req, res, next) => {
        const cleanPath = decodeURIComponent((req.url ?? '/').split('?')[0]);
        const full = resolve(ASSETS_DIST, '.' + cleanPath);
        if (!full.startsWith(ASSETS_DIST) || !existsSync(full)) {
          next();
          return;
        }
        const st = statSync(full);
        if (!st.isFile()) {
          next();
          return;
        }
        const ext = extname(full).toLowerCase();
        const etag = `W/"${st.size}-${Math.trunc(st.mtimeMs)}"`;
        if (req.headers['if-none-match'] === etag) {
          res.statusCode = 304;
          res.end();
          return;
        }
        res.statusCode = 200;
        res.setHeader('ETag', etag);
        res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
        res.setHeader('Content-Type', MIME[ext] ?? 'application/octet-stream');
        res.setHeader(
          'Cache-Control',
          ext === '.json'
            ? 'public, max-age=60, must-revalidate'
            : 'public, max-age=86400, immutable',
        );

        const acceptEncoding = String(req.headers['accept-encoding'] ?? '');
        if (ext === '.json' && acceptEncoding.includes('gzip')) {
          let cached = manifestGzipCache.get(full);
          if (!cached || cached.mtimeMs !== st.mtimeMs) {
            const raw = readFileSync(full);
            cached = { mtimeMs: st.mtimeMs, etag, gz: gzipSync(raw, { level: 6 }), rawLen: raw.length };
            manifestGzipCache.set(full, cached);
          }
          res.setHeader('Content-Encoding', 'gzip');
          res.setHeader('Vary', 'Accept-Encoding');
          res.setHeader('Content-Length', String(cached.gz.byteLength));
          res.end(cached.gz);
          return;
        }

        res.setHeader('Content-Length', String(st.size));
        createReadStream(full).pipe(res);
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const rootEnv = loadEnv(mode, ROOT_DIR, '');
  return {
    envDir: ROOT_DIR,
    plugins: [solid(), tailwindcss(), cod2DevAssetsPlugin(rootEnv.COD2_PATH)],
  resolve: {
    conditions: ['source'],
  },
  server: {
    port: 5173,
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'credentialless',
    },
  },
  preview: {
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'credentialless',
    },
  },
  build: {
    target: 'es2023',
    sourcemap: false,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: 'vendor-solid',
              test: /node_modules[\\/](solid-js|@solidjs)/,
              priority: 30,
            },
            {
              name: 'vendor-three-extras',
              test: /node_modules[\\/]three[\\/]examples/,
              priority: 25,
            },
            {
              name: 'vendor-three',
              test: /node_modules[\\/]three[\\/]/,
              priority: 20,
            },
            {
              name: 'cod2-vfs',
              test: /cod2-web-core[\\/]packages[\\/]vfs/,
              priority: 15,
            },
            {
              name: 'cod2-formats',
              test: /cod2-web-core[\\/]packages[\\/]formats/,
              priority: 15,
            },
            {
              name: 'cod2-renderer',
              test: /cod2-web-core[\\/]packages[\\/]renderer/,
              priority: 15,
            },
            {
              // Enough to read a demo: the 2D view does without the engine
              name: 'cod2-game',
              test: /cod2-web-core[\\/]packages[\\/](cgame|game|net)[\\/]/,
              priority: 12,
            },
            {
              name: 'cod2-engine',
              test: /cod2-web-core[\\/]packages[\\/](engine|server|sound|ui|script)/,
              priority: 10,
            },
          ],
        },
      },
    },
  },
  };
});
