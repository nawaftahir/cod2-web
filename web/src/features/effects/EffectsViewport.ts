import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { efxPath, parseEfx, type EfxElement } from '@cod2-web/formats';
import {
  AssetManager,
  createSceneUniforms,
  FxSystem,
  gameToScene,
  initLightDefs,
  SceneLights,
  sceneToGame,
} from '@cod2-web/renderer';
import type { GameFileSystem } from '@cod2-web/vfs';
import { ResourceTracker } from '../../lib/resourceTracker';
import { isPreviewed } from './elements';
import { createRigTrace, RIGS, rigPose, scatterPoses, surfacePose, type FxPose } from './rigs';
import { mergeTransparent } from './snapshot';
import { RigStage } from './stage';
import { FxTimeline } from './timeline';
import type { EffectAim, EffectBackdrop, EffectRigPreset, EffectTelemetry } from './types';

export interface StageDisplay {
  readonly backdrop: EffectBackdrop;
  readonly grid: boolean;
  readonly player: boolean;
  readonly lights: boolean;
  readonly marks: boolean;
}

export interface StagePlayback {
  readonly playing: boolean;
  /** Time between automatic plays, 0 for none. */
  readonly repeatMs: number;
  readonly speed: number;
  /** Every play uses the same seed. */
  readonly seedLocked: boolean;
}

export interface StageEffect {
  readonly fs: GameFileSystem;
  /** Path of the file, `fx/...efx`. */
  readonly file: string;
  /** What the file holds; null when it is not in the game files. */
  readonly text: string | null;
  /** Edited files by path, played in place of the real ones. */
  readonly edits: ReadonlyMap<string, string>;
}

export interface StageCallbacks {
  readonly onLoading: (loading: boolean) => void;
  readonly onTelemetry: (stats: EffectTelemetry) => void;
  readonly onLog: (lines: readonly string[]) => void;
}

const MAX_LOG_LINES = 200;
const MAX_FRAME_MS = 100;
const TELEMETRY_MS = 100;
/** How much of an effect is looked at to frame it. */
const FRAMING_MS = 3000;
const FRAMING_STEP_MS = 100;
const WEATHER_RADIUS = 200;
const BURST_PLAYS = 5;
const BURST_GAP_MS = 100;
/** How far a burst spreads, as a part of what the camera shows. */
const BURST_REACH = 0.8;
const FOV = 48;

/** Largest size of an element's particles, in units. */
function elementSize(el: EfxElement): number {
  const { values, scale } = el.graphs.size;
  return values.reduce((a, b) => Math.max(a, b), 0) * Math.max(scale.min, scale.max);
}

export class EffectsViewport {
  private readonly canvas = document.createElement('canvas');
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(FOV, 1, 0.5, 16000);
  private readonly controls: OrbitControls;
  private readonly uniforms = createSceneUniforms();
  private readonly sceneLights = new SceneLights();
  private readonly tracker = new ResourceTracker();
  private readonly stage: RigStage;
  private readonly eye = new THREE.Vector3();

  private wrap: HTMLElement | null = null;
  private callbacks: StageCallbacks | null = null;

  private fs: GameFileSystem | null = null;
  private assets: AssetManager | null = null;
  private fx: FxSystem | null = null;
  private fxHasRoof = false;
  /** The edits `fx` plays now. */
  private edits: ReadonlyMap<string, string> = new Map();
  /** What the game printed, by effect: it prints a message only when it first reads a file. */
  private readonly logs = new Map<string, string[]>();
  private log: string[] = [];
  /** Messages about the texts in the editor, which the log panel has from the editor itself. */
  private sourceLines: ReadonlySet<string> = new Set();

  private effect: StageEffect | null = null;
  private timeline: FxTimeline | null = null;
  private loadId = 0;
  /** Elements `fx` plays, with their index in the file. */
  private readonly elementIndex = new Map<EfxElement, number>();
  private isShown: (index: number) => boolean = () => true;

  private rig: EffectRigPreset = 'floor';
  private aim: EffectAim = 'up';
  /** Set by picking a point on a surface. */
  private pickedPose: FxPose | null = null;
  private marks = true;
  private playback: StagePlayback = { playing: true, repeatMs: 0, speed: 1, seedLocked: true };
  private seed = 1337;
  /** Size of the effect as the camera was last fit to it. */
  private viewRadius = 90;
  /** The frame without its sprites, for heat haze. */
  private frameCopy: THREE.FramebufferTexture | null = null;

  private frameRequest = 0;
  private lastFrame = 0;
  private seekTo: number | null = null;
  private fps = 0;
  private lastReport = 0;
  private framesSinceReport = 0;
  /** Particles and lights alive at the last report. Marks stay for good, so they don't count. */
  private alive = 0;

  constructor() {
    this.canvas.className = 'block h-full w-full touch-none';
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    // A frame can take two passes, draw() resets the counts
    this.renderer.info.autoReset = false;

    this.controls = new OrbitControls(this.camera, this.canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.addEventListener('change', this.requestFrame);

    this.uniforms.sunDirection.value.set(0.45, 0.35, 0.82).normalize();
    this.stage = new RigStage(this.tracker, this.uniforms);
    this.stage.setRig(this.rig);
    this.scene.add(this.stage.group);

    document.addEventListener('visibilitychange', this.requestFrame);
    this.tracker.addCleanup(() =>
      document.removeEventListener('visibilitychange', this.requestFrame),
    );
    this.bindPicking();
  }

  /** Shows the canvas in an element; the result takes it out again. */
  attach(wrap: HTMLElement, callbacks: StageCallbacks): () => void {
    this.wrap = wrap;
    this.callbacks = callbacks;
    wrap.prepend(this.canvas);
    const observer = new ResizeObserver(() => this.resize(wrap.clientWidth, wrap.clientHeight));
    observer.observe(wrap);
    callbacks.onLog(this.log);

    return () => {
      observer.disconnect();
      if (this.wrap !== wrap) return;
      this.loadId++;
      cancelAnimationFrame(this.frameRequest);
      this.frameRequest = 0;
      this.canvas.remove();
      this.wrap = null;
      this.callbacks = null;
    };
  }

  setScene(rig: EffectRigPreset, aim: EffectAim): void {
    if (rig === this.rig && aim === this.aim) return;
    const isNewRig = rig !== this.rig;
    this.rig = rig;
    this.aim = aim;
    this.pickedPose = null;
    if (isNewRig) this.stage.setRig(rig);
    if (this.fx) this.connectRig(this.fx);
    if (this.effect && this.fxHasRoof !== (RIGS[rig].roof !== null)) {
      void this.load(this.effect);
      return;
    }
    this.resetCamera(isNewRig);
    this.restart();
  }

  setDisplay(display: StageDisplay): void {
    this.renderer.setClearColor(this.stage.setBackdrop(display.backdrop), 1);
    this.stage.setHelpers(display);
    this.marks = display.marks;
    if (this.fx) this.fx.marks = display.marks;
    this.requestFrame();
  }

  setPlayback(playback: StagePlayback): void {
    this.playback = playback;
    if (this.timeline) this.timeline.repeatMs = playback.repeatMs;
    this.requestFrame();
  }

  /** Which elements are drawn, by their index in the file. */
  setShown(isShown: (index: number) => boolean): void {
    this.isShown = isShown;
    this.applyShown();
    this.requestFrame();
  }

  /** Plays an effect. The one already on stage (an edit) keeps the camera and, while paused, its time. */
  async load(effect: StageEffect): Promise<void> {
    const id = ++this.loadId;
    const isSame = this.timeline?.path === effect.file && this.effect?.fs === effect.fs;
    const keptMs = isSame && !this.playback.playing ? this.playMs : 0;
    this.effect = effect;
    this.callbacks?.onLoading(true);
    try {
      const isNewSystem = !this.canPlay(effect.fs);
      const fx = isNewSystem ? this.createSystem(effect.fs) : this.fx;
      if (!fx) return;
      const changed = [...new Set([...this.edits.keys(), ...effect.edits.keys()])].filter(
        (path) => this.edits.get(path) !== effect.edits.get(path),
      );
      // What is alive holds elements of the old text
      if (!isSame || changed.length > 0) this.stopTimeline();
      this.edits = effect.edits;
      const texts = [[effect.file, effect.text], ...changed.map((p) => [p, effect.edits.get(p)])];
      this.sourceLines = new Set(
        texts.flatMap(([path, text]) => (path && text ? parseEfx(text, path).log : [])),
      );
      this.log = this.logs.get(effect.file) ?? [];
      this.callbacks?.onLog(this.log);
      await Promise.all(
        changed.map((path) => fx.overrideEffect(path, effect.edits.get(path) ?? null)),
      );
      await fx.preload([effect.file]);
      await this.indexElements(fx, effect, id);
      if (id !== this.loadId) return;

      this.applyShown();
      this.timeline = new FxTimeline(fx, effect.file, () => ({
        seed: this.nextSeed(),
        pose: this.pose(),
      }));
      this.timeline.repeatMs = this.playback.repeatMs;
      if (!isSame || isNewSystem) this.resetCamera(isNewSystem);
      this.restart();
      if (keptMs > 0) this.seekPlay(keptMs);
    } catch (err) {
      this.print(
        `Could not load ${effect.file}: ${err instanceof Error ? err.message : String(err)}`,
      );
    } finally {
      if (id === this.loadId) this.callbacks?.onLoading(false);
    }
  }

  /** Plays the effect again on top of what is alive. */
  trigger(): void {
    this.timeline?.play(this.pose(), this.nextSeed());
    this.requestFrame();
  }

  /** Plays it a few times shortly after each other, on different spots of the surface. */
  burst(): void {
    const { timeline } = this;
    if (!timeline) return;
    const trace = createRigTrace(RIGS[this.rig].quads);
    const poses = scatterPoses(this.pose(), BURST_PLAYS, this.viewRadius * BURST_REACH, trace);
    poses.forEach((pose, i) => {
      timeline.play(pose, this.nextSeed(), timeline.time + i * BURST_GAP_MS);
    });
    this.requestFrame();
  }

  /** Starts over from nothing, with the given seed or the current one. */
  restart(seed = this.seed): void {
    this.seed = seed >>> 0;
    this.seekTo = null;
    this.stage.setEmitter(this.pose());
    if (this.timeline) {
      this.timeline.moving = this.aim === 'orbit' ? (t) => rigPose(this.rig, 'orbit', t) : null;
      this.timeline.clear();
      this.timeline.play(this.pose(), this.seed);
    }
    this.requestFrame();
  }

  /** Goes to a time of the play on screen. */
  seekPlay(ms: number): void {
    if (!this.timeline) return;
    this.seekTo = this.timeline.playTime + Math.max(0, ms);
    this.requestFrame();
  }

  step(ms: number): void {
    if (!this.timeline) return;
    this.seekTo = Math.max(0, (this.seekTo ?? this.timeline.time) + ms);
    this.requestFrame();
  }

  /** Fits the effect to the view, from the side the rig is made for or from where the camera is. */
  resetCamera(resetAngle = true): void {
    const { center, radius } = this.measure();
    this.viewRadius = radius;
    const target = gameToScene(center, new THREE.Vector3());
    const dir = new THREE.Vector3().subVectors(this.camera.position, this.controls.target);
    if (resetAngle || dir.lengthSq() < 1) {
      gameToScene(new THREE.Vector3(...RIGS[this.rig].view), dir);
    }
    const halfAngle = THREE.MathUtils.degToRad(FOV / 2) * Math.min(1, this.camera.aspect);
    this.controls.target.copy(target);
    this.camera.position
      .copy(target)
      .addScaledVector(dir.normalize(), radius / Math.sin(halfAngle));
    this.controls.update();
    this.requestFrame();
  }

  /** The effect alone on a transparent background. */
  snapshot(): Promise<Blob | null> {
    const gl = this.renderer.getContext();
    const width = gl.drawingBufferWidth;
    const height = gl.drawingBufferHeight;
    const backdrop = this.renderer.getClearColor(new THREE.Color());
    const read = (background: number) => {
      const pixels = new Uint8Array(width * height * 4);
      this.renderer.setClearColor(background, 1);
      this.renderer.render(this.scene, this.camera);
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      return pixels;
    };
    this.stage.group.visible = false;
    const merged = new Uint8ClampedArray(width * height * 4);
    mergeTransparent(read(0x000000), read(0xffffff), merged);
    this.stage.group.visible = true;
    this.renderer.setClearColor(backdrop, 1);
    this.renderer.render(this.scene, this.camera);

    const out = document.createElement('canvas');
    out.width = width;
    out.height = height;
    const ctx = out.getContext('2d');
    if (!ctx) return Promise.resolve(null);
    const image = ctx.createImageData(width, height);
    const row = width * 4;
    // WebGL rows start at the bottom
    for (let y = 0; y < height; y++) {
      const from = (height - 1 - y) * row;
      image.data.set(merged.subarray(from, from + row), y * row);
    }
    ctx.putImageData(image, 0, 0);
    return new Promise((resolve) => {
      out.toBlob(resolve, 'image/png');
    });
  }

  dispose(): void {
    this.loadId++;
    cancelAnimationFrame(this.frameRequest);
    this.wrap = null;
    this.canvas.remove();
    this.fx?.dispose();
    this.frameCopy?.dispose();
    this.tracker.dispose();
    this.controls.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }

  private get playMs(): number {
    return this.timeline ? this.timeline.time - this.timeline.playTime : 0;
  }

  private pose(): FxPose {
    return this.pickedPose ?? rigPose(this.rig, this.aim, this.timeline?.time ?? 0);
  }

  private nextSeed(): number {
    if (!this.playback.seedLocked) this.seed = Math.floor(Math.random() * 0x1_0000_0000);
    return this.seed;
  }

  private print(line: string): void {
    if (this.sourceLines.has(line) || this.log.includes(line)) return;
    this.log = [...this.log.slice(1 - MAX_LOG_LINES), line];
    if (this.effect) this.logs.set(this.effect.file, this.log);
    this.callbacks?.onLog(this.log);
  }

  private stopTimeline(): void {
    this.timeline?.clear();
    this.timeline = null;
  }

  private connectRig(fx: FxSystem): void {
    const trace = createRigTrace(RIGS[this.rig].quads);
    fx.trace = trace;
    fx.markTrace = trace;
    fx.markWorld = this.stage.markWorld;
  }

  private canPlay(fs: GameFileSystem): boolean {
    return this.fx !== null && this.fs === fs && this.fxHasRoof === (RIGS[this.rig].roof !== null);
  }

  /** A roof can be given to an effect system only once, so the rig with one gets its own. */
  private createSystem(fs: GameFileSystem): FxSystem {
    this.stopTimeline();
    this.fx?.dispose();
    if (this.fs !== fs || !this.assets) {
      // Frees what was loaded before this call and the one before it: all of it
      this.assets?.beginMap();
      this.assets?.beginMap();
      this.fs = fs;
      this.assets = new AssetManager(fs);
      this.assets.useRenderer(this.renderer);
      void initLightDefs(this.assets, this.uniforms).then(this.requestFrame);
    }
    const fx = new FxSystem({ assets: this.assets, uniforms: this.uniforms, parent: this.scene });
    this.fx = fx;
    this.edits = new Map();
    this.logs.clear();
    fx.marks = this.marks;
    fx.print = (line) => this.print(line);
    const { roof } = RIGS[this.rig];
    this.fxHasRoof = roof !== null;
    if (roof !== null) {
      fx.outdoor.setSource({
        mins: [-256, -256, 0],
        maxs: [256, 256, roof + 32],
        trace: (x, y, top, bottom) =>
          Math.abs(x) <= roof && Math.abs(y) <= roof ? (top - roof) / (top - bottom) : 1,
      });
    }
    this.connectRig(fx);
    return fx;
  }

  /** Pairs what `fx` plays with the elements of the file: `fx` leaves out the ones it can't play. */
  private async indexElements(fx: FxSystem, effect: StageEffect, id: number): Promise<void> {
    const path = efxPath(effect.file);
    const def = await fx.load(path);
    if (id !== this.loadId) return;
    this.elementIndex.clear();
    const text = effect.edits.get(path) ?? effect.text;
    // A file that fails plays the game's default effect, which has other elements
    if (text === null || def?.name !== path) return;
    const indexes = parseEfx(text, path).elements.flatMap((el, i) => (isPreviewed(el) ? [i] : []));
    def.elements.forEach((el, i) => this.elementIndex.set(el.src, indexes[i]));
  }

  private applyShown(): void {
    if (!this.fx) return;
    this.fx.hiddenElements.clear();
    for (const [el, index] of this.elementIndex) {
      if (!this.isShown(index)) this.fx.hiddenElements.add(el);
    }
  }

  /** Where the effect's particles are and how far they spread, from a silent run of its first seconds. */
  private measure(): { center: THREE.Vector3; radius: number } {
    const { fx, timeline } = this;
    if (this.aim === 'orbit') return { center: new THREE.Vector3(0, 0, 56), radius: 130 };
    const { origin, forward, up } = this.pose();
    const samples: { pos: THREE.Vector3; size: number }[] = [];
    let isWeather = true;
    if (fx && timeline) {
      fx.clear();
      fx.playEffect(timeline.path, origin, forward, up, 0, this.seed);
      const end = Math.min(FRAMING_MS, fx.effectDuration(timeline.path)) + FRAMING_STEP_MS;
      for (let t = FRAMING_STEP_MS / 2; t < end; t += FRAMING_STEP_MS) {
        fx.simulate(t);
        fx.forEachLive(t, (el, pos) => {
          isWeather &&= el.kind === 'cloud';
          if (el.kind !== 'light') samples.push({ pos: pos.clone(), size: elementSize(el.src) });
        });
      }
      timeline.replay();
    }
    if (samples.length === 0) return { center: origin.clone(), radius: 90 };
    // Snow and rain fall over a whole area: they are looked at from inside
    if (isWeather) {
      return { center: origin.clone(), radius: WEATHER_RADIUS };
    }
    const center = new THREE.Vector3();
    for (const s of samples) center.addScaledVector(s.pos, 1 / samples.length);
    const reaches = samples
      .map((s) => s.pos.distanceTo(center) + s.size / 2)
      .toSorted((a, b) => a - b);
    // Leaves out the few pieces that fly far
    const reach = reaches[Math.floor(reaches.length * 0.85)];
    return { center, radius: THREE.MathUtils.clamp(reach * 1.25, 32, 900) };
  }

  private resize(width: number, height: number): void {
    if (width === 0 || height === 0) return;
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    // A new size clears the canvas
    this.draw();
  }

  /** Shift+click on a surface moves the effect there. */
  private bindPicking(): void {
    const ray = new THREE.Raycaster();
    let down: { x: number; y: number } | null = null;
    this.canvas.addEventListener('pointerdown', (e) => {
      down = e.shiftKey && e.button === 0 ? { x: e.clientX, y: e.clientY } : null;
    });
    this.canvas.addEventListener('pointerup', (e) => {
      if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4) return;
      down = null;
      if (this.aim === 'orbit') return;
      const box = this.canvas.getBoundingClientRect();
      const x = ((e.clientX - box.left) / box.width) * 2 - 1;
      const y = 1 - ((e.clientY - box.top) / box.height) * 2;
      ray.setFromCamera(new THREE.Vector2(x, y), this.camera);
      const hit = this.stage.pick(ray);
      if (!hit) return;
      this.pickedPose = surfacePose(hit.point, hit.normal);
      this.restart();
    });
  }

  private readonly requestFrame = (): void => {
    if (!this.wrap || this.frameRequest || document.hidden) return;
    this.lastFrame = performance.now();
    this.frameRequest = requestAnimationFrame(this.onFrame);
  };

  private readonly onFrame = (now: number): void => {
    this.frameRequest = 0;
    const elapsed = Math.min(MAX_FRAME_MS, Math.max(0, now - this.lastFrame));
    const { timeline, playback } = this;
    if (timeline) {
      if (this.seekTo !== null) timeline.seek(this.seekTo);
      else if (playback.playing) timeline.advance(timeline.time + elapsed * playback.speed);
      this.seekTo = null;
      if (timeline.moving) this.stage.setEmitter(timeline.moving(timeline.time));
    }
    // While the camera glides this asks for the next frame (`change`)
    this.controls.update();
    this.draw();

    const isRunning = playback.playing && timeline !== null && !this.isOver(timeline);
    this.framesSinceReport++;
    if (now - this.lastReport >= TELEMETRY_MS || !isRunning) this.report(now);
    if (isRunning) this.requestFrame();
    this.lastFrame = now;
  };

  /** Nothing left to see, so no more frames until something changes. */
  private isOver(timeline: FxTimeline): boolean {
    if (!this.fx || timeline.repeatMs > 0 || timeline.waiting || this.alive > 0) return false;
    return this.playMs > this.fx.effectDuration(timeline.path) + 2 * TELEMETRY_MS;
  }

  private draw(): void {
    this.renderer.info.reset();
    const time = this.timeline?.time ?? 0;
    sceneToGame(this.camera.position, this.eye);
    this.uniforms.eyePosition.value.copy(this.eye);
    this.uniforms.gameTime.value = time / 1000;
    this.sceneLights.clear();
    if (this.fx) {
      this.fx.draw(time, this.camera);
      for (const { position, radius, color } of this.fx.lights) {
        this.sceneLights.add(position, radius, color.r, color.g, color.b);
      }
      this.stage.updateLights(this.fx.lights);
    }
    this.sceneLights.apply(this.uniforms, this.camera, this.eye);
    const sprites = this.fx?.sprites;
    if (!sprites?.distorted) {
      this.renderer.render(this.scene, this.camera);
      return;
    }
    // Heat haze bends what is behind it, so it needs a picture of the rest first
    sprites.mesh.visible = false;
    this.renderer.render(this.scene, this.camera);
    sprites.mesh.visible = true;
    sprites.drawFeathered(this.renderer, this.camera, null, this.copyFrame());
  }

  private copyFrame(): THREE.Texture {
    const { width, height } = this.renderer.domElement;
    if (this.frameCopy?.image.width !== width || this.frameCopy.image.height !== height) {
      this.frameCopy?.dispose();
      this.frameCopy = new THREE.FramebufferTexture(width, height);
      this.frameCopy.minFilter = THREE.LinearFilter;
      this.frameCopy.magFilter = THREE.LinearFilter;
    }
    this.renderer.copyFramebufferToTexture(this.frameCopy);
    return this.frameCopy;
  }

  private report(now: number): void {
    const { fx, timeline } = this;
    const byElement = new Map<number, number>();
    const count = { particles: 0, emitters: 0, decals: 0 };
    if (fx && timeline) {
      fx.forEachLive(timeline.time, (el, _pos, via) => {
        if (el.kind === 'decal') count.decals++;
        else if (el.kind === 'emitter') count.emitters++;
        else if (el.kind !== 'light') count.particles++;
        const index = this.elementIndex.get(via ?? el.src);
        if (index !== undefined) byElement.set(index, (byElement.get(index) ?? 0) + 1);
      });
    }
    const lights = fx?.lights.length ?? 0;
    this.alive = count.particles + count.emitters + lights;
    const span = now - this.lastReport;
    // Longer: the first frame after a rest
    if (span >= TELEMETRY_MS && span < 1000) {
      this.fps = Math.round((this.framesSinceReport * 1000) / span);
    }
    this.framesSinceReport = 0;
    this.lastReport = now;
    const length = fx && timeline ? fx.effectDuration(timeline.path) : 0;
    this.callbacks?.onTelemetry({
      fps: this.fps,
      ...count,
      lights,
      drawCalls: this.renderer.info.render.calls,
      playMs: this.playMs,
      lengthMs: Number.isFinite(length) ? length : 0,
      seed: this.seed,
      byElement,
    });
  }
}

let shared: EffectsViewport | null = null;

/** One viewport for the whole session: a new WebGL context would compile every shader again. */
export function effectsViewport(): EffectsViewport {
  shared ??= new EffectsViewport();
  return shared;
}

import.meta.hot?.dispose(() => {
  shared?.dispose();
  shared = null;
});
