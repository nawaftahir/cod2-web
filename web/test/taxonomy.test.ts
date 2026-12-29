import { describe, expect, it } from 'vitest';
import {
  MODEL_CATEGORIES,
  TEXTURE_TYPES,
  THEMES,
  classifyModel,
  classifyTexture,
  classifyTheme,
  isStockArchiveName,
  prettifyAssetId,
} from '../src/lib/taxonomy';

describe('canonical taxonomy contract', () => {
  it('maintains exact canonical table lengths and ordering', () => {
    expect(TEXTURE_TYPES).toHaveLength(10);
    expect(TEXTURE_TYPES[0]).toBe('Color');
    expect(TEXTURE_TYPES[1]).toBe('Normal');
    expect(TEXTURE_TYPES[2]).toBe('Specular');
    expect(TEXTURE_TYPES[7]).toBe('Sky / Cube');

    expect(MODEL_CATEGORIES).toHaveLength(10);
    expect(MODEL_CATEGORIES[1]).toBe('Weapons');
    expect(MODEL_CATEGORIES[2]).toBe('Viewmodels');
    expect(MODEL_CATEGORIES[7]).toBe('Foliage');

    expect(THEMES).toHaveLength(9);
    expect(THEMES[0]).toBe('');
    expect(THEMES[1]).toBe('Egypt / North Africa');
    expect(THEMES[6]).toBe('Toujane');
  });

  it('classifies textures using material semantics first, then filename rules', () => {
    expect(classifyTexture('brick_wall_01', false, [['mtl_brick', 'normalMap']]).typeIndex).toBe(1);
    expect(classifyTexture('brick_wall_01', false, [['mtl_brick', 'specularMap']]).typeIndex).toBe(
      2,
    );
    // Color-bound texture must not be demoted to Normal/Specular even if filename has ~ or _spec
    expect(classifyTexture('~custom_c', false, [['mtl_custom', 'colorMap']]).typeIndex).toBe(0);
    expect(classifyTexture('sky_toujane', true, []).typeIndex).toBe(7);
    expect(classifyTexture('sherman_c-gggr', false, []).typeIndex).toBe(1);
    expect(classifyTexture('$black', false, []).typeIndex).toBe(9);
  });

  it('classifies models and themes accurately including CoD2 spelling quirks', () => {
    expect(classifyModel('viewmodel_kar98k', 12, true).categoryIndex).toBe(2);
    expect(classifyModel('vehicle_crusader2_viewmodel', 6, true).categoryIndex).toBe(2);
    expect(classifyModel('vehicle_american_sherman', 10, false).categoryIndex).toBe(5);
    expect(classifyModel('civiliancar_intact_blue', 0, false).categoryIndex).toBe(5);
    expect(classifyModel('prop_trollycar_d', 0, false).categoryIndex).toBe(5);
    expect(classifyModel('german_artillery_flakveirling', 4, false).categoryIndex).toBe(5);
    expect(classifyModel('head_german_normandy', 4, false).categoryIndex).toBe(4);
    expect(classifyModel('mannequin_head', 0, false).categoryIndex).toBe(4);
    expect(classifyModel('character_german_winter_mg42_low', 40, true).categoryIndex).toBe(3);
    expect(classifyModel('playerbody_american_normandy01', 40, true).categoryIndex).toBe(3);
    expect(classifyModel('brush_desertgreenfanshrub_tankdrive1', 0, false).categoryIndex).toBe(7);
    expect(classifyModel('furniture_frenchtoilet_tank', 0, false).categoryIndex).toBe(0);
    expect(classifyModel('prop_rubble_bar_big_01', 0, false).categoryIndex).toBe(9);
    expect(classifyModel('defaultweapon', 0, false).categoryIndex).toBe(1);
    expect(classifyModel('moscow_gun_positioin_rig', 2, true).categoryIndex).toBe(1);
    expect(classifyModel('military_dragonstooth', 0, false).categoryIndex).toBe(8);
    expect(classifyModel('american_radio', 0, false).categoryIndex).toBe(8);
    expect(classifyModel('unknown_rigged_mesh', 32, true).categoryIndex).toBe(3);

    expect(classifyTheme('character_british_afrca_body')).toBe(1);
    expect(classifyTheme('brush_snowbushweed01')).toBe(7);
    expect(classifyTheme('mp_toujane_wall')).toBe(6);
    expect(classifyTheme('carentan_brick_c')).toBe(2);
    expect(classifyTheme('stalingrad_snow_01')).toBe(7);
    expect(prettifyAssetId('~sherman_color_desert.iwi')).toBe('Sherman Color Desert');
  });

  it('distinguishes stock archives from mod archives', () => {
    expect(isStockArchiveName('iw_00.iwd')).toBe(true);
    expect(isStockArchiveName('iw_14.iwd')).toBe(true);
    expect(isStockArchiveName('localized_english_iw11.iwd')).toBe(true);
    expect(isStockArchiveName('zpam408.iwd')).toBe(false);
    expect(isStockArchiveName('verindra_mod.iwd')).toBe(false);
  });
});
