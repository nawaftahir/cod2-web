export const MAX_DEMO_BYTES = 100 * 1024 * 1024;
const STALL_MS = 30_000;

export const isDemoName = (name: string) => /\.dm_1$/i.test(name);

/** The address of a demo on another site, or an error a visitor can act on. */
export function parseDemoUrl(text: string, pageOrigin: string): URL {
  let url: URL;
  try {
    url = new URL(text.trim());
  } catch {
    throw new Error('This is not a full address. It starts with https://');
  }
  if (url.protocol !== 'https:' && url.origin !== pageOrigin) {
    throw new Error('Only https:// addresses can be opened.');
  }
  if (url.username || url.password) throw new Error('The address must not contain a password.');
  return url;
}

export function demoNameOf(url: URL): string {
  const last = url.pathname.split('/').pop() ?? '';
  try {
    return decodeURIComponent(last) || 'demo.dm_1';
  } catch {
    return last;
  }
}

/** Downloads a demo without cookies, up to the size limit. */
export async function fetchDemo(
  url: URL,
  onProgress: (read: number, total: number) => void,
  cancel: AbortSignal,
): Promise<Uint8Array> {
  const stalled = new AbortController();
  let timer = setTimeout(() => stalled.abort(), STALL_MS);
  const alive = () => {
    clearTimeout(timer);
    timer = setTimeout(() => stalled.abort(), STALL_MS);
  };
  const tooBig = () => new Error(`The demo is larger than ${MAX_DEMO_BYTES / 1024 / 1024} MB.`);
  try {
    const response = await fetch(url, {
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal: AbortSignal.any([cancel, stalled.signal]),
    }).catch((err: unknown) => {
      if (!(err instanceof TypeError)) throw err;
      throw new Error(
        'The demo could not be downloaded. The other site is down, or it does not let other sites read its files (CORS). Download the file and drop it here instead.',
      );
    });
    if (!response.ok) throw new Error(`The other site answered ${response.status}.`);
    if (!response.body) throw new Error('The other site sent an empty file.');
    const total = Number(response.headers.get('content-length')) || 0;
    if (total > MAX_DEMO_BYTES) throw tooBig();

    const chunks: Uint8Array[] = [];
    let read = 0;
    const reader = response.body.getReader();
    for (;;) {
      // oxlint-disable-next-line no-await-in-loop -- the chunks come one after another
      const { done, value } = await reader.read();
      if (done) break;
      alive();
      read += value.length;
      if (read > MAX_DEMO_BYTES) {
        void reader.cancel();
        throw tooBig();
      }
      chunks.push(value);
      onProgress(read, total);
    }
    const bytes = new Uint8Array(read);
    let at = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, at);
      at += chunk.length;
    }
    return bytes;
  } catch (err) {
    if (stalled.signal.aborted) throw new Error('The other site stopped sending.', { cause: err });
    throw err;
  } finally {
    clearTimeout(timer);
  }
}
