import { WeaponAnim, WeaponState, type WeaponDef } from '@cod2-web/game';
import { EV } from '@cod2-web/net';

/** What a player did with a weapon: when (server time), the weapon's number and the game's event. */
export type GunAction = readonly [time: number, weapon: number, event: number];

type LengthKey =
  | 'fireTime'
  | 'rechamberTime'
  | 'raiseTime'
  | 'dropTime'
  | 'meleeTime'
  | 'quickRaiseTime'
  | ReloadKey;
type ReloadKey = 'reloadTime' | 'reloadEmptyTime' | 'reloadStartTime' | 'reloadEndTime';
/** The animation, the one through the sights, the state and how long it takes (a time of the weapon file). */
type GunMove = readonly [anim: WeaponAnim, adsAnim: WeaponAnim, state: WeaponState, key: LengthKey];

const A = WeaponAnim;
const S = WeaponState;
/** What PM_Weapon starts together with each event. */
const MOVES: ReadonlyMap<number, GunMove> = new Map([
  [EV.fire_weapon, [A.Attack, A.AdsAttack, S.Firing, 'fireTime']],
  [EV.fire_weapon_lastshot, [A.AttackLastShot, A.AdsAttackLastShot, S.Firing, 'fireTime']],
  [EV.rechamber_weapon, [A.Rechamber, A.AdsRechamber, S.Rechambering, 'rechamberTime']],
  [EV.reload, [A.Reload, A.Reload, S.Reloading, 'reloadTime']],
  [EV.reload_from_empty, [A.ReloadEmpty, A.ReloadEmpty, S.Reloading, 'reloadEmptyTime']],
  [EV.reload_start, [A.ReloadStart, A.ReloadStart, S.ReloadStart, 'reloadStartTime']],
  [EV.reload_end, [A.ReloadEnd, A.ReloadEnd, S.ReloadEnd, 'reloadEndTime']],
  [EV.raise_weapon, [A.Raise, A.Raise, S.Raising, 'raiseTime']],
  [EV.putaway_weapon, [A.Drop, A.Drop, S.Dropping, 'dropTime']],
  [EV.melee_swipe, [A.MeleeAttack, A.MeleeAttack, S.MeleeInit, 'meleeTime']],
] satisfies [number, GunMove][]);

const OFFHAND = new Set<number>([EV.switch_offhand, EV.prep_offhand, EV.use_offhand]);
const BINOCULARS = new Set<number>([EV.binocular_enter, EV.binocular_exit]);
/** Their parameter is the grenade. */
export const isOffhandEvent = (event: number) => OFFHAND.has(event);
export const isGunEvent = (event: number) =>
  MOVES.has(event) || OFFHAND.has(event) || BINOCULARS.has(event);

/** What the next event ends is forgotten after this, if the demo does not have that event. */
const HOLD_MS = 5000;
/** Time between two snapshots, on a slow server. */
const SNAPSHOT_MS = 50;

export interface GunNow {
  readonly start: number;
  /** Time until it is over. */
  readonly left: number;
  readonly state: WeaponState;
  readonly anim: WeaponAnim;
  readonly adsAnim: WeaponAnim;
  /** The grenade in the other hand, 0 for none. */
  readonly offhand: number;
}

/** What a player does with the weapon in hand (`index`) at a time, null for nothing. */
export function gunNow(
  actions: readonly GunAction[] | undefined,
  time: number,
  index: number,
  weaponOf: (index: number) => Pick<WeaponDef, LengthKey> | null | undefined,
): GunNow | null {
  const [start = 0, ofWeapon = -1, event = -1] = actions?.findLast((a) => a[0] <= time) ?? [];
  const during = (
    from: number,
    length: number,
    [anim, adsAnim, state]: readonly [WeaponAnim, WeaponAnim, WeaponState],
    offhand = 0,
  ): GunNow | null => {
    const left = from + length - time;
    return left > 0 ? { start: from, left, state, anim, adsAnim, offhand } : null;
  };
  // Binocular_State_End: the gun comes back up
  if (event === EV.binocular_exit) {
    return during(start, weaponOf(index)?.quickRaiseTime ?? 0, [
      A.QuickRaise,
      A.QuickRaise,
      S.BinocularsEnd,
    ]);
  }
  // PM_Weapon_OffHand: the gun goes down, the pin, the throw, then the gun comes back up
  if (event === EV.switch_offhand || event === EV.binocular_enter) {
    return during(start, HOLD_MS, [A.QuickDrop, A.QuickDrop, S.OffhandInit]);
  }
  if (event === EV.prep_offhand) {
    return during(start, HOLD_MS, [A.HoldFire, A.HoldFire, S.OffhandHold], ofWeapon);
  }
  if (event === EV.use_offhand) {
    const thrown = weaponOf(ofWeapon)?.fireTime ?? 0;
    return (
      during(start, thrown, [A.Attack, A.Attack, S.Offhand], ofWeapon) ??
      during(start + thrown, weaponOf(index)?.quickRaiseTime ?? 0, [
        A.QuickRaise,
        A.QuickRaise,
        S.OffhandEnd,
      ])
    );
  }
  const move = ofWeapon === index ? MOVES.get(event) : undefined;
  const weapon = weaponOf(index);
  if (!move || !weapon) return null;
  const [anim, adsAnim, state, key] = move;
  // The hands stay down until the next snapshot has the other gun in them
  const length = weapon[key] + (state === S.Dropping ? SNAPSHOT_MS : 0);
  return during(start, length, [anim, adsAnim, state]);
}

type AimRules = Pick<WeaponDef, 'rechamberWhileAds' | 'segmentedReload' | 'adsReloadTransTime'>;

/** PM_UpdateAimDownSightLerp: some work on a gun takes it down from the eye, although aiming is held. */
export function lowersAim(now: GunNow | null, weapon: AimRules): boolean {
  switch (now?.state) {
    case S.Rechambering:
      return !weapon.rechamberWhileAds;
    case S.ReloadStart:
    case S.OffhandInit:
    case S.OffhandHold:
    case S.Offhand:
      return true;
    case S.Reloading:
      return Boolean(weapon.segmentedReload) || now.left > weapon.adsReloadTransTime;
    case S.ReloadEnd:
      return now.left > weapon.adsReloadTransTime;
    default:
      return false;
  }
}
