export type EffectSortKey = 'name' | 'els-desc' | 'dur-desc' | 'dur-asc';

/** The surfaces around the effect. */
export type EffectRigPreset = 'floor' | 'wall' | 'box' | 'room' | 'air';

/** Where the effect points; `orbit` moves it along a path. */
export type EffectAim = 'up' | 'forward' | 'down' | 'wall' | 'orbit';

export type EffectBackdrop = 'night' | 'studio' | 'day';

export type EffectTuple = [
  id: string,
  pretty: string,
  cat: number,
  theme: number,
  src: number,
  elCount: number,
  elMask: number,
  durMs: number,
  selfDurMs: number,
  looping: 0 | 1,
  loopDelayMs: number,
  mats: string[],
  texs: string[],
  models: string[],
  children: string[],
  parents: string[],
  maps: string[],
];

export interface RawEffectsManifest {
  readonly version: number;
  readonly categories: readonly string[];
  readonly themes: readonly string[];
  readonly sources: readonly string[];
  readonly elementTypes: readonly string[];
  readonly items: readonly EffectTuple[];
}

export interface EffectEntry {
  readonly id: string;
  readonly idLower: string;
  readonly pretty: string;
  readonly file: string;
  readonly cat: number;
  readonly categoryName: string;
  readonly theme: number;
  readonly themeName: string;
  readonly src: number;
  readonly sourceName: string;
  readonly elCount: number;
  readonly elMask: number;
  readonly durMs: number;
  readonly selfDurMs: number;
  readonly looping: boolean;
  readonly loopDelayMs: number;
  readonly mats: readonly string[];
  readonly texs: readonly string[];
  readonly models: readonly string[];
  readonly children: readonly string[];
  readonly parents: readonly string[];
  readonly maps: readonly string[];
  readonly searchBlob: string;
  readonly isCustom?: boolean;
  /** Written or opened by the visitor. */
  readonly isOwn?: boolean;
  readonly overridesStock?: boolean;
}

/** What the stage shows a few times a second. */
export interface EffectTelemetry {
  readonly fps: number;
  readonly particles: number;
  readonly emitters: number;
  readonly decals: number;
  readonly lights: number;
  readonly drawCalls: number;
  /** Time since the play on screen started, and how long a play lasts. */
  readonly playMs: number;
  readonly lengthMs: number;
  readonly seed: number;
  /** Particles alive by element, an index into the elements of the file. */
  readonly byElement: ReadonlyMap<number, number>;
}
