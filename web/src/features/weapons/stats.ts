import { HIT_LOCATIONS } from './fields';
import type { WeaponMode } from './types';
import { flag, float, hasField, int, ms, text, type WeaponFile } from './weaponFile';

/** Health of a player in the stock game types (`self.maxhealth = 100`). */
export const PLAYER_HEALTH = 100;
/** Bullets are traced this far. */
export const BULLET_RANGE = 8192;
/** A turret fires once per server frame at most: 20 frames a second. */
export const SERVER_FRAME_MS = 50;
/** Default of g_speed, units a second. */
export const RUN_SPEED = 190;
/** Default of cg_fov. */
export const DEFAULT_FOV = 80;
export const CLIENT_FPS = [60, 85, 125, 250, 333] as const;

const lower = (file: WeaponFile, name: string, fallback: string) =>
  text(file, name).toLowerCase() || fallback;

export const weaponType = (f: WeaponFile): string => lower(f, 'weaponType', 'bullet');
export const weaponClass = (f: WeaponFile): string => lower(f, 'weaponClass', 'rifle');

const isBullet = (f: WeaponFile) => weaponType(f) === 'bullet';
const isTurret = (f: WeaponFile) => weaponClass(f) === 'turret';
const isThrown = (f: WeaponFile) => weaponType(f) === 'grenade';
const isBinoculars = (f: WeaponFile) => weaponType(f) === 'binoculars';
const explodes = (f: WeaponFile) =>
  (isThrown(f) || weaponType(f) === 'projectile') && int(f, 'explosionInnerDamage') !== 0;
/** Bullet weapons a player holds: turrets have no hip, clip or reload. */
const isHeldGun = (f: WeaponFile) =>
  (isBullet(f) || weaponType(f) === 'projectile') &&
  !isTurret(f) &&
  weaponClass(f) !== 'non-player';

export function damageRanges(f: WeaponFile): { readonly near: number; readonly far: number } {
  const near = float(f, 'maxDamageRange');
  const far = float(f, 'minDamageRange');
  return { near: near <= 0 ? 999999 : near, far: far <= 0 ? Math.fround(999999.12) : far };
}

/** The singleplayer game rounds every sum to 32 bit (`_PC_24` in Com_Frame), a multiplayer server does not. */
const rounded = (value: number, mode: WeaponMode) => (mode === 'sp' ? Math.fround(value) : value);

/** `Bullet_GetDamage`: one bullet or pellet before the hit location, whole numbers. */
export function bulletDamage(f: WeaponFile, distance: number, mode: WeaponMode = 'mp'): number {
  const { near, far } = damageRanges(f);
  const damage = int(f, 'damage');
  const min = int(f, 'minDamage');
  if (near > distance) return damage;
  if (far <= distance) return min;
  const t = Math.fround((distance - near) / (far - near));
  const lerp = rounded(rounded(rounded(1 - t, mode) * damage, mode) + rounded(min * t, mode), mode);
  return Math.trunc(lerp);
}

/** Damage after the hit location, cut to a whole number. Zero or less does nothing at all. */
export function hitDamage(damage: number, multiplier: number, mode: WeaponMode = 'mp'): number {
  return Math.max(0, Math.trunc(rounded(damage * Math.fround(multiplier), mode)));
}

export const pellets = (f: WeaponFile): number =>
  weaponClass(f) === 'spread' ? Math.max(0, int(f, 'shotCount')) : 1;

/** Farthest a bullet hits. Pellets stop where the damage is smallest. */
export const bulletReach = (f: WeaponFile): number =>
  weaponClass(f) === 'spread' ? Math.min(damageRanges(f).far, BULLET_RANGE) : BULLET_RANGE;

/** Shots until a player is dead when every pellet hits, null when it never happens. */
export function shotsToKill(
  f: WeaponFile,
  distance: number,
  multiplier: number,
  mode: WeaponMode = 'mp',
): number | null {
  if (distance > bulletReach(f)) return null;
  const hit = hitDamage(bulletDamage(f, distance, mode), multiplier, mode) * pellets(f);
  return hit > 0 ? Math.ceil(PLAYER_HEALTH / hit) : null;
}

export interface KillRange {
  readonly from: number;
  readonly to: number;
  readonly shots: number | null;
}

/** The distances at which the shots to kill change, in whole units. */
export function killRanges(
  f: WeaponFile,
  multiplier: number,
  mode: WeaponMode = 'mp',
): KillRange[] {
  const reach = Math.floor(bulletReach(f));
  const out: KillRange[] = [];
  let from = 0;
  let shots = shotsToKill(f, 0, multiplier, mode);
  // Only between the two ranges can it change
  const last = Math.min(reach, Math.ceil(damageRanges(f).far));
  for (let d = 1; d <= last; d++) {
    const next = shotsToKill(f, d, multiplier, mode);
    if (next === shots) continue;
    out.push({ from, to: d - 1, shots });
    from = d;
    shots = next;
  }
  out.push({ from, to: reach, shots });
  return out;
}

export interface HitRow {
  readonly label: string;
  readonly multiplier: number;
}

/** Hit locations, a left and right side with the same number in one row. */
export function hitRows(f: WeaponFile): HitRow[] {
  const rows = new Map<string, HitRow>();
  for (const { field, label } of HIT_LOCATIONS) {
    if (field === 'locNone') continue;
    const multiplier = float(f, field);
    const base = label.replace(/^(Right|Left) /, '');
    const name = base === label ? label : base[0].toUpperCase() + base.slice(1);
    const other = rows.get(name);
    if (!other) rows.set(name, { label: name, multiplier });
    else if (other.multiplier !== multiplier) rows.set(label, { label, multiplier });
  }
  return [...rows.values()];
}

/** Time from shot to shot with the button held, or pressed again in time. Null when it does not repeat. */
export function shotInterval(f: WeaponFile): number | null {
  const fire = ms(f, 'fireTime');
  if (!isBullet(f) || fire <= 0) return null;
  if (isTurret(f)) return Math.ceil(fire / SERVER_FRAME_MS) * SERVER_FRAME_MS;
  if (weaponClass(f) === 'non-player') return null;
  return fire + (flag(f, 'boltAction') ? ms(f, 'rechamberTime') : 0);
}

/** The same at a frame rate: each part ends with a whole frame of the player. */
export function shotIntervalAt(f: WeaponFile, fps: number): number | null {
  const interval = shotInterval(f);
  if (interval === null || isTurret(f)) return interval;
  const frame = Math.trunc(1000 / fps);
  const whole = (time: number) => Math.ceil(time / frame) * frame;
  return whole(ms(f, 'fireTime')) + (flag(f, 'boltAction') ? whole(ms(f, 'rechamberTime')) : 0);
}

export const roundsPerMinute = (interval: number | null): number | null =>
  interval === null ? null : 60000 / interval;

/** A turret has none of its own: its hits use the hit locations of the weapon the gunner holds. */
export const hasHitLocations = (f: WeaponFile): boolean => isBullet(f) && !isTurret(f);

function shotsUpClose(f: WeaponFile, mode: WeaponMode): number | null {
  return hasHitLocations(f) ? shotsToKill(f, 0, float(f, 'locTorsoUpper'), mode) : null;
}

/** Time from the first to the killing shot, up close at the upper body. */
export function timeToKill(f: WeaponFile, mode: WeaponMode = 'mp'): number | null {
  const interval = shotInterval(f);
  const shots = shotsUpClose(f, mode);
  // A clip that runs out first makes this a different question
  if (interval === null || shots === null || shots > int(f, 'clipSize')) return null;
  return (shots - 1) * interval;
}

/** Rounds one step of a reload puts in. */
function stepRounds(f: WeaponFile): number {
  const add = int(f, 'reloadAmmoAdd');
  const clip = int(f, 'clipSize');
  return add !== 0 && add < clip ? add : clip;
}

/** Time of a whole reload with `left` rounds in the clip and enough spare ammo, null when it can not be reloaded. */
export function reloadDuration(f: WeaponFile, left: number): number | null {
  const clip = int(f, 'clipSize');
  if (!isHeldGun(f) || flag(f, 'clipOnly') || clip <= 0 || left >= clip) return null;
  const add = int(f, 'reloadAmmoAdd');
  if (flag(f, 'noPartialReload')) {
    const isAllowed = add !== 0 && add < clip ? clip - left >= add : left === 0;
    if (!isAllowed) return null;
  }
  const step = (rounds: number) =>
    ms(f, rounds > 0 || !isBullet(f) ? 'reloadTime' : 'reloadEmptyTime');
  if (!flag(f, 'segmentedReload')) return step(left);

  let total = ms(f, 'reloadStartTime');
  let rounds = left;
  if (total > 0 && ms(f, 'reloadStartAddTime') > 0) {
    rounds += Math.min(int(f, 'reloadStartAdd'), clip - rounds);
  }
  const perStep = stepRounds(f);
  const canGoOn = () =>
    rounds < clip &&
    (!flag(f, 'noPartialReload') || (perStep < clip ? clip - rounds >= perStep : rounds === 0));
  while (perStep > 0 && canGoOn()) {
    total += step(rounds);
    rounds += Math.min(perStep, clip - rounds);
  }
  return total + ms(f, 'reloadEndTime');
}

/** `G_RadiusDamage` for a player in plain sight, before armor of any kind. */
export function blastDamage(f: WeaponFile, distance: number): number {
  const radius = Math.max(1, int(f, 'explosionRadius'));
  const inner = int(f, 'explosionInnerDamage');
  const outer = int(f, 'explosionOuterDamage');
  if (!explodes(f) || distance >= radius) return 0;
  return Math.trunc((inner - outer) * (1 - distance / radius) + outer);
}

/** The distance up to which an explosion kills, null when it never does. */
export function blastKillDistance(f: WeaponFile): number | null {
  if (blastDamage(f, 0) < PLAYER_HEALTH) return null;
  let d = 0;
  while (blastDamage(f, d + 1) >= PLAYER_HEALTH) d++;
  return d;
}

export function moveSpeed(f: WeaponFile): number {
  const scale = float(f, 'moveSpeedScale');
  return RUN_SPEED * (scale > 0 ? scale : 1);
}

type Unit = 'time' | 'units' | 'degrees' | 'speed' | 'rpm' | 'percent' | 'none';

export interface StatDef {
  readonly id: string;
  readonly group: string;
  readonly label: string;
  /** The fields it is made of. */
  readonly fields: readonly string[];
  readonly help: string;
  readonly unit: Unit;
  /** Which one is better for the player who holds the weapon. */
  readonly better?: 'more' | 'less';
  readonly value: (f: WeaponFile, mode: WeaponMode) => number | null;
}

/** A field as it is, when the weapon has it and `when` holds. */
function own(
  read: (f: WeaponFile, name: string) => number,
  name: string,
  when: (f: WeaponFile) => boolean = () => true,
): Pick<StatDef, 'fields' | 'value'> {
  return {
    fields: [name],
    value: (f) => (when(f) && hasField(f, name) ? read(f, name) : null),
  };
}

const canAim = (f: WeaponFile) => flag(f, 'aimDownSight') && !isTurret(f);
const canMelee = (f: WeaponFile) => int(f, 'meleeDamage') > 0 && !isTurret(f);
const hasClip = (f: WeaponFile) => isHeldGun(f) && !flag(f, 'clipOnly');
const isCarried = (f: WeaponFile) => !isTurret(f) && weaponClass(f) !== 'non-player';
const isRocket = (f: WeaponFile) => weaponType(f) === 'projectile';

export const STATS: readonly StatDef[] = [
  {
    id: 'damage',
    group: 'Damage',
    label: 'Damage up close',
    help: 'One bullet or pellet, before the hit location. For grenades and rockets a direct hit',
    unit: 'none',
    better: 'more',
    ...own(int, 'damage', (f) => !isBinoculars(f)),
  },
  {
    id: 'mindamage',
    group: 'Damage',
    label: 'Damage far away',
    help: 'One bullet or pellet, before the hit location',
    unit: 'none',
    better: 'more',
    ...own(int, 'minDamage', (f) => isBullet(f) && damageRanges(f).far <= bulletReach(f)),
  },
  {
    id: 'range',
    group: 'Damage',
    label: 'Full damage up to',
    help: 'From here on the damage falls',
    unit: 'units',
    better: 'more',
    fields: ['maxDamageRange'],
    value: (f) =>
      isBullet(f) && damageRanges(f).near < BULLET_RANGE ? damageRanges(f).near : null,
  },
  {
    id: 'farrange',
    group: 'Damage',
    label: 'Smallest damage from',
    help: 'Pellets of a shotgun do not fly farther than this',
    unit: 'units',
    better: 'more',
    fields: ['minDamageRange'],
    value: (f) => (isBullet(f) && damageRanges(f).far < BULLET_RANGE ? damageRanges(f).far : null),
  },
  {
    id: 'pellets',
    group: 'Damage',
    label: 'Pellets in a shot',
    help: 'Each one does its own damage',
    unit: 'none',
    better: 'more',
    fields: ['shotCount', 'weaponClass'],
    value: (f) => (weaponClass(f) === 'spread' ? pellets(f) : null),
  },
  {
    id: 'shots',
    group: 'Damage',
    label: 'Shots to kill up close',
    help: 'Hits in the upper body of a player with 100 health, all pellets hit',
    unit: 'none',
    better: 'less',
    fields: ['damage', 'locTorsoUpper'],
    value: shotsUpClose,
  },
  {
    id: 'ttk',
    group: 'Damage',
    label: 'Time to kill up close',
    help: 'From the first to the last of those shots, all hit',
    unit: 'time',
    better: 'less',
    fields: ['damage', 'locTorsoUpper', 'fireTime', 'rechamberTime'],
    value: timeToKill,
  },
  {
    id: 'radius',
    group: 'Explosion',
    label: 'Radius',
    help: 'No damage from this distance on',
    unit: 'units',
    better: 'more',
    ...own(int, 'explosionRadius', explodes),
  },
  {
    id: 'inner',
    group: 'Explosion',
    label: 'Damage at the center',
    help: 'Multiplayer: less when only part of the player is in sight, and a tenth of it behind cover near the center. Singleplayer: all of it, or nothing behind cover',
    unit: 'none',
    better: 'more',
    ...own(int, 'explosionInnerDamage', explodes),
  },
  {
    id: 'outer',
    group: 'Explosion',
    label: 'Damage at the edge',
    help: 'Between center and edge it falls in a straight line',
    unit: 'none',
    better: 'more',
    ...own(int, 'explosionOuterDamage', explodes),
  },
  {
    id: 'blastkill',
    group: 'Explosion',
    label: 'Kills up to',
    help: 'Distance at which it takes all 100 health of a player in plain sight',
    unit: 'units',
    better: 'more',
    fields: ['explosionRadius', 'explosionInnerDamage', 'explosionOuterDamage'],
    value: blastKillDistance,
  },
  {
    id: 'fuse',
    group: 'Explosion',
    label: 'Fuse',
    help: 'Starts when the throw begins. Smoke grenades also wait until they lie on the ground',
    unit: 'time',
    ...own(ms, 'fuseTime', isThrown),
  },
  {
    id: 'velocity',
    group: 'Explosion',
    label: 'Speed',
    help: 'Speed forward of the rocket or the thrown grenade',
    unit: 'speed',
    better: 'more',
    ...own(int, 'projectileSpeed', (f) => isRocket(f) || isThrown(f)),
  },
  {
    id: 'stable',
    group: 'Explosion',
    label: 'Flies straight for',
    help: 'After this distance the rocket turns at random',
    unit: 'units',
    better: 'more',
    ...own(int, 'destabilizeDistance', isRocket),
  },
  {
    id: 'rpm',
    group: 'Fire rate',
    label: 'Rounds per minute',
    help: 'With the bolt worked after every shot where there is one. Single shot weapons need a new press in time',
    unit: 'rpm',
    better: 'more',
    fields: ['fireTime', 'rechamberTime', 'boltAction'],
    value: (f) => roundsPerMinute(shotInterval(f)),
  },
  {
    id: 'firetime',
    group: 'Fire rate',
    label: 'Time of a shot',
    help: 'As written in the file',
    unit: 'time',
    better: 'less',
    ...own(ms, 'fireTime', (f) => !isThrown(f) && !isBinoculars(f)),
  },
  {
    id: 'bolt',
    group: 'Fire rate',
    label: 'Time to work the bolt',
    help: 'After every shot',
    unit: 'time',
    better: 'less',
    ...own(ms, 'rechamberTime', (f) => isHeldGun(f) && flag(f, 'boltAction')),
  },
  {
    id: 'clip',
    group: 'Ammo',
    label: 'Clip',
    help: 'Rounds in a full clip',
    unit: 'none',
    better: 'more',
    ...own(int, 'clipSize', (f) => !isTurret(f) && !isBinoculars(f)),
  },
  {
    id: 'startammo',
    group: 'Ammo',
    label: 'Ammo given with it',
    help: 'The clip is filled from it',
    unit: 'none',
    better: 'more',
    ...own(int, 'startAmmo', (f) => !isTurret(f) && !isBinoculars(f)),
  },
  {
    id: 'maxammo',
    group: 'Ammo',
    label: 'Most spare ammo',
    help: 'Shared by all weapons with the same ammoName',
    unit: 'none',
    better: 'more',
    ...own(int, 'maxAmmo', hasClip),
  },
  {
    id: 'reload',
    group: 'Reload',
    label: 'Empty clip',
    help: 'Until the weapon can fire again, with the clip full',
    unit: 'time',
    better: 'less',
    fields: ['reloadEmptyTime', 'reloadTime', 'reloadStartTime', 'reloadEndTime', 'reloadAmmoAdd'],
    value: (f) => reloadDuration(f, 0),
  },
  {
    id: 'reloadpart',
    group: 'Reload',
    label: 'One round missing',
    help: 'Not possible with every weapon',
    unit: 'time',
    better: 'less',
    fields: ['reloadTime', 'reloadStartTime', 'reloadEndTime', 'noPartialReload'],
    value: (f) => (int(f, 'clipSize') > 1 ? reloadDuration(f, int(f, 'clipSize') - 1) : null),
  },
  {
    id: 'reloadadd',
    group: 'Reload',
    label: 'Rounds are in after',
    help: 'Switching the weapon after this keeps them. The time is for one step of the reload',
    unit: 'time',
    better: 'less',
    ...own(ms, 'reloadAddTime', (f) => hasClip(f) && ms(f, 'reloadAddTime') > 0),
  },
  {
    id: 'adsin',
    group: 'Aiming',
    label: 'Time to aim',
    help: '0 in the file means 0.3 seconds',
    unit: 'time',
    better: 'less',
    fields: ['adsTransInTime'],
    value: (f) =>
      canAim(f) ? (ms(f, 'adsTransInTime') > 0 ? ms(f, 'adsTransInTime') : 300) : null,
  },
  {
    id: 'adsout',
    group: 'Aiming',
    label: 'Time to stop aiming',
    help: '0 in the file means 0.5 seconds',
    unit: 'time',
    better: 'less',
    fields: ['adsTransOutTime'],
    value: (f) =>
      canAim(f) ? (ms(f, 'adsTransOutTime') > 0 ? ms(f, 'adsTransOutTime') : 500) : null,
  },
  {
    id: 'fov',
    group: 'Aiming',
    label: 'Field of view when aimed',
    help: `The view is ${DEFAULT_FOV} degrees wide without aiming, if the player did not change cg_fov`,
    unit: 'degrees',
    ...own(float, 'adsZoomFov', canAim),
  },
  {
    id: 'adsspread',
    group: 'Spread',
    label: 'Aimed',
    help: 'Fully aimed. A shot can miss by this angle',
    unit: 'degrees',
    better: 'less',
    ...own(float, 'adsSpread', (f) => isHeldGun(f) && canAim(f)),
  },
  {
    id: 'spread',
    group: 'Spread',
    label: 'Standing, smallest',
    help: 'From the hip after standing still',
    unit: 'degrees',
    better: 'less',
    ...own(float, 'hipSpreadStandMin', isHeldGun),
  },
  {
    id: 'spreadmax',
    group: 'Spread',
    label: 'Standing, largest',
    help: 'From the hip after moving, turning or firing',
    unit: 'degrees',
    better: 'less',
    ...own(float, 'hipSpreadMax', isHeldGun),
  },
  {
    id: 'spreadduck',
    group: 'Spread',
    label: 'Crouched, smallest',
    help: 'From the hip',
    unit: 'degrees',
    better: 'less',
    ...own(float, 'hipSpreadDuckedMin', isHeldGun),
  },
  {
    id: 'spreadprone',
    group: 'Spread',
    label: 'Lying, smallest',
    help: 'From the hip',
    unit: 'degrees',
    better: 'less',
    ...own(float, 'hipSpreadProneMin', isHeldGun),
  },
  {
    id: 'turretspread',
    group: 'Spread',
    label: 'With a player at the turret',
    help: 'Always the same',
    unit: 'degrees',
    better: 'less',
    ...own(float, 'playerSpread', isTurret),
  },
  {
    id: 'speed',
    group: 'Movement',
    label: 'Running speed',
    help: `${RUN_SPEED} units a second (g_speed) times moveSpeedScale. Crouched 65 %, lying 15 %, aiming 40 % of it`,
    unit: 'speed',
    better: 'more',
    fields: ['moveSpeedScale'],
    value: (f) => (isCarried(f) ? moveSpeed(f) : null),
  },
  {
    id: 'raise',
    group: 'Movement',
    label: 'Time to take it out',
    help: 'After the other weapon is away',
    unit: 'time',
    better: 'less',
    ...own(ms, 'raiseTime', (f) => isCarried(f) && !isThrown(f)),
  },
  {
    id: 'drop',
    group: 'Movement',
    label: 'Time to put it away',
    help: 'Before the other weapon comes out',
    unit: 'time',
    better: 'less',
    ...own(ms, 'dropTime', (f) => isCarried(f) && !isThrown(f)),
  },
  {
    id: 'melee',
    group: 'Melee',
    label: 'Melee damage',
    help: '0 to 4 more by chance, then times the hit location',
    unit: 'none',
    better: 'more',
    ...own(int, 'meleeDamage', canMelee),
  },
  {
    id: 'meleetime',
    group: 'Melee',
    label: 'Time of a melee',
    help: 'Until the next one, or until it can fire again',
    unit: 'time',
    better: 'less',
    ...own(ms, 'meleeTime', canMelee),
  },
  {
    id: 'meleedelay',
    group: 'Melee',
    label: 'Hits after',
    help: 'From the press to the hit',
    unit: 'time',
    better: 'less',
    ...own(ms, 'meleeDelay', canMelee),
  },
  {
    id: 'turnh',
    group: 'Turret',
    label: 'Turns sideways',
    help: 'Fastest turn in a second',
    unit: 'degrees',
    better: 'more',
    ...own(float, 'maxHorTurnSpeed', isTurret),
  },
  {
    id: 'turnv',
    group: 'Turret',
    label: 'Turns up and down',
    help: 'Fastest turn in a second',
    unit: 'degrees',
    better: 'more',
    ...own(float, 'maxVertTurnSpeed', isTurret),
  },
  {
    id: 'arc',
    group: 'Turret',
    label: 'Turns left and right by',
    help: 'Both sides together, if the map does not say',
    unit: 'degrees',
    better: 'more',
    fields: ['leftArc', 'rightArc'],
    value: (f) => (isTurret(f) ? float(f, 'leftArc') + float(f, 'rightArc') : null),
  },
];

export const STAT_GROUPS: readonly string[] = [...new Set(STATS.map((s) => s.group))];

export const statById = new Map(STATS.map((s) => [s.id, s]));

const trim = (n: number, digits: number) => String(Number(n.toFixed(digits)));

export function showStat(stat: StatDef, value: number | null): string {
  if (value === null) return '-';
  switch (stat.unit) {
    case 'time':
      return `${trim(value / 1000, 3)} s`;
    case 'units':
      return `${trim(value, 1)} units`;
    case 'degrees':
      return `${trim(value, 2)}°`;
    case 'speed':
      return `${trim(value, 1)} units/s`;
    case 'rpm':
      return trim(value, 0);
    default:
      return trim(value, 2);
  }
}
