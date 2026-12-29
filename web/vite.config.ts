import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import solid from '@solidjs/vite-plugin';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig, type Plugin } from 'vite';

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

function cod2DevAssetsPlugin(): Plugin {
  return {
    name: 'cod2-web-dev-assets',
    configureServer(server) {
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

export default defineConfig({
  plugins: [solid(), tailwindcss(), cod2DevAssetsPlugin()],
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
              name: 'cod2-engine',
              test: /cod2-web-core[\\/]packages[\\/](engine|cgame|game|net|server|sound|ui|script)/,
              priority: 10,
            },
          ],
        },
      },
    },
  },
});
