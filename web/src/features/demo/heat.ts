import { ROW, type MatchKill, type MatchReport } from '@cod2-studio/analytics';
import { project, type MapImage, type Matrix } from './mapImage';

export type HeatMode = 'off' | 'deaths' | 'kills' | 'time';

const GRID = 192;
/** How far one point spreads, in game units. */
const SPREAD_UNITS = 170;
const MAX_POINTS = 6000;

/** One colour from dark to light: more is lighter. */
const RAMP = [
  [92, 38, 4],
  [180, 83, 9],
  [245, 158, 11],
  [254, 240, 200],
] as const;
export const HEAT_GRADIENT = `linear-gradient(to right, ${RAMP.map((c) => `rgb(${c.join()})`).join()})`;

function rampAt(t: number): number[] {
  const at = t * (RAMP.length - 1);
  const i = Math.min(RAMP.length - 2, Math.floor(at));
  return RAMP[i].map((c, k) => c + (RAMP[i + 1][k] - c) * (at - i));
}

export interface HeatFilter {
  readonly player: number | null;
  readonly start: number;
  readonly end: number;
}

/** The places a heat map counts, as x, y pairs. */
export function heatPoints(
  report: MatchReport,
  kills: readonly MatchKill[],
  mode: HeatMode,
  { player, start, end }: HeatFilter,
): (readonly [number, number])[] {
  if (mode === 'off') return [];
  if (mode !== 'time') {
    return kills.flatMap((k) => {
      const isTheirs = player === null || (mode === 'kills' ? k.attacker : k.victim) === player;
      const isCounted = k.time >= start && k.time <= end && isTheirs;
      const pos = mode === 'kills' ? (k.kind === 'kill' ? k.attackerPos : null) : k.victimPos;
      return isCounted && pos ? [pos] : [];
    });
  }
  const { times, first, rows } = report.tracks;
  const out: [number, number][] = [];
  for (let s = 0; s < times.length; s++) {
    if (times[s] < start || times[s] > end) continue;
    for (let r = first[s]; r < first[s + 1]; r++) {
      if (player === null || rows[r * ROW] === player) {
        out.push([rows[r * ROW + 2], rows[r * ROW + 3]]);
      }
    }
  }
  const step = Math.ceil(out.length / MAX_POINTS);
  return step > 1 ? out.filter((_, i) => i % step === 0) : out;
}

/** How many of the points are near each cell, from 0 to 1. */
function heatGrid(points: readonly (readonly [number, number])[], matrix: Matrix) {
  const grid = new Float32Array(GRID * GRID);
  const spread = Math.max(2, Math.hypot(matrix[0], matrix[1]) * SPREAD_UNITS * GRID);
  const reach = Math.ceil(spread * 1.5);
  for (const [x, y] of points) {
    const [u, v] = project(matrix, x, y);
    const [cx, cy] = [Math.round(u * GRID), Math.round(v * GRID)];
    for (let gy = Math.max(0, cy - reach); gy <= Math.min(GRID - 1, cy + reach); gy++) {
      for (let gx = Math.max(0, cx - reach); gx <= Math.min(GRID - 1, cx + reach); gx++) {
        const d2 = (gx - cx) ** 2 + (gy - cy) ** 2;
        grid[gy * GRID + gx] += Math.exp((-2 * d2) / spread ** 2);
      }
    }
  }
  // The very hottest spots (a spawn) must not hide the rest
  const used = grid.filter((n) => n > 0.05).sort();
  const top = used[Math.floor(used.length * 0.98)] ?? 1;
  return grid.map((n) => Math.min(1, n / top));
}

export function drawHeat(points: readonly (readonly [number, number])[], image: MapImage) {
  if (!points.length) return null;
  const grid = heatGrid(points, image.matrix);
  const pixels = new Uint8ClampedArray(GRID * GRID * 4);
  grid.forEach((n, i) => {
    if (n < 0.04) return;
    pixels.set([...rampAt(n), 60 + 170 * Math.sqrt(n)], i * 4);
  });
  const canvas = document.createElement('canvas');
  canvas.width = GRID;
  canvas.height = GRID;
  canvas.getContext('2d')?.putImageData(new ImageData(pixels, GRID, GRID), 0, 0);
  return canvas;
}
