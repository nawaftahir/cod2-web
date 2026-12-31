import type { HudPolicy } from '@cod2-web/engine';
import { HudOwnerDraw as Draw, HorizontalAlign, VerticalAlign } from '@cod2-web/ui';
import type { Display } from './view';

/** What the HUD menu draws, by the switch that hides it. */
const DRAWN = {
  health: [Draw.PlayerBarHealth, Draw.PlayerBarHealthBack, Draw.PlayerLowHealthOverlay],
  stance: [Draw.PlayerStance],
  ammo: [
    Draw.PlayerAmmoValue,
    Draw.PlayerAmmoBackdrop,
    Draw.PlayerAmmoClipValue,
    Draw.PlayerWeaponName,
    Draw.PlayerWeaponNameBack,
    Draw.PlayerWeaponModeIcon,
  ],
  grenades: [
    Draw.OffhandWeaponIconFrag,
    Draw.OffhandWeaponIconSmoke,
    Draw.OffhandWeaponAmmoFrag,
    Draw.OffhandWeaponAmmoSmoke,
    Draw.OffhandWeaponNameFrag,
    Draw.OffhandWeaponNameSmoke,
  ],
  hints: [Draw.CursorHint, Draw.MantleHint, Draw.HoldBreathHint],
} as const;

const PARTS = ['health', 'stance', 'ammo', 'grenades', 'hints'] as const;

/** The whole screen: whatever the server draws touches it. */
const SCREEN = [
  {
    kind: 'rect',
    x: -640,
    y: -480,
    w: 1920,
    h: 1440,
    horz: HorizontalAlign.Fullscreen,
    vert: VerticalAlign.Fullscreen,
  },
] as const;

/** With the HUD off every part of it is off, also under the scoreboard. */
export const shownParts = (display: Display): Display =>
  display.hud
    ? display
    : {
        ...display,
        crosshair: false,
        compass: false,
        health: false,
        stance: false,
        ammo: false,
        grenades: false,
        killFeed: false,
        center: false,
        chat: false,
        server: false,
        hints: false,
      };

/** What the engine leaves out of the HUD. The parts with a dvar of the game are set in `engineHost`. */
export function hudPolicy(display: Display, isScoreboard: boolean): Partial<HudPolicy> {
  const hidden = PARTS.filter((part) => !display[part]);
  return {
    // The scoreboard is a part of it
    game2D: display.hud || isScoreboard,
    spectatorTexts: false,
    centerPrint: display.center,
    hiddenOwnerDraws: new Set(hidden.flatMap((part) => DRAWN[part])),
    hudElemMasks: display.server ? null : SCREEN,
  };
}
