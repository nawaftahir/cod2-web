import type { AlphaMode } from '../../lib/taxonomy';
export type { AlphaMode };

// Tuple stored in manifests/textures-grid.json (v2):
// [id, pretty, thumb, w, h, mips, fmt, type, theme, src, flags, alphaMode, cube, matCount, modelCount, fxCount, mapCount]
export type RawTextureGridTuple = readonly [
  id: string,
  pretty: string,
  thumb: string,
  w: number,
  h: number,
  mips: number,
  fmt: number,
  type: number,
  theme: number,
  src: number,
  flags: number,
  alphaMode: number,
  cube: number,
  matCount: number,
  modelCount: number,
  fxCount: number,
  mapCount: number,
];

export interface RawTexturesGridManifest {
  readonly version: number;
  readonly types: readonly string[];
  readonly themes: readonly string[];
  readonly formats: readonly string[];
  readonly sources: readonly string[];
  readonly items: readonly RawTextureGridTuple[];
}

export interface TextureRefData {
  readonly mats?: readonly (readonly [string, string])[];
  readonly models?: readonly string[];
  readonly fxs?: readonly string[];
  readonly maps?: readonly string[];
}

export interface RawTexturesRefsManifest {
  readonly version: number;
  readonly refs: Record<string, TextureRefData>;
}

export interface TextureEntry {
  readonly id: string;
  readonly idLower: string;
  readonly pretty: string;
  readonly thumbUrl: string;
  readonly file: string;
  readonly w: number;
  readonly h: number;
  readonly mips: number;
  readonly fmt: number;
  readonly fmtName: string;
  readonly type: number;
  readonly typeName: string;
  readonly theme: number;
  readonly themeName: string;
  readonly src: number;
  readonly sourceName: string;
  readonly flags: number;
  readonly alphaMode: AlphaMode;
  readonly cube: boolean;
  readonly matCount: number;
  readonly modelCount: number;
  readonly fxCount: number;
  readonly mapCount: number;
  readonly searchBlob: string;
  readonly isCustom?: boolean;
  readonly overridesStock?: boolean;
  readonly stockThumbUrl?: string;
}

export interface TextureColumnarIndex {
  readonly count: number;
  readonly w: Uint16Array;
  readonly h: Uint16Array;
  readonly mips: Uint8Array;
  readonly fmt: Uint8Array;
  readonly type: Uint8Array;
  readonly theme: Uint8Array;
  readonly flags: Uint8Array;
  readonly alphaMode: Uint8Array;
  readonly cube: Uint8Array;
  readonly matCount: Uint16Array;
  readonly modelCount: Uint16Array;
  readonly fxCount: Uint16Array;
  readonly mapCount: Uint16Array;
}

export type BackdropMode = 'checker' | 'dark' | 'mid' | 'light';
export type CardDensity = 'sm' | 'md' | 'lg';
export type AlphaFilter = 'all' | 'opaque' | 'cutout' | 'translucent' | 'any-alpha';
export type SortKey = 'name' | 'pixels-desc' | 'pixels-asc' | 'refs-desc' | 'format';
