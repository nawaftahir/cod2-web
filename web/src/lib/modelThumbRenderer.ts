import * as THREE from 'three';
import {
  AnimatedModel,
  AssetManager,
  createSceneUniforms,
  GAME_TO_SCENE,
  ModelMaterials,
  sceneToGame,
} from '@cod2-web/renderer';
import type { GameFileSystem } from '@cod2-web/vfs';

let activeGeneration = 0;

export function cancelCustomModelThumbnails(): void {
  activeGeneration++;
}

function nextYield(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function computeModelBounds(model: AnimatedModel): THREE.Box3 {
  const box = new THREE.Box3();
  const v = new THREE.Vector3();
  const seen = new Set<THREE.BufferAttribute | THREE.InterleavedBufferAttribute>();
  model.object.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      const pos = obj.geometry.getAttribute('position');
      if (!pos || seen.has(pos)) return;
      seen.add(pos);
      const step = Math.max(1, Math.floor(pos.count / 2048));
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
      box.set(new THREE.Vector3(-16, -16, -16), new THREE.Vector3(16, 16, 16));
    }
  }
  return box;
}

/**
 * Progressively renders authentic CoD2-shaded 4:3 transparent WebP thumbnails for custom mod XModels
 * using one shared offscreen WebGL context and cached ModelMaterials.
 */
export async function renderCustomModelThumbnails(
  fs: GameFileSystem,
  modelIds: readonly string[],
  onBatch: (updates: Map<string, string>) => void,
): Promise<void> {
  if (typeof document === 'undefined' || modelIds.length === 0) return;

  const gen = ++activeGeneration;
  const width = 320;
  const height = 240;

  let renderer: THREE.WebGLRenderer;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: true,
      preserveDrawingBuffer: true,
      powerPreference: 'low-power',
    });
  } catch {
    return;
  }

  renderer.setPixelRatio(1);
  renderer.setSize(width, height, false);
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.setClearColor(0x000000, 0);

  const scene = new THREE.Scene();
  const worldRoot = new THREE.Group();
  worldRoot.matrixAutoUpdate = false;
  worldRoot.matrix.copy(GAME_TO_SCENE);
  scene.add(worldRoot);

  const camera = new THREE.PerspectiveCamera(38, width / height, 0.25, 16000);
  const uniforms = createSceneUniforms();
  uniforms.sunDirection.value.set(0.55, -0.45, 0.7).normalize();
  uniforms.sunColor.value.set(1.2, 1.15, 1.06);
  uniforms.sunSpecular.value.set(1.05, 1.0, 0.94);
  uniforms.fullbright.value = false;

  const assets = new AssetManager(fs);
  assets.useRenderer(renderer);
  const materials = new ModelMaterials(assets, uniforms);

  const pendingBatch = new Map<string, string>();
  const center = new THREE.Vector3();
  const bSize = new THREE.Vector3();

  const flush = () => {
    if (pendingBatch.size === 0 || gen !== activeGeneration) return;
    onBatch(new Map(pendingBatch));
    pendingBatch.clear();
  };

  const renderOne = async (index: number): Promise<void> => {
    if (gen !== activeGeneration || index >= modelIds.length) return;
    const id = modelIds[index];
    let model: AnimatedModel | null = null;
    try {
      model = await AnimatedModel.create(assets, id, [], { materials, lod: 0 });
      if (gen !== activeGeneration) {
        return;
      }
      if (model) {
        const detailPromises: Promise<unknown>[] = [];
        model.object.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            const mat = obj.material;
            if (mat instanceof THREE.Material) {
              const details: unknown = mat.userData?.details;
              if (details instanceof Promise) detailPromises.push(details);
            }
          }
        });
        if (detailPromises.length > 0) {
          await Promise.race([
            Promise.allSettled(detailPromises),
            new Promise((r) => setTimeout(r, 120)),
          ]);
        }
        if (gen !== activeGeneration) return;

        model.lighting.setGround(0.52, 0.55, 0.6, 1.0);
        worldRoot.add(model.object);
        model.object.updateMatrixWorld(true);

        const bounds = computeModelBounds(model);
        bounds.getCenter(center);
        bounds.getSize(bSize);
        const radius = Math.max(2, bSize.length() * 0.5);
        const fovRad = THREE.MathUtils.degToRad(camera.fov);
        const dist = Math.max(8, (radius / Math.sin(fovRad * 0.5)) * 1.1);

        camera.position.set(center.x + dist * 0.62, center.y + dist * 0.32, center.z + dist * 0.72);
        camera.near = Math.max(0.1, radius * 0.005);
        camera.far = Math.max(4000, dist * 16);
        camera.lookAt(center);
        camera.updateProjectionMatrix();
        camera.updateMatrixWorld(true);

        sceneToGame(camera.position, uniforms.eyePosition.value);
        renderer.clear();
        renderer.render(scene, camera);

        let dataUrl = '';
        try {
          dataUrl = renderer.domElement.toDataURL('image/webp', 0.85);
        } catch {
          dataUrl = renderer.domElement.toDataURL('image/png');
        }
        if (dataUrl) pendingBatch.set(id, dataUrl);
      }
    } catch {
      // Keep placeholder for malformed mod model
    } finally {
      if (model) {
        worldRoot.remove(model.object);
        model.dispose();
      }
    }

    if (pendingBatch.size >= 6) {
      flush();
      await nextYield();
    } else if (index % 3 === 2) {
      await nextYield();
    }
    await renderOne(index + 1);
  };

  try {
    await renderOne(0);
    flush();
  } finally {
    await materials.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
  }
}
