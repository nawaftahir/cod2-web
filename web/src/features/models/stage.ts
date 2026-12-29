import * as THREE from 'three';
import type { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GAME_TO_SCENE, type AnimatedModel } from '@cod2-web/renderer';
import type { ResourceTracker } from '../../lib/resourceTracker';
import type { PlayerRefStance } from './types';

function buildRadiantGrid(tracker: ResourceTracker): THREE.LineSegments {
  // True CoD2 Radiant unit grid: 16u minor lines, 64u major lines, spanning +-512u in XZ (Three.js scene ground)
  const extent = 512;
  const step = 16;
  const positions: number[] = [];
  const colors: number[] = [];
  const majorCol = [0.24, 0.3, 0.4];
  const minorCol = [0.11, 0.14, 0.19];
  const axisX = [0.55, 0.22, 0.22];
  const axisY = [0.2, 0.48, 0.28];

  for (let i = -extent; i <= extent; i += step) {
    const isMajor = i % 64 === 0;
    const cZ = i === 0 ? axisY : isMajor ? majorCol : minorCol;
    const cX = i === 0 ? axisX : isMajor ? majorCol : minorCol;

    positions.push(i, 0, -extent, i, 0, extent);
    colors.push(...cZ, ...cZ);

    positions.push(-extent, 0, i, extent, 0, i);
    colors.push(...cX, ...cX);
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  const mat = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.9 });
  return new THREE.LineSegments(tracker.track(geom), tracker.track(mat));
}

function makePlayerHull(
  tracker: ResourceTracker,
  w: number,
  h: number,
  d: number,
  color: number,
): THREE.LineSegments {
  const box = new THREE.BoxGeometry(w, h, d);
  const edges = tracker.track(new THREE.EdgesGeometry(box));
  box.dispose();
  const mat = tracker.track(
    new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.65 }),
  );
  const seg = new THREE.LineSegments(edges, mat);
  seg.position.set(0, h * 0.5, 0);
  seg.visible = false;
  return seg;
}

/** The ground grid and the player hulls next to the model, in scene space. */
export class StudioStage {
  readonly grid: THREE.LineSegments;
  readonly player = new THREE.Group();
  // CoD2 player collision hulls: 30 x 30 units, 72 standing, 48 crouched, 16 prone
  private readonly hulls: Record<Exclude<PlayerRefStance, 'off'>, THREE.LineSegments>;

  constructor(tracker: ResourceTracker) {
    this.grid = buildRadiantGrid(tracker);
    this.hulls = {
      stand: makePlayerHull(tracker, 30, 72, 30, 0xf59e0b),
      crouch: makePlayerHull(tracker, 30, 48, 30, 0x38bdf8),
      prone: makePlayerHull(tracker, 30, 16, 62, 0x34d399),
    };
    this.player.add(...Object.values(this.hulls));
  }

  setStance(stance: PlayerRefStance): void {
    for (const [name, hull] of Object.entries(this.hulls)) hull.visible = name === stance;
  }

  placeGrid(bounds: THREE.Box3): void {
    const center = bounds.getCenter(new THREE.Vector3());
    this.grid.position.set(
      Math.round(center.x / 64) * 64,
      bounds.min.y - 0.05,
      Math.round(center.z / 64) * 64,
    );
  }

  placePlayer(bounds: THREE.Box3): void {
    const center = bounds.getCenter(new THREE.Vector3());
    this.player.position.set(bounds.max.x + 28, bounds.min.y - 0.05, center.z);
  }
}

export function computeSceneBounds(model: AnimatedModel): THREE.Box3 {
  const box = new THREE.Box3();
  const v = new THREE.Vector3();
  const seen = new Set<THREE.BufferAttribute | THREE.InterleavedBufferAttribute>();
  model.object.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      const pos = obj.geometry.getAttribute('position');
      if (!pos || seen.has(pos)) return;
      seen.add(pos);
      const step = Math.max(1, Math.floor(pos.count / 4096));
      for (let i = 0; i < pos.count; i += step) {
        v.fromBufferAttribute(pos, i).applyMatrix4(GAME_TO_SCENE);
        box.expandByPoint(v);
      }
    }
  });
  if (box.isEmpty()) {
    const lo = model.modelMins;
    const hi = model.modelMaxs;
    if (Number.isFinite(lo[0]) && Number.isFinite(hi[0])) {
      for (const x of [lo[0], hi[0]]) {
        for (const y of [lo[1], hi[1]]) {
          for (const z of [lo[2], hi[2]]) {
            box.expandByPoint(v.set(x, y, z).applyMatrix4(GAME_TO_SCENE));
          }
        }
      }
    } else {
      box.set(new THREE.Vector3(-16, 0, -16), new THREE.Vector3(16, 32, 16));
    }
  }
  return box;
}

export function buildBoundsBox(tracker: ResourceTracker, bounds: THREE.Box3): THREE.LineSegments {
  const size = bounds.getSize(new THREE.Vector3());
  const box = new THREE.BoxGeometry(
    Math.max(0.2, size.x),
    Math.max(0.2, size.y),
    Math.max(0.2, size.z),
  );
  const edges = tracker.track(new THREE.EdgesGeometry(box));
  box.dispose();
  const mat = tracker.track(
    new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.7 }),
  );
  const seg = new THREE.LineSegments(edges, mat);
  bounds.getCenter(seg.position);
  return seg;
}

/** Moves the camera so the whole box is in view. */
export function frameCamera(
  camera: THREE.PerspectiveCamera,
  controls: OrbitControls,
  bounds: THREE.Box3,
): void {
  const center = bounds.getCenter(new THREE.Vector3());
  const size = bounds.getSize(new THREE.Vector3());
  const radius = Math.max(4, size.length() * 0.5);
  const fovRad = THREE.MathUtils.degToRad(camera.fov);
  const dist = Math.max(12, (radius / Math.sin(fovRad * 0.5)) * 1.15);

  controls.target.copy(center);
  camera.position.set(center.x + dist * 0.62, center.y + dist * 0.34, center.z + dist * 0.71);
  camera.near = Math.max(0.25, radius * 0.005);
  camera.far = Math.max(4000, dist * 16);
  camera.updateProjectionMatrix();
  controls.minDistance = Math.max(2, radius * 0.2);
  controls.maxDistance = Math.max(600, dist * 6);
  // Snap immediately and flush residual damping velocity without triggering autoRotate
  const { enableDamping, autoRotate } = controls;
  controls.enableDamping = false;
  controls.autoRotate = false;
  try {
    controls.update();
  } finally {
    controls.enableDamping = enableDamping;
    controls.autoRotate = autoRotate;
  }
}
