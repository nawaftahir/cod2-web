import { FirstPersonView, type ClientGame } from '@cod2-web/cgame';
import type { CameraPose, DemoMode, DemoViewSource, Engine } from '@cod2-web/engine';
import { ViewWeaponModel, stanceIcon } from '@cod2-web/engine/internal';
import {
  ANIM_TOGGLEBIT,
  CONTENTS_SOLID,
  EntityFlags,
  PmFlags,
  PmType,
  VIEW_HEIGHT_CROUCH,
  VIEW_HEIGHT_PRONE,
  VIEW_HEIGHT_STAND,
  WeaponAnim,
  WeaponState,
  bitSet,
  viewHeightAdjust,
} from '@cod2-web/game';
import { ENTITYNUM_NONE, ET_PLAYER } from '@cod2-web/net';
import { gunNow, lowersAim } from './gunActions';
import { trackAt, trackPoint, type PlayerTrack, type PlayerTracks } from './playerTrack';

type Vec3 = [number, number, number];

export interface Eyes {
  readonly origin: Vec3;
  readonly angles: Vec3;
}

/** A longer step is a jump in time. */
const MAX_STEP_MS = 500;
/** What a player did before a jump still moves the view and the gun, so it is played first. */
const WARM_UP_MS = 1500;
const WARM_UP_STEP_MS = 16;

/** What the stock scripts (character/mp_*.gsc) give with a body, by words in its name. The first that fits. */
const HANDS: readonly (readonly [RegExp, string])[] = [
  [/africa|afrika|desert/, 'viewmodel_hands_british_bare'],
  [/german.*(winter|snow)/, 'viewmodel_hands_german_winter'],
  [/german/, 'viewmodel_hands_german'],
  [/russian/, 'viewmodel_hands_russian'],
  [/british/, 'viewmodel_hands_british'],
];

function handsOf(engine: Engine, game: ClientGame, clientNum: number): string {
  const model = game.clients.get(clientNum)?.modelindex;
  const body = model ? game.modelName(model).toLowerCase() : '';
  const isThere = (name: string) => engine.fs?.exists(`xmodel/${name}`);
  return (
    HANDS.find(([words, name]) => words.test(body) && isThere(name))?.[1] ?? 'viewmodel_hands_cloth'
  );
}

function viewHeight(eFlags: number): number {
  if (eFlags & EntityFlags.Prone) return VIEW_HEIGHT_PRONE;
  return eFlags & EntityFlags.Crouching ? VIEW_HEIGHT_CROUCH : VIEW_HEIGHT_STAND;
}

/**
 * The eyes of a player who did not record the demo. The demo has only what others saw of them,
 * so ammo and recoil are not known and the gun is animated from the events of the player.
 */
export class PlayerSpectator implements DemoViewSource {
  readonly ps: DemoViewSource['ps'];
  readonly fpv: FirstPersonView;
  readonly weaponModel = new ViewWeaponModel();
  zoomingIn = false;
  active = false;
  dead = false;

  private target: number | null = null;
  /** Seen from behind: only their place and stance are used. */
  private isBehind = false;
  private lastTime = -Infinity;
  private frametime = 0;
  /** They were seen since they are watched. */
  private hasView = false;
  private readonly point = trackPoint();
  private aim = 0;
  /** The last animation, when it started, and the bit that tells it from the one before. */
  private anim = WeaponAnim.Idle;
  private animStart = -1;
  private toggle = 0;
  private hands = '';
  /** The gun was still loading, so its animation did not run. */
  private isGunLate = false;
  /** Of the open demo. */
  tracks: PlayerTracks | null = null;
  /** Where the target was last seen, for the time without them in the demo. */
  lastSeen: (() => Eyes | null) | null = null;
  /** Whose guns are in `ps.weapons`. */
  private carried: PlayerTrack | null = null;

  constructor(private readonly engine: Engine) {
    this.ps = structuredClone(engine.player.ps);
    this.fpv = new FirstPersonView(engine.viewMotion.view.dvars);
    this.weaponModel.prepareModel = engine.prepareModel;
  }

  get client(): number {
    return this.target ?? -1;
  }

  get gunDrawn(): boolean {
    if (!this.active || this.dead || !this.engine.viewWeapon.drawGun.bool) return false;
    return this.engine.viewWeapon.gunVisible;
  }

  /** The client to follow, null for the one who recorded. */
  setTarget(client: number | null, isBehind = false): void {
    if (client === this.target && isBehind === this.isBehind) return;
    this.target = client;
    this.isBehind = isBehind;
    this.active = false;
    this.dead = false;
    this.hasView = false;
    this.lastTime = -Infinity;
    if (client === null) this.weaponModel.reset();
  }

  /** The eyes of the target, null while the demo does not show them. */
  get eyes(): Eyes | null {
    if (this.target === null || !this.hasView) return null;
    const { origin, viewAngles, viewHeightCurrent } = this.ps;
    return {
      origin: [origin[0], origin[1], origin[2] + viewHeightCurrent],
      angles: [viewAngles[0], viewAngles[1], 0],
    };
  }

  takeFrametime(): number {
    const time = this.frametime;
    this.frametime = 0;
    return time;
  }

  frame(demo: DemoMode): void {
    const { game, time } = demo;
    const { shownView } = this.engine;
    if (shownView) shownView.gunner = null;
    const recorded = game.snap?.ps.clientNum ?? game.clientNum;
    if (this.target === null || this.target === recorded) {
      this.active = this.hasView = false;
      this.lastTime = -Infinity;
      return;
    }
    const passed = time - this.lastTime;
    const isJump = passed < 0 || passed > MAX_STEP_MS;
    if (isJump) this.hasView = false;
    this.lastTime = time;
    this.frametime = isJump ? 0 : passed;

    const now = game.entities.get(this.target);
    const entity = now?.valid && now.current.eType === ET_PLAYER ? now : null;
    const flags = entity?.current.eFlags ?? 0;
    const track = this.tracks?.players.get(this.target);
    if (track) {
      this.hands = handsOf(this.engine, game, this.target);
      // CG_CalcTurretViewValues: the view of a gunner is at the turret, which turns with it
      const turret =
        entity && flags & EntityFlags.Turret ? entity.current.otherEntityNum : ENTITYNUM_NONE;
      this.ps.viewlockedEntNum = turret;
      if (shownView && turret !== ENTITYNUM_NONE) {
        shownView.gunner = { turret, angles: this.point.angles };
      }
      if (!this.hasView) this.warmUp(track, time);
      const isInDemo = this.advance(track, time, this.frametime);
      const { isJoined, eFlags } = this.point;
      // Some snapshots leave out a player who is just around a corner
      if (isInDemo && (entity || isJoined) && !(eFlags & EntityFlags.NoDraw)) {
        // Its animation starts when it is loaded: play it again up to now
        const isLate = this.ps.weapon > 0 && !this.weaponModel.viewmodel;
        if (this.isGunLate && !isLate) {
          this.warmUp(track, time);
          this.advance(track, time, this.frametime);
        }
        this.isGunLate = isLate;
        this.hasView = true;
        this.active = !this.isBehind;
        // The body is drawn where the camera behind it expects it
        for (let i = 0; entity && i < 3; i++) {
          entity.lerpOrigin[i] = this.point.origin[i];
          entity.lerpAngles[i] = this.point.angles[i];
        }
        if (this.active) this.showGun();
        return;
      }
    }
    // Dead or out of sight: the view stays where they were last seen, never that of who recorded
    this.dead = true;
    if (!this.hasView) this.hasView = this.goToLastSeen();
    this.active = this.hasView && !this.isBehind;
    this.aim = 0;
    this.zoomingIn = false;
    this.ps.pmType = PmType.Dead;
    this.ps.weaponPosFrac = 0;
    // Else it is still the gun of who recorded, with its zoom
    if (this.active) this.engine.viewWeapon.setView(null, 0);
    this.updateGun(0);
  }

  private showGun(): void {
    const { engine, ps } = this;
    engine.viewWeapon.setView(engine.weapons?.get(ps.weapon) ?? null, this.aim);
  }

  /** Plays the time before, so the gun, the steps and the stance are right at once. */
  private warmUp(track: PlayerTrack, time: number): void {
    const { fpv, point, ps, engine } = this;
    fpv.reset();
    this.weaponModel.reset();
    point.run = -1;
    this.animStart = -1;
    for (let t = time - WARM_UP_MS; t < time; t += WARM_UP_STEP_MS) {
      if (!this.advance(track, t, WARM_UP_STEP_MS) || this.isBehind) continue;
      // CG_CalcViewValues and CG_AddViewWeapon keep the sway from frame to frame
      fpv.frametime = WARM_UP_STEP_MS;
      const weapon = engine.weapons?.get(ps.weapon) ?? null;
      const [x, y, z] = ps.origin;
      fpv.calcViewValues(ps, weapon, [x, y, z + ps.viewHeightCurrent], [...ps.viewAngles]);
      fpv.addViewWeapon(ps, weapon);
    }
    this.frametime = WARM_UP_MS % WARM_UP_STEP_MS || WARM_UP_STEP_MS;
  }

  private goToLastSeen(): boolean {
    const eyes = this.lastSeen?.();
    if (!eyes) return false;
    const { ps } = this;
    ps.clientNum = this.client;
    ps.pmFlags = 0;
    ps.eFlags = 0;
    ps.leanf = 0;
    ps.viewHeightTarget = ps.viewHeightCurrent = VIEW_HEIGHT_STAND;
    for (let i = 0; i < 3; i++) {
      ps.origin[i] = eyes.origin[i];
      ps.velocity[i] = 0;
      ps.viewAngles[i] = eyes.angles[i];
    }
    ps.origin[2] -= VIEW_HEIGHT_STAND;
    return true;
  }

  /** All they use in the demo, so a gun is loaded before they take it. */
  private carry(track: PlayerTrack): void {
    if (track === this.carried) return;
    this.carried = track;
    this.ps.weapons.fill(0);
    for (const [, weapon] of track.actions) bitSet(this.ps.weapons, weapon);
  }

  /** Goes on to a time of the demo. False when the demo does not show them then. */
  private advance(track: PlayerTrack, time: number, step: number): boolean {
    const { ps, fpv, point } = this;
    const { run } = point;
    if (!trackAt(track, time, point)) return false;
    const { eFlags, lean } = point;
    const isNew = point.run !== run;
    const isSameGun = !isNew && point.weapon === ps.weapon;
    this.dead = Boolean(eFlags & EntityFlags.Dead);

    const { weapons } = this.engine;
    const weapon = weapons?.get(point.weapon);
    this.carry(track);
    const now = this.dead
      ? null
      : gunNow(track.actions, time, point.weapon, (i) => weapons?.get(i));
    const grenade = now?.offhand ? weapons?.get(now.offhand) : null;
    const isAiming =
      !this.dead &&
      Boolean(weapon?.aimDownSight && eFlags & EntityFlags.AimDownSight) &&
      !(weapon && lowersAim(now, weapon));
    const [up, down] = weapon?.ooPosAnimLength ?? [1, 1];
    const change = isNew ? Infinity : step;
    this.aim = isAiming
      ? Math.min(1, this.aim + change * up)
      : Math.max(0, this.aim - change * down);
    // CG_AddViewWeapon
    if (this.aim === 1) this.zoomingIn = false;
    else if (this.aim === 0) this.zoomingIn = true;

    const stance =
      eFlags & EntityFlags.Prone
        ? PmFlags.Prone
        : eFlags & EntityFlags.Crouching
          ? PmFlags.Crouch
          : 0;
    ps.clientNum = this.client;
    ps.pmType = this.dead ? PmType.Dead : PmType.Normal;
    ps.pmFlags = stance | (isAiming ? PmFlags.Ads : 0) | (grenade ? PmFlags.Frag : 0);
    ps.offHandIndex = now?.offhand ?? 0;
    ps.eFlags = eFlags;
    for (let i = 0; i < 3; i++) {
      ps.origin[i] = point.origin[i];
      ps.velocity[i] = point.velocity[i];
      ps.viewAngles[i] = point.angles[i];
    }
    ps.leanf = lean;
    ps.speed = this.tracks?.speed ?? 0;
    ps.bobCycle = point.steps;
    ps.viewHeightTarget = viewHeight(eFlags);
    if (isNew) {
      ps.viewHeightCurrent = ps.viewHeightTarget;
      ps.viewHeightLerpTime = 0;
    }
    viewHeightAdjust(ps, time, step / 1000);
    ps.weapon = point.weapon;
    ps.weaponPosFrac = this.aim;
    ps.weaponState = now?.state ?? WeaponState.Ready;
    if (this.isBehind) return true;

    // A full clip: the gun must not look empty
    for (const gun of [weapon, grenade]) {
      if (gun && gun.clipIndex in ps.ammoClip) ps.ammoClip[gun.clipIndex] = gun.clipSize || 1;
    }
    fpv.beginFrame(time);
    if (isNew) fpv.respawn();
    for (const [at, event, parm] of track.landings) {
      if (at > time) break;
      if (at > time - step) fpv.entityEvent(event, parm, ps, weapon ?? null, true);
    }
    // The engine never ends the animation of the bolt, it rests in its last pose
    const isBolt = this.anim === WeaponAnim.Rechamber || this.anim === WeaponAnim.AdsRechamber;
    if (!now && !(isBolt && isSameGun)) this.anim = WeaponAnim.Idle;
    let ahead = step;
    if (now && now.start !== this.animStart) {
      this.animStart = now.start;
      this.anim = this.aim > 0.75 ? now.adsAnim : now.anim;
      this.toggle ^= ANIM_TOGGLEBIT;
      ahead = Math.min(ahead, time - now.start);
      // The kick of a shot, not of one from before they were watched
      if (now.state === WeaponState.Firing && time - now.start <= step + 1) {
        fpv.fireWeapon(ps, weapon ?? null, now.start);
      }
    }
    ps.weapAnim = this.anim | this.toggle;
    this.updateGun(ahead);
    return true;
  }

  private updateGun(step: number): void {
    const { engine, ps, dead } = this;
    const { assets, world, weapons } = engine;
    this.weaponModel.update(assets, world, weapons, ps, !dead, dead ? '' : this.hands);
    if (!dead && step > 0) this.weaponModel.animate(step / 1000, false);
  }

  hudState(
    game: ClientGame,
    translate: (reference: string) => string,
    hidden: ReadonlySet<number> | null,
  ): ReturnType<DemoViewSource['hudState']> {
    const { engine, ps } = this;
    if (!this.active || !engine.world) return null;
    const weapon = engine.weapons?.get(ps.weapon);
    const origin: Vec3 = [ps.origin[0], ps.origin[1], ps.origin[2]];
    return {
      health: this.dead ? 0 : 100,
      maxHealth: 100,
      ammoClip: -1,
      ammoStock: -1,
      weaponName: weapon ? engine.weaponDisplayName(weapon.displayName) : '',
      stanceIcon: stanceIcon(ps.pmFlags),
      origin,
      yaw: ps.viewAngles[1],
      northYaw: engine.northYaw,
      friendlies: engine.gameHud.compassMarks(game, game.time, origin),
      objectives: engine.gameHud.compassObjectives(game),
      compassAlpha: 1,
      translate,
      hudEnabled: engine.hudEnable.bool,
      hiddenOwnerDraws: hidden,
    };
  }
}

/** The eyes of a client now: where and which way. Null when the demo does not show them. */
export function eyesOf(demo: DemoMode, client: number): Eyes | null {
  const { ps, entities } = demo.game;
  if (ps?.clientNum === client) {
    const [x, y, z] = ps.origin;
    const height = ps.viewHeightCurrent || VIEW_HEIGHT_STAND;
    return { origin: [x, y, z + height], angles: [ps.viewangles[0], ps.viewangles[1], 0] };
  }
  const entity = entities.get(client);
  if (!entity?.valid || entity.current.eType !== ET_PLAYER) return null;
  const [x, y, z] = entity.lerpOrigin;
  return {
    origin: [x, y, z + viewHeight(entity.current.eFlags)],
    angles: [entity.lerpAngles[0], entity.lerpAngles[1], 0],
  };
}

const BEHIND = 92;
const ABOVE = 24;

/** A camera behind a player that does not go through walls. */
export function poseBehind(engine: Engine, eyes: Eyes, fov: number): CameraPose {
  const [x, y, z] = eyes.origin;
  const pitch = Math.max(-55, Math.min(55, eyes.angles[0] * 0.45 + 10));
  const [p, w] = [pitch, eyes.angles[1]].map((a) => (a * Math.PI) / 180);
  const from: Vec3 = [x, y, z + 6];
  const to: Vec3 = [
    x - Math.cos(p) * Math.cos(w) * BEHIND,
    y - Math.cos(p) * Math.sin(w) * BEHIND,
    z + ABOVE + Math.sin(p) * BEHIND * 0.55,
  ];
  const free = engine.pointTrace(from, to, CONTENTS_SOLID);
  const f = free < 1 ? Math.max(0.18, free - 0.08) : 1;
  const origin = from.map((n, i) => n + (to[i] - n) * f) as Vec3;
  return { origin, angles: [pitch, eyes.angles[1], 0], fov };
}
