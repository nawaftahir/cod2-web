import { describe, expect, it } from 'vitest';
import { normalizeLegacySearch, resolveFeaturePath } from '../src/app/registry';

describe('route registry and aliases', () => {
  it('resolves both /textures and /iwi-gallery to textures', () => {
    expect(resolveFeaturePath('/textures')).toEqual({
      feature: 'textures',
      matchedPath: '/textures',
      inlineAssetId: null,
    });
    expect(resolveFeaturePath('/iwi-gallery')).toEqual({
      feature: 'textures',
      matchedPath: '/iwi-gallery',
      inlineAssetId: null,
    });
    expect(resolveFeaturePath('/')).toEqual({
      feature: 'textures',
      matchedPath: '/textures',
      inlineAssetId: null,
    });
  });

  it('resolves all workspace aliases including enabled effects routes', () => {
    expect(resolveFeaturePath('/xmodel-gallery', false).feature).toBe('models');
    // A malformed address opens the page instead of throwing
    expect(resolveFeaturePath('/textures/%', false).inlineAssetId).toBe('%');
    expect(resolveFeaturePath('/models/vehicle_sherman', false)).toEqual({
      feature: 'models',
      matchedPath: '/models',
      inlineAssetId: 'vehicle_sherman',
    });
    expect(resolveFeaturePath('/effects', false).feature).toBe('effects');
    expect(resolveFeaturePath('/fx', false)).toEqual({
      feature: 'effects',
      matchedPath: '/fx',
      inlineAssetId: null,
    });
    expect(resolveFeaturePath('/fx-gallery', false).feature).toBe('effects');
    expect(resolveFeaturePath('/effects/explosions/grenadeexp_default', false)).toEqual({
      feature: 'effects',
      matchedPath: '/effects',
      inlineAssetId: 'explosions/grenadeexp_default',
    });
    expect(resolveFeaturePath('/anims', false).feature).toBe('anims');
    expect(resolveFeaturePath('/animations', false)).toEqual({
      feature: 'anims',
      matchedPath: '/animations',
      inlineAssetId: null,
    });
    expect(resolveFeaturePath('/sounds/weap_m1garand_fire', false)).toEqual({
      feature: 'sounds',
      matchedPath: '/sounds',
      inlineAssetId: 'weap_m1garand_fire',
    });
    expect(resolveFeaturePath('/weapons/mp/kar98k_mp', false)).toEqual({
      feature: 'weapons',
      matchedPath: '/weapons',
      inlineAssetId: 'mp/kar98k_mp',
    });
    expect(resolveFeaturePath('/menus/team_americangerman', false)).toEqual({
      feature: 'menus',
      matchedPath: '/menus',
      inlineAssetId: 'team_americangerman',
    });
    expect(resolveFeaturePath('/demos', true).feature).toBe('demo');
    expect(resolveFeaturePath('/mvm', true).feature).toBe('studio');
  });

  it('falls back to enabled default when visiting an unshipped route', () => {
    expect(resolveFeaturePath('/studio', false).feature).toBe('textures');
  });

  it('normalizes legacy ?view= and inline asset IDs into ?inspect=', () => {
    expect(normalizeLegacySearch('?q=brick&view=brick_01', null)).toBe('?q=brick&inspect=brick_01');
    expect(normalizeLegacySearch('?q=tank', 'vehicle_sherman')).toBe(
      '?q=tank&inspect=vehicle_sherman',
    );
    expect(normalizeLegacySearch('?inspect=already_set', 'ignored')).toBe('?inspect=already_set');
  });
});
