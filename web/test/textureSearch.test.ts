import { describe, expect, it } from 'vitest';
import {
  matchesTextureQuery,
  parseTextureQuery,
  queryNeedsRefs,
} from '../src/features/textures/search';
import type { TextureEntry, TextureRefData } from '../src/features/textures/types';

function makeTex(overrides: Partial<TextureEntry> = {}): TextureEntry {
  const id = overrides.id ?? 'brick_wall_01';
  return {
    id,
    idLower: id.toLowerCase(),
    pretty: overrides.pretty ?? 'Brick Wall 01',
    thumbUrl: `/assets-dist/thumbs/tex/${id}.webp`,
    file: `images/${id}.iwi`,
    w: overrides.w ?? 512,
    h: overrides.h ?? 256,
    mips: overrides.mips ?? 10,
    fmt: overrides.fmt ?? 13,
    fmtName: overrides.fmtName ?? 'DXT5',
    type: overrides.type ?? 0,
    typeName: overrides.typeName ?? 'Color',
    theme: overrides.theme ?? 2,
    themeName: overrides.themeName ?? 'Normandy',
    src: overrides.src ?? 0,
    sourceName: overrides.sourceName ?? 'iw_04.iwd',
    flags: overrides.flags ?? 0,
    alphaMode: overrides.alphaMode ?? 1,
    cube: overrides.cube ?? false,
    matCount: overrides.matCount ?? 2,
    modelCount: overrides.modelCount ?? 1,
    fxCount: overrides.fxCount ?? 0,
    mapCount: overrides.mapCount ?? 3,
    searchBlob: `${id} brick wall 01 dxt5 color normandy iw_04.iwd`.toLowerCase(),
    ...overrides,
  };
}

describe('texture structured search', () => {
  it('evaluates dimension, mip, aspect, alpha, flag, and negation tokens', () => {
    const tex = makeTex({ flags: 0x02 });
    expect(matchesTextureQuery(tex, parseTextureQuery('w>=512 h=256 mips>=8'))).toBe(true);
    expect(matchesTextureQuery(tex, parseTextureQuery('w>512'))).toBe(false);
    expect(
      matchesTextureQuery(tex, parseTextureQuery('aspect:wide alpha:cutout flags:nomipmaps')),
    ).toBe(true);
    expect(matchesTextureQuery(tex, parseTextureQuery('aspect:square'))).toBe(false);
    expect(matchesTextureQuery(tex, parseTextureQuery('brick -normal -cube:yes'))).toBe(true);
    expect(matchesTextureQuery(tex, parseTextureQuery('-fmt:dxt5'))).toBe(false);
  });

  it('supports 4-way reverse reference queries and flags ref sidecar requirement', () => {
    const tex = makeTex({ id: 'antiaircraft_tracer', fxCount: 2, mapCount: 0, modelCount: 0 });
    const refs: Record<string, TextureRefData> = {
      antiaircraft_tracer: {
        mats: [['gfx_tracer_mat', 'colorMap']],
        fxs: ['misc/20mm_tracer'],
        maps: ['mp_toujane'],
      },
    };

    const fxTerms = parseTextureQuery('used:fx fx:20mm mat:tracer');
    expect(queryNeedsRefs(fxTerms)).toBe(true);
    expect(matchesTextureQuery(tex, fxTerms, refs)).toBe(true);
    expect(matchesTextureQuery(tex, parseTextureQuery('map:mp_toujane'), refs)).toBe(true);
    expect(matchesTextureQuery(tex, parseTextureQuery('used:unused'), refs)).toBe(false);
  });
});
