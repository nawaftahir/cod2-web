import {
  AssetManager,
  createSceneUniforms,
  isSkyShader,
  loadWorld,
  setSceneSun,
} from '@cod2-web/renderer';
import type { GameFileSystem } from '@cod2-web/vfs';
import * as THREE from 'three';
import type { MapArea } from './mapImage';

const SIZE = 2048;
/** Above everything a map has. */
const EYE_HEIGHT = 30000;

/** Flat until its own normal and specular maps are there, which is how a material stays here. */
const NEVER = new Promise<null>(() => {});

/** Those maps cannot be seen from above and are half of the download. */
class ColorMaps extends AssetManager {
  override texture(...[name, options]: Parameters<AssetManager['texture']>) {
    return options?.secondary ? NEVER : super.texture(name, options);
  }
}

/**
 * The map from straight above as the game draws it. The roofs are drawn first and what is below
 * `cut` over them, so a house without rooms keeps its roof and the others show their floors.
 */
export async function drawFromAbove(
  fs: GameFileSystem,
  map: string,
  { minX, minY, span }: MapArea,
  cut: number,
): Promise<HTMLCanvasElement> {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  try {
    // From this far the large textures only cost memory
    const assets = new ColorMaps(fs, { picmip: 2, filter: 'trilinear' });
    assets.useRenderer(renderer);
    const uniforms = createSceneUniforms();
    const world = await loadWorld(assets, `maps/mp/${map}.d3dbsp`, uniforms);
    setSceneSun(uniforms, world.sun);
    world.root.traverse((o) => {
      if (o instanceof THREE.Mesh && isSkyShader(o.material)) o.visible = false;
    });
    const scene = new THREE.Scene();
    scene.add(world.root);

    // In the engine x is east, y is up and z is south
    const half = span / 2;
    const camera = new THREE.OrthographicCamera(-half, half, half, -half, 1, EYE_HEIGHT * 2);
    camera.position.set(minX + half, EYE_HEIGHT, -(minY + half));
    camera.up.set(0, 0, -1);
    camera.lookAt(minX + half, 0, -(minY + half));
    uniforms.eyePosition.value.set(minX + half, minY + half, EYE_HEIGHT);

    renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    renderer.setSize(SIZE, SIZE, false);
    // The page's background
    renderer.setClearColor(new THREE.Color(11 / 255, 13 / 255, 16 / 255));
    renderer.autoClear = false;
    renderer.clear();
    renderer.render(scene, camera);
    if (Number.isFinite(cut)) {
      camera.near = EYE_HEIGHT - cut;
      camera.updateProjectionMatrix();
      renderer.clearDepth();
      renderer.render(scene, camera);
    }
    const canvas = document.createElement('canvas');
    canvas.width = SIZE;
    canvas.height = SIZE;
    canvas.getContext('2d')?.drawImage(renderer.domElement, 0, 0);
    world.dispose();
    return canvas;
  } finally {
    renderer.dispose();
    renderer.forceContextLoss();
  }
}
