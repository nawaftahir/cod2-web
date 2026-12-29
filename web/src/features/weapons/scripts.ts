import { flag, int, text } from './weaponFile';
import { weaponClass, weaponType } from './stats';
import type { Weapon } from './types';

export interface ScriptLine {
  readonly code: string;
  readonly help: string;
}

/** Script lines that fit the weapon, with functions of the engine used the way the stock scripts use them. */
export function scriptLines(weapon: Weapon): ScriptLine[] {
  const { name, file } = weapon;
  const who = weapon.mode === 'mp' ? 'self' : 'level.player';

  if (weaponClass(file) === 'turret') {
    const map = text(file, 'worldModel').toLowerCase();
    return [
      {
        code: `precacheTurret("${name}");`,
        help: 'Once at the start of the map, before any wait',
      },
      {
        code: `turret = spawnTurret("misc_turret", origin, "${name}");`,
        help: 'Puts it at origin. Set origin first',
      },
      ...(map
        ? [{ code: `turret setModel("${map}");`, help: 'The model must be precached as well' }]
        : []),
    ];
  }

  const lines: ScriptLine[] = [
    { code: `precacheItem("${name}");`, help: 'Once at the start of the map, before any wait' },
  ];
  if (weaponClass(file) === 'non-player') return lines;

  const takesSlot = text(file, 'weaponSlot').toLowerCase().startsWith('primary');
  lines.push({
    code: `${who} giveWeapon("${name}");`,
    help: takesSlot
      ? 'With its start ammo. An error when both weapon slots are taken'
      : 'With its start ammo. Needs no weapon slot',
  });

  if (weaponType(file) === 'grenade') {
    lines.push({
      code: `${who} setWeaponClipAmmo("${name}", ${Math.max(1, int(file, 'clipSize'))});`,
      help: 'How many of them',
    });
    if (text(file, 'offhandClass') && text(file, 'offhandClass').toLowerCase() !== 'none') {
      lines.push({
        code: `${who} switchToOffhand("${name}");`,
        help: 'Picks it for the grenade button',
      });
    }
  } else if (weaponType(file) !== 'binoculars') {
    if (!flag(file, 'clipOnly')) {
      lines.push({ code: `${who} giveMaxAmmo("${name}");`, help: 'Fills the spare ammo' });
    }
    // Singleplayer has no such function
    if (weapon.mode === 'mp') {
      lines.push({
        code: `self setSpawnWeapon("${name}");`,
        help: 'In the hands right after spawning. Give it first',
      });
    }
    if (takesSlot) {
      lines.push(
        {
          code: `${who} setWeaponSlotWeapon("primary", "${name}");`,
          help: 'Puts it in a slot. The other one is "primaryb"',
        },
        {
          code: `${who} setWeaponSlotAmmo("primary", ${int(file, 'maxAmmo')});`,
          help: 'Spare ammo of that slot. Too much is cut to the most allowed',
        },
        {
          code: `${who} setWeaponSlotClipAmmo("primary", ${int(file, 'clipSize')});`,
          help: 'Rounds in the clip of that slot',
        },
      );
    }
    lines.push({ code: `${who} switchToWeapon("${name}");`, help: 'Takes it in the hands' });
  }
  lines.push({ code: `${who} takeWeapon("${name}");`, help: 'Takes it away' });
  return lines;
}
