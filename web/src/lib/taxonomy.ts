export const TEXTURE_TYPES = [
  'Color',
  'Normal',
  'Specular',
  'Detail',
  'Decal',
  'FX',
  'Water',
  'Sky / Cube',
  'HUD / UI',
  'Loadscreen / System',
] as const;

export type TextureTypeName = (typeof TEXTURE_TYPES)[number];

export const MODEL_CATEGORIES = [
  'Props',
  'Weapons',
  'Viewmodels',
  'Characters',
  'Heads & Helmets',
  'Vehicles',
  'Architecture',
  'Foliage',
  'Military & Gear',
  'FX / Gibs',
] as const;

export type ModelCategoryName = (typeof MODEL_CATEGORIES)[number];

export const THEMES = [
  '',
  'Egypt / North Africa',
  'Normandy',
  'Caen',
  'Pointe du Hoc',
  'Hill 400',
  'Toujane',
  'Stalingrad / Moscow',
  'Rhine / Germany',
] as const;

export type ThemeName = (typeof THEMES)[number];

export const IWI_FORMATS = [
  'Unknown',
  'ARGB32',
  'RGB24',
  'A8L8',
  'L8',
  'A8',
  'Wavelet-RGBA',
  'Wavelet-RGB',
  'Wavelet-LA',
  'Wavelet-L',
  'Wavelet-A',
  'DXT1',
  'DXT3',
  'DXT5',
] as const;

export type IwiFormatName = (typeof IWI_FORMATS)[number];

export const ALPHA_MODES = ['Opaque', 'Cutout', 'Translucent'] as const;
export type AlphaMode = 0 | 1 | 2;

const STOCK_ARCHIVE_RE = /^(iw_\d{2}|localized_[a-z]+_iw\d{2})\.iwd$/i;

export function isStockArchiveName(filename: string): boolean {
  const base = filename.split('/').pop() ?? filename;
  return STOCK_ARCHIVE_RE.test(base);
}

const THEME_RULES: readonly { index: number; rx: RegExp }[] = [
  {
    index: 1,
    rx: /(^egypt|_egypt|elalamein|el_alamein|matmata|libya|tunisia|northafrica|_africa|africa_|desert|_dak\b|dak_|dak1|eldaba)/i,
  },
  {
    index: 3,
    rx: /(^caen|_caen)/i,
  },
  {
    index: 4,
    rx: /(^duhoc|_duhoc|pointe)/i,
  },
  {
    index: 5,
    rx: /(^hill400|_hill400|bergstein)/i,
  },
  {
    index: 6,
    rx: /(^toujane|_toujane)/i,
  },
  {
    index: 7,
    rx: /(^stalingrad|_stalingrad|^moscow|_moscow|_winter|winter_|_snow\b|snow_|russian|leningrad)/i,
  },
  {
    index: 8,
    rx: /(_rhine|rhine_|germany|german_town|silotown)/i,
  },
  {
    index: 2,
    rx: /(_normandy|normandy_|newviller|coreviller|gully|_french|french_|carentan|burgundy|dawnville|brecourt|st_mere|villers)/i,
  },
];

const TEXTURE_TYPE_RULES: readonly { index: number; rx: RegExp }[] = [
  {
    index: 9,
    rx: /(^\$|loadscreen|slideshow|^background|_background|^lsm_|^plan_|mainmenu|mappic|^menu_|_menu\b|briefing|missionpic)/i,
  },
  { index: 7, rx: /(^sky_|_sky\b|skybox|_skybox|cubemap)/i },
  { index: 6, rx: /(^water|_water\b|water_)/i },
  { index: 1, rx: /(-gggr|_nml\b|_ddn\b|normalmap|_normal\b|_bump\b)/i },
  { index: 2, rx: /(^~|-rgb&|(_spec|_cosine|_gloss)(\b|_|$))/i },
  {
    index: 8,
    rx: /(^hud|_hud|headicon|hudicon|objpoint|objective|compass|^rank_|_rank\b|crosshair|reticle|killicons?|_icon\b|ammoicon|scope_)/i,
  },
  { index: 5, rx: /(^fx_|^gfx_|_fx\b|smoke|spark|muzzle|fireball|explosion|flame|ember|cloud_)/i },
  { index: 4, rx: /(decal|blood|bullethole|scorch|crack|graffiti|poster|sign_)/i },
  { index: 3, rx: /(_dtl\b|detail_|_detail\b)/i },
];

const MODEL_CATEGORY_RULES: readonly { index: number; rx: RegExp }[] = [
  { index: 2, rx: /(^viewmodel|viewhands|_vm(\b|_|$))/i },
  {
    index: 5,
    rx: /(^vehicle_|_vehicle|truck|tank|jeep|kubel|halftrack|tiger|panzer|sherman|crusader|t34|spitfire|stuka|plane|aircraft|boat|higgins|landingcraft|train|locomotive|wagon|armoredcar|sdkfz|horch|opel|willys|stuart|cromwell|matilda|churchill|motorcycle|bicycle|ambulance|staffcar|flakpanzer|artillery|howitzer|flak88)/i,
  },
  {
    index: 1,
    rx: /(^weapon_|_weapon|grenade|rifle|pistol|kar98|mp40|mp44|thompson|garand|enfield|sten|bren|ppsh|pps42|mosin|springfield|luger|colt|webley|tt30|shotgun|bar_|mg42|mg34|bazooka|panzerschreck|panzerfaust|mortar|binocular|ammo_box|shell_casing)/i,
  },
  { index: 4, rx: /(^head_|^mp_head|helmet|hat_|beret|cap_|ushanka|goggles)/i },
  {
    index: 3,
    rx: /(^character_|^body_|^mp_body|soldier|german_|american_|british_|russian_|airborne|paratrooper)/i,
  },
  {
    index: 7,
    rx: /(^tree|_tree|bush|shrub|foliage|grass|palm|pine|oak|birch|hedge|vine|fern|plant_|weed)/i,
  },
  {
    index: 9,
    rx: /(^fx_|_fx(\b|_|$)|^gib_|_gib|shellcasing|muzzle|debris|chunk|splinter|rubble_piece)/i,
  },
  {
    index: 8,
    rx: /(sandbag|barbedwire|ammo|crate|radio|fieldphone|tent|bunker_gear|crate_military|fueldrum|jerrycan|mine_|tripwire|canteen|pack_|backpack|equipment)/i,
  },
  {
    index: 6,
    rx: /(^door|_door|window|wall|roof|arch|bridge|fence|gate|stair|bunker|building|pillar|column|balcony|railing|chimney|shutter|beam|girder|streetlamp|lamppost|signpost)/i,
  },
];

export function stripAssetExtension(raw: string): string {
  return raw.replace(/\.(iwi|efx|d3dbsp)$/i, '');
}

export function prettifyAssetId(raw: string): string {
  const clean = stripAssetExtension(raw.toLowerCase())
    .replace(/^[~$]+/, '')
    .replace(/[-_]+/g, ' ')
    .trim();
  if (!clean) return raw;
  return clean.replace(/\b[a-z]/g, (c) => c.toUpperCase());
}

export function classifyTheme(rawName: string): number {
  const clean = stripAssetExtension(rawName.toLowerCase());
  for (const rule of THEME_RULES) {
    if (rule.rx.test(clean)) return rule.index;
  }
  return 0;
}

export function classifyTexture(
  rawName: string,
  isCubemap: boolean,
  matSlots: readonly (readonly [string, string])[] = [],
): { typeIndex: number; themeIndex: number; pretty: string } {
  const clean = stripAssetExtension(rawName.toLowerCase());
  let hasColor = false;
  let hasNormal = false;
  let hasSpec = false;
  let hasDetail = false;
  let hasCube = false;

  for (const [, slot] of matSlots) {
    if (slot === 'colorMap') hasColor = true;
    else if (slot === 'normalMap') hasNormal = true;
    else if (slot === 'specularMap') hasSpec = true;
    else if (slot === 'detailMap') hasDetail = true;
    else if (slot === 'cubicEnvMap') hasCube = true;
  }

  let typeIndex = 0;
  if (clean.startsWith('$')) {
    typeIndex = 9;
  } else if (isCubemap || hasCube) {
    typeIndex = 7;
  } else if (hasNormal && !hasColor) {
    typeIndex = 1;
  } else if (hasSpec && !hasColor) {
    typeIndex = 2;
  } else if (hasDetail && !hasColor) {
    typeIndex = 3;
  } else {
    for (const rule of TEXTURE_TYPE_RULES) {
      if (hasColor && (rule.index === 1 || rule.index === 2)) continue;
      if (rule.rx.test(clean)) {
        typeIndex = rule.index;
        break;
      }
    }
  }

  return {
    typeIndex,
    themeIndex: classifyTheme(clean),
    pretty: prettifyAssetId(rawName),
  };
}

export function classifyModel(
  rawName: string,
  boneCount: number,
  skinned: boolean,
): { categoryIndex: number; themeIndex: number; pretty: string } {
  const clean = rawName.toLowerCase();
  let categoryIndex = 0;
  for (const rule of MODEL_CATEGORY_RULES) {
    if (rule.rx.test(clean)) {
      categoryIndex = rule.index;
      break;
    }
  }
  if (categoryIndex === 0 && skinned && boneCount >= 20) {
    categoryIndex = 3;
  }
  return {
    categoryIndex,
    themeIndex: classifyTheme(clean),
    pretty: prettifyAssetId(rawName),
  };
}
