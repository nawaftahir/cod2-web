import { afterEach, describe, expect, it, vi } from 'vitest';
import * as models from '../src/features/models/store';
import * as textures from '../src/features/textures/store';

const VERSION = 2;

/** Answers each fetch with the next of these: a body, or null for a 404. */
function answer(...bodies: (object | null)[]) {
  const fetchMock = vi.fn(async () => {
    const body = bodies.shift() ?? null;
    return new Response(JSON.stringify(body), { status: body ? 200 : 404 });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => vi.unstubAllGlobals());

describe.each([
  ['models', models.ensureModelRefs],
  ['textures', textures.ensureTextureRefs],
])('%s refs', (_, ensureRefs) => {
  it('tries again after a failed download, a broken file and another version', async () => {
    const good = { version: VERSION, refs: {} };
    const fetchMock = answer(null, { version: VERSION }, { ...good, version: 1 }, good);
    await ensureRefs();
    await ensureRefs();
    await ensureRefs();
    expect(fetchMock).toHaveBeenCalledTimes(3);
    await Promise.all([ensureRefs(), ensureRefs()]);
    await ensureRefs();
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });
});

describe.each([
  ['models', models.loadModelsManifest, models.modelsError],
  ['textures', textures.loadTextureManifest, textures.manifestError],
])('%s grid', (name, load, error) => {
  it('explains a manifest of another version', async () => {
    answer({ version: 1, items: [] });
    await load();
    await vi.waitFor(() =>
      expect(error()).toContain(`${name}-grid.json is version 1, this page needs ${VERSION}`),
    );
  });
});
