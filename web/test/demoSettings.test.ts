import { EV } from '@cod2-web/net';
import { WeaponAnim, WeaponState } from '@cod2-web/game';
import { describe, expect, it } from 'vitest';
import { gunNow, lowersAim, type GunAction } from '../src/features/demo/gunActions';
import { hudPolicy, shownParts } from '../src/features/demo/hudParts';
import {
  DEFAULT_QUALITY,
  PRESETS,
  presetOf,
  qualityCommands,
  readQuality,
} from '../src/features/demo/quality';
import { DISPLAY, readDisplay } from '../src/features/demo/view';

const RIFLE = {
  fireTime: 100,
  rechamberTime: 900,
  reloadTime: 2000,
  reloadEmptyTime: 2500,
  reloadStartTime: 500,
  reloadEndTime: 500,
  raiseTime: 600,
  dropTime: 400,
  meleeTime: 800,
  quickRaiseTime: 200,
  rechamberWhileAds: 0,
  segmentedReload: 0,
  adsReloadTransTime: 300,
};

describe('the gun of a watched player', () => {
  const actions: GunAction[] = [
    [1000, 4, EV.fire_weapon],
    [5000, 4, EV.reload],
  ];

  it('is in the middle of a reload, and done after its time', () => {
    expect(gunNow(actions, 5500, 4, () => RIFLE)).toMatchObject({
      start: 5000,
      left: 1500,
      state: WeaponState.Reloading,
    });
    expect(gunNow(actions, 7000, 4, () => RIFLE)).toBeNull();
    expect(gunNow(actions, 900, 4, () => RIFLE)).toBeNull();
  });

  it('forgets the reload with another weapon in hand', () => {
    expect(gunNow(actions, 5500, 7, () => RIFLE)).toBeNull();
    expect(gunNow(undefined, 5500, 4, () => RIFLE)).toBeNull();
  });

  it('holds a grenade until it is thrown, then takes the gun again', () => {
    const thrown: GunAction[] = [
      [1000, 9, EV.prep_offhand],
      [2000, 9, EV.use_offhand],
    ];
    const at = (time: number) => gunNow(thrown, time, 4, () => RIFLE);
    expect(at(1900)).toMatchObject({ anim: WeaponAnim.HoldFire, offhand: 9 });
    expect(at(2050)).toMatchObject({ anim: WeaponAnim.Attack, offhand: 9 });
    expect(at(2150)).toMatchObject({ start: 2100, anim: WeaponAnim.QuickRaise, offhand: 0 });
    expect(at(2400)).toBeNull();
  });

  it('leaves the sights for a reload until shortly before its end', () => {
    expect(
      lowersAim(
        gunNow(actions, 5500, 4, () => RIFLE),
        RIFLE,
      ),
    ).toBe(true);
    expect(
      lowersAim(
        gunNow(actions, 6900, 4, () => RIFLE),
        RIFLE,
      ),
    ).toBe(false);
    expect(
      lowersAim(
        gunNow(actions, 1050, 4, () => RIFLE),
        RIFLE,
      ),
    ).toBe(false);
    expect(lowersAim(null, RIFLE)).toBe(false);
  });
});

describe('quality settings', () => {
  it('knows its presets, and one changed value is none of them', () => {
    for (const { id, quality } of PRESETS) expect(presetOf(quality)).toBe(id);
    expect(presetOf({ ...DEFAULT_QUALITY, fog: 0 })).toBe('');
  });

  it('keeps saved values of the lists only', () => {
    expect(readQuality({ textures: 3, lights: 99, fog: '1', evil: 1 })).toEqual({
      ...DEFAULT_QUALITY,
      textures: 3,
    });
    // What an older version saved
    expect(readQuality('fast')).toEqual(DEFAULT_QUALITY);
    const saved = JSON.stringify({ quality: { sun: 0 }, fov: 130, brightness: 9, hud: 1 });
    expect(readDisplay(saved)).toEqual({
      ...DISPLAY,
      quality: { ...DEFAULT_QUALITY, sun: 0 },
      fov: 130,
    });
  });

  it('gives the commands of the game', () => {
    expect(qualityCommands({ ...DEFAULT_QUALITY, models: 2 })).toContain(
      'r_lodScale 2; r_lodBias -100',
    );
  });
});

describe('HUD', () => {
  it('hides one part, or all of them under the scoreboard', () => {
    const one = hudPolicy({ ...DISPLAY, stance: false }, false);
    expect([...(one.hiddenOwnerDraws ?? [])]).toEqual([20]);
    expect(one).toMatchObject({ game2D: true, centerPrint: true, hudElemMasks: null });
    const none = hudPolicy(shownParts({ ...DISPLAY, hud: false }), true);
    expect(none).toMatchObject({ game2D: true, centerPrint: false });
    expect(none.hiddenOwnerDraws?.size).toBeGreaterThan(15);
  });
});
