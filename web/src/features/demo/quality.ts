/** One line of the settings: a list of values like in the game's own graphics menu. */
interface QualitySetting {
  readonly id: string;
  readonly label: string;
  readonly title?: string;
  /** The commands of the game for a value. The rest is set by `engineHost`. */
  readonly command?: (value: number) => string;
  readonly options: readonly (readonly [value: number, label: string])[];
}

const OFF_ON = [
  [0, 'Off'],
  [1, 'On'],
] as const;
const dvar = (name: string) => (value: number) => `${name} ${value}`;

/** In the order of the game's menu, with its names and values. */
export const QUALITY_SETTINGS = [
  {
    id: 'resolution',
    label: 'Resolution',
    title: 'Less is faster and softer. Full is every pixel of your screen',
    options: [
      [0.5, '50%'],
      [0.75, '75%'],
      [1, '100%'],
      [1.25, '125%'],
      [2, 'Full'],
    ],
  },
  {
    id: 'antialias',
    label: 'Antialiasing',
    title: 'Smooth edges',
    options: OFF_ON,
  },
  {
    id: 'textures',
    label: 'Texture resolution',
    options: [
      [3, 'Low'],
      [2, 'Normal'],
      [1, 'High'],
      [0, 'Extra'],
    ],
  },
  {
    id: 'filter',
    label: 'Texture filtering',
    options: [
      [0, 'Bilinear'],
      [1, 'Trilinear'],
      [2, 'Anisotropic'],
    ],
  },
  { id: 'shadows', label: 'Shadows of players', command: dvar('sc_enable'), options: OFF_ON },
  {
    id: 'lights',
    label: 'Dynamic lights',
    command: dvar('r_dlightLimit'),
    options: [
      [0, 'Off'],
      [2, 'Low'],
      [4, 'Normal'],
      [8, 'High'],
    ],
  },
  {
    id: 'models',
    label: 'Model detail',
    command: (scale) => `r_lodScale ${scale}; r_lodBias ${scale === 1 ? 0 : scale * -50}`,
    options: [
      [4, 'Extra low'],
      [2, 'Low'],
      [1, 'Normal'],
    ],
  },
  { id: 'smoke', label: 'Soften smoke edges', command: dvar('r_zFeather'), options: OFF_ON },
  { id: 'glow', label: 'Glow', command: dvar('r_glow'), options: OFF_ON },
  { id: 'haze', label: 'Heat haze', command: dvar('r_distortion'), options: OFF_ON },
  { id: 'sun', label: 'Sun', command: dvar('r_drawSun'), options: OFF_ON },
  { id: 'fog', label: 'Fog', command: dvar('r_fog'), options: OFF_ON },
  { id: 'marks', label: 'Bullet marks', command: dvar('cg_marks'), options: OFF_ON },
  { id: 'brass', label: 'Shells from guns', command: dvar('cg_brass'), options: OFF_ON },
  { id: 'blood', label: 'Blood', command: dvar('cg_blood'), options: OFF_ON },
] as const satisfies readonly QualitySetting[];

export type QualityId = (typeof QUALITY_SETTINGS)[number]['id'];
export type Quality = Readonly<Record<QualityId, number>>;

const HIGH: Quality = {
  resolution: 2,
  antialias: 1,
  textures: 0,
  filter: 2,
  shadows: 1,
  lights: 8,
  models: 1,
  smoke: 1,
  glow: 1,
  haze: 1,
  sun: 1,
  fog: 1,
  marks: 1,
  brass: 1,
  blood: 1,
};
const BALANCED: Quality = { ...HIGH, resolution: 1.25, lights: 4, smoke: 0, glow: 0, haze: 0 };

export const PRESETS = [
  {
    id: 'fast',
    label: 'Fast',
    title: 'For weak computers',
    quality: { ...BALANCED, resolution: 1, shadows: 0, lights: 2, models: 2 },
  },
  { id: 'balanced', label: 'Balanced', title: 'Shadows, without glow', quality: BALANCED },
  { id: 'high', label: 'High', title: 'Everything the game has', quality: HIGH },
] as const satisfies readonly { id: string; label: string; title: string; quality: Quality }[];

export const DEFAULT_QUALITY = BALANCED;

export const presetOf = (quality: Quality): string =>
  PRESETS.find((p) => QUALITY_SETTINGS.every(({ id }) => p.quality[id] === quality[id]))?.id ?? '';

/** Keeps the known settings with a value of their list, the rest is the default. */
export function readQuality(saved: unknown): Quality {
  const values: Partial<Record<string, unknown>> =
    typeof saved === 'object' && saved !== null ? { ...saved } : {};
  const known = QUALITY_SETTINGS.filter(({ id, options }) =>
    options.some(([value]) => value === values[id]),
  );
  return { ...DEFAULT_QUALITY, ...Object.fromEntries(known.map(({ id }) => [id, values[id]])) };
}

export const qualityCommands = (quality: Quality): string[] =>
  QUALITY_SETTINGS.flatMap((s) => ('command' in s ? [s.command(quality[s.id])] : []));
