// The part of Cloudflare's R2Bucket used here.
interface GameFile {
  readonly body?: ReadableStream<Uint8Array>;
  readonly size: number;
  readonly httpEtag: string;
  readonly range?: { offset?: number; length?: number };
  writeHttpMetadata(headers: Headers): void;
}

export interface Env {
  /** The site's own files. */
  readonly ASSETS: { fetch(request: Request): Promise<Response> };
  readonly GAME_FILES: {
    get(key: string, options: { onlyIf: Headers; range?: Headers }): Promise<GameFile | null>;
  };
}

/** Serves GET and HEAD /game/* from the R2 bucket. */
async function serveGameFile(request: Request, env: Env): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, HEAD' } });
  }

  let key: string;
  try {
    key = decodeURIComponent(new URL(request.url).pathname.slice(1));
  } catch {
    return new Response('Bad request', { status: 400 });
  }

  const conditions = request.headers;
  let file: GameFile | null;
  try {
    file = await env.GAME_FILES.get(key, {
      onlyIf: conditions,
      // R2 ignores If-Range, so answer those with the whole file
      range: conditions.has('if-range') ? undefined : conditions,
    });
  } catch (err) {
    // R2 error 10039: range outside the file
    if (String(err).includes('(10039)')) {
      return new Response('Range not satisfiable', { status: 416 });
    }
    throw err;
  }
  if (!file) return new Response('Not found', { status: 404 });

  const headers = new Headers();
  file.writeHttpMetadata(headers);
  // The engine unpacks .gz files itself
  headers.delete('Content-Encoding');
  headers.set('ETag', file.httpEtag);
  headers.set('Accept-Ranges', 'bytes');
  headers.set('X-Content-Type-Options', 'nosniff');

  if (!file.body) {
    const mustMatch = conditions.has('if-match') || conditions.has('if-unmodified-since');
    return new Response(null, { status: mustMatch ? 412 : 304, headers });
  }

  const { offset = 0, length = file.size } = file.range ?? {};
  headers.set('Content-Length', String(length));
  if (length === file.size) return new Response(file.body, { headers });
  headers.set('Content-Range', `bytes ${offset}-${offset + length - 1}/${file.size}`);
  return new Response(file.body, { status: 206, headers });
}

/** Gets /game/* and every path that is not a file of the site. */
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (pathname.startsWith('/game/')) return serveGameFile(request, env);
    // Not the page: browsers would keep it as the script or list they asked for
    if (/^\/assets(-dist)?\//.test(pathname)) return new Response('Not found', { status: 404 });
    return env.ASSETS.fetch(new Request(new URL('/', request.url), request));
  },
};
