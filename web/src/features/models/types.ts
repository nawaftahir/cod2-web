export type RawModelLodTuple = readonly [
  distance: number,
  tris: number,
  verts: number,
  surfs: number,
];

// Tuple stored in manifests/models-grid.json (v2):
// [id, pretty, thumb, cat, theme, src, tris, verts, surfs, bones, tags, coll, skinned,
//  [dx, dy, dz], [[dist, tris, verts, surfs], ...], matCount, texCount, fxCount, mapCount]
export type RawModelGridTuple = readonly [
  id: string,
  pretty: string,
  thumb: string,
  cat: number,
  theme: number,
  src: number,
  tris: number,
  verts: number,
  surfs: number,
  bones: number,
  tags: number,
  coll: number,
  skinned: number,
  bounds: readonly [number, number, number],
  lods: readonly RawModelLodTuple[],
  matCount: number,
  texCount: number,
  fxCount: number,
  mapCount: number,
];

export interface RawModelsGridManifest {
  readonly version: number;
  readonly categories: readonly string[];
  readonly themes: readonly string[];
  readonly sources: readonly string[];
  readonly items: readonly RawModelGridTuple[];
}

export interface ModelRefData {
  readonly mats?: readonly string[];
  readonly texs?: readonly string[];
  readonly bones?: readonly string[];
  readonly fxs?: readonly string[];
  readonly maps?: readonly string[];
}

export interface RawModelsRefsManifest {
  readonly version: number;
  readonly refs: Record<string, ModelRefData>;
}

// Tuple stored in manifests/xanims.json (v2):
// [id, frames, fps, looping, delta, [boneIdx...], [[noteIdx, frame], ...]?]
export type RawXAnimNoteTuple = readonly [noteIdx: number, frame: number];

export type RawXAnimTuple = readonly [
  id: string,
  frames: number,
  fps: number,
  looping: number,
  delta: number,
  bones: readonly number[],
  notes?: readonly RawXAnimNoteTuple[],
];

export interface RawXAnimsManifest {
  readonly version: number;
  readonly bones: readonly string[];
  readonly notes?: readonly string[];
  readonly items: readonly RawXAnimTuple[];
}

export interface ModelLodInfo {
  readonly index: number;
  readonly distance: number;
  readonly tris: number;
  readonly verts: number;
  readonly surfs: number;
}

export interface ModelEntry {
  readonly id: string;
  readonly idLower: string;
  readonly pretty: string;
  readonly thumbUrl: string;
  readonly file: string;
  readonly cat: number;
  readonly categoryName: string;
  readonly theme: number;
  readonly themeName: string;
  readonly src: number;
  readonly sourceName: string;
  readonly tris: number;
  readonly verts: number;
  readonly surfs: number;
  readonly bones: number;
  readonly tags: number;
  readonly coll: number;
  readonly skinned: boolean;
  readonly bounds: readonly [number, number, number];
  readonly maxExtent: number;
  readonly lods: readonly ModelLodInfo[];
  readonly matCount: number;
  readonly texCount: number;
  readonly fxCount: number;
  readonly mapCount: number;
  readonly searchBlob: string;
  readonly isCustom?: boolean;
  readonly overridesStock?: boolean;
  readonly customRefs?: ModelRefData;
}

export interface XAnimNoteEntry {
  readonly name: string;
  readonly frame: number;
  /** Normalized 0..1 position matching `XAnimNote.time`. */
  readonly time: number;
}

export interface XAnimIndexEntry {
  readonly id: string;
  readonly frames: number;
  readonly fps: number;
  readonly duration: number;
  readonly looping: boolean;
  readonly delta: boolean;
  readonly boneSet: ReadonlySet<string>;
  readonly boneCount: number;
  readonly notes: readonly XAnimNoteEntry[];
  readonly noteNamesLower: readonly string[];
  readonly isCustom?: boolean;
}

export interface CompatibleXAnim {
  readonly entry: XAnimIndexEntry;
  readonly matchedBones: number;
  readonly totalAnimBones: number;
  readonly coverage: number;
  readonly score: number;
}

export interface AttachmentSpec {
  readonly id: string;
  readonly model: string;
  readonly tag: string;
}

export type ModelCardDensity = 'sm' | 'md' | 'lg';
export type ModelSortKey =
  | 'name'
  | 'tris-desc'
  | 'tris-asc'
  | 'bones-desc'
  | 'lods-desc'
  | 'size-desc';
export type RigFilter = 'all' | 'skinned' | 'rigid' | 'tags' | 'coll';
export type LightingPreset = 'studio' | 'sunlit' | 'neutral' | 'fullbright';
export type ShadingMode = 'lit' | 'lit-wire' | 'wireframe' | 'clay' | 'flat-normals';
export type PlayerRefStance = 'off' | 'stand' | 'crouch' | 'prone';

export interface SunSettings {
  readonly azimuth: number; // degrees -180..180
  readonly elevation: number; // degrees 5..90
  readonly specularScale: number; // 0..2
  readonly ambientBoost: number; // 0.3..1.6
  readonly colorMapOverride: 0 | 1 | 2;
  readonly normalMapOverride: 0 | 1;
  readonly specularMapOverride: 0 | 1 | 2;
}

export interface DisplayFlags {
  readonly showSkeleton: boolean;
  readonly showTags: boolean;
  readonly showCollision: boolean;
  readonly showGrid: boolean;
  readonly showBbox: boolean;
  readonly playerStance: PlayerRefStance;
  readonly turntable: boolean;
  /** -1 for none. */
  readonly selectedBoneIndex: number;
}

export const DEFAULT_SUN_SETTINGS: SunSettings = {
  azimuth: -39,
  elevation: 44,
  specularScale: 1,
  ambientBoost: 1,
  colorMapOverride: 0,
  normalMapOverride: 0,
  specularMapOverride: 0,
};
