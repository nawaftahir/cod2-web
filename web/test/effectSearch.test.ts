import { describe, expect, it } from 'vitest';
import { matchesEffectQuery, parseEffectQuery } from '../src/features/effects/search';
import type { EffectEntry } from '../src/features/effects/types';

function makeFx(overrides: Partial<EffectEntry> = {}): EffectEntry {
  return {
    id: 'explosions/grenadeexp_default',
    idLower: 'explosions/grenadeexp_default',
    pretty: 'Grenadeexp Default',
    file: 'fx/explosions/grenadeexp_default.efx',
    cat: 0,
    categoryName: 'Explosions',
    theme: 0,
    themeName: '',
    src: 0,
    sourceName: 'iw_07.iwd',
    elCount: 6,
    elMask: (1 << 0) | (1 << 2) | (1 << 5) | (1 << 8),
    durMs: 2400,
    selfDurMs: 1800,
    looping: false,
    loopDelayMs: 0,
    mats: ['gfx_smokepuff_atlas', 'gfx_explosion_flash', 'gfx_scorch_mark'],
    texs: ['gfx_smokepuff', 'gfx_flash_01'],
    models: ['fx_debris_stone_01'],
    children: ['explosions/grenade_sparks'],
    parents: [],
    maps: ['mp_toujane', 'mp_carentan'],
    searchBlob: 'explosions/grenadeexp_default grenadeexp default explosions iw_07.iwd',
    ...overrides,
  };
}

describe('effect structured search', () => {
  it('parses structured keys, numeric bounds, and negations', () => {
    const terms = parseEffectQuery('type:light cat:explosions els>=4 dur<=3000 -smoke');
    expect(terms).toHaveLength(5);
    expect(terms[0]).toMatchObject({ negated: false, key: 'type', value: 'light' });
    expect(terms[1]).toMatchObject({ negated: false, key: 'cat', value: 'explosions' });
    expect(terms[2]).toMatchObject({ negated: false, key: 'els', op: '>=', numValue: 4 });
    expect(terms[3]).toMatchObject({ negated: false, key: 'dur', op: '<=', numValue: 3000 });
    expect(terms[4]).toMatchObject({ negated: true, key: null, value: 'smoke' });
  });

  it('matches type, cat, theme, mat, tex, model, map, child, loop, and negation filters', () => {
    const grenade = makeFx();
    const desertDust = makeFx({
      id: 'dust/dust_wind_eldaba',
      idLower: 'dust/dust_wind_eldaba',
      pretty: 'Dust Wind Eldaba',
      cat: 4,
      categoryName: 'Dust & Weather',
      theme: 1,
      themeName: 'Egypt / North Africa',
      elCount: 2,
      elMask: (1 << 0) | (1 << 11),
      durMs: 6000,
      looping: true,
      mats: ['gfx_dust_cloud'],
      texs: ['gfx_dust_tex'],
      models: [],
      children: [],
      maps: ['mp_matmata'],
      searchBlob: 'dust/dust_wind_eldaba dust wind eldaba dust & weather egypt / north africa',
    });

    expect(matchesEffectQuery(grenade, parseEffectQuery('type:light type:decal'))).toBe(true);
    expect(matchesEffectQuery(grenade, parseEffectQuery('type:cloud'))).toBe(false);
    expect(matchesEffectQuery(grenade, parseEffectQuery('mat:scorch tex:smokepuff'))).toBe(true);
    expect(matchesEffectQuery(grenade, parseEffectQuery('model:debris_stone'))).toBe(true);
    expect(matchesEffectQuery(grenade, parseEffectQuery('map:mp_toujane child:sparks'))).toBe(true);
    expect(matchesEffectQuery(grenade, parseEffectQuery('loop:no -type:cloud'))).toBe(true);
    expect(matchesEffectQuery(grenade, parseEffectQuery('-map:mp_toujane'))).toBe(false);

    expect(
      matchesEffectQuery(desertDust, parseEffectQuery('theme:egypt loop:yes type:cloud')),
    ).toBe(true);
    expect(matchesEffectQuery(desertDust, parseEffectQuery('cat:dust els<=3 dur>=5000'))).toBe(
      true,
    );
  });
});
