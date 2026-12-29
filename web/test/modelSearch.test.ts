import { describe, expect, it } from 'vitest';
import {
  matchesModelQuery,
  modelQueryNeedsRefs,
  parseModelQuery,
} from '../src/features/models/search';
import type { ModelEntry, ModelRefData } from '../src/features/models/types';

function makeModel(overrides: Partial<ModelEntry> = {}): ModelEntry {
  const id = overrides.id ?? 'vehicle_american_sherman';
  return {
    id,
    idLower: id.toLowerCase(),
    pretty: overrides.pretty ?? 'Vehicle American Sherman',
    thumbUrl: `/assets-dist/thumbs/models/${id}.webp`,
    file: `xmodel/${id}`,
    cat: overrides.cat ?? 5,
    categoryName: overrides.categoryName ?? 'Vehicles',
    theme: overrides.theme ?? 1,
    themeName: overrides.themeName ?? 'Egypt / North Africa',
    src: overrides.src ?? 0,
    sourceName: overrides.sourceName ?? 'iw_05.iwd',
    tris: overrides.tris ?? 8009,
    verts: overrides.verts ?? 12891,
    surfs: overrides.surfs ?? 13,
    bones: overrides.bones ?? 55,
    tags: overrides.tags ?? 50,
    coll: overrides.coll ?? 24,
    skinned: overrides.skinned ?? true,
    bounds: overrides.bounds ?? [302.8, 160, 140],
    maxExtent: overrides.maxExtent ?? 302.8,
    lods: overrides.lods ?? [
      { index: 0, distance: 600, tris: 8009, verts: 12891, surfs: 13 },
      { index: 1, distance: 1400, tris: 5964, verts: 10118, surfs: 10 },
      { index: 2, distance: 1800, tris: 1362, verts: 2388, surfs: 6 },
    ],
    matCount: overrides.matCount ?? 6,
    texCount: overrides.texCount ?? 14,
    fxCount: overrides.fxCount ?? 0,
    mapCount: overrides.mapCount ?? 2,
    searchBlob: `${id} vehicle american sherman vehicles egypt iw_05.iwd`.toLowerCase(),
    ...overrides,
  };
}

describe('model structured search', () => {
  it('filters by category, geometry metrics, size, rig, collision, and negation', () => {
    const tank = makeModel();
    expect(
      matchesModelQuery(tank, parseModelQuery('cat:vehicles tris>=5000 lods>=3 size>=200')),
    ).toBe(true);
    expect(
      matchesModelQuery(tank, parseModelQuery('rig:skinned coll:yes tags:yes -cat:props')),
    ).toBe(true);
    expect(matchesModelQuery(tank, parseModelQuery('rig:rigid'))).toBe(false);
    expect(matchesModelQuery(tank, parseModelQuery('tris<1000'))).toBe(false);
  });

  it('matches ref-sidecar tags, materials, textures, effects, and maps', () => {
    const tank = makeModel();
    const refs: Record<string, ModelRefData> = {
      vehicle_american_sherman: {
        mats: ['mtl_vehicle_sherman_desert'],
        texs: ['sherman_color_desert'],
        bones: ['tag_flash', 'tag_turret', 'j_body'],
        fxs: ['explosions/tank_fire'],
        maps: ['mp_toujane'],
      },
    };
    const q = parseModelQuery('tag:tag_flash mat:sherman tex:desert map:mp_toujane fx:tank_fire');
    expect(modelQueryNeedsRefs(q)).toBe(true);
    expect(matchesModelQuery(tank, q, refs)).toBe(true);
    expect(matchesModelQuery(tank, parseModelQuery('tag:tag_nonexistent'), refs)).toBe(false);
  });
});
