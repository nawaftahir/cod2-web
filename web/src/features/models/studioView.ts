import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  createSceneUniforms,
  GAME_TO_SCENE,
  sceneToGame,
  type SceneUniforms,
} from '@cod2-web/renderer';
import { ResourceTracker } from '../../lib/resourceTracker';
import { frameCamera, StudioStage } from './stage';

const CLEAR_COLOR = 0x0b0e14;

export interface FrameHooks {
  /** `dt` is in seconds. */
  readonly beforeRender: (dt: number) => void;
  /** The camera matrices are the ones of the drawn frame. */
  readonly afterRender: () => void;
  /** True while something moves by itself. */
  readonly isMoving: () => boolean;
}

/** The canvas, camera and stage. Draws a frame when asked, and goes on while something moves. */
export class StudioView {
  readonly canvas = document.createElement('canvas');
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(45, 1, 0.5, 12000);
  /** Game space. */
  readonly worldRoot = new THREE.Group();
  readonly uniforms: SceneUniforms = createSceneUniforms();
  readonly stage: StudioStage;
  width = 1;
  height = 1;
  disposed = false;

  private readonly controls: OrbitControls;
  private readonly tracker = new ResourceTracker();
  private wrap: HTMLDivElement | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private rafId = 0;
  private inTick = false;
  private lastNow = performance.now();
  private readonly startNow = performance.now();

  constructor(private readonly hooks: FrameHooks) {
    this.canvas.className = 'block h-full w-full';
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      alpha: true,
      preserveDrawingBuffer: false,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.renderer.setClearColor(CLEAR_COLOR, 1);

    this.camera.position.set(60, 40, 80);

    this.controls = new OrbitControls(this.camera, this.canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.autoRotateSpeed = 1.8;
    this.controls.enabled = false;
    this.controls.addEventListener('change', () => {
      if (!this.inTick) this.requestRender();
    });

    this.worldRoot.matrixAutoUpdate = false;
    this.worldRoot.matrix.copy(GAME_TO_SCENE);
    this.scene.add(this.worldRoot);

    this.stage = new StudioStage(this.tracker);
    this.scene.add(this.stage.grid, this.stage.player);

    const onVis = () => {
      if (this.wrap && !document.hidden) {
        this.lastNow = performance.now();
        this.requestRender();
      }
    };
    document.addEventListener('visibilitychange', onVis);
    this.tracker.addCleanup(() => document.removeEventListener('visibilitychange', onVis));
  }

  get attached(): boolean {
    return this.wrap !== null;
  }

  attach(wrap: HTMLDivElement): void {
    this.wrap = wrap;
    wrap.prepend(this.canvas);
    this.controls.enabled = true;

    const resize = () => {
      if (!this.wrap) return;
      const w = Math.max(1, this.wrap.clientWidth);
      const h = Math.max(1, this.wrap.clientHeight);
      if (w === this.width && h === this.height) return;
      this.width = w;
      this.height = h;
      this.renderer.setSize(w, h, false);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.requestRender();
    };
    this.width = 0;
    this.height = 0;
    resize();
    this.resizeObserver = new ResizeObserver(resize);
    this.resizeObserver.observe(wrap);

    this.lastNow = performance.now();
    this.requestRender();
  }

  detach(): void {
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.controls.enabled = false;
    this.controls.autoRotate = false;
    this.renderer.setClearColor(CLEAR_COLOR, 1);
    this.renderer.clear();
    this.canvas.remove();
    this.wrap = null;
  }

  setTurntable(on: boolean): void {
    this.controls.autoRotate = on;
  }

  requestRender(): void {
    if (this.disposed || !this.attached || this.inTick) return;
    if (!this.rafId && !document.hidden) {
      this.lastNow = performance.now();
      this.rafId = requestAnimationFrame(this.tick);
    }
  }

  private readonly tick = (now: number): void => {
    this.rafId = 0;
    if (this.disposed || !this.attached || document.hidden) return;

    this.inTick = true;
    let dampedMoved = false;
    try {
      const dt = Math.min(0.1, Math.max(0, (now - this.lastNow) * 0.001));
      this.lastNow = now;

      dampedMoved = this.controls.update(dt);
      this.hooks.beforeRender(dt);

      this.uniforms.gameTime.value = (now - this.startNow) * 0.001;
      sceneToGame(this.camera.position, this.uniforms.eyePosition.value);
      this.renderer.render(this.scene, this.camera);
      this.hooks.afterRender();
    } finally {
      this.inTick = false;
    }

    if (
      !this.disposed &&
      !this.rafId &&
      !document.hidden &&
      (this.hooks.isMoving() || dampedMoved)
    ) {
      this.rafId = requestAnimationFrame(this.tick);
    }
  };

  /** Puts the camera, grid and player around the box. */
  frame(bounds: THREE.Box3): void {
    // The controls report a change, which must not ask for a render here
    const prevInTick = this.inTick;
    this.inTick = true;
    try {
      frameCamera(this.camera, this.controls, bounds);
    } finally {
      this.inTick = prevInTick;
    }
    this.stage.placeGrid(bounds);
    this.stage.placePlayer(bounds);
  }

  /** Without the helpers around the model, on a transparent background. */
  capture(bboxLines: THREE.Object3D | null): Promise<Blob | null> {
    const helpers = [this.stage.grid, this.stage.player, bboxLines].flatMap((o) =>
      o?.visible ? [o] : [],
    );
    for (const o of helpers) o.visible = false;
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.render(this.scene, this.camera);

    const blobPromise = new Promise<Blob | null>((resolve) => {
      this.canvas.toBlob((blob) => resolve(blob), 'image/png');
    });

    // toBlob copies the picture at once, so draw the normal one again before anyone sees a flash
    this.renderer.setClearColor(CLEAR_COLOR, 1);
    for (const o of helpers) o.visible = true;
    this.renderer.render(this.scene, this.camera);
    return blobPromise;
  }

  dispose(): void {
    this.disposed = true;
    this.tracker.dispose();
    this.controls.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}
