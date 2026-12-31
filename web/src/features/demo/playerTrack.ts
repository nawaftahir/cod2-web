import type { DemoScanObserver, GameEvent } from '@cod2-web/cgame';
import { EntityFlags, PmType } from '@cod2-web/game';
import { ENTITYNUM_NONE, ET_PLAYER, EV, EV_NAMES, TrType, type EntityState } from '@cod2-web/net';
import { isGunEvent, isOffhandEvent, type GunAction } from './gunActions';

export const TRACKS = 'playerTracks';

/** x, y, z, pitch, yaw (goes on past 180), speed x, y, z, lean */
const ROW = 9;
const PITCH = 3;
const YAW = 4;
const SPEED = 5;
const LEAN = 8;
/** `states`: eFlags has 25 bits, the weapon is in the 7 above. */
const WEAPON_SHIFT = 25;
const FLAGS = 2 ** WEAPON_SHIFT - 1;

/** When (demo time), the event and its parameter. */
export type Landing = readonly [time: number, event: number, parm: number];

/**
 * One player as the server sent them to others (G_PlayerStateToEntityStateExtrapolate), over the
 * whole demo: whole numbers at uneven times, made into a smooth path when the demo is read.
 */
export interface PlayerTrack {
  /** Demo time of each sample. */
  readonly times: Float64Array;
  readonly rows: Float32Array;
  readonly states: Uint32Array;
  /** `bobCycle` */
  readonly steps: Uint8Array;
  /** Another number after every spawn, teleport and gap: nothing is joined over it. */
  readonly runs: Uint16Array;
  readonly actions: readonly GunAction[];
  readonly landings: readonly Landing[];
}

export interface PlayerTracks {
  /** By client number. */
  readonly players: ReadonlyMap<number, PlayerTrack>;
  /** `g_speed` */
  readonly speed: number;
}

export interface TrackPoint {
  readonly origin: [number, number, number];
  readonly angles: [number, number, number];
  readonly velocity: [number, number, number];
  lean: number;
  eFlags: number;
  weapon: number;
  steps: number;
  run: number;
  /** Seen before and after this time. */
  isJoined: boolean;
}

export const trackPoint = (): TrackPoint => ({
  origin: [0, 0, 0],
  angles: [0, 0, 0],
  velocity: [0, 0, 0],
  lean: 0,
  eFlags: 0,
  weapon: 0,
  steps: 0,
  run: -1,
  isJoined: false,
});

/** Not seen for longer: a new run. */
const MAX_GAP_MS = 500;
/** Samples are this close, else the player lags. */
const MAX_SNAPSHOT_MS = 100;
/** Farther from one sample to the next is a spawn: a new round does not always flip the teleport bit. */
const MAX_JUMP = 256;
/** The samples to each side that a delay is averaged over: about a second. */
const DELAY_SAMPLES = 12;
/** A sample is put between the ones this far away, coarse to fine. */
const STRIDES = [8, 4, 2, 1, 1];

const ON_GROUND = 1;
const FOOTSTEP = 2;
const FOOTSTEPS = new Set(EV_NAMES.flatMap((name, i) => (name.startsWith('footstep_') ? [i] : [])));
const LANDINGS = new Set(EV_NAMES.flatMap((name, i) => (name.startsWith('landing_') ? [i] : [])));

/** PM_Footsteps: the part of the full speed, and the pace of the steps at it, also when slowed. */
const PACE = {
  stand: [1, 0.335, 0.305],
  back: [1, 0.36, 0.325],
  crouch: [0.65, 0.34, 0.315],
  prone: [0.15, 0.25, 0.24],
} as const;
const SLOWED = 0.4;
/** PM_CmdScale_Walk: ahead, half to the side, to the side, half back, back. */
const DIRECTION_SPEED = [1, 0.925, 0.85, 0.786, 0.7];
/** Steps per ms and unit of speed on a ladder: free, and slowed. */
const LADDER = [0.45 / 95.25, 0.35 / 38.1] as const;
/** From one footstep to the next. */
const HALF_CYCLE = 128;
/** Of the pace by the formula: measured on players who recorded a demo. */
const USUAL_PACE = 0.8;
const MIN_PACE = 0.5;
const MAX_PACE = 1.2;
const MOVE_THRESHOLD = 10;

const turn = (angle: number) => ((((angle + 180) % 360) + 360) % 360) - 180;

/** Puts each value on the line between its neighbours, as far as its limits allow. */
function smooth(values: Float64Array, low: Float64Array, high: Float64Array, times: Float64Array) {
  const last = values.length - 1;
  for (const stride of STRIDES) {
    for (let i = 1; i < last; i++) {
      const by = Math.min(stride, i, last - i);
      const f = (times[i] - times[i - by]) / (times[i + by] - times[i - by]);
      const middle = values[i - by] + (values[i + by] - values[i - by]) * f;
      values[i] = Math.min(high[i], Math.max(low[i], middle));
    }
  }
}

type Numbers = Float64Array | Float32Array | Uint32Array | Uint16Array | Uint8Array;

function grown<T extends Numbers>(old: T): T {
  const wide = new (old.constructor as new (length: number) => T)(old.length * 2);
  wide.set(old);
  return wide;
}

class Recorder {
  private size = 0;
  /** The player's own time (`commandTime`), and how much later the demo shows it. */
  private times = new Float64Array(256);
  private delays = new Float32Array(256);
  private rows = new Float32Array(256 * ROW);
  private states = new Uint32Array(256);
  private runs = new Uint16Array(256);
  private marks = new Uint8Array(256);
  private seen = -Infinity;
  private trType = -1;
  /** With the number of the sample they came in, in place of the time. */
  private readonly actions: GunAction[] = [];
  private readonly landings: Landing[] = [];

  add(time: number, es: EntityState): void {
    const { pos, apos, eFlags, weapon } = es;
    const hasOwnTime = pos.trType === TrType.TR_LINEAR_STOP;
    const own = hasOwnTime ? pos.trTime : time;
    const last = this.size - 1;
    const before = last < 0 ? 0 : this.states[last];
    const isJoined =
      last >= 0 &&
      time - this.seen <= MAX_GAP_MS &&
      pos.trType === this.trType &&
      own >= this.times[last] &&
      !((eFlags ^ before) & EntityFlags.TeleportBit) &&
      this.isNear(pos.trBase);
    this.seen = time;
    this.trType = pos.trType;
    // Nothing new came from them
    if (isJoined && own === this.times[last]) return;
    const i = this.size++;
    if (i === this.times.length) this.grow();
    this.times[i] = own;
    this.delays[i] = time - own;
    this.rows.set(pos.trBase, i * ROW);
    this.rows[i * ROW + PITCH] = apos.trBase[0];
    this.rows[i * ROW + YAW] = apos.trBase[1];
    if (hasOwnTime) this.rows.set(pos.trDelta, i * ROW + SPEED);
    this.rows[i * ROW + LEAN] = es.leanf;
    this.states[i] = (weapon << WEAPON_SHIFT) | (eFlags & FLAGS);
    this.marks[i] = es.groundEntityNum === ENTITYNUM_NONE ? 0 : ON_GROUND;
    this.runs[i] = last < 0 ? 0 : this.runs[last] + (isJoined ? 0 : 1);
    // What they did before is over
    if (!isJoined) this.actions.push([i, 0, 0]);
    // PM_Weapon_FinishWeaponChange: no event when the hands were empty
    else if (weapon && !(before >>> WEAPON_SHIFT)) this.actions.push([i, weapon, EV.raise_weapon]);
  }

  private isNear([x, y]: readonly number[]): boolean {
    const at = (this.size - 1) * ROW;
    return Math.hypot(x - this.rows[at], y - this.rows[at + 1]) < MAX_JUMP;
  }

  event({ number, parm }: GameEvent, weapon: number): void {
    const i = this.size - 1;
    if (isGunEvent(number)) this.actions.push([i, isOffhandEvent(number) ? parm : weapon, number]);
    else if (LANDINGS.has(number)) this.landings.push([i, number, parm]);
    else if (FOOTSTEPS.has(number)) this.marks[i] |= FOOTSTEP;
  }

  private grow(): void {
    this.times = grown(this.times);
    this.delays = grown(this.delays);
    this.rows = grown(this.rows);
    this.states = grown(this.states);
    this.runs = grown(this.runs);
    this.marks = grown(this.marks);
  }

  finish(speed: number): PlayerTrack {
    const { size, runs, times } = this;
    for (let from = 0, to = 1; from < size; from = to++) {
      while (to < size && runs[to] === runs[from]) to++;
      this.settle(from, to);
    }
    // CG_SetNextSnap: the events of a snapshot play when the one before it is reached
    const timeOf = (i: number) =>
      runs[i - 1] === runs[i] ? Math.max(times[i - 1], times[i] - MAX_SNAPSHOT_MS) : times[i];
    return {
      times: times.slice(0, size),
      rows: this.rows.slice(0, size * ROW),
      states: this.states.slice(0, size),
      runs: runs.slice(0, size),
      steps: this.walk(speed),
      actions: this.actions.map(([i, weapon, event]) => [timeOf(i), weapon, event]),
      landings: this.landings.map(([i, event, parm]) => [timeOf(i), event, parm]),
    };
  }

  /** Puts a run on the time of the demo, and makes the whole numbers real ones again. */
  private settle(from: number, to: number): void {
    const { rows } = this;
    const count = to - from;
    const times = this.times.subarray(from, to);
    const sums = new Float64Array(count + 1);
    for (let i = 0; i < count; i++) sums[i + 1] = sums[i] + this.delays[from + i];
    // The delay jumps from one snapshot to the next, so its average is used
    for (let i = 0; i < count; i++) {
      const by = Math.min(DELAY_SAMPLES, i, count - 1 - i);
      const time = times[i] + (sums[i + by + 1] - sums[i - by]) / (2 * by + 1);
      times[i] = i ? Math.max(time, times[i - 1] + 1) : time;
    }
    const values = new Float64Array(count);
    const low = new Float64Array(count);
    const high = new Float64Array(count);
    for (let part = 0; part <= YAW; part++) {
      let last = 0;
      let turns = 0;
      for (let i = 0; i < count; i++) {
        // The 16 bits of an angle make 159.999 of 160
        let n = Math.round(rows[(from + i) * ROW + part]);
        if (part >= PITCH) n = turn(n);
        if (part === YAW && i && Math.abs(n - last) > 180) turns += Math.sign(last - n) * 360;
        last = n;
        // SnapVector cuts toward zero
        low[i] = turns + (n > 0 ? n : n - 1);
        high[i] = turns + (n < 0 ? n : n + 1);
        values[i] = (low[i] + high[i]) / 2;
      }
      smooth(values, low, high, times);
      for (let i = 0; i < count; i++) rows[(from + i) * ROW + part] = values[i];
    }
  }

  /** PM_Footsteps: how far the steps get until a sample from the one before, null while they stand. */
  private stepsTo(i: number, speed: number): number | null {
    const { rows, marks } = this;
    const at = i * ROW;
    const [x, y, z, lean] = rows.subarray(at + SPEED, at + LEAN + 1);
    const flags = this.states[i];
    const ms = this.times[i] - this.times[i - 1];
    const isProne = flags & EntityFlags.Prone;
    const isSlowed = Boolean(lean || (flags & EntityFlags.AimDownSight && !isProne));
    if (!(marks[i] & ON_GROUND)) {
      const isOnLadder = !(flags >>> WEAPON_SHIFT) && !(flags & EntityFlags.Mantle);
      return isOnLadder ? ms * z * LADDER[isSlowed ? 1 : 0] : 0;
    }
    const pace = Math.hypot(x, y);
    if (pace < 1) return null;
    if (pace < MOVE_THRESHOLD || flags & EntityFlags.Turret) return 0;
    const direction = Math.abs(turn((Math.atan2(y, x) * 180) / Math.PI - rows[at + YAW]));
    const stand = direction > 112.5 ? 'back' : 'stand';
    const [part, free, slowed] =
      PACE[isProne ? 'prone' : flags & EntityFlags.Crouching ? 'crouch' : stand];
    const full =
      speed * part * DIRECTION_SPEED[Math.round(direction / 45)] * (isSlowed ? SLOWED : 1);
    return (ms * pace * (isSlowed ? slowed : free)) / full;
  }

  /**
   * Their steps at every sample. Each command is cut to whole steps, so the real pace depends on the
   * player's frame rate. The footsteps that were heard show it: one comes at 64 and at 192.
   */
  private walk(speed: number): Uint8Array {
    const { size, runs, marks } = this;
    const steps = new Uint8Array(size);
    const moves = new Float32Array(size);
    let pace = USUAL_PACE;
    let now = 0;
    /** The sample of the last footstep, or of the last one standing. */
    let from = 0;
    let isFirst = true;
    const goTo = (to: number) => {
      while (from < to) {
        now = (now + moves[++from] * pace + 256) % 256;
        steps[from] = now;
      }
    };
    let sum = 0;
    for (let i = 0; i < size; i++) {
      const move = i && runs[i] === runs[i - 1] ? this.stepsTo(i, speed) : null;
      if (move === null) {
        goTo(i - 1);
        now = sum = 0;
        from = i;
        isFirst = true;
        continue;
      }
      moves[i] = move;
      sum += move;
      if (!(marks[i] & FOOTSTEP)) continue;
      const heard = (isFirst ? HALF_CYCLE / 2 : HALF_CYCLE) / sum;
      if (heard > MIN_PACE && heard < MAX_PACE) pace = heard;
      goTo(i);
      sum = 0;
      isFirst = false;
    }
    goTo(size - 1);
    return steps;
  }
}

/** Collects the path of every player, while the demo is read. */
export function createTrackObserver(): DemoScanObserver<PlayerTracks> {
  const players = new Map<number, Recorder>();
  let speed = 190;
  return {
    name: TRACKS,
    snapshot(time, _game, entities, ps, _isNew, _timeline, _commands, events) {
      if (ps.pm_type === PmType.Normal && ps.speed > 0) speed = ps.speed;
      // A killcam shows where they were some seconds ago
      if (ps.deltaTime) return;
      for (const es of entities) {
        if (es.eType !== ET_PLAYER) continue;
        let player = players.get(es.clientNum);
        if (!player) players.set(es.clientNum, (player = new Recorder()));
        player.add(time, es);
      }
      for (const event of events) {
        const { entity } = event;
        if (entity?.eType === ET_PLAYER) players.get(entity.clientNum)?.event(event, entity.weapon);
      }
    },
    finish: () => ({
      players: new Map([...players].map(([client, player]) => [client, player.finish(speed)])),
      speed,
    }),
  };
}

/** The last sample at or before a time, -1 before the first. */
function sampleAt(times: Float64Array, time: number): number {
  let lo = -1;
  let hi = times.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (times[mid] <= time) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** Where they are at a time of the demo. False when the demo does not show them then. */
export function trackAt(track: PlayerTrack, time: number, out: TrackPoint): boolean {
  const { times, rows, states, steps, runs } = track;
  let i = sampleAt(times, time);
  const isJoined = runs[i + 1] === runs[i];
  if (!isJoined) {
    // CG_ResetEntity: before a spawn the new place is taken already
    if (times[i + 1] - time <= MAX_GAP_MS) i++;
    else if (i < 0 || time - times[i] > MAX_GAP_MS) return false;
  }
  const next = isJoined ? i + 1 : i;
  // A player who lags stands still until something comes from them
  const isLag = times[next] - times[i] > MAX_GAP_MS;
  const start = isLag ? times[next] - MAX_SNAPSHOT_MS : times[i];
  const f = isJoined ? Math.max(0, (time - start) / (times[next] - start)) : 0;
  const at = (part: number) => {
    const from = rows[i * ROW + part];
    return from + (rows[next * ROW + part] - from) * f;
  };
  for (let k = 0; k < 3; k++) {
    out.origin[k] = at(k);
    out.velocity[k] = at(SPEED + k);
  }
  out.angles[0] = at(PITCH);
  out.angles[1] = turn(at(YAW));
  out.lean = at(LEAN);
  // CG_InterpolatePlayerState: what cannot be between is the next one's
  const state = states[times[next] - time > MAX_SNAPSHOT_MS ? i : next];
  out.eFlags = state & FLAGS;
  out.weapon = state >>> WEAPON_SHIFT;
  const step = steps[next] ? (steps[next] - steps[i] + 256) % 256 : 0;
  // On a ladder they also go back
  out.steps = Math.trunc(steps[i] + (step > 128 ? step - 256 : step) * f + 256) % 256;
  out.run = runs[i];
  out.isJoined = isJoined;
  return true;
}
