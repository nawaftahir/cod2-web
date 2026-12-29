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

  it('resolves all workspace aliases when disabled routes are inspected', () => {
    expect(resolveFeaturePath('/xmodel-gallery', true).feature).toBe('models');
    expect(resolveFeaturePath('/models/vehicle_sherman', true)).toEqual({
      feature: 'models',
      matchedPath: '/models',
      inlineAssetId: 'vehicle_sherman',
    });
    expect(resolveFeaturePath('/fx', true).feature).toBe('effects');
    expect(resolveFeaturePath('/fx-gallery', true).feature).toBe('effects');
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
