import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { parseXAnim, type XAnim } from '@cod2-web/formats';
import {
  animationLength,
  AssetManager,
  createSceneUniforms,
  FxSystem,
  GAME_TO_SCENE,
  initLightDefs,
  ModelMaterials,
  SceneLights,
  sceneToGame,
  type AnimatedModel,
  type SceneUniforms,
  type SkeletonBone,
} from '@cod2-web/renderer';
import type { GameFileSystem } from '@cod2-web/vfs';
import { ResourceTracker } from '../../lib/resourceTracker';
import { getActiveGameFs, initGameFiles, vfsError } from '../../lib/sources';
import { HeatHazeRenderer } from '../effects/heatHaze';
import { AnimPlayer } from '../models/animPlayer';
import { applyImageOverrides, applySun, LIGHTING_CONFIGS } from '../models/lighting';
import { buildModel } from '../models/modelBuild';
import { computeSceneBounds, frameCamera, StudioStage } from '../models/stage';
import { DEFAULT_SUN_SETTINGS, type PlayerRefStance } from '../models/types';
import {
  crossedNotes,
  effectFile,
  finishedPlays,
  START_NOTE_TOKEN,
  type FollowedPlay,
  type NoteEffectBinding,
} from './noteTriggers';

const CLEAR_COLOR = 0x0b0e14;
const MAX_FRAME_SEC = 0.1;
/** After this many models, leaving the page frees what they loaded. */
const MAX_LOADS_KEPT = 80;

export interface AnimViewportCallbacks {
  readonly onStatus: (status: 'loading' | 'ready' | 'error', error?: string) => void;
  readonly onAnimLoaded: (anim: XAnim) => void;
  readonly onModelLoaded: (bones: readonly SkeletonBone[]) => void;
  readonly onAnimTime: (timeSec: number) => void;
  readonly onPlayingChange: (playing: boolean) => void;
  readonly onNoteFired: (noteName: string) => void;
}

const NOOP_CB: AnimViewportCallbacks = {
  onStatus: () => undefined,
  onAnimLoaded: () => undefined,
  onModelLoaded: () => undefined,
  onAnimTime: () => undefined,
  onPlayingChange: () => undefined,
  onNoteFired: () => undefined,
};

/**
 * Combined 3D viewport for Animations (`/anims`): renders an AnimatedModel driven by
 * AnimPlayer alongside an FxSystem that triggers .efx bursts on crossed notetracks.
 */
export class AnimViewportController {
  private readonly canvas = document.createElement('canvas');
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(45, 1, 0.5, 12000);
  private readonly controls: OrbitControls;
  private readonly worldRoot = new THREE.Group();
  private readonly uniforms: SceneUniforms = createSceneUniforms();
  private readonly sceneLights = new SceneLights();
  private readonly tracker = new ResourceTracker();
  private readonly modelTracker = new ResourceTracker();
  private readonly stage: StudioStage;
  private readonly player = new AnimPlayer();

  private readonly tmpMat = new THREE.Matrix4();
  private readonly tmpOrigin = new THREE.Vector3();
  private readonly tmpForward = new THREE.Vector3();
  private readonly tmpUp = new THREE.Vector3();
  private readonly tmpEye = new THREE.Vector3();

  private wrap: HTMLDivElement | null = null;
  private ro: ResizeObserver | null = null;
  private cb: AnimViewportCallbacks = NOOP_CB;
  private width = 1;
  private height = 1;
  private disposed = false;

  private fs: GameFileSystem | null = null;
  private assets: AssetManager | null = null;
  private materials: ModelMaterials | null = null;
  private fx: FxSystem | null = null;
  private model: AnimatedModel | null = null;
  private bounds = new THREE.Box3(new THREE.Vector3(-16, 0, -16), new THREE.Vector3(16, 32, 16));
  private readonly haze: HeatHazeRenderer;

  private anim: XAnim | null = null;
  private animId: string | null = null;
  private modelId: string | null = null;
  private bindings: readonly NoteEffectBinding[] = [];
  private ownEffectTexts: ReadonlyMap<string, string> = new Map();
  private plays: FollowedPlay[] = [];
  private fxTimeMs = 0;
  private fxSeed = 1001;
  /** The animation was put at its current time, so the notes right there still have to fire. */
  private notesDue = false;
  private playing = true;
  private speed = 1;
  private rootMotion = false;

  private rafId = 0;
  private inTick = false;
  private lastNow = performance.now();
  private loadGen = 0;
  private loadsSinceDrop = 0;
  private lastFramedModelId: string | null = null;

  constructor() {
    this.canvas.className = 'block h-full w-full touch-none';
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.renderer.setClearColor(CLEAR_COLOR, 1);
    this.haze = new HeatHazeRenderer(this.renderer);

    this.camera.position.set(70, 48, 92);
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

    applySun(this.uniforms, 'studio', DEFAULT_SUN_SETTINGS);
    applyImageOverrides(this.uniforms, 'lit', DEFAULT_SUN_SETTINGS);

    const onVis = () => {
      if (this.wrap && !document.hidden) {
        this.lastNow = performance.now();
        this.requestRender();
      }
    };
    document.addEventListener('visibilitychange', onVis);
    this.tracker.addCleanup(() => document.removeEventListener('visibilitychange', onVis));
  }

  attach(wrap: HTMLDivElement, cb: AnimViewportCallbacks): void {
    if (this.disposed) return;
    if (this.wrap) this.detach();
    this.wrap = wrap;
    this.cb = cb;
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
    this.ro = new ResizeObserver(resize);
    this.ro.observe(wrap);

    this.lastNow = performance.now();
    this.requestRender();
  }

  detach(): void {
    this.loadGen++;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
    this.ro?.disconnect();
    this.ro = null;
    this.controls.enabled = false;
    this.controls.autoRotate = false;
    this.player.stop();
    this.clearFx();
    this.cleanupModel();
    this.lastFramedModelId = null;
    this.modelId = null;
    this.anim = null;
    this.animId = null;
    this.renderer.setClearColor(CLEAR_COLOR, 1);
    this.renderer.clear();
    this.canvas.remove();
    this.wrap = null;
    this.cb = NOOP_CB;
    if (this.loadsSinceDrop >= MAX_LOADS_KEPT) void this.dropAssets();
  }

  setDisplay(grid: boolean, stance: PlayerRefStance, turntable: boolean): void {
    this.stage.grid.visible = grid;
    this.stage.setStance(stance);
    this.controls.autoRotate = turntable;
    this.requestRender();
  }

  setPlayback(playing: boolean, speed: number, rootMotion: boolean): void {
    this.playing = playing;
    this.speed = speed;
    this.rootMotion = rootMotion;
    this.player.set(this.anim, playing, speed, rootMotion);
    this.requestRender();
  }

  seek(timeSec: number): void {
    this.player.seek(timeSec);
    this.notesDue = true;
    this.clearFx();
    this.requestRender();
  }

  restart(): void {
    this.seek(0);
  }

  resetCamera(): void {
    const prevInTick = this.inTick;
    this.inTick = true;
    try {
      frameCamera(this.camera, this.controls, this.bounds);
    } finally {
      this.inTick = prevInTick;
    }
    this.stage.placeGrid(this.bounds);
    this.stage.placePlayer(this.bounds);
    this.requestRender();
  }

  setBindings(bindings: readonly NoteEffectBinding[], ownTexts: ReadonlyMap<string, string>): void {
    this.bindings = bindings;
    void this.syncEffects(ownTexts, bindings);
  }

  /** Fires one binding immediately at the bone's current posed transform. */
  triggerBindingNow(binding: NoteEffectBinding): void {
    if (!this.fx || !this.model) return;
    this.spawnBoundEffect(binding);
    this.requestRender();
  }

  async loadScene(
    modelId: string,
    animId: string,
    ownTexts: ReadonlyMap<string, string>,
  ): Promise<void> {
    const gen = ++this.loadGen;
    const stale = () => gen !== this.loadGen || this.disposed;
    this.cb.onStatus('loading');

    try {
      const fs = getActiveGameFs() ?? (await initGameFiles());
      if (stale()) return;
      if (!fs) throw new Error(vfsError() ?? 'No game files loaded.');

      if (!this.assets || !this.materials || !this.fx || this.fs !== fs) {
        await this.dropAssets();
        if (stale()) return;
        this.fs = fs;
        this.assets = new AssetManager(fs);
        this.assets.useRenderer(this.renderer);
        this.materials = new ModelMaterials(this.assets, this.uniforms);
        this.fx = new FxSystem({
          assets: this.assets,
          uniforms: this.uniforms,
          parent: this.scene,
        });
        this.fx.marks = false;
        this.ownEffectTexts = new Map();
        await initLightDefs(this.assets, this.uniforms);
        if (stale()) return;
      }

      const needModel = this.modelId !== modelId || !this.model;
      const needAnim = this.animId !== animId || !this.anim;

      const [built, rawAnim] = await Promise.all([
        needModel ? buildModel(this.assets, this.materials, modelId, 0, [], stale) : null,
        needAnim ? fs.tryRead(`xanim/${animId}`) : null,
      ]);
      if (!stale()) await this.syncEffects(ownTexts, this.bindings);
      if (stale()) {
        built?.model.dispose();
        return;
      }

      // A mod was indexed or its thumbnail made: nothing changed on stage
      if (!needModel && !needAnim) {
        this.cb.onStatus('ready');
        return;
      }

      if (needModel) {
        if (!built) throw new Error(`Missing xmodel/${modelId}`);
        this.cleanupModel();
        this.model = built.model;
        this.modelId = modelId;
        this.loadsSinceDrop++;
        this.player.resetPose(built.bind?.anim ?? null);
        if (built.bind) built.model.pose(built.bind.anim, 0);
        built.model.object.updateMatrixWorld(true);
        const { probeRgb, probeSun } = LIGHTING_CONFIGS.studio;
        built.model.lighting.setGround(probeRgb[0], probeRgb[1], probeRgb[2], probeSun);
        this.worldRoot.add(built.model.object);

        this.bounds = computeSceneBounds(built.model);
        if (this.lastFramedModelId !== modelId) {
          this.lastFramedModelId = modelId;
          this.resetCamera();
        } else {
          this.stage.placePlayer(this.bounds);
        }
        this.cb.onModelLoaded(built.model.bones);
      }

      if (needAnim) {
        if (!rawAnim) throw new Error(`Missing xanim/${animId}`);
        this.anim = parseXAnim(rawAnim);
        this.animId = animId;
        this.cb.onAnimLoaded(this.anim);
      }

      this.player.set(this.anim, this.playing, this.speed, this.rootMotion);
      this.seek(0);
      this.cb.onAnimTime(0);
      this.cb.onStatus('ready');
    } catch (err) {
      if (!stale()) {
        // They remember that the file failed
        void this.dropAssets();
        this.requestRender();
        this.cb.onStatus('error', err instanceof Error ? err.message : String(err));
      }
    }
  }

  private async syncEffects(
    ownTexts: ReadonlyMap<string, string>,
    bindings: readonly NoteEffectBinding[],
  ): Promise<void> {
    const fx = this.fx;
    if (!fx) return;
    const changed = [...new Set([...this.ownEffectTexts.keys(), ...ownTexts.keys()])].filter(
      (p) => this.ownEffectTexts.get(p) !== ownTexts.get(p),
    );
    this.ownEffectTexts = new Map(ownTexts);
    if (changed.length > 0) {
      // What is alive holds elements of the old text
      this.clearFx();
      await Promise.all(changed.map((p) => fx.overrideEffect(p, ownTexts.get(p) ?? null)));
    }
    const paths = [...new Set(bindings.map((b) => effectFile(b.effectId)))];
    if (paths.length > 0) await fx.preload(paths);
  }

  private resolveTagTransform(tag: string): {
    origin: THREE.Vector3;
    forward: THREE.Vector3;
    up: THREE.Vector3;
  } {
    const mat = tag && this.model ? this.model.boneMatrix(tag, this.tmpMat) : null;
    if (mat) {
      const e = mat.elements;
      this.tmpOrigin.set(e[12], e[13], e[14]);
      this.tmpForward.set(e[0], e[1], e[2]).normalize();
      this.tmpUp.set(e[8], e[9], e[10]).normalize();
      return { origin: this.tmpOrigin, forward: this.tmpForward, up: this.tmpUp };
    }
    const me = this.model?.object.matrix.elements;
    this.tmpOrigin.set(me ? me[12] : 0, me ? me[13] : 0, me ? me[14] : 0);
    this.tmpForward.set(1, 0, 0);
    this.tmpUp.set(0, 0, 1);
    return { origin: this.tmpOrigin, forward: this.tmpForward, up: this.tmpUp };
  }

  private spawnBoundEffect(binding: NoteEffectBinding): void {
    if (!this.fx) return;
    const file = effectFile(binding.effectId);
    const { origin, forward, up } = this.resolveTagTransform(binding.tag);
    const handle = this.fx.playEffect(file, origin, forward, up, this.fxTimeMs, this.fxSeed++);
    this.fx.markAttached(handle);
    this.plays.push({ handle, file, tag: binding.tag, bornAtMs: this.fxTimeMs });
  }

  private fireBindingsForNote(noteName: string): void {
    let matched = false;
    for (const b of this.bindings) {
      if (b.noteName === noteName) {
        this.spawnBoundEffect(b);
        matched = true;
      }
    }
    if (matched) this.cb.onNoteFired(noteName);
  }

  private clearFx(): void {
    this.fx?.clear();
    this.plays = [];
    this.fxTimeMs = 0;
  }

  private cleanupModel(): void {
    if (this.model) {
      this.worldRoot.remove(this.model.object);
      this.model.dispose();
      this.model = null;
    }
    this.modelTracker.dispose();
    this.player.resetPose(null);
  }

  private async dropAssets(): Promise<void> {
    const { assets, materials, fx } = this;
    this.clearFx();
    this.loadsSinceDrop = 0;
    this.fs = null;
    this.assets = null;
    this.materials = null;
    this.fx = null;
    this.modelId = null;
    this.animId = null;
    this.anim = null;
    this.cleanupModel();
    fx?.dispose();
    await materials?.dispose();
    assets?.beginMap();
    assets?.beginMap();
  }

  private requestRender(): void {
    if (this.disposed || !this.wrap || this.inTick) return;
    if (!this.rafId && !document.hidden) {
      this.lastNow = performance.now();
      this.rafId = requestAnimationFrame(this.tick);
    }
  }

  private readonly tick = (now: number): void => {
    this.rafId = 0;
    if (this.disposed || !this.wrap || document.hidden) return;

    this.inTick = true;
    let dampedMoved = false;
    try {
      const dt = Math.min(MAX_FRAME_SEC, Math.max(0, (now - this.lastNow) * 0.001));
      this.lastNow = now;

      dampedMoved = this.controls.update(dt);
      this.stepSimulation(dt);
      this.drawFrame();
    } finally {
      this.inTick = false;
    }

    const keepGoing =
      this.player.running || this.plays.length > 0 || this.controls.autoRotate || dampedMoved;
    if (!this.disposed && !this.rafId && !document.hidden && keepGoing) {
      this.rafId = requestAnimationFrame(this.tick);
    }
  };

  private stepSimulation(dt: number): void {
    const anim = this.anim;
    const prevTime = this.player.time;
    const wasRunning = this.player.running;

    if (this.model) {
      this.player.advance(dt, this.cb);
      this.player.pose(this.model);
    }

    if (anim && wasRunning && dt > 0) {
      const duration = animationLength(anim);
      const wrapped = anim.looping && duration > 0 && prevTime + dt * this.speed >= duration;
      const due = this.notesDue;
      this.notesDue = false;
      if (wrapped || (due && prevTime === 0)) this.fireBindingsForNote(START_NOTE_TOKEN);
      for (const hit of crossedNotes(
        anim.notes,
        prevTime,
        this.player.time,
        duration,
        wrapped,
        due,
      )) {
        this.fireBindingsForNote(hit.name);
      }
    }

    const fx = this.fx;
    if (!fx || this.plays.length === 0) return;
    this.fxTimeMs += dt * 1000 * this.speed;
    const done = finishedPlays(this.plays, this.fxTimeMs, (file) => fx.effectDuration(file));
    if (done.size > 0) {
      for (const play of done) fx.stopEffect(play.handle, true);
      this.plays = this.plays.filter((p) => !done.has(p));
    }
    for (const play of this.plays) {
      const { origin, forward, up } = this.resolveTagTransform(play.tag);
      fx.setEffectTransform(play.handle, origin, forward, up);
    }
    fx.simulate(this.fxTimeMs);
  }

  private drawFrame(): void {
    sceneToGame(this.camera.position, this.tmpEye);
    this.uniforms.eyePosition.value.copy(this.tmpEye);
    this.uniforms.gameTime.value = this.fxTimeMs * 0.001;

    this.sceneLights.clear();
    if (this.fx) {
      this.fx.draw(this.fxTimeMs, this.camera);
      for (const { position, radius, color } of this.fx.lights) {
        this.sceneLights.add(position, radius, color.r, color.g, color.b);
      }
    }
    this.sceneLights.apply(this.uniforms, this.camera, this.tmpEye);

    this.haze.render(this.scene, this.camera, this.fx?.sprites);
  }

  dispose(): void {
    this.disposed = true;
    this.detach();
    void this.dropAssets();
    this.haze.dispose();
    this.tracker.dispose();
    this.controls.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}

let sharedAnimViewport: AnimViewportController | null = null;

export function acquireAnimViewport(
  wrap: HTMLDivElement,
  cb: AnimViewportCallbacks,
): AnimViewportController {
  sharedAnimViewport ??= new AnimViewportController();
  sharedAnimViewport.attach(wrap, cb);
  return sharedAnimViewport;
}

export function releaseAnimViewport(ctrl: AnimViewportController): void {
  ctrl.detach();
}

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => {
    sharedAnimViewport?.dispose();
    sharedAnimViewport = null;
  });
}

import.meta.hot?.dispose(() => {
  sharedAnimViewport?.dispose();
  sharedAnimViewport = null;
});
