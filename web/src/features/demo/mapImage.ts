import { ROW, type MapPart, type MatchReport } from '@cod2-studio/analytics';
import { parseRadarFile, radarPoint, radarSize } from '@cod2-web/cgame';
import { parseD3dBsp, type D3dBsp } from '@cod2-web/formats';
import type { GameFileSystem } from '@cod2-web/vfs';
import { useStandIn } from './gameMap';
import { materialPicture } from './killIcons';

/** Game units to the picture's unit square: u = a x + c y + e, v = b x + d y + f. */
export type Matrix = readonly [number, number, number, number, number, number];

export interface MapImage {
  readonly kind: 'radar' | 'above' | 'plan' | 'walked';
  readonly canvas: HTMLCanvasElement;
  readonly matrix: Matrix;
  /** The stock map this is a picture of, when the map itself is missing. */
  readonly standIn?: string;
}

/** A square of the map, `minX`, `minY` and its side in game units, and the highest place a player was. */
export interface MapArea {
  readonly minX: number;
  readonly minY: number;
  readonly span: number;
  readonly top: number;
}

const PLAN_SIZE = 1024;
const WALKED_SIZE = 768;
/** The width of a drawn path, about two players. */
const PATH_UNITS = 90;
/** Roofs are left out: what is this far over the highest player hides the floors. */
const HEAD_ROOM = 72;
const HIDDEN_MATERIAL = /sky|caulk|clip|trigger|nodraw|portal|hint|origin|mantle|ladder/i;

export const project = (m: Matrix, x: number, y: number): [number, number] => [
  m[0] * x + m[2] * y + m[4],
  m[1] * x + m[3] * y + m[5],
];

/** North up, the whole area in the square. */
export const areaMatrix = ({ minX, minY, span }: MapArea): Matrix => [
  1 / span,
  0,
  0,
  -1 / span,
  -minX / span,
  1 + minY / span,
];

/** The first and last row of the positions between two times. */
function rowRange({ tracks }: MatchReport, start: number, end: number): [number, number] {
  const from = tracks.times.findIndex((t) => t >= start);
  if (from < 0) return [0, 0];
  const to = tracks.times.findLastIndex((t) => t <= end) + 1;
  return [tracks.first[from], tracks.first[Math.max(from, to)]];
}

/** Where the players of a part of the demo went, with some room around. */
export function walkedArea(report: MatchReport, part: MapPart): MapArea {
  const { rows } = report.tracks;
  const [from, to] = rowRange(report, part.start, part.end);
  if (from === to) return { minX: -1024, minY: -1024, span: 2048, top: Infinity };
  let [minX, minY, maxX, maxY, top] = [Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (let r = from; r < to; r++) {
    const x = rows[r * ROW + 2];
    const y = rows[r * ROW + 3];
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
    top = Math.max(top, rows[r * ROW + 4]);
  }
  const span = Math.max(maxX - minX, maxY - minY, 512) * 1.12;
  return { minX: (minX + maxX - span) / 2, minY: (minY + maxY - span) / 2, span, top };
}

function newCanvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('This browser cannot draw the map.');
  return [canvas, ctx];
}

/** Without game files: the ground the players walked on looks like the map. */
export function drawWalked(report: MatchReport, part: MapPart, area: MapArea): MapImage {
  const [canvas, ctx] = newCanvas(WALKED_SIZE);
  const matrix = areaMatrix(area);
  const { rows } = report.tracks;
  const [from, to] = rowRange(report, part.start, part.end);
  const size = Math.max(2, (PATH_UNITS / area.span) * WALKED_SIZE);
  ctx.fillStyle = '#262d38';
  ctx.beginPath();
  for (let r = from; r < to; r++) {
    const [u, v] = project(matrix, rows[r * ROW + 2], rows[r * ROW + 3]);
    ctx.moveTo(u * WALKED_SIZE + size / 2, v * WALKED_SIZE);
    ctx.arc(u * WALKED_SIZE, v * WALKED_SIZE, size / 2, 0, Math.PI * 2);
  }
  ctx.fill();
  return { kind: 'walked', canvas, matrix };
}

/** The floors of the map's own file from above, higher ones lighter. */
function drawPlan(bsp: D3dBsp, area: MapArea): MapImage {
  const [canvas, ctx] = newCanvas(PLAN_SIZE);
  const matrix = areaMatrix(area);
  const { position, normal } = bsp.vertices;
  const world = bsp.models[0];
  const end = world ? world.firstSoup + world.soupCount : bsp.triangleSoups.length;
  const triangles: {
    readonly z: number;
    readonly light: number;
    readonly at: readonly number[];
  }[] = [];
  let [low, high] = [Infinity, -Infinity];

  for (const soup of bsp.triangleSoups.slice(world?.firstSoup ?? 0, end)) {
    if (HIDDEN_MATERIAL.test(bsp.materials[soup.material]?.name ?? '')) continue;
    for (let i = soup.firstIndex; i + 2 < soup.firstIndex + soup.indexCount; i += 3) {
      const corners = [0, 1, 2].map((c) => (soup.firstVertex + bsp.indices[i + c]) * 3);
      const mean = (list: ArrayLike<number>) => corners.reduce((n, c) => n + list[c + 2], 0) / 3;
      const up = mean(normal);
      const z = mean(position);
      if (up < 0.2 || z > area.top + HEAD_ROOM) continue;
      const at = corners.flatMap((c) => project(matrix, position[c], position[c + 1]));
      if (at.every((n, k) => k % 2 || n < 0) || at.every((n, k) => k % 2 || n > 1)) continue;
      if (at.every((n, k) => !(k % 2) || n < 0) || at.every((n, k) => !(k % 2) || n > 1)) continue;
      low = Math.min(low, z);
      high = Math.max(high, z);
      triangles.push({ z, light: up, at });
    }
  }
  triangles.sort((a, b) => a.z - b.z);
  for (const { z, light, at } of triangles) {
    const height = (z - low) / Math.max(64, high - low);
    const shade = Math.round(24 + 70 * height * light + 16 * light);
    ctx.fillStyle = `rgb(${shade},${shade + 6},${shade + 16})`;
    ctx.beginPath();
    for (let c = 0; c < 6; c += 2) ctx.lineTo(at[c] * PLAN_SIZE, at[c + 1] * PLAN_SIZE);
    ctx.fill();
  }
  return { kind: 'plan', canvas, matrix };
}

/** The map picture of zPAM and CoD2x with its placement (`maps/mp/<map>.radar`). */
async function loadRadar(fs: GameFileSystem, map: string): Promise<MapImage | null> {
  const text = await fs.tryReadText(`maps/mp/${map}.radar`);
  const radar = text ? parseRadarFile(text) : null;
  const canvas = radar ? await materialPicture(fs, radar.image) : null;
  if (!radar || !canvas) return null;

  const size = radarSize(1);
  const at = (x: number, y: number) =>
    radarPoint({ ...radar, scale: 1, offsetX: 0, offsetY: 0 }, x, y, radar.rotation, size).map(
      (n) => n / size,
    );
  const [o, x, y] = [at(0, 0), at(1000, 0), at(0, 1000)];
  return {
    kind: 'radar',
    canvas,
    matrix: [
      (x[0] - o[0]) / 1000,
      (x[1] - o[1]) / 1000,
      (y[0] - o[0]) / 1000,
      (y[1] - o[1]) / 1000,
      o[0],
      o[1],
    ],
  };
}

/** The last pictures from above, for the way back to a demo or a map. */
const above = new Map<string, MapImage>();
let aboveFiles: GameFileSystem | null = null;
const ABOVE_KEPT = 4;

/**
 * The pictures the game files have of a map, each better than the one before: the floors are there
 * at once, the map as the game draws it takes a few seconds. None when they do not have the map.
 */
export async function* loadMapImages(
  fs: GameFileSystem,
  map: string,
  area: MapArea,
): AsyncGenerator<MapImage> {
  const standIn = useStandIn(fs, map) ?? undefined;
  const radar = await loadRadar(fs, map).catch(() => null);
  if (radar) {
    yield { ...radar, standIn };
    return;
  }
  // An added mod may have another version of the map
  if (fs !== aboveFiles) above.clear();
  aboveFiles = fs;
  const key = JSON.stringify([map, area]);
  const kept = above.get(key);
  if (kept) {
    yield kept;
    return;
  }
  const bytes = await fs.tryRead(`maps/mp/${map}.d3dbsp`);
  if (!bytes) return;
  yield { ...drawPlan(parseD3dBsp(bytes), area), standIn };
  const { drawFromAbove } = await import('./topView');
  const canvas = await drawFromAbove(fs, map, area, area.top + HEAD_ROOM);
  const image: MapImage = { kind: 'above', canvas, matrix: areaMatrix(area), standIn };
  // Mods may have been added while it was drawn
  if (fs === aboveFiles) above.set(key, image);
  for (const old of [...above.keys()].slice(0, -ABOVE_KEPT)) above.delete(old);
  yield image;
}
