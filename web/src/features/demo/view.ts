import { createSignal } from 'solid-js';
import { DEFAULT_QUALITY, readQuality, type Quality } from './quality';

export type Layout = 'map' | 'both' | '3d';
export type CameraMode = 'eyes' | 'behind' | 'free';
export type Xray = 'off' | 'outline' | 'glow';

/** How the 3D view looks. Kept in the browser. */
export interface Display {
  readonly quality: Quality;
  readonly xray: Xray;
  /** r_gamma */
  readonly brightness: number;
  readonly fov: number;
  /** All that is drawn over the picture, then its parts. */
  readonly hud: boolean;
  readonly crosshair: boolean;
  readonly compass: boolean;
  readonly health: boolean;
  readonly stance: boolean;
  readonly ammo: boolean;
  readonly grenades: boolean;
  readonly killFeed: boolean;
  readonly center: boolean;
  readonly chat: boolean;
  readonly server: boolean;
  readonly hints: boolean;
  readonly fps: boolean;
  readonly gun: boolean;
  readonly names: boolean;
  readonly grenadeTrails: boolean;
  readonly playerTrails: boolean;
  readonly bright: boolean;
}

export const DISPLAY: Display = {
  quality: DEFAULT_QUALITY,
  xray: 'off',
  brightness: 1,
  fov: 80,
  hud: true,
  crosshair: true,
  compass: true,
  health: true,
  stance: true,
  ammo: true,
  grenades: true,
  killFeed: true,
  center: true,
  chat: true,
  server: true,
  hints: true,
  fps: false,
  gun: true,
  names: true,
  grenadeTrails: true,
  playerTrails: false,
  bright: false,
};

const KEY = 'cod2-studio.demo-display';

/** The least and most of the settings with a number. */
export const RANGES = { fov: [1, 160], brightness: [0.5, 3] } as const;
const isInRange = (key: keyof typeof RANGES, value: unknown): value is number =>
  typeof value === 'number' && value >= RANGES[key][0] && value <= RANGES[key][1];

/** Only known names with a value of the right type count: the text may be of an older version. */
export function readDisplay(text: string | null): Display {
  let saved: unknown;
  try {
    saved = JSON.parse(text ?? '{}');
  } catch {
    return DISPLAY;
  }
  if (typeof saved !== 'object' || saved === null) return DISPLAY;
  const entries = Object.entries(saved).filter(([key, value]) => {
    if (key === 'fov' || key === 'brightness') return isInRange(key, value);
    if (key === 'xray') return ['off', 'outline', 'glow'].includes(value);
    return typeof DISPLAY[key as keyof Display] === 'boolean' && typeof value === 'boolean';
  });
  const quality = readQuality('quality' in saved ? saved.quality : null);
  return { ...DISPLAY, ...Object.fromEntries(entries), quality };
}

function savedDisplay(): Display {
  try {
    return readDisplay(localStorage.getItem(KEY));
  } catch {
    return DISPLAY;
  }
}

const [layout, setLayout] = createSignal<Layout>('map');
const [camera, setCamera] = createSignal<CameraMode>('eyes');
const [muted, setMuted] = createSignal(false);
/** The game's scoreboard over the 3D view. */
const [scoreboard, setScoreboard] = createSignal(false);
/** The 3D view has a picture, or an error to read. */
const [is3dReady, setIs3dReady] = createSignal(false);
const [display, setDisplaySignal] = createSignal<Display>(savedDisplay());
export {
  camera,
  display,
  is3dReady,
  layout,
  muted,
  scoreboard,
  setCamera,
  setIs3dReady,
  setLayout,
  setMuted,
  setScoreboard,
};

export function setDisplay(change: Partial<Display>): void {
  setDisplaySignal((old) => {
    const next = { ...old, ...change };
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      // Private window: it lasts until the page closes
    }
    return next;
  });
}

const LAYOUTS: readonly Layout[] = ['map', 'both', '3d'];
const CAMERAS: readonly CameraMode[] = ['eyes', 'behind', 'free'];
const after = <T>(list: readonly T[], value: T) => list[(list.indexOf(value) + 1) % list.length];

export const nextLayout = () => setLayout((value) => after(LAYOUTS, value));
export const nextCamera = () => setCamera((value) => after(CAMERAS, value));

export function toggleFullscreen(box: Element | undefined | null): void {
  if (document.fullscreenElement) void document.exitFullscreen();
  // Refused without a click or key: nothing to do then
  else box?.requestFullscreen().catch(() => undefined);
}
