import type { Engine, WorldPassContext } from '@cod2-web/engine';
import { EntityFlags } from '@cod2-web/game';
import { ET_MISSILE, ET_PLAYER } from '@cod2-web/net';
import { GAME_TO_SCENE } from '@cod2-web/renderer';
import * as THREE from 'three';

const POINTS = 160;
/** A jump farther than this is a new life or another grenade. */
const JUMP_UNITS = 260;

interface Trail {
  readonly line: THREE.Line<THREE.BufferGeometry, THREE.LineBasicMaterial>;
  readonly points: Float32Array;
  readonly keepMs: number;
  count: number;
  time: number;
}

/** Lines behind grenades and players in the 3D view. */
export class Trails {
  private readonly scene = new THREE.Scene();
  private readonly root = new THREE.Group();
  private readonly trails = new Map<string, Trail>();
  private lastBreak = -1;
  private lastTime = 0;

  constructor(private readonly colorOf: (client: number) => string) {
    this.root.matrixAutoUpdate = false;
    this.root.matrix.copy(GAME_TO_SCENE);
    this.root.matrixWorldNeedsUpdate = true;
    this.scene.add(this.root);
  }

  private add(id: string, color: string, keepMs: number): Trail {
    const points = new Float32Array(POINTS * 3);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(points, 3));
    const material = new THREE.LineBasicMaterial({ color, transparent: true, depthWrite: false });
    const line = new THREE.Line(geometry, material);
    line.frustumCulled = false;
    this.root.add(line);
    const trail = { line, points, keepMs, count: 0, time: 0 };
    this.trails.set(id, trail);
    return trail;
  }

  private drop(id: string, trail: Trail): void {
    this.root.remove(trail.line);
    trail.line.geometry.dispose();
    trail.line.material.dispose();
    this.trails.delete(id);
  }

  clear(): void {
    for (const [id, trail] of this.trails) this.drop(id, trail);
  }

  private extend(trail: Trail, at: readonly number[], step: number): void {
    const { points } = trail;
    const o = (trail.count - 1) * 3;
    const far = trail.count
      ? Math.hypot(at[0] - points[o], at[1] - points[o + 1], at[2] - points[o + 2])
      : Infinity;
    if (far < step) return;
    if (far > JUMP_UNITS) trail.count = 0;
    if (trail.count === POINTS) {
      points.copyWithin(0, 3);
      trail.count--;
    }
    points.set(at, trail.count * 3);
    trail.count++;
    trail.line.geometry.attributes.position.needsUpdate = true;
    trail.line.geometry.setDrawRange(0, trail.count);
  }

  update(engine: Engine, grenades: boolean, players: boolean): void {
    const { demo } = engine;
    if (!demo || (!grenades && !players)) {
      this.clear();
      return;
    }
    const { game, time } = demo;
    if (game.discontinuity !== this.lastBreak || time < this.lastTime) this.clear();
    this.lastBreak = game.discontinuity;
    this.lastTime = time;

    for (const entity of game.entities.values()) {
      const { eType, eFlags, number, clientNum } = entity.current;
      const isGrenade = grenades && eType === ET_MISSILE;
      const isHidden = eFlags & (EntityFlags.Dead | EntityFlags.NoDraw);
      const isPlayer = players && eType === ET_PLAYER && !isHidden;
      if (!entity.valid || (!isGrenade && !isPlayer)) continue;
      const id = `${eType}:${number}`;
      const [x, y, z] = entity.lerpOrigin;
      const trail =
        this.trails.get(id) ??
        (isGrenade ? this.add(id, '#f3f5f8', 5000) : this.add(id, this.colorOf(clientNum), 3000));
      this.extend(trail, [x, y, isGrenade ? z : z + 18], isGrenade ? 3 : 12);
      trail.time = time;
    }
    for (const [id, trail] of this.trails) {
      const age = (time - trail.time) / trail.keepMs;
      if (age > 1) this.drop(id, trail);
      else trail.line.material.opacity = 0.9 * (1 - age);
    }
  }

  render({ renderer, camera }: WorldPassContext): void {
    if (!this.trails.size) return;
    const { autoClear } = renderer;
    renderer.autoClear = false;
    renderer.render(this.scene, camera);
    renderer.autoClear = autoClear;
  }
}
