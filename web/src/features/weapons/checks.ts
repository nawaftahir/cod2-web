import { FIELDS, WORDS } from './fields';
import { weaponType } from './stats';
import { WEAPON_IDENT, flag, float, int, text, weaponText, type WeaponFile } from './weaponFile';

export interface Problem {
  /** error: the weapon does not load, or the server stops. warn: it loads, but not as written. */
  readonly level: 'error' | 'warn';
  readonly field: string | null;
  readonly text: string;
}

/** What the other files say. Anything left out is not checked. */
export interface CheckContext {
  readonly others: readonly { readonly name: string; readonly file: WeaponFile }[];
  readonly exists?: (path: string) => boolean;
  /** Names in mp/playeranimtypes.txt */
  readonly animTypes?: ReadonlySet<string>;
}

const MAX_BYTES = 8192;
const NUMBER = /^\s*[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?\s*$/i;

/** Weapons with the same name in `key` must have the same number in `value`. */
const SHARED: readonly (readonly [key: string, value: string])[] = [
  ['ammoName', 'maxAmmo'],
  ['clipName', 'clipSize'],
  ['sharedAmmoCapName', 'sharedAmmoCap'],
];

function checkText(file: WeaponFile): Problem[] {
  const whole = weaponText(file);
  const out: Problem[] = [];
  const error = (message: string) => out.push({ level: 'error', field: null, text: message });
  if (!whole.startsWith(WEAPON_IDENT)) error(`The file must start with ${WEAPON_IDENT}.`);
  if (whole.length - WEAPON_IDENT.length >= MAX_BYTES) {
    error(`The file is too long: ${whole.length} bytes, the game reads ${MAX_BYTES}.`);
  }
  if (/[";]/.test(whole)) error('The file must not have a " or a ; anywhere.');
  if (/[^\0-\xff]/.test(whole)) error('The file has a letter the game can not store.');
  return out;
}

function checkValues(file: WeaponFile, animTypes?: ReadonlySet<string>): Problem[] {
  const out: Problem[] = [];
  for (const { name, kind } of FIELDS) {
    const value = text(file, name);
    if (value === '' || kind === 'text') continue;
    const words = kind === 'anim' ? animTypes : WORDS[kind];
    if (words) {
      const isKnown = [...words].some((w) => w.toLowerCase() === value.toLowerCase());
      if (!isKnown) {
        out.push({ level: 'error', field: name, text: `"${value}" is not a word the game knows.` });
      }
    } else if (kind === 'anim') {
      continue;
    } else if (!NUMBER.test(value)) {
      const read = kind === 'int' || kind === 'yesno' ? int(file, name) : float(file, name);
      out.push({
        level: 'warn',
        field: name,
        text: `"${value}" is no number. The game reads ${read}.`,
      });
    } else if ((kind === 'int' || kind === 'yesno') && !Number.isInteger(Number(value))) {
      out.push({
        level: 'warn',
        field: name,
        text: `Only whole numbers here. The game reads ${int(file, name)}.`,
      });
    }
  }
  return out;
}

function checkRules(file: WeaponFile, exists?: (path: string) => boolean): Problem[] {
  const out: Problem[] = [];
  const add = (level: Problem['level'], field: string, message: string) =>
    out.push({ level, field, text: message });

  if (float(file, 'enemyCrosshairRange') > 15000) {
    add('error', 'enemyCrosshairRange', 'Must not be more than 15000.');
  }
  const type = weaponType(file);
  if (type === 'projectile') {
    const angle = float(file, 'destabilizationAngleMax');
    if (int(file, 'projectileSpeed') <= 0) add('error', 'projectileSpeed', 'Must be more than 0.');
    if (angle < 0 || angle >= 45) {
      add('error', 'destabilizationAngleMax', 'Must be from 0 to less than 45.');
    }
    for (const name of ['destabilizationBaseTime', 'destabilizationTimeReductionRatio']) {
      if (float(file, name) <= 0) add('error', name, 'Must be more than 0.');
    }
  }
  if (exists && (type === 'bullet' || type === 'projectile')) {
    for (const [name, folder] of [
      ['aiVsAiAccuracyGraph', 'aivsai'],
      ['aiVsPlayerAccuracyGraph', 'aivsplayer'],
    ]) {
      const path = `accuracy/${folder}/${text(file, name)}`;
      if (text(file, name) && !exists(path)) {
        add('error', name, `${path} is missing. The weapon does not load without it.`);
      }
    }
  }
  return out;
}

function checkOthers(file: WeaponFile, others: CheckContext['others']): Problem[] {
  const out: Problem[] = [];
  for (const [key, value] of SHARED) {
    const name = text(file, key).toLowerCase();
    if (!name) continue;
    const clash = others.filter(
      (o) => text(o.file, key).toLowerCase() === name && int(o.file, value) !== int(file, value),
    );
    if (clash.length === 0) continue;
    const list = clash.slice(0, 3).map((o) => `${o.name} (${int(o.file, value)})`);
    const more = clash.length > 3 ? ` and ${clash.length - 3} more` : '';
    out.push({
      level: 'warn',
      field: value,
      text: `Another number than in ${list.join(', ')}${more}, with the same ${key}. The server can stop when both are loaded.`,
    });
  }

  const altName = text(file, 'altWeapon').toLowerCase();
  if (altName) {
    const alt = others.find((o) => o.name.toLowerCase() === altName);
    if (!alt) {
      out.push({ level: 'error', field: 'altWeapon', text: 'There is no weapon with this name.' });
    } else if (
      (text(alt.file, 'weaponSlot') || 'none').toLowerCase() !==
        (text(file, 'weaponSlot') || 'none').toLowerCase() ||
      flag(alt.file, 'slotStackable') !== flag(file, 'slotStackable')
    ) {
      out.push({
        level: 'error',
        field: 'altWeapon',
        text: 'It must have the same weaponSlot and slotStackable as this weapon.',
      });
    }
  }
  return out;
}

/** What the engine would refuse or read in another way, by its own checks when it loads a weapon. */
export function checkWeapon(file: WeaponFile, context: CheckContext): Problem[] {
  const whole = checkText(file);
  if (!weaponText(file).startsWith(WEAPON_IDENT)) return whole;
  return [
    ...whole,
    ...checkValues(file, context.animTypes),
    ...checkRules(file, context.exists),
    ...checkOthers(file, context.others),
  ];
}
