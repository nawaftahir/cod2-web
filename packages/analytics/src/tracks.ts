import type { PlayerPosition, Side, Tracks } from './types.js';

export const ROW = 6;
const SAMPLE_MS = 250;
/** A bigger jump between two samples is a respawn, not a run. */
const MAX_STEP = 400;
const MAX_GAP_MS = 1000;

function between(from: PlayerPosition, to: PlayerPosition, f: number): PlayerPosition {
  const turn = ((((to.yaw - from.yaw) % 360) + 540) % 360) - 180;
  return {
    ...from,
    x: from.x + (to.x - from.x) * f,
    y: from.y + (to.y - from.y) * f,
    z: from.z + (to.z - from.z) * f,
    yaw: from.yaw + turn * f,
  };
}

export class TrackRecorder {
  private readonly times: number[] = [];
  private readonly samples: PlayerPosition[][] = [];
  private readonly viewed: number[] = [];

  due(time: number): boolean {
    const last = this.times.at(-1);
    return last === undefined || time - last >= SAMPLE_MS;
  }

  add(time: number, viewed: number, players: readonly PlayerPosition[]): void {
    this.bridge(time, players);
    this.times.push(time);
    this.viewed.push(viewed);
    this.samples.push([...players]);
  }

  /** Some snapshots leave out a player who is just around a corner: the last sample gets who is on both sides of it. */
  private bridge(time: number, players: readonly PlayerPosition[]): void {
    const [before, last] = this.samples.slice(-2);
    if (!last || time - this.times.at(-2)! > MAX_GAP_MS) return;
    for (const to of players) {
      const from = before.find((p) => p.player === to.player);
      if (!from || last.some((p) => p.player === to.player)) continue;
      if (Math.hypot(to.x - from.x, to.y - from.y) > MAX_STEP) continue;
      last.push(between(from, to, 0.5));
    }
  }

  finish(): Tracks {
    const first = [0];
    for (const sample of this.samples) first.push(first.at(-1)! + sample.length);
    return {
      times: Float64Array.from(this.times),
      first: Uint32Array.from(first),
      rows: Float32Array.from(
        this.samples.flat().flatMap((p) => [p.player, p.side, p.x, p.y, p.z, p.yaw]),
      ),
      viewed: Int16Array.from(this.viewed),
    };
  }
}

/** The last sample at or before a time, -1 before the first. */
export function sampleAt(tracks: Tracks, time: number): number {
  let lo = -1;
  let hi = tracks.times.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (tracks.times[mid] <= time) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

function rowsOf(tracks: Tracks, sample: number): PlayerPosition[] {
  const out: PlayerPosition[] = [];
  for (let r = tracks.first[sample]; r < tracks.first[sample + 1]; r++) {
    const [player, side, x, y, z, yaw] = tracks.rows.subarray(r * ROW, (r + 1) * ROW);
    out.push({ player, side: side as Side, x, y, z, yaw });
  }
  return out;
}

/** The last time a player was seen by `time` (`by` -1), or the next time after it (1). Null when there is none. */
export function sighting(
  tracks: Tracks,
  player: number,
  time: number,
  by: 1 | -1,
): (PlayerPosition & { readonly time: number }) | null {
  const now = sampleAt(tracks, time);
  for (let s = by > 0 ? now + 1 : now; s >= 0 && s < tracks.times.length; s += by) {
    for (let r = tracks.first[s]; r < tracks.first[s + 1]; r++) {
      if (tracks.rows[r * ROW] !== player) continue;
      const seen = rowsOf(tracks, s).find((p) => p.player === player);
      return seen ? { ...seen, time: tracks.times[s] } : null;
    }
  }
  return null;
}

/** Everybody the demo shows alive at a time, moved smoothly between the samples. */
export function positionsAt(tracks: Tracks, time: number): PlayerPosition[] {
  const s = sampleAt(tracks, time);
  if (s < 0) return [];
  const now = rowsOf(tracks, s);
  const gap = (tracks.times[s + 1] ?? Infinity) - tracks.times[s];
  if (gap > MAX_GAP_MS) return time - tracks.times[s] > MAX_GAP_MS ? [] : now;
  const next = new Map(rowsOf(tracks, s + 1).map((p) => [p.player, p]));
  const f = (time - tracks.times[s]) / gap;
  return now.map((p) => {
    const to = next.get(p.player);
    if (!to || Math.hypot(to.x - p.x, to.y - p.y) > MAX_STEP) return p;
    return between(p, to, f);
  });
}
