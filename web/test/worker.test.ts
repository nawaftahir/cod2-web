import { describe, expect, it } from 'vitest';
import worker, { type Env } from '../../worker/index';

const SIZE = 10;

const ASSETS: Env['ASSETS'] = {
  fetch: async (request) => new Response(`file ${new URL(request.url).pathname}`),
};

/** Fake bucket with one file; `result` is what R2 adds to the answer. */
function env(result: { body?: string; range?: { offset: number; length: number } }): Env {
  return {
    ASSETS,
    GAME_FILES: {
      get: async (key) => {
        if (key !== 'game/files/a b.gz') return null;
        return {
          body:
            result.body === undefined ? undefined : (new Response(result.body).body ?? undefined),
          size: SIZE,
          httpEtag: '"abc"',
          range: result.range,
          writeHttpMetadata: (headers) => {
            headers.set('Cache-Control', 'public, max-age=300');
            headers.set('Content-Encoding', 'gzip');
          },
        };
      },
    },
  };
}

function ask(path: string, init: RequestInit = {}, bucket = env({ body: '0123456789' })) {
  return worker.fetch(new Request(`https://site.test${path}`, init), bucket);
}

const conditional = (headers: HeadersInit) => ask('/game/files/a%20b.gz', { headers }, env({}));

describe('game files worker', () => {
  it('serves a whole file without Content-Encoding', async () => {
    const res = await ask('/game/files/a%20b.gz?h=1');
    expect(res.status).toBe(200);
    expect(res.headers.get('ETag')).toBe('"abc"');
    expect(res.headers.get('Cache-Control')).toBe('public, max-age=300');
    expect(res.headers.has('Content-Encoding')).toBe(false);
    expect(await res.text()).toBe('0123456789');
  });

  it('answers a range with 206', async () => {
    const bucket = env({ body: '234', range: { offset: 2, length: 3 } });
    const res = await ask('/game/files/a%20b.gz', { headers: { Range: 'bytes=2-4' } }, bucket);
    expect(res.status).toBe(206);
    expect(res.headers.get('Content-Range')).toBe('bytes 2-4/10');
  });

  it('answers failed preconditions with 304 or 412', async () => {
    expect((await conditional({ 'If-None-Match': '"abc"' })).status).toBe(304);
    expect((await conditional({ 'If-Match': '"old"' })).status).toBe(412);
  });

  it('answers a range outside the file with 416', async () => {
    const bucket: Env = {
      ASSETS,
      GAME_FILES: { get: () => Promise.reject(new Error('get: bad range (10039)')) },
    };
    const res = await ask('/game/files/a', { headers: { Range: 'bytes=99-' } }, bucket);
    expect(res.status).toBe(416);
  });

  it('rejects missing files, bad URLs and other methods', async () => {
    expect((await ask('/game/files/none')).status).toBe(404);
    expect((await ask('/game/%E0%A4%A')).status).toBe(400);
    expect((await ask('/game/files/a%20b.gz', { method: 'POST' })).status).toBe(405);
  });

  it('gives the app for pages, not for missing scripts and lists', async () => {
    expect(await (await ask('/effects?fx=a')).text()).toBe('file /');
    expect((await ask('/assets/old.js')).status).toBe(404);
    expect((await ask('/assets-dist/manifests/old.json')).status).toBe(404);
  });
});
