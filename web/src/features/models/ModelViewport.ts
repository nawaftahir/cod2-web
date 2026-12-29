import * as THREE from 'three';
import type { XAnim, XModel } from '@cod2-web/formats';
import {
  AssetManager,
  ModelMaterials,
  type AnimatedModel,
  type SkeletonBone,
} from '@cod2-web/renderer';
import { getActiveGameFs, initGameFiles, vfsError } from '../../lib/sources';
import { ResourceTracker } from '../../lib/resourceTracker';
import { AnimPlayer } from './animPlayer';
import { applyImageOverrides, applySun, LIGHTING_CONFIGS } from './lighting';
import { buildModel, type BuiltModel, type SurfaceDetail } from './modelBuild';
import { ModelSurfaces } from './modelSurfaces';
import { PoseOverlays, type ProjectedTagPin, type TagPinMeta } from './poseOverlays';
import { buildBoundsBox, computeSceneBounds } from './stage';
import { StudioView } from './studioView';
import {
  DEFAULT_SUN_SETTINGS,
  type AttachmentSpec,
  type DisplayFlags,
  type LightingPreset,
  type ShadingMode,
  type SunSettings,
} from './types';

export interface LoadedViewportModel {
  readonly xmodel: XModel;
  readonly bones: readonly SkeletonBone[];
  readonly boundsSize: readonly [number, number, number];
  readonly boundsMin: readonly [number, number, number];
  readonly boundsMax: readonly [number, number, number];
  readonly surfaces: readonly SurfaceDetail[];
  readonly autoBindAnimId: string | null;
}

export interface ViewportCallbacks {
  readonly onStatus: (status: 'loading' | 'ready' | 'fallback', error?: string) => void;
  readonly onLoaded: (info: LoadedViewportModel) => void;
  readonly onAnimTime: (time: number) => void;
  readonly onPlayingChange: (playing: boolean) => void;
  readonly onTagList: (tags: readonly TagPinMeta[]) => void;
  readonly onTagPositions: (pins: readonly ProjectedTagPin[]) => void;
}

const NOOP_CALLBACKS: ViewportCallbacks = {
  onStatus: () => undefined,
  onLoaded: () => undefined,
  onAnimTime: () => undefined,
  onPlayingChange: () => undefined,
  onTagList: () => undefined,
  onTagPositions: () => undefined,
};

const DEFAULT_FLAGS: DisplayFlags = {
  showSkeleton: false,
  showTags: false,
  showCollision: false,
  showGrid: true,
  showBbox: false,
  playerStance: 'off',
  turntable: false,
  selectedBoneIndex: -1,
};

export class ModelViewportController {
  private readonly view = new StudioView({
    beforeRender: (dt) => this.updateModel(dt),
    afterRender: () => this.projectTagPins(),
    isMoving: () => this.flags.turntable || this.player.running || this.hasAnimatedShader,
  });
  private readonly surfaces = new ModelSurfaces();
  private readonly player = new AnimPlayer();
  private readonly modelTracker = new ResourceTracker();

  private cb: ViewportCallbacks = NOOP_CALLBACKS;
  private loadedSinceTrim = 0;

  private assets: AssetManager | null = null;
  private materials: ModelMaterials | null = null;
  private model: AnimatedModel | null = null;
  private overlays: PoseOverlays | null = null;
  private bboxLines: THREE.LineSegments | null = null;
  private bounds = new THREE.Box3(new THREE.Vector3(-16, 0, -16), new THREE.Vector3(16, 32, 16));
  private lastFramedModelId: string | null = null;
  private hasAnimatedShader = false;
  private hasTagPins = false;

  private lighting: LightingPreset = 'studio';
  private sun: SunSettings = DEFAULT_SUN_SETTINGS;
  private shading: ShadingMode = 'lit';
  private flags: DisplayFlags = DEFAULT_FLAGS;

  private overlaysDirty = true;
  private loadGen = 0;

  constructor() {
    this.applyLighting();
  }

  attach(wrap: HTMLDivElement, cb: ViewportCallbacks): void {
    if (this.view.disposed) return;
    if (this.view.attached) this.detach();
    this.cb = cb;
    this.view.attach(wrap);
  }

  detach(): void {
    this.loadGen++;
    this.flags = { ...this.flags, turntable: false };
    this.player.stop();
    this.lastFramedModelId = null;

    this.cleanupModel();
    this.view.detach();
    this.cb = NOOP_CALLBACKS;

    // Periodically trim VRAM after extended browsing sessions while keeping common browsing warm
    if (this.loadedSinceTrim >= 80 && this.materials && this.assets) {
      this.loadedSinceTrim = 0;
      const oldMats = this.materials;
      const assets = this.assets;
      this.materials = new ModelMaterials(assets, this.view.uniforms);
      void oldMats.dispose().then(() => {
        assets.beginMap();
        assets.beginMap();
      });
    }
  }

  private updateModel(dt: number): void {
    if (!this.model) return;
    this.player.advance(dt, this.cb);
    if (this.player.pose(this.model)) this.overlaysDirty = true;
    if (this.overlaysDirty) this.overlays?.update(this.flags);
    this.overlaysDirty = false;
  }

  private projectTagPins(): void {
    if (!this.overlays || !this.hasTagPins) return;
    const { camera, width, height } = this.view;
    this.cb.onTagPositions(this.overlays.projectTagPins(camera, width, height));
  }

  setLighting(preset: LightingPreset, sun: SunSettings): void {
    this.lighting = preset;
    this.sun = sun;
    this.applyLighting();
    this.view.requestRender();
  }

  private applyLighting(): void {
    applySun(this.view.uniforms, this.lighting, this.sun);
    applyImageOverrides(this.view.uniforms, this.shading, this.sun);
    const { probeRgb, probeSun } = LIGHTING_CONFIGS[this.lighting];
    const b = this.sun.ambientBoost;
    this.model?.lighting.setGround(probeRgb[0] * b, probeRgb[1] * b, probeRgb[2] * b, probeSun);
  }

  setShading(mode: ShadingMode): void {
    this.shading = mode;
    applyImageOverrides(this.view.uniforms, mode, this.sun);
    this.surfaces.setShading(mode);
    this.view.requestRender();
  }

  setDisplayFlags(flags: DisplayFlags): void {
    const tagsChanged = this.flags.showTags !== flags.showTags;
    this.flags = flags;
    this.overlaysDirty = true;
    this.view.stage.setStance(flags.playerStance);
    this.view.stage.grid.visible = flags.showGrid;
    this.view.setTurntable(flags.turntable);
    if (this.bboxLines) this.bboxLines.visible = flags.showBbox;
    if (tagsChanged) this.emitTagList();
    this.view.requestRender();
  }

  setSurfaceVisibility(hidden: ReadonlySet<number>, solo: number | null): void {
    this.surfaces.setVisibility(hidden, solo);
    this.view.requestRender();
  }

  setAnimation(anim: XAnim | null, playing: boolean, speed: number, rootMotion: boolean): void {
    this.player.set(anim, playing, speed, rootMotion);
    this.view.requestRender();
  }

  seekAnimation(timeSec: number): void {
    this.player.seek(timeSec);
    this.view.requestRender();
  }

  getBindAnimation(): XAnim | null {
    return this.player.bind;
  }

  resetCamera(): void {
    this.view.frame(this.bounds);
    this.view.requestRender();
  }

  private cleanupModel(): void {
    this.surfaces.clear();
    if (this.model) {
      this.view.worldRoot.remove(this.model.object);
      this.model.dispose();
      this.model = null;
    }
    if (this.overlays) this.view.worldRoot.remove(this.overlays.root);
    if (this.bboxLines) this.view.scene.remove(this.bboxLines);
    this.modelTracker.dispose();
    this.overlays = null;
    this.bboxLines = null;
    this.player.resetPose(null);
    this.overlaysDirty = true;
    this.hasAnimatedShader = false;
    this.emitTagList();
  }

  /** An empty list is only sent to remove pins. */
  private emitTagList(): void {
    const pins = this.flags.showTags ? (this.overlays?.tagPins() ?? []) : [];
    if (pins.length > 0 || this.hasTagPins) this.cb.onTagList(pins);
    this.hasTagPins = pins.length > 0;
  }

  async loadModel(
    modelId: string,
    lodIndex: number,
    attachments: readonly AttachmentSpec[],
  ): Promise<void> {
    const gen = ++this.loadGen;
    const stale = () => gen !== this.loadGen || this.view.disposed;
    this.cb.onStatus('loading');

    try {
      const fs = getActiveGameFs() ?? (await initGameFiles());
      if (stale()) return;
      if (!fs) throw new Error(vfsError() ?? 'No game files.');

      if (!this.assets || !this.materials || this.assets.fs !== fs) {
        await this.dropAssets();
        if (stale()) return;
        this.assets = new AssetManager(fs);
        this.assets.useRenderer(this.view.renderer);
        this.materials = new ModelMaterials(this.assets, this.view.uniforms);
      }

      const built = await buildModel(
        this.assets,
        this.materials,
        modelId,
        lodIndex,
        attachments,
        stale,
      );
      if (!built) return;

      this.cleanupModel();
      const pendingDetails = this.showModel(built);
      if (pendingDetails.length > 0) {
        void Promise.allSettled(pendingDetails).then(() => {
          if (!stale()) this.view.requestRender();
        });
      }
      if (this.lastFramedModelId !== modelId) {
        this.lastFramedModelId = modelId;
        this.view.frame(this.bounds);
      } else {
        this.view.stage.placePlayer(this.bounds);
      }

      this.loadedSinceTrim++;
      const { mins, maxs } = built.xmodel;
      this.cb.onLoaded({
        xmodel: built.xmodel,
        bones: built.model.bones,
        boundsSize: [maxs[0] - mins[0], maxs[1] - mins[1], maxs[2] - mins[2]],
        boundsMin: mins,
        boundsMax: maxs,
        surfaces: built.surfaces,
        autoBindAnimId: built.bind?.id ?? null,
      });
      this.cb.onStatus('ready');
      this.view.requestRender();
    } catch (err) {
      if (!stale()) {
        // They remember that the file failed
        void this.dropAssets();
        this.cb.onStatus('fallback', err instanceof Error ? err.message : String(err));
      }
    }
  }

  /** Frees the model and all files loaded so far. */
  private async dropAssets(): Promise<void> {
    const { assets, materials } = this;
    this.assets = null;
    this.materials = null;
    this.cleanupModel();
    await materials?.dispose();
    // Frees what was loaded before this call and the one before it: all of it
    assets?.beginMap();
    assets?.beginMap();
  }

  /** Returns the detail textures that still load. */
  private showModel({ model, xmodel, surfaces, bodySurfaces, bind }: BuiltModel) {
    this.model = model;
    this.player.resetPose(bind?.anim ?? null);
    if (bind) model.pose(bind.anim, 0);
    model.object.updateMatrixWorld(true);
    this.hasAnimatedShader = surfaces.some((s) =>
      /flag|scroll|water|objective/i.test(s.techniqueSet),
    );
    const pendingDetails = this.surfaces.show(model, bodySurfaces, this.modelTracker);
    this.view.worldRoot.add(model.object);

    this.bounds = computeSceneBounds(model);
    this.bboxLines = buildBoundsBox(this.modelTracker, this.bounds);
    this.bboxLines.visible = this.flags.showBbox;
    this.view.scene.add(this.bboxLines);

    const size = this.bounds.getSize(new THREE.Vector3()).length();
    const axisLength = Math.max(1.5, Math.min(10, size * 0.065));
    this.overlays = new PoseOverlays(this.modelTracker, model, xmodel, axisLength);
    this.view.worldRoot.add(this.overlays.root);
    this.emitTagList();
    this.applyLighting();
    return pendingDetails;
  }

  captureTransparentPng(): Promise<Blob | null> {
    if (this.view.disposed) return Promise.resolve(null);
    return this.view.capture(this.bboxLines);
  }

  dispose(): void {
    this.detach();
    void this.materials?.dispose();
    this.materials = null;
    this.assets = null;
    this.view.dispose();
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
