import { FX_TICK_MS, type FxHandle, type FxSystem } from '@cod2-web/renderer';
import type { FxPose } from './rigs';

/** The part of FxSystem the timeline drives. */
export type FxSim = Pick<FxSystem, 'playEffect' | 'setEffectTransform' | 'simulate' | 'clear'>;

interface Play {
  readonly time: number;
  readonly seed: number;
  readonly pose: FxPose;
}

/** How far back older plays are kept for a replay, on top of the last one. */
const KEEP_MS = 10_000;

/**
 * The plays of one effect over time. FxSystem only runs forward, so going back clears it and simulates the same
 * plays again. Every step is on the FX_TICK_MS grid, which makes a replay match what was seen live.
 */
export class FxTimeline {
  time = 0;
  /** Time between automatic plays, 0 for none. */
  repeatMs = 0;
  /** Set while the emitter moves: its pose at a time. */
  moving: ((timeMs: number) => FxPose) | null = null;

  private plays: Play[] = [];
  /** Handles of the plays started so far, `plays` in the same order. */
  private handles: FxHandle[] = [];

  constructor(
    private readonly sim: FxSim,
    readonly path: string,
    /** Seed and pose of the next automatic play. */
    private readonly nextPlay: () => { seed: number; pose: FxPose },
  ) {}

  /** Start of the last play at or before the current time. */
  get playTime(): number {
    return this.plays.findLast((p) => p.time <= this.time)?.time ?? 0;
  }

  /** Plays that have not started yet. */
  get waiting(): boolean {
    return this.handles.length < this.plays.length;
  }

  /** Starts at its time, or at the next step when that is over. */
  play(pose: FxPose, seed: number, time = this.time): void {
    // In the order of their times: the plays of a burst may still wait
    const at = this.plays.findLastIndex((p) => p.time <= time) + 1;
    this.plays.splice(Math.max(at, this.handles.length), 0, { time, seed, pose });
    while (this.plays.length > 1 && this.handles.length > 0) {
      if (this.plays[0].time >= time - KEEP_MS) break;
      this.plays.shift();
      this.handles.shift();
    }
  }

  clear(): void {
    this.sim.clear();
    this.time = 0;
    this.plays = [];
    this.handles = [];
  }

  /** Runs on to a time. `repeat` false adds no automatic plays. */
  advance(to: number, repeat = true): void {
    const first = Math.floor(this.time / FX_TICK_MS) + 1;
    for (let tick = first; tick * FX_TICK_MS <= to; tick++) this.step(tick * FX_TICK_MS, repeat);
    this.time = to;
  }

  seek(to: number): void {
    const target = Math.max(0, to);
    if (target < this.time) {
      this.plays = this.plays.filter((p) => p.time <= target);
      this.replay(target);
    } else {
      this.advance(target, false);
    }
  }

  /** Simulates the plays again from the first one, for a system that was cleared. */
  replay(to = this.time): void {
    this.sim.clear();
    this.handles = [];
    this.time = Math.min(this.plays[0]?.time ?? to, to);
    this.advance(to, false);
  }

  private step(time: number, repeat: boolean): void {
    if (this.moving) {
      const pose = this.moving(time);
      for (const h of this.handles) {
        this.sim.setEffectTransform(h, pose.origin, pose.forward, pose.up);
      }
    }
    if (repeat && this.repeatMs > 0) {
      // Not before the last step: the interval may just have been made shorter
      const due = Math.max((this.plays.at(-1)?.time ?? 0) + this.repeatMs, time - FX_TICK_MS);
      if (time >= due) {
        const next = this.nextPlay();
        this.play(this.moving?.(due) ?? next.pose, next.seed, due);
      }
    }
    for (let p = this.plays[this.handles.length]; p && p.time <= time;) {
      const { origin, forward, up } = p.pose;
      this.handles.push(this.sim.playEffect(this.path, origin, forward, up, p.time, p.seed));
      p = this.plays[this.handles.length];
    }
    this.sim.simulate(time);
  }
}
