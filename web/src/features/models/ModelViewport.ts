import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  AlphaTest,
  BlendOp,
  CullFace,
  parseXAnim,
  sampleKeys,
  type Material,
  type XAnim,
  type XModel,
} from '@cod2-web/formats';
import {
  AnimatedModel,
  AssetManager,
  createSceneUniforms,
  GAME_TO_SCENE,
  ModelMaterials,
  sceneToGame,
  animationFrame,
  animationLength,
  type SceneUniforms,
  type SkeletonBone,
} from '@cod2-web/renderer';
import { getActiveGameFs, initGameFiles } from '../../lib/sources';
import { ResourceTracker } from '../../lib/resourceTracker';
import type {
  AttachmentSpec,
  LightingPreset,
  PlayerRefStance,
  ShadingMode,
  SunSettings,
} from './types';

export interface SurfaceDetail {
  readonly index: number;
  readonly materialName: string;
  readonly techniqueSet: string;
  readonly sortKey: number;
  readonly cullFace: string;
  readonly alphaTest: string;
  readonly blendOp: string;
  readonly depthWrite: boolean;
  readonly polygonOffset: number;
  readonly textures: readonly { readonly slot: string; readonly image: string }[];
}

export interface LoadedViewportModel {
  readonly xmodel: XModel;
  readonly bones: readonly SkeletonBone[];
  readonly boundsSize: readonly [number, number, number];
  readonly boundsMin: readonly [number, number, number];
  readonly boundsMax: readonly [number, number, number];
  readonly surfaces: readonly SurfaceDetail[];
  readonly autoBindAnimId: string | null;
}

export interface TagPinMeta {
  readonly boneIndex: number;
  readonly name: string;
}

export interface ProjectedTagPin {
  readonly boneIndex: number;
  readonly x: number;
  readonly y: number;
  readonly visible: boolean;
}

export interface ViewportCallbacks {
  readonly onStatus: (status: 'loading' | 'ready' | 'fallback', error?: string) => void;
  readonly onLoaded: (info: LoadedViewportModel) => void;
  readonly onAnimTime: (time: number) => void;
  readonly onPlayingChange: (playing: boolean) => void;
  readonly onTagList: (tags: readonly TagPinMeta[]) => void;
  readonly onTagPositions: (pins: readonly ProjectedTagPin[]) => void;
}

interface LightingConfig {
  readonly sunColor: readonly [number, number, number];
  readonly sunSpec: readonly [number, number, number];
  readonly probeRgb: readonly [number, number, number];
  readonly probeSun: number;
  readonly fullbright: boolean;
}

const LIGHTING_CONFIGS: Record<LightingPreset, LightingConfig> = {
  studio: {
    sunColor: [1.15, 1.1, 1.02],
    sunSpec: [1.05, 1.0, 0.94],
    probeRgb: [0.46, 0.49, 0.54],
    probeSun: 1.0,
    fullbright: false,
  },
  sunlit: {
    sunColor: [1.38, 1.24, 1.04],
    sunSpec: [1.2, 1.12, 0.98],
    probeRgb: [0.36, 0.41, 0.49],
    probeSun: 1.0,
    fullbright: false,
  },
  neutral: {
    sunColor: [0.68, 0.68, 0.68],
    sunSpec: [0.5, 0.5, 0.5],
    probeRgb: [0.72, 0.72, 0.72],
    probeSun: 0.6,
    fullbright: false,
  },
  fullbright: {
    sunColor: [1, 1, 1],
    sunSpec: [0, 0, 0],
    probeRgb: [1, 1, 1],
    probeSun: 1.0,
    fullbright: true,
  },
};

const VIEWHANDS_DEFAULT_BINDS = [
  'viewmodel_kar98k_idle',
  'viewmodel_mp40_idle',
  'viewmodel_thompson_idle',
  'viewmodel_m1garand_idle',
  'viewmodel_colt45_idle',
];

function cullName(c: CullFace): string {
  if (c === CullFace.None) return 'Double-sided';
  if (c === CullFace.Front) return 'Front';
  return 'Back';
}

function alphaTestName(a: AlphaTest): string {
  if (a === AlphaTest.GreaterEqual128) return '>= 128';
  if (a === AlphaTest.Greater0) return '> 0';
  if (a === AlphaTest.Less128) return '< 128';
  return 'Off';
}

function blendOpName(op: BlendOp): string {
  switch (op) {
    case BlendOp.Disable:
      return 'Opaque';
    case BlendOp.Add:
      return 'Add / Blend';
    case BlendOp.Subtract:
      return 'Subtract';
    case BlendOp.RevSubtract:
      return 'RevSub';
    case BlendOp.Min:
      return 'Min';
    case BlendOp.Max:
      return 'Max';
    default:
      return 'Other';
  }
}

function buildRadiantGrid(): THREE.LineSegments {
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
  return new THREE.LineSegments(geom, mat);
}

function makePlayerHull(w: number, h: number, d: number, color: number): THREE.LineSegments {
  const box = new THREE.BoxGeometry(w, h, d);
  const edges = new THREE.EdgesGeometry(box);
  box.dispose();
  const mat = new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.65 });
  const seg = new THREE.LineSegments(edges, mat);
  seg.position.set(0, h * 0.5, 0);
  return seg;
}

function trackMaterial(tracker: ResourceTracker, mat: THREE.Material | THREE.Material[]): void {
  if (Array.isArray(mat)) {
    for (const m of mat) tracker.track(m);
  } else {
    tracker.track(mat);
  }
}

function buildPlayerRefGroup(): {
  group: THREE.Group;
  stand: THREE.LineSegments;
  crouch: THREE.LineSegments;
  prone: THREE.LineSegments;
} {
  // CoD2 player collision hulls in Radiant units (width 30u x 30u; heights: 72u stand, 48u crouch, 16u prone)
  const group = new THREE.Group();
  const stand = makePlayerHull(30, 72, 30, 0xf59e0b);
  const crouch = makePlayerHull(30, 48, 30, 0x38bdf8);
  const prone = makePlayerHull(30, 16, 62, 0x34d399);
  stand.visible = false;
  crouch.visible = false;
  prone.visible = false;
  group.add(stand, crouch, prone);
  return { group, stand, crouch, prone };
}

function computeSceneBounds(model: AnimatedModel): THREE.Box3 {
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

const NOOP_CALLBACKS: ViewportCallbacks = {
  onStatus: () => undefined,
  onLoaded: () => undefined,
  onAnimTime: () => undefined,
  onPlayingChange: () => undefined,
  onTagList: () => undefined,
  onTagPositions: () => undefined,
};

export class ModelViewportController {
  readonly canvas: HTMLCanvasElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly controls: OrbitControls;
  private readonly worldRoot = new THREE.Group();
  private readonly uniforms: SceneUniforms;
  private readonly grid: THREE.LineSegments;
  private readonly playerRef: ReturnType<typeof buildPlayerRefGroup>;
  private readonly baseTracker = new ResourceTracker();
  private readonly modelTracker = new ResourceTracker();

  private wrap: HTMLDivElement | null = null;
  private cb: ViewportCallbacks = NOOP_CALLBACKS;
  private resizeObserver: ResizeObserver | null = null;
  private attached = false;
  private loadedSinceTrim = 0;

  private assets: AssetManager | null = null;
  private materials: ModelMaterials | null = null;
  private model: AnimatedModel | null = null;
  private bodyMeshes: (THREE.Mesh | null)[] = [];
  private wireOverlays: { source: THREE.Mesh; overlay: THREE.Mesh }[] = [];
  private hasTagPins = false;
  private skelLines: THREE.LineSegments | null = null;
  private skelPoints: THREE.Points | null = null;
  private tagAxes: THREE.LineSegments | null = null;
  private bboxLines: THREE.LineSegments | null = null;
  private collGroup: THREE.Group | null = null;
  private collBoxes: { mesh: THREE.LineSegments; boneIdx: number; localOffset: THREE.Vector3 }[] =
    [];
  private tagBoneIndices: number[] = [];
  private poseBuffer: Float32Array = new Float32Array(0);
  private bounds = new THREE.Box3(new THREE.Vector3(-16, 0, -16), new THREE.Vector3(16, 32, 16));
  private lastFramedModelId: string | null = null;
  private hasAnimatedShader = false;

  // Live settings
  private lighting: LightingPreset = 'studio';
  private sun: SunSettings = {
    azimuth: -39,
    elevation: 44,
    specularScale: 1,
    ambientBoost: 1,
    colorMapOverride: 0,
    normalMapOverride: 0,
    specularMapOverride: 0,
  };
  private shading: ShadingMode = 'lit';
  private showSkeleton = false;
  private showTags = false;
  private showCollision = false;
  private showGrid = true;
  private showBbox = false;
  private playerStance: PlayerRefStance = 'off';
  private turntable = false;
  private selectedBoneIndex = -1;
  private hiddenSurfaces = new Set<number>();
  private soloSurface: number | null = null;

  private activeAnim: XAnim | null = null;
  private bindAnimation: XAnim | null = null;
  private playing = true;
  private playbackSpeed = 1;
  private rootMotion = false;
  private animTime = 0;
  private lastAppliedAnim: XAnim | null = null;
  private lastAppliedTime = -1;

  private rafId = 0;
  private inTick = false;
  private overlaysDirty = true;
  private viewportW = 1;
  private viewportH = 1;
  private disposed = false;
  private loadGen = 0;
  private lastNow = performance.now();
  private readonly startNow = performance.now();

  private readonly tmpMat = new THREE.Matrix4();
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpProj = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpQuat0 = new THREE.Quaternion();
  private readonly tmpScale = new THREE.Vector3();
  private readonly unitScale = new THREE.Vector3(1, 1, 1);
  private readonly deltaTrans0 = [0, 0, 0];
  private readonly deltaTrans = [0, 0, 0];
  private readonly deltaRot0 = [0, 0, 0, 1];
  private readonly deltaRot = [0, 0, 0, 1];

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'block h-full w-full';

    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      alpha: true,
      preserveDrawingBuffer: false,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.renderer.setClearColor(0x0b0e14, 1);

    this.camera = new THREE.PerspectiveCamera(45, 1, 0.5, 12000);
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

    this.grid = buildRadiantGrid();
    this.baseTracker.track(this.grid.geometry);
    trackMaterial(this.baseTracker, this.grid.material);
    this.scene.add(this.grid);

    this.playerRef = buildPlayerRefGroup();
    for (const seg of [this.playerRef.stand, this.playerRef.crouch, this.playerRef.prone]) {
      this.baseTracker.track(seg.geometry);
      trackMaterial(this.baseTracker, seg.material);
    }
    this.scene.add(this.playerRef.group);

    this.uniforms = createSceneUniforms();
    this.applyLighting();

    const onVis = () => {
      if (this.attached && !document.hidden) {
        this.lastNow = performance.now();
        this.requestRender();
      }
    };
    document.addEventListener('visibilitychange', onVis);
    this.baseTracker.addCleanup(() => document.removeEventListener('visibilitychange', onVis));
  }

  attach(wrap: HTMLDivElement, cb: ViewportCallbacks): void {
    if (this.disposed) return;
    if (this.attached) this.detach();

    this.attached = true;
    this.wrap = wrap;
    this.cb = cb;
    wrap.prepend(this.canvas);
    this.controls.enabled = true;

    const resize = () => {
      if (!this.attached || !this.wrap) return;
      const w = Math.max(1, this.wrap.clientWidth);
      const h = Math.max(1, this.wrap.clientHeight);
      if (w === this.viewportW && h === this.viewportH) return;
      this.viewportW = w;
      this.viewportH = h;
      this.renderer.setSize(w, h, false);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.requestRender();
    };
    this.viewportW = 0;
    this.viewportH = 0;
    resize();
    this.resizeObserver = new ResizeObserver(resize);
    this.resizeObserver.observe(wrap);

    this.lastNow = performance.now();
    this.requestRender();
  }

  detach(): void {
    this.loadGen++;
    this.attached = false;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.controls.enabled = false;
    this.controls.autoRotate = false;
    this.turntable = false;
    this.activeAnim = null;
    this.playing = false;
    this.animTime = 0;
    this.lastFramedModelId = null;

    this.cleanupModel();
    this.renderer.setClearColor(0x0b0e14, 1);
    this.renderer.clear();
    this.canvas.remove();
    this.wrap = null;
    this.cb = NOOP_CALLBACKS;

    // Periodically trim VRAM after extended browsing sessions while keeping common browsing warm
    if (this.loadedSinceTrim >= 80 && this.materials && this.assets) {
      this.loadedSinceTrim = 0;
      const oldMats = this.materials;
      const assets = this.assets;
      this.materials = new ModelMaterials(assets, this.uniforms);
      void oldMats.dispose().then(() => {
        assets.beginMap();
        assets.beginMap();
      });
    }
  }

  private needsContinuousLoop(): boolean {
    if (!this.attached || document.hidden) return false;
    if (this.turntable) return true;
    if (this.activeAnim && this.playing) return true;
    if (this.hasAnimatedShader) return true;
    return false;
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

      this.grid.visible = this.showGrid;
      this.controls.autoRotate = this.turntable;
      dampedMoved = this.controls.update(dt);

      const model = this.model;
      let poseChanged = false;
      if (model) {
        const anim = this.activeAnim;
        if (anim) {
          const duration = animationLength(anim);
          let t = this.animTime;
          if (this.playing && duration > 0) {
            t += dt * this.playbackSpeed;
            if (anim.looping) {
              t = ((t % duration) + duration) % duration;
            } else if (t >= duration) {
              t = duration;
              this.playing = false;
              this.cb.onPlayingChange(false);
            }
            this.animTime = t;
            this.cb.onAnimTime(t);
          }
          if (this.lastAppliedAnim !== anim || Math.abs(this.lastAppliedTime - t) > 1e-6) {
            model.resetPose();
            model.pose(anim, t);
            if (this.rootMotion && anim.delta) {
              const frame = animationFrame(anim, t);
              this.tmpPos.set(0, 0, 0);
              if (anim.delta.translation) {
                sampleKeys(anim.delta.translation, 0, 3, this.deltaTrans0);
                sampleKeys(anim.delta.translation, frame, 3, this.deltaTrans);
                this.tmpPos.set(
                  this.deltaTrans[0] - this.deltaTrans0[0],
                  this.deltaTrans[1] - this.deltaTrans0[1],
                  this.deltaTrans[2] - this.deltaTrans0[2],
                );
              }
              this.tmpQuat.identity();
              if (anim.delta.rotation) {
                sampleKeys(anim.delta.rotation, 0, 4, this.deltaRot0);
                sampleKeys(anim.delta.rotation, frame, 4, this.deltaRot);
                this.tmpQuat0
                  .set(this.deltaRot0[0], this.deltaRot0[1], this.deltaRot0[2], this.deltaRot0[3])
                  .normalize()
                  .invert();
                this.tmpQuat
                  .set(this.deltaRot[0], this.deltaRot[1], this.deltaRot[2], this.deltaRot[3])
                  .normalize()
                  .premultiply(this.tmpQuat0);
              }
              model.object.matrix.compose(this.tmpPos, this.tmpQuat, this.unitScale);
              model.object.matrixWorldNeedsUpdate = true;
            } else {
              model.object.matrix.identity();
              model.object.matrixWorldNeedsUpdate = true;
            }
            this.lastAppliedAnim = anim;
            this.lastAppliedTime = t;
            poseChanged = true;
          }
        } else if (this.lastAppliedAnim !== null) {
          model.resetPose();
          if (this.bindAnimation) {
            model.pose(this.bindAnimation, 0);
          }
          model.object.matrix.identity();
          model.object.matrixWorldNeedsUpdate = true;
          this.lastAppliedAnim = null;
          this.lastAppliedTime = -1;
          poseChanged = true;
        }
        if (poseChanged) {
          model.object.updateMatrixWorld(true);
          this.overlaysDirty = true;
        }
        if (this.overlaysDirty) {
          this.updatePoseOverlays();
          this.overlaysDirty = false;
        }
      }

      this.uniforms.gameTime.value = (now - this.startNow) * 0.001;
      sceneToGame(this.camera.position, this.uniforms.eyePosition.value);
      this.renderer.render(this.scene, this.camera);

      // Project 2D tag pins AFTER render so camera.matrixWorldInverse matches the exact drawn frame
      if (model && this.showTags && this.tagBoneIndices.length > 0) {
        this.updateTagPins();
      }
    } finally {
      this.inTick = false;
    }

    if (
      !this.disposed &&
      !this.rafId &&
      !document.hidden &&
      (this.needsContinuousLoop() || dampedMoved)
    ) {
      this.rafId = requestAnimationFrame(this.tick);
    }
  };

  setLighting(preset: LightingPreset, sun: SunSettings): void {
    this.lighting = preset;
    this.sun = sun;
    this.applyLighting();
    this.applyShading();
    this.requestRender();
  }

  private applyLighting(): void {
    const cfg = LIGHTING_CONFIGS[this.lighting];
    const az = THREE.MathUtils.degToRad(this.sun.azimuth);
    const el = THREE.MathUtils.degToRad(this.sun.elevation);
    this.uniforms.sunDirection.value
      .set(Math.cos(el) * Math.cos(az), Math.cos(el) * Math.sin(az), Math.sin(el))
      .normalize();
    this.uniforms.sunColor.value.set(...cfg.sunColor);
    this.uniforms.sunSpecular.value.set(...cfg.sunSpec);
    this.uniforms.specularColorScale.value = this.sun.specularScale;
    this.uniforms.fullbright.value = cfg.fullbright;
    if (this.model) {
      const b = this.sun.ambientBoost;
      this.model.lighting.setGround(
        cfg.probeRgb[0] * b,
        cfg.probeRgb[1] * b,
        cfg.probeRgb[2] * b,
        cfg.probeSun,
      );
    }
  }

  setShading(mode: ShadingMode): void {
    this.shading = mode;
    this.applyShading();
    this.requestRender();
  }

  private applyShading(): void {
    const ov = this.uniforms.imageOverrides.value;
    if (this.shading === 'clay') {
      ov.set(1, 0, this.sun.normalMapOverride, this.sun.specularMapOverride);
    } else if (this.shading === 'flat-normals') {
      ov.set(this.sun.colorMapOverride, 0, 1, this.sun.specularMapOverride);
    } else {
      ov.set(
        this.sun.colorMapOverride,
        0,
        this.sun.normalMapOverride,
        this.sun.specularMapOverride,
      );
    }

    const wireOnly = this.shading === 'wireframe';
    const litWire = this.shading === 'lit-wire';

    if (this.model) {
      const overlaySet = new Set<THREE.Object3D>(this.wireOverlays.map((w) => w.overlay));
      this.model.object.traverse((obj) => {
        if (obj instanceof THREE.Mesh && !overlaySet.has(obj)) {
          const mat = obj.material;
          if (mat instanceof THREE.ShaderMaterial) {
            mat.wireframe = wireOnly;
          }
        }
      });
    }
    for (const item of this.wireOverlays) {
      item.overlay.visible = litWire && item.source.visible;
    }
  }

  setDisplayFlags(opts: {
    showSkeleton: boolean;
    showTags: boolean;
    showCollision: boolean;
    showGrid: boolean;
    showBbox: boolean;
    playerStance: PlayerRefStance;
    turntable: boolean;
    selectedBoneIndex: number;
  }): void {
    const tagsChanged = this.showTags !== opts.showTags;
    const poseOverlayChanged =
      this.showSkeleton !== opts.showSkeleton ||
      tagsChanged ||
      this.showCollision !== opts.showCollision ||
      this.selectedBoneIndex !== opts.selectedBoneIndex;

    this.showSkeleton = opts.showSkeleton;
    this.showTags = opts.showTags;
    this.showCollision = opts.showCollision;
    this.showGrid = opts.showGrid;
    this.showBbox = opts.showBbox;
    this.playerStance = opts.playerStance;
    this.turntable = opts.turntable;
    this.selectedBoneIndex = opts.selectedBoneIndex;

    if (this.bboxLines) this.bboxLines.visible = this.showBbox;
    this.playerRef.stand.visible = this.playerStance === 'stand';
    this.playerRef.crouch.visible = this.playerStance === 'crouch';
    this.playerRef.prone.visible = this.playerStance === 'prone';
    if (poseOverlayChanged) this.overlaysDirty = true;
    if (tagsChanged) this.emitTagList();
    this.requestRender();
  }

  setSurfaceVisibility(hidden: ReadonlySet<number>, solo: number | null): void {
    this.hiddenSurfaces = new Set(hidden);
    this.soloSurface = solo;
    this.applySurfaceVisibility();
    this.requestRender();
  }

  private applySurfaceVisibility(): void {
    for (let i = 0; i < this.bodyMeshes.length; i++) {
      const mesh = this.bodyMeshes[i];
      if (!mesh) continue;
      mesh.visible =
        this.soloSurface !== null ? i === this.soloSurface : !this.hiddenSurfaces.has(i);
    }
    const litWire = this.shading === 'lit-wire';
    for (const item of this.wireOverlays) {
      item.overlay.visible = litWire && item.source.visible;
    }
  }

  setAnimation(anim: XAnim | null, playing: boolean, speed: number, rootMotion: boolean): void {
    const changed = this.activeAnim !== anim || this.rootMotion !== rootMotion;
    this.activeAnim = anim;
    this.playing = playing;
    this.playbackSpeed = speed;
    this.rootMotion = rootMotion;
    if (changed) this.lastAppliedTime = -1;
    this.requestRender();
  }

  seekAnimation(timeSec: number): void {
    this.animTime = Math.max(0, timeSec);
    this.lastAppliedTime = -1;
    this.requestRender();
  }

  getBindAnimation(): XAnim | null {
    return this.bindAnimation;
  }

  resetCamera(): void {
    this.frameCamera(this.bounds);
    this.requestRender();
  }

  private frameCamera(bounds: THREE.Box3): void {
    const center = bounds.getCenter(new THREE.Vector3());
    const size = bounds.getSize(new THREE.Vector3());
    const radius = Math.max(4, size.length() * 0.5);
    const fovRad = THREE.MathUtils.degToRad(this.camera.fov);
    const dist = Math.max(12, (radius / Math.sin(fovRad * 0.5)) * 1.15);

    this.controls.target.copy(center);
    this.camera.position.set(
      center.x + dist * 0.62,
      center.y + dist * 0.34,
      center.z + dist * 0.71,
    );
    this.camera.near = Math.max(0.25, radius * 0.005);
    this.camera.far = Math.max(4000, dist * 16);
    this.camera.updateProjectionMatrix();
    this.controls.minDistance = Math.max(2, radius * 0.2);
    this.controls.maxDistance = Math.max(600, dist * 6);
    // Snap immediately and flush residual damping velocity without triggering autoRotate
    const prevDamping = this.controls.enableDamping;
    const prevAuto = this.controls.autoRotate;
    const prevInTick = this.inTick;
    this.controls.enableDamping = false;
    this.controls.autoRotate = false;
    this.inTick = true;
    try {
      this.controls.update();
    } finally {
      this.controls.enableDamping = prevDamping;
      this.controls.autoRotate = prevAuto;
      this.inTick = prevInTick;
    }

    const groundY = bounds.min.y - 0.05;
    this.grid.position.set(Math.round(center.x / 64) * 64, groundY, Math.round(center.z / 64) * 64);
    this.playerRef.group.position.set(bounds.max.x + 28, groundY, center.z);
  }

  private cleanupModel(): void {
    if (this.model) {
      // Restore wireframe flag on shared materials before disposing model
      this.model.object.traverse((obj) => {
        if (obj instanceof THREE.Mesh && obj.material instanceof THREE.ShaderMaterial) {
          obj.material.wireframe = false;
        }
      });
      this.worldRoot.remove(this.model.object);
      this.model.dispose();
      this.model = null;
    }
    if (this.skelLines) this.worldRoot.remove(this.skelLines);
    if (this.skelPoints) this.worldRoot.remove(this.skelPoints);
    if (this.tagAxes) this.worldRoot.remove(this.tagAxes);
    if (this.collGroup) this.worldRoot.remove(this.collGroup);
    if (this.bboxLines) this.scene.remove(this.bboxLines);
    this.modelTracker.dispose();

    this.bodyMeshes = [];
    this.wireOverlays = [];
    this.skelLines = null;
    this.skelPoints = null;
    this.tagAxes = null;
    this.collGroup = null;
    this.bboxLines = null;
    this.collBoxes = [];
    this.tagBoneIndices = [];
    this.lastAppliedAnim = null;
    this.lastAppliedTime = -1;
    this.bindAnimation = null;
    this.overlaysDirty = true;
    this.hasAnimatedShader = false;
    if (this.hasTagPins) {
      this.hasTagPins = false;
      this.cb.onTagList([]);
    }
  }

  private emitTagList(): void {
    const model = this.model;
    if (!model || !this.showTags || this.tagBoneIndices.length === 0) {
      if (this.hasTagPins) {
        this.hasTagPins = false;
        this.cb.onTagList([]);
      }
      return;
    }
    const list: TagPinMeta[] = [];
    for (const bi of this.tagBoneIndices.slice(0, 28)) {
      if (bi < model.bones.length) {
        list.push({ boneIndex: bi, name: model.bones[bi].name });
      }
    }
    this.hasTagPins = list.length > 0;
    this.cb.onTagList(list);
  }

  async loadModel(
    modelId: string,
    lodIndex: number,
    attachments: readonly AttachmentSpec[],
  ): Promise<void> {
    const gen = ++this.loadGen;
    this.cb.onStatus('loading');

    try {
      const fs = getActiveGameFs() ?? (await initGameFiles());
      if (gen !== this.loadGen || this.disposed) return;
      if (!fs) {
        this.cleanupModel();
        this.cb.onStatus('fallback', 'Game files are not reachable.');
        return;
      }

      if (!this.assets || this.assets.fs !== fs) {
        const prevMaterials = this.materials;
        this.materials = null;
        this.assets = null;
        await prevMaterials?.dispose();
        if (gen !== this.loadGen || this.disposed) return;
        this.assets = new AssetManager(fs);
        this.assets.useRenderer(this.renderer);
        this.materials = new ModelMaterials(this.assets, this.uniforms);
      }

      const xmodel = await this.assets.xmodel(modelId);
      if (gen !== this.loadGen || this.disposed) return;
      if (!xmodel) {
        this.cleanupModel();
        this.cb.onStatus('fallback', `Missing xmodel/${modelId}`);
        return;
      }

      // Detect zero-offset viewmodel hands (`viewmodel_hands*` / `viewhands*`) and auto-apply a bindAnimation
      let bindAnimation: XAnim | undefined;
      let autoBindAnimId: string | null = null;
      const isViewhands = /viewhands|viewmodel_hands/i.test(modelId);
      if (isViewhands) {
        const candidates = await Promise.all(
          VIEWHANDS_DEFAULT_BINDS.map(async (candidate) => ({
            candidate,
            rawAnim: await fs.tryRead(`xanim/${candidate}`),
          })),
        );
        for (const { candidate, rawAnim } of candidates) {
          if (rawAnim) {
            try {
              bindAnimation = parseXAnim(rawAnim);
              autoBindAnimId = candidate;
              break;
            } catch {
              // Try next candidate
            }
          }
        }
      }
      if (gen !== this.loadGen || this.disposed) return;

      const safeLod = Math.max(0, Math.min(lodIndex, Math.max(0, xmodel.lods.length - 1)));
      const modelAttachments = attachments.map((a) => ({
        model: a.model,
        tag: a.tag || undefined,
      }));
      const model = await AnimatedModel.create(this.assets, modelId, modelAttachments, {
        materials: this.materials!,
        lod: safeLod,
        bindAnimation,
      });
      if (gen !== this.loadGen || this.disposed) {
        model?.dispose();
        return;
      }
      if (!model) {
        this.cleanupModel();
        this.cb.onStatus('fallback', `Could not build meshes for ${modelId} LOD ${safeLod}`);
        return;
      }

      // Parse full MaterialState for every surface on the active LOD
      const lodMats = xmodel.lods[safeLod]?.materials ?? [];
      const [parsedMats, bodyLod, shaderMats] = await Promise.all([
        Promise.all(lodMats.map((m) => this.assets!.material(m))),
        this.assets.xmodelLod(xmodel, safeLod),
        Promise.all(lodMats.map((m) => this.materials!.get(m, 'lightprobe no fog'))),
      ]);
      if (gen !== this.loadGen || this.disposed) {
        model.dispose();
        return;
      }

      const surfaces: SurfaceDetail[] = lodMats.map((matName, idx) => {
        const m: Material | null = parsedMats[idx];
        return {
          index: idx,
          materialName: matName,
          techniqueSet: m?.techniqueSet || 'default',
          sortKey: m?.sortKey ?? 0,
          cullFace: m ? cullName(m.state.cullFace) : 'Back',
          alphaTest: m ? alphaTestName(m.state.alphaTest) : 'Off',
          blendOp: m ? blendOpName(m.state.blendOp) : 'Opaque',
          depthWrite: m ? m.state.depthWrite : true,
          polygonOffset: m ? m.state.polygonOffset : 0,
          textures: (m?.textures ?? [])
            .filter((t) => Boolean(t.image))
            .map((t) => ({ slot: t.name || 'map', image: t.image })),
        };
      });

      this.cleanupModel();
      this.model = model;
      this.bindAnimation = bindAnimation ?? null;
      if (this.bindAnimation) {
        model.pose(this.bindAnimation, 0);
      }
      model.object.updateMatrixWorld(true);
      this.overlaysDirty = true;
      this.hasAnimatedShader = surfaces.some((s) =>
        /flag|scroll|water|objective/i.test(s.techniqueSet),
      );

      // Map body LOD surfaces to their meshes (leaving attachment meshes untouched by surface solo/hide)
      const allMeshes: THREE.Mesh[] = [];
      const seenDetailMats = new Set<THREE.Material>();
      const detailPromises: Promise<unknown>[] = [];
      model.object.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          allMeshes.push(obj);
          const mat = obj.material;
          if (mat instanceof THREE.Material && !seenDetailMats.has(mat)) {
            seenDetailMats.add(mat);
            const details: unknown = mat.userData?.details;
            if (details instanceof Promise) detailPromises.push(details);
          }
        }
      });
      const bodySurfLimit = bodyLod ? bodyLod.surfaces.length : lodMats.length;
      let bodyCursor = 0;
      this.bodyMeshes = shaderMats.map((sm, idx) =>
        idx < bodySurfLimit && sm && bodyCursor < allMeshes.length ? allMeshes[bodyCursor++] : null,
      );

      const wireMat = this.modelTracker.track(
        new THREE.MeshBasicMaterial({
          color: 0xf59e0b,
          wireframe: true,
          transparent: true,
          opacity: 0.32,
          depthTest: true,
          polygonOffset: true,
          polygonOffsetFactor: -1,
          polygonOffsetUnits: -1,
        }),
      );
      for (const mesh of allMeshes) {
        if (mesh instanceof THREE.SkinnedMesh) {
          const ov = new THREE.SkinnedMesh(mesh.geometry, wireMat);
          ov.frustumCulled = false;
          ov.renderOrder = mesh.renderOrder + 1;
          ov.visible = this.shading === 'lit-wire';
          ov.bind(mesh.skeleton, mesh.bindMatrix);
          model.object.add(ov);
          this.wireOverlays.push({ source: mesh, overlay: ov });
        }
      }

      if (detailPromises.length > 0) {
        void Promise.allSettled(detailPromises).then(() => {
          if (gen === this.loadGen && !this.disposed) {
            this.requestRender();
          }
        });
      }

      this.worldRoot.add(model.object);
      this.buildOverlays(model, xmodel);
      this.emitTagList();
      this.applyLighting();
      this.applyShading();
      this.applySurfaceVisibility();

      const sceneBounds = computeSceneBounds(model);
      this.bounds = sceneBounds;
      this.buildBboxLines(sceneBounds);

      if (this.lastFramedModelId !== modelId) {
        this.lastFramedModelId = modelId;
        this.frameCamera(sceneBounds);
      } else {
        const groundY = sceneBounds.min.y - 0.05;
        const c = sceneBounds.getCenter(new THREE.Vector3());
        this.playerRef.group.position.set(sceneBounds.max.x + 28, groundY, c.z);
      }

      const sz: [number, number, number] = [
        xmodel.maxs[0] - xmodel.mins[0],
        xmodel.maxs[1] - xmodel.mins[1],
        xmodel.maxs[2] - xmodel.mins[2],
      ];

      this.loadedSinceTrim++;
      this.cb.onLoaded({
        xmodel,
        bones: model.bones,
        boundsSize: sz,
        boundsMin: xmodel.mins,
        boundsMax: xmodel.maxs,
        surfaces,
        autoBindAnimId,
      });
      this.cb.onStatus('ready');
      this.requestRender();
    } catch (err) {
      if (gen === this.loadGen && !this.disposed) {
        this.cleanupModel();
        this.cb.onStatus('fallback', err instanceof Error ? err.message : String(err));
      }
    }
  }

  private buildBboxLines(bounds: THREE.Box3): void {
    const size = bounds.getSize(new THREE.Vector3());
    const center = bounds.getCenter(new THREE.Vector3());
    const box = new THREE.BoxGeometry(
      Math.max(0.2, size.x),
      Math.max(0.2, size.y),
      Math.max(0.2, size.z),
    );
    const edges = this.modelTracker.track(new THREE.EdgesGeometry(box));
    box.dispose();
    const mat = this.modelTracker.track(
      new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.7 }),
    );
    const seg = new THREE.LineSegments(edges, mat);
    seg.position.copy(center);
    seg.visible = this.showBbox;
    this.scene.add(seg);
    this.bboxLines = seg;
  }

  private buildOverlays(model: AnimatedModel, xmodel: XModel): void {
    const boneCount = model.bones.length;
    let edgeCount = 0;
    for (const b of model.bones) {
      if (b.parent >= 0 && b.parent < boneCount) edgeCount++;
    }

    const lineGeom = this.modelTracker.track(new THREE.BufferGeometry());
    lineGeom.setAttribute(
      'position',
      new THREE.BufferAttribute(new Float32Array(Math.max(1, edgeCount) * 6), 3),
    );
    lineGeom.setAttribute(
      'color',
      new THREE.BufferAttribute(new Float32Array(Math.max(1, edgeCount) * 6), 3),
    );
    if (edgeCount === 0) lineGeom.setDrawRange(0, 0);
    const lineMat = this.modelTracker.track(
      new THREE.LineBasicMaterial({
        vertexColors: true,
        depthTest: false,
        transparent: true,
        opacity: 0.9,
      }),
    );
    const skelLines = new THREE.LineSegments(lineGeom, lineMat);
    skelLines.frustumCulled = false;
    skelLines.renderOrder = 900;
    skelLines.visible = this.showSkeleton;
    this.worldRoot.add(skelLines);
    this.skelLines = skelLines;

    const ptGeom = this.modelTracker.track(new THREE.BufferGeometry());
    ptGeom.setAttribute(
      'position',
      new THREE.BufferAttribute(new Float32Array(Math.max(1, boneCount) * 3), 3),
    );
    ptGeom.setAttribute(
      'color',
      new THREE.BufferAttribute(new Float32Array(Math.max(1, boneCount) * 3), 3),
    );
    if (boneCount === 0) ptGeom.setDrawRange(0, 0);
    const ptMat = this.modelTracker.track(
      new THREE.PointsMaterial({
        size: 5,
        sizeAttenuation: false,
        vertexColors: true,
        depthTest: false,
      }),
    );
    const skelPoints = new THREE.Points(ptGeom, ptMat);
    skelPoints.frustumCulled = false;
    skelPoints.renderOrder = 901;
    skelPoints.visible = this.showSkeleton;
    this.worldRoot.add(skelPoints);
    this.skelPoints = skelPoints;

    const tagIndices: number[] = [];
    model.bones.forEach((b, i) => {
      if (b.name.toLowerCase().startsWith('tag_')) tagIndices.push(i);
    });
    this.tagBoneIndices = tagIndices;

    const maxAxisSlots = tagIndices.length + 1;
    const axisGeom = this.modelTracker.track(new THREE.BufferGeometry());
    axisGeom.setAttribute(
      'position',
      new THREE.BufferAttribute(new Float32Array(maxAxisSlots * 6 * 3), 3),
    );
    axisGeom.setAttribute(
      'color',
      new THREE.BufferAttribute(new Float32Array(maxAxisSlots * 6 * 3), 3),
    );
    axisGeom.setDrawRange(0, 0);
    const axisMat = this.modelTracker.track(
      new THREE.LineBasicMaterial({ vertexColors: true, depthTest: false }),
    );
    const tagAxes = new THREE.LineSegments(axisGeom, axisMat);
    tagAxes.frustumCulled = false;
    tagAxes.renderOrder = 902;
    this.worldRoot.add(tagAxes);
    this.tagAxes = tagAxes;

    if (xmodel.collSurfs.length > 0) {
      const collGroup = new THREE.Group();
      const collMat = this.modelTracker.track(
        new THREE.LineBasicMaterial({
          color: 0x34d399,
          transparent: true,
          opacity: 0.78,
          depthTest: true,
        }),
      );
      for (const cs of xmodel.collSurfs) {
        const dx = Math.max(0.1, cs.maxs[0] - cs.mins[0]);
        const dy = Math.max(0.1, cs.maxs[1] - cs.mins[1]);
        const dz = Math.max(0.1, cs.maxs[2] - cs.mins[2]);
        const boxG = new THREE.BoxGeometry(dx, dy, dz);
        const edges = this.modelTracker.track(new THREE.EdgesGeometry(boxG));
        boxG.dispose();
        const seg = new THREE.LineSegments(edges, collMat);
        seg.renderOrder = 890;
        const localOffset = new THREE.Vector3(
          (cs.mins[0] + cs.maxs[0]) * 0.5,
          (cs.mins[1] + cs.maxs[1]) * 0.5,
          (cs.mins[2] + cs.maxs[2]) * 0.5,
        );
        collGroup.add(seg);
        this.collBoxes.push({ mesh: seg, boneIdx: cs.boneIdx, localOffset });
      }
      collGroup.visible = this.showCollision;
      this.worldRoot.add(collGroup);
      this.collGroup = collGroup;
    }
  }

  private updatePoseOverlays(): void {
    const model = this.model;
    if (!model) return;
    const needPose =
      this.showSkeleton || this.showTags || this.showCollision || this.selectedBoneIndex >= 0;

    if (!needPose) {
      if (this.skelLines) this.skelLines.visible = false;
      if (this.skelPoints) this.skelPoints.visible = false;
      if (this.tagAxes) this.tagAxes.visible = false;
      if (this.collGroup) this.collGroup.visible = false;
      return;
    }

    this.poseBuffer = model.posedBones(this.poseBuffer);
    const pb = this.poseBuffer;
    const bones = model.bones;
    const n = bones.length;

    if (this.skelLines && this.skelPoints) {
      this.skelLines.visible = this.showSkeleton;
      this.skelPoints.visible = this.showSkeleton;
      if (this.showSkeleton) {
        const linePos = this.skelLines.geometry.getAttribute('position');
        const lineCol = this.skelLines.geometry.getAttribute('color');
        let li = 0;
        for (let i = 0; i < n; i++) {
          const parent = bones[i].parent;
          if (parent < 0 || parent >= n) continue;
          linePos.setXYZ(li, pb[parent * 16 + 12], pb[parent * 16 + 13], pb[parent * 16 + 14]);
          linePos.setXYZ(li + 1, pb[i * 16 + 12], pb[i * 16 + 13], pb[i * 16 + 14]);
          const isSel = i === this.selectedBoneIndex;
          const isTag = bones[i].name.toLowerCase().startsWith('tag_');
          const r = isSel ? 0.25 : isTag ? 0.22 : 0.96;
          const g = isSel ? 0.92 : isTag ? 0.74 : 0.62;
          const b = isSel ? 0.6 : isTag ? 0.97 : 0.08;
          lineCol.setXYZ(li, r * 0.7, g * 0.7, b * 0.7);
          lineCol.setXYZ(li + 1, r, g, b);
          li += 2;
        }
        linePos.needsUpdate = true;
        lineCol.needsUpdate = true;

        const ptPos = this.skelPoints.geometry.getAttribute('position');
        const ptCol = this.skelPoints.geometry.getAttribute('color');
        for (let i = 0; i < n; i++) {
          ptPos.setXYZ(i, pb[i * 16 + 12], pb[i * 16 + 13], pb[i * 16 + 14]);
          const isSel = i === this.selectedBoneIndex;
          const isTag = bones[i].name.toLowerCase().startsWith('tag_');
          if (isSel) ptCol.setXYZ(i, 0.25, 0.95, 0.6);
          else if (isTag) ptCol.setXYZ(i, 0.22, 0.74, 0.97);
          else ptCol.setXYZ(i, 0.96, 0.62, 0.08);
        }
        ptPos.needsUpdate = true;
        ptCol.needsUpdate = true;
      }
    }

    if (this.tagAxes) {
      const showAxes = this.showTags || (this.selectedBoneIndex >= 0 && this.selectedBoneIndex < n);
      this.tagAxes.visible = showAxes;
      if (showAxes) {
        const size = this.bounds.getSize(this.tmpPos).length();
        const axisLen = Math.max(1.5, Math.min(10, size * 0.065));
        const posAttr = this.tagAxes.geometry.getAttribute('position');
        const colAttr = this.tagAxes.geometry.getAttribute('color');

        const indicesToDraw: number[] = [];
        if (this.showTags) {
          for (const ti of this.tagBoneIndices) indicesToDraw.push(ti);
        }
        if (
          this.selectedBoneIndex >= 0 &&
          this.selectedBoneIndex < n &&
          !indicesToDraw.includes(this.selectedBoneIndex)
        ) {
          indicesToDraw.push(this.selectedBoneIndex);
        }

        let vi = 0;
        const maxVerts = posAttr.count;
        for (const bi of indicesToDraw) {
          if (vi + 6 > maxVerts) break;
          const o = bi * 16;
          const ox = pb[o + 12];
          const oy = pb[o + 13];
          const oz = pb[o + 14];
          const scale = bi === this.selectedBoneIndex ? axisLen * 1.45 : axisLen;
          posAttr.setXYZ(vi, ox, oy, oz);
          posAttr.setXYZ(
            vi + 1,
            ox + pb[o] * scale,
            oy + pb[o + 1] * scale,
            oz + pb[o + 2] * scale,
          );
          colAttr.setXYZ(vi, 1, 0.32, 0.32);
          colAttr.setXYZ(vi + 1, 1, 0.32, 0.32);
          posAttr.setXYZ(vi + 2, ox, oy, oz);
          posAttr.setXYZ(
            vi + 3,
            ox + pb[o + 4] * scale,
            oy + pb[o + 5] * scale,
            oz + pb[o + 6] * scale,
          );
          colAttr.setXYZ(vi + 2, 0.3, 0.92, 0.45);
          colAttr.setXYZ(vi + 3, 0.3, 0.92, 0.45);
          posAttr.setXYZ(vi + 4, ox, oy, oz);
          posAttr.setXYZ(
            vi + 5,
            ox + pb[o + 8] * scale,
            oy + pb[o + 9] * scale,
            oz + pb[o + 10] * scale,
          );
          colAttr.setXYZ(vi + 4, 0.35, 0.65, 1);
          colAttr.setXYZ(vi + 5, 0.35, 0.65, 1);
          vi += 6;
        }
        this.tagAxes.geometry.setDrawRange(0, vi);
        posAttr.needsUpdate = true;
        colAttr.needsUpdate = true;
      }
    }

    if (this.collGroup) {
      this.collGroup.visible = this.showCollision;
      if (this.showCollision) {
        for (const item of this.collBoxes) {
          const bi = item.boneIdx >= 0 && item.boneIdx < n ? item.boneIdx : 0;
          if (bi < n) {
            this.tmpMat.fromArray(pb, bi * 16);
            this.tmpMat.decompose(this.tmpPos, this.tmpQuat, this.tmpScale);
            item.mesh.quaternion.copy(this.tmpQuat);
            item.mesh.position
              .copy(item.localOffset)
              .applyQuaternion(this.tmpQuat)
              .add(this.tmpPos);
          }
        }
      }
    }
  }

  private updateTagPins(): void {
    const model = this.model;
    if (!model) return;
    const n = model.bones.length;
    const pb = this.poseBuffer;
    if (pb.length < n * 16) return;

    const w = this.viewportW;
    const h = this.viewportH;
    const pins: ProjectedTagPin[] = [];
    const limit = Math.min(28, this.tagBoneIndices.length);
    for (let i = 0; i < limit; i++) {
      const bi = this.tagBoneIndices[i];
      if (bi >= n) continue;
      this.tmpProj
        .set(pb[bi * 16 + 12], pb[bi * 16 + 13], pb[bi * 16 + 14])
        .applyMatrix4(GAME_TO_SCENE);
      this.tmpProj.project(this.camera);
      const visible = this.tmpProj.z >= -1 && this.tmpProj.z <= 1;
      pins.push({
        boneIndex: bi,
        x: (this.tmpProj.x * 0.5 + 0.5) * w,
        y: (-this.tmpProj.y * 0.5 + 0.5) * h,
        visible,
      });
    }
    this.cb.onTagPositions(pins);
  }

  captureTransparentPng(): Promise<Blob | null> {
    if (this.disposed) return Promise.resolve(null);
    // Temporarily render with transparent background + hidden studio helpers for clean PNG snapshot
    this.grid.visible = false;
    if (this.bboxLines) this.bboxLines.visible = false;
    this.playerRef.group.visible = false;
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.render(this.scene, this.camera);

    const blobPromise = new Promise<Blob | null>((resolve) => {
      this.canvas.toBlob((blob) => resolve(blob), 'image/png');
    });

    // toBlob snapshots the drawing buffer synchronously, so restore immediately to avoid any visual flash
    this.renderer.setClearColor(0x0b0e14, 1);
    this.grid.visible = this.showGrid;
    if (this.bboxLines) this.bboxLines.visible = this.showBbox;
    this.playerRef.group.visible = true;
    this.renderer.render(this.scene, this.camera);
    return blobPromise;
  }

  dispose(): void {
    this.detach();
    this.disposed = true;
    void this.materials?.dispose();
    this.materials = null;
    this.assets = null;
    this.baseTracker.dispose();
    this.controls.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}

let sharedViewport: ModelViewportController | null = null;

/**
 * Acquires the warm singleton 3D Studio WebGL viewport so compiled shaders,
 * materials, and decoded textures stay hot across modal open/close cycles.
 */
export function acquireModelViewport(
  wrap: HTMLDivElement,
  cb: ViewportCallbacks,
): ModelViewportController {
  sharedViewport ??= new ModelViewportController();
  sharedViewport.attach(wrap, cb);
  return sharedViewport;
}

export function releaseModelViewport(ctrl: ModelViewportController): void {
  ctrl.detach();
}

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => {
    sharedViewport?.dispose();
    sharedViewport = null;
  });
}

if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    sharedViewport?.dispose();
    sharedViewport = null;
  });
}
