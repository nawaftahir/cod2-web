import {
  ROW,
  positionsAt,
  sampleAt,
  type Group,
  type MatchReport,
  type PlayerPosition,
} from '@cod2-studio/analytics';
import { project, type MapImage, type Matrix } from './mapImage';

/** Team 1 and 2 through side changes, 0 without teams. Checked for colour blindness. */
export const GROUP_COLORS: Record<Group, string> = { 0: '#a2aab8', 1: '#3b9ddd', 2: '#d9822b' };

const KILL_MS = 5000;
const TRAIL_MS = 5000;
/** The largest cloud of the smoke effect is 200 units (fx/explosions/smoke_grenade.efx). */
const SMOKE_UNITS = 200;
const TEXT = '#f3f5f8';

/** Where the unit square of the map is on the canvas, in CSS pixels. */
export interface View {
  readonly x: number;
  readonly y: number;
  readonly size: number;
}

export interface MapScene {
  readonly report: MatchReport;
  readonly time: number;
  readonly image: MapImage;
  readonly heat: HTMLCanvasElement | null;
  readonly player: number | null;
  readonly names: boolean;
  readonly trails: boolean;
  readonly kills: boolean;
}

type ToScreen = (x: number, y: number) => [number, number];

function toScreen(matrix: Matrix, view: View): ToScreen {
  return (x, y) => {
    const [u, v] = project(matrix, x, y);
    return [view.x + u * view.size, view.y + v * view.size];
  };
}

function label(ctx: CanvasRenderingContext2D, text: string, x: number, y: number): void {
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(11,13,16,0.85)';
  ctx.strokeText(text, x, y);
  ctx.fillStyle = TEXT;
  ctx.fillText(text, x, y);
}

function drawTrails(ctx: CanvasRenderingContext2D, scene: MapScene, at: ToScreen): void {
  const { tracks, players } = scene.report;
  const last = sampleAt(tracks, scene.time);
  const paths = new Map<number, [number, number][]>();
  for (let s = last; s >= 0 && tracks.times[s] > scene.time - TRAIL_MS; s--) {
    for (let r = tracks.first[s]; r < tracks.first[s + 1]; r++) {
      const id = tracks.rows[r * ROW];
      const path = paths.get(id) ?? [];
      const [x, y] = [tracks.rows[r * ROW + 2], tracks.rows[r * ROW + 3]];
      const prev = path.at(-1);
      // A respawn is no path
      if (prev && Math.hypot(prev[0] - x, prev[1] - y) > 400) continue;
      path.push([x, y]);
      paths.set(id, path);
    }
  }
  ctx.lineWidth = 2;
  ctx.lineJoin = 'round';
  for (const [id, path] of paths) {
    ctx.strokeStyle = GROUP_COLORS[players[id]?.group ?? 0];
    ctx.globalAlpha = scene.player === null || scene.player === id ? 0.5 : 0.15;
    ctx.beginPath();
    for (const [x, y] of path) ctx.lineTo(...at(x, y));
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

function drawGrenades(ctx: CanvasRenderingContext2D, scene: MapScene, at: ToScreen, unit: number) {
  const { time } = scene;
  for (const g of scene.report.grenades) {
    if (g.start > time || Math.max(g.smokeEnd, g.end + 600) < time) continue;
    const next = g.path.findIndex((p) => p[0] > time);
    const flown = next < 0 ? g.path : g.path.slice(0, next);
    const [t0, x0, y0] = flown.at(-1) ?? g.path[0];
    const to = next > 0 ? g.path[next] : null;
    const f = to ? (time - t0) / Math.max(1, to[0] - t0) : 0;
    const here = at(x0 + ((to?.[1] ?? x0) - x0) * f, y0 + ((to?.[2] ?? y0) - y0) * f);
    if (time <= g.end) {
      ctx.strokeStyle = g.smoke ? '#a2aab8' : '#f3f5f8';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      for (const [, x, y] of flown) ctx.lineTo(...at(x, y));
      ctx.lineTo(...here);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = ctx.strokeStyle;
      ctx.beginPath();
      ctx.arc(...here, 3, 0, Math.PI * 2);
      ctx.fill();
    } else if (g.smoke) {
      // It grows for about 3 s and thins out at the end
      const grown = Math.min(1, 0.3 + (time - g.end) / 4000);
      const left = Math.min(1, (g.smokeEnd - time) / 8000);
      ctx.fillStyle = `rgba(162,170,184,${0.4 * left})`;
      ctx.beginPath();
      ctx.arc(...here, SMOKE_UNITS * unit * grown, 0, Math.PI * 2);
      ctx.fill();
    } else {
      const age = (time - g.end) / 600;
      ctx.strokeStyle = `rgba(243,245,248,${1 - age})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(...here, 4 + 18 * age, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
}

function drawKills(ctx: CanvasRenderingContext2D, scene: MapScene, at: ToScreen): void {
  for (const k of scene.report.kills) {
    const age = scene.time - k.time;
    if (age < 0 || age > KILL_MS || !k.victimPos) continue;
    ctx.globalAlpha = 1 - age / KILL_MS;
    const [x, y] = at(...k.victimPos);
    if (k.attackerPos && k.attacker !== k.victim) {
      ctx.strokeStyle = GROUP_COLORS[scene.report.players[k.attacker]?.group ?? 0];
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(...at(...k.attackerPos));
      ctx.lineTo(x, y);
      ctx.stroke();
    }
    ctx.strokeStyle = GROUP_COLORS[scene.report.players[k.victim]?.group ?? 0];
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(x - 5, y - 5);
    ctx.lineTo(x + 5, y + 5);
    ctx.moveTo(x + 5, y - 5);
    ctx.lineTo(x - 5, y + 5);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

function drawBomb(ctx: CanvasRenderingContext2D, scene: MapScene, at: ToScreen): void {
  const { time } = scene;
  const round = scene.report.rounds.find((r) => r.start <= time && time <= r.end);
  const plant = round?.bomb.findLast((b) => b.kind === 'plant' && b.time <= time);
  if (!round || !plant?.pos) return;
  const over = round.bomb.find((b) => b.kind !== 'plant' && b.time >= plant.time && b.time <= time);
  const [x, y] = at(...plant.pos);
  ctx.fillStyle = '#0b0d10';
  ctx.strokeStyle = over?.kind === 'defuse' ? '#34d399' : '#f87171';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.rect(x - 7, y - 7, 14, 14);
  ctx.fill();
  ctx.stroke();
  const seconds = Math.floor((time - plant.time) / 1000);
  const text = { defuse: 'defused', explode: 'exploded', plant: '' }[over?.kind ?? 'plant'];
  label(ctx, text || `planted ${seconds} s ago`, x, y + 20);
}

function drawPlayer(
  ctx: CanvasRenderingContext2D,
  scene: MapScene,
  p: PlayerPosition,
  at: ToScreen,
): void {
  const info = scene.report.players[p.player];
  const color = GROUP_COLORS[info?.group ?? 0];
  const isPicked = scene.player === p.player;
  const [x, y] = at(p.x, p.y);
  const yaw = (p.yaw * Math.PI) / 180;
  const [fx, fy] = at(p.x + Math.cos(yaw), p.y + Math.sin(yaw));
  const angle = Math.atan2(fy - y, fx - x);
  ctx.globalAlpha = scene.player === null || isPicked ? 1 : 0.55;

  const look = ctx.createRadialGradient(x, y, 4, x, y, isPicked ? 60 : 38);
  look.addColorStop(0, `${color}88`);
  look.addColorStop(1, `${color}00`);
  ctx.fillStyle = look;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.arc(x, y, isPicked ? 60 : 38, angle - 0.6, angle + 0.6);
  ctx.fill();

  ctx.fillStyle = color;
  ctx.strokeStyle = isPicked ? TEXT : '#0b0d10';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(x, y, isPicked ? 7 : 5.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  if (scene.names || isPicked) label(ctx, info?.name ?? '', x, y - 11);
  ctx.globalAlpha = 1;
}

/** Draws the match at a time. Gives back who is where on the canvas, for clicks. */
export function drawMap(
  ctx: CanvasRenderingContext2D,
  scene: MapScene,
  view: View,
): { readonly player: number; readonly x: number; readonly y: number }[] {
  const at = toScreen(scene.image.matrix, view);
  const unit = Math.hypot(scene.image.matrix[0], scene.image.matrix[1]) * view.size;
  ctx.drawImage(scene.image.canvas, view.x, view.y, view.size, view.size);
  if (scene.heat) ctx.drawImage(scene.heat, view.x, view.y, view.size, view.size);
  ctx.font = '11px "Inter Variable", sans-serif';
  ctx.textAlign = 'center';
  ctx.lineCap = 'round';

  drawGrenades(ctx, scene, at, unit);
  if (scene.trails) drawTrails(ctx, scene, at);
  if (scene.kills) drawKills(ctx, scene, at);
  drawBomb(ctx, scene, at);
  const players = positionsAt(scene.report.tracks, scene.time);
  for (const p of players) drawPlayer(ctx, scene, p, at);
  return players.map((p) => {
    const [x, y] = at(p.x, p.y);
    return { player: p.player, x, y };
  });
}
