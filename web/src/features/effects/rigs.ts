import * as THREE from 'three';
import { MarkWorld, type FxTrace, type FxTraceResult } from '@cod2-web/renderer';
import type { EffectAim, EffectRigPreset } from './types';

// All positions here are game space: X forward, Y left, Z up, in game units.

type Vec3 = readonly [number, number, number];

/** A flat test surface: its center and two half edges. It faces u x v. */
export interface RigQuad {
  readonly center: Vec3;
  readonly u: Vec3;
  readonly v: Vec3;
}

/** Where an effect plays: the arguments of playFx. */
export interface FxPose {
  readonly origin: THREE.Vector3;
  readonly forward: THREE.Vector3;
  readonly up: THREE.Vector3;
}

export interface RigConfig {
  readonly quads: readonly RigQuad[];
  /** Emitter origin for each aim. */
  readonly origins: Record<Exclude<EffectAim, 'orbit'>, Vec3>;
  readonly defaultAim: EffectAim;
  /** Direction from the effect to the camera. */
  readonly view: Vec3;
  /** Height of the roof over the rig, for snow and rain. */
  readonly roof: number | null;
}

const FLOOR: RigQuad = { center: [0, 0, 0], u: [768, 0, 0], v: [0, 768, 0] };
const ROOM = 128;
const BOX = 32;

export const RIGS: Record<EffectRigPreset, RigConfig> = {
  floor: {
    quads: [FLOOR],
    origins: { up: [0, 0, 2], forward: [0, 0, 48], down: [0, 0, 96], wall: [0, 0, 48] },
    defaultAim: 'up',
    view: [1, -0.75, 0.6],
    roof: null,
  },
  wall: {
    quads: [FLOOR, { center: [0, 0, 128], u: [0, 256, 0], v: [0, 0, 128] }],
    origins: { up: [48, 0, 2], forward: [1, 0, 56], down: [48, 0, 128], wall: [112, 0, 56] },
    defaultAim: 'forward',
    view: [1, -0.7, 0.35],
    roof: null,
  },
  box: {
    quads: [
      FLOOR,
      { center: [0, 0, 2 * BOX], u: [BOX, 0, 0], v: [0, BOX, 0] },
      { center: [BOX, 0, BOX], u: [0, BOX, 0], v: [0, 0, BOX] },
      { center: [-BOX, 0, BOX], u: [0, -BOX, 0], v: [0, 0, BOX] },
      { center: [0, BOX, BOX], u: [-BOX, 0, 0], v: [0, 0, BOX] },
      { center: [0, -BOX, BOX], u: [BOX, 0, 0], v: [0, 0, BOX] },
    ],
    origins: {
      up: [0, 0, 2 * BOX + 2],
      forward: [BOX + 1, 0, BOX],
      down: [0, 0, 160],
      wall: [BOX + 96, 0, BOX],
    },
    defaultAim: 'up',
    view: [1, -0.75, 0.6],
    roof: null,
  },
  room: {
    quads: [
      { center: [0, 0, 0], u: [ROOM, 0, 0], v: [0, ROOM, 0] },
      { center: [0, 0, ROOM], u: [ROOM, 0, 0], v: [0, -ROOM, 0] },
      { center: [-ROOM, 0, ROOM / 2], u: [0, ROOM, 0], v: [0, 0, ROOM / 2] },
      { center: [ROOM, 0, ROOM / 2], u: [0, -ROOM, 0], v: [0, 0, ROOM / 2] },
      { center: [0, -ROOM, ROOM / 2], u: [-ROOM, 0, 0], v: [0, 0, ROOM / 2] },
      { center: [0, ROOM, ROOM / 2], u: [ROOM, 0, 0], v: [0, 0, ROOM / 2] },
    ],
    origins: { up: [0, 0, 2], forward: [-ROOM + 1, 0, 56], down: [0, 0, 120], wall: [0, 0, 56] },
    defaultAim: 'up',
    view: [1, -0.6, 0.3],
    roof: ROOM,
  },
  air: {
    quads: [],
    origins: { up: [0, 0, 0], forward: [0, 0, 0], down: [0, 0, 0], wall: [0, 0, 0] },
    defaultAim: 'forward',
    view: [0.35, -1, 0.3],
    roof: null,
  },
};

const AIM_AXES: Record<
  Exclude<EffectAim, 'orbit'>,
  { readonly forward: Vec3; readonly up: Vec3 }
> = {
  up: { forward: [0, 0, 1], up: [1, 0, 0] },
  forward: { forward: [1, 0, 0], up: [0, 0, 1] },
  down: { forward: [0, 0, -1], up: [1, 0, 0] },
  wall: { forward: [-1, 0, 0], up: [0, 0, 1] },
};

const ORBIT_RADIUS = 68;
const ORBIT_RAD_PER_MS = 0.00165;

/** The emitter at a time. Only `orbit` moves: a figure 8, a function of time alone so a replay matches. */
export function rigPose(rig: EffectRigPreset, aim: EffectAim, timeMs: number): FxPose {
  if (aim !== 'orbit') {
    const axes = AIM_AXES[aim];
    return {
      origin: new THREE.Vector3(...RIGS[rig].origins[aim]),
      forward: new THREE.Vector3(...axes.forward),
      up: new THREE.Vector3(...axes.up),
    };
  }
  const a = timeMs * ORBIT_RAD_PER_MS;
  const s = Math.sin(a);
  const c = Math.cos(a);
  return {
    origin: new THREE.Vector3(ORBIT_RADIUS * s, ORBIT_RADIUS * s * c, 56 + 14 * Math.sin(2 * a)),
    forward: new THREE.Vector3(
      ORBIT_RADIUS * c,
      ORBIT_RADIUS * (c * c - s * s),
      28 * Math.cos(2 * a),
    ).normalize(),
    up: new THREE.Vector3(0, 0, 1),
  };
}

/** A pose on a surface: the effect points along its normal. */
export function surfacePose(point: THREE.Vector3, normal: THREE.Vector3): FxPose {
  const up = Math.abs(normal.z) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1);
  return { origin: point.clone().addScaledVector(normal, 1), forward: normal.clone(), up };
}

export function quadNormal(quad: RigQuad): THREE.Vector3 {
  return new THREE.Vector3(...quad.u).cross(new THREE.Vector3(...quad.v)).normalize();
}

/** Corners in the order that winds counter clockwise seen from the front. */
export function quadCorners({ center: c, u, v }: RigQuad): number[] {
  const corner = (a: number, b: number) => [0, 1, 2].map((k) => c[k] + a * u[k] + b * v[k]);
  return [...corner(-1, -1), ...corner(1, -1), ...corner(1, 1), ...corner(-1, 1)];
}

/** World collision of a rig: the first front face a segment crosses. */
export function createRigTrace(quads: readonly RigQuad[]): FxTrace {
  const planes = quads.map((q) => {
    const u = new THREE.Vector3(...q.u);
    const v = new THREE.Vector3(...q.v);
    return {
      center: new THREE.Vector3(...q.center),
      normal: quadNormal(q),
      // Scaled so a point inside the quad gives -1..1
      u: u.divideScalar(u.lengthSq()),
      v: v.divideScalar(v.lengthSq()),
    };
  });
  const dir = new THREE.Vector3();
  const rel = new THREE.Vector3();

  return (start, end) => {
    let hit: FxTraceResult | null = null;
    dir.subVectors(end, start);
    for (const p of planes) {
      const facing = dir.dot(p.normal);
      if (facing >= -1e-6) continue;
      const t = rel.subVectors(p.center, start).dot(p.normal) / facing;
      if (t < 0 || t >= (hit?.fraction ?? 1)) continue;
      rel.copy(start).addScaledVector(dir, t).sub(p.center);
      if (Math.abs(rel.dot(p.u)) > 1 || Math.abs(rel.dot(p.v)) > 1) continue;
      hit = { fraction: t, normal: [p.normal.x, p.normal.y, p.normal.z] };
    }
    return hit;
  };
}

const GOLDEN_ANGLE = 2.39996;

/**
 * Poses scattered around one, the first on it, up to `reach` away. Each stays on the surface the
 * pose starts from or points at.
 */
export function scatterPoses(
  pose: FxPose,
  count: number,
  reach: number,
  trace: FxTrace,
): readonly FxPose[] {
  const { origin, forward, up } = pose;
  const side = new THREE.Vector3().crossVectors(forward, up);
  const toward = (from: THREE.Vector3, distance: number) =>
    trace(from, from.clone().addScaledVector(forward, distance))?.fraction ?? -1;
  const isAlike = (at: THREE.Vector3) =>
    trace(origin, at) === null &&
    Math.abs(toward(at, -4) - toward(origin, -4)) < 1e-3 &&
    Math.abs(toward(at, 512) - toward(origin, 512)) < 1e-3;

  return Array.from({ length: count }, (_, i) => {
    const angle = i * GOLDEN_ANGLE;
    let distance = reach * Math.sqrt(i / Math.max(1, count - 1));
    for (; distance > 1; distance /= 2) {
      const at = origin
        .clone()
        .addScaledVector(up, Math.cos(angle) * distance)
        .addScaledVector(side, Math.sin(angle) * distance);
      if (isAlike(at)) return { origin: at, forward, up };
    }
    return pose;
  });
}

/** The rig as world triangles, so decals are clipped to its surfaces as on a map. */
export function createRigMarkWorld(
  quads: readonly RigQuad[],
  lightmap: Record<string, THREE.IUniform>,
): MarkWorld {
  const count = quads.length * 4;
  const indexCount = quads.length * 6;
  const normals = quads.flatMap((q) => {
    const n = quadNormal(q).toArray();
    return [...n, ...n, ...n, ...n];
  });
  return new MarkWorld({
    bsp: {
      vertices: {
        count,
        position: new Float32Array(quads.flatMap(quadCorners)),
        normal: new Float32Array(normals),
        uv: new Float32Array(count * 2),
        lightmapUv: new Float32Array(count * 2).fill(0.5),
        color: new Uint8Array(count * 4).fill(255),
        tangent: new Float32Array(count * 3),
        binormal: new Float32Array(count * 3),
      },
      // The game winds its triangles the other way round
      indices: new Uint16Array(
        quads.flatMap((_, i) => [0, 2, 1, 0, 3, 2].map((corner) => i * 4 + corner)),
      ),
      triangleSoups: [
        {
          material: 0,
          lightmap: 0,
          reflectionProbe: 0,
          firstVertex: 0,
          vertexCount: count,
          firstIndex: 0,
          indexCount,
        },
      ],
      materials: [{ name: 'fx_rig', surfaceFlags: 0, contentFlags: 1 }],
      models: [{ mins: [-768, -768, -16], maxs: [768, 768, 256], firstSoup: 0, soupCount: 1 }],
    },
    lightmapUniforms: () => lightmap,
  });
}
