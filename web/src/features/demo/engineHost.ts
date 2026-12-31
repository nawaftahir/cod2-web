import { Engine, type DemoMode } from '@cod2-web/engine';
import { closeMap } from '@cod2-web/engine/internal';
import { VIEW_HEIGHT_STAND } from '@cod2-web/game';
import type { GameFileSystem } from '@cod2-web/vfs';
import { getActiveGameSource, initGameFiles } from '../../lib/sources';
import { currentTime, demoStart, moved, setDriver, type ClockDriver } from './clock';
import { useStandIn } from './gameMap';
import { hudPolicy, shownParts } from './hudParts';
import { GROUP_COLORS } from './mapDraw';
import { PlayerSpectator, eyesOf, poseBehind, type Eyes } from './PlayerSpectator';
import { qualityCommands, type Quality } from './quality';
import { clientOf, lastPlace, playerAt, type OpenDemo } from './store';
import { Trails } from './trails3d';
import type { CameraMode, Display } from './view';

export interface ViewSettings {
  readonly camera: CameraMode;
  readonly muted: boolean;
  readonly scoreboard: boolean;
  readonly display: Display;
  readonly player: number | null;
}

/** What the 3D view tells the page. */
export interface ViewEvents {
  onTask(text: string | null, fraction: number | null): void;
  onError(text: string): void;
  /** Called when the map is in, and again with false while a demo's next map loads. */
  onReady(isReady: boolean): void;
}

const SAMPLES = 4;
const FILTERS = ['bilinear', 'trilinear', 'anisotropic'] as const;
const texturesOf = ({ textures, filter }: Quality) => ({
  picmip: textures,
  filter: FILTERS[filter],
});
/** `cg_xraySpectator`: in a demo everybody counts as a spectator. */
const XRAY: Record<Display['xray'], number> = { off: 0, outline: 1, glow: 2 };

const flag = (on: boolean) => (on ? 1 : 0);

/**
 * The game engine with the demo in it. There is one for the life of the page: its key and mouse
 * listeners stay on the window, so a new one for every visit would pile up.
 */
export class DemoEngine {
  readonly engine: Engine;
  private readonly spectator: PlayerSpectator;
  private readonly trails: Trails;
  private settings: ViewSettings;
  private hud: ReturnType<typeof hudPolicy>;
  private hasScoreboard = false;
  private events: ViewEvents | null = null;
  private files: GameFileSystem | null = null;
  private open: OpenDemo | null = null;
  private mode: DemoMode | null = null;
  private isShown = false;
  private isReady = false;
  private run = 0;

  constructor(settings: ViewSettings) {
    this.settings = settings;
    this.hud = hudPolicy(shownParts(settings.display), settings.scoreboard);
    const engine = new Engine({
      // The 3D picture has its own, which can change while it runs
      antialias: false,
      hasInput: () => this.isShown && this.settings.camera === 'free' && !isTyping(),
    });
    this.engine = engine;
    engine.noStartMap = () => true;
    // Going back to a demo on another map does not load it again
    engine.mapCacheSize = 1;
    this.spectator = new PlayerSpectator(engine);
    this.spectator.lastSeen = () => this.lastSeen();
    engine.demoViewSource = this.spectator;
    this.trails = new Trails((client) => {
      const player = this.open && playerAt(this.open.report, client, engine.demo?.time ?? 0);
      return GROUP_COLORS[player?.group ?? 0];
    });
    engine.extensions.add({
      id: 'demo-viewer',
      hud: () => this.hud,
      freeCameraLocked: () => this.settings.camera === 'behind',
      freeCameraPose: () => this.pose(),
      afterClientFrame: () => this.afterFrame(),
      worldPasses: (ctx) => this.trails.render(ctx),
    });
    engine.on('task', ({ id, label, fraction }) => {
      if (id !== 'checkpoints') this.events?.onTask(label, fraction);
    });
    engine.on('taskEnd', (id) => {
      if (id !== 'checkpoints') this.events?.onTask(null, null);
    });
    engine.notices.onChange((notice) => {
      if (notice?.level === 'error') this.events?.onError(notice.message);
    });
    engine.on('frame', (_, isDone) => {
      const mode = this.mode;
      if (!isDone || !mode || engine.demo !== mode) return;
      this.setReady(!mode.mapLoading);
      if (!mode.scrubbing) moved(mode.time);
    });
  }

  private setReady(on: boolean): void {
    if (on === this.isReady) return;
    this.isReady = on;
    this.events?.onReady(on);
  }

  /** The client of the picked player, -1 while they are not on the server, null without one. */
  private picked(demo: DemoMode): number | null {
    const { player } = this.settings;
    if (player === null || !this.open) return null;
    return clientOf(this.open.report, player, demo.time) ?? -1;
  }

  /** Where the picked player was last seen, or will be first. */
  private lastSeen(): Eyes | null {
    const { player } = this.settings;
    const { demo } = this.engine;
    if (player === null || !this.open || !demo) return null;
    const seen = lastPlace(this.open.report, player, demo.time);
    return (
      seen && { origin: [seen.x, seen.y, seen.z + VIEW_HEIGHT_STAND], angles: [0, seen.yaw, 0] }
    );
  }

  /** The eyes of the picked player, else of the one who recorded. */
  private eyes(demo: DemoMode): Eyes | null {
    const client = this.picked(demo);
    if (client !== null) return this.spectator.eyes ?? eyesOf(demo, client) ?? this.lastSeen();
    return eyesOf(demo, demo.game.ps?.clientNum ?? demo.playback.info.clientNum);
  }

  private pose() {
    const { demo } = this.engine;
    if (!demo || this.settings.camera !== 'behind') return null;
    const eyes = this.eyes(demo);
    return eyes && poseBehind(this.engine, eyes, this.settings.display.fov);
  }

  private afterFrame(): void {
    const { demo } = this.engine;
    if (!demo) return;
    const { display } = this.settings;
    this.aimSpectator(demo);
    this.trails.update(this.engine, display.grenadeTrails, display.playerTrails);
    // The steps back in time are prepared while it stands, so playing does not stutter
    if (demo.checkpoints) demo.checkpoints.building = demo.paused;
  }

  private aimSpectator(demo: DemoMode): void {
    const { camera } = this.settings;
    this.spectator.setTarget(camera === 'free' ? null : this.picked(demo), camera === 'behind');
  }

  private applyCamera(): void {
    const { demo, demoCamera } = this.engine;
    const isFlying = this.settings.camera !== 'eyes';
    if (!demo || demoCamera.active === isFlying) return;
    const eyes = this.eyes(demo);
    demoCamera.toggle(
      eyes?.origin ?? [0, 0, 0],
      eyes?.angles ?? [0, 0, 0],
      this.settings.display.fov,
    );
  }

  apply(settings: ViewSettings): void {
    // Two who are both gone have the same number
    if (settings.player !== this.settings.player) this.spectator.setTarget(null);
    this.settings = settings;
    // Before the next frame, which else is still of the one before
    if (this.engine.demo) this.aimSpectator(this.engine.demo);
    const { muted } = settings;
    const display = shownParts(settings.display);
    this.hud = hudPolicy(display, settings.scoreboard);
    this.showScoreboard(settings.scoreboard);
    const { engine } = this;
    engine.soundMuted = muted;
    const seen = display.xray === 'off' ? 1 : 2;
    const names = display.names ? seen : 0;
    engine.command(
      [
        ...qualityCommands(display.quality),
        `r_gamma ${display.brightness}`,
        `cg_fov ${display.fov}`,
        `cg_drawCrosshair ${flag(display.crosshair)}`,
        `cg_drawGun ${flag(display.gun)}`,
        `cg_drawCompass ${flag(display.compass)}`,
        `cg_drawGameMessages ${flag(display.killFeed)}`,
        `cg_chatHeight ${display.chat ? 8 : 0}`,
        `cg_drawCrosshairNames ${flag(display.names)}`,
        // 1 only when seen, 2 also through walls
        ...['Name', 'WeaponIcon'].map((part) => `cg_head${part}Spectator ${names}`),
        `r_fullbright ${flag(display.bright)}`,
        `cg_drawFPS ${flag(display.fps)}`,
        'cg_descriptiveText 0',
        'cl_cod2x 1',
        // The game fades it near the crosshair, for people who play
        'cg_xrayCenterFadeAlpha 1',
        `cg_xraySpectator ${XRAY[display.xray]}`,
      ].join('; '),
    );
    engine.textureQuality = texturesOf(display.quality);
    const { resolution, antialias } = display.quality;
    engine.sceneSamples = antialias ? SAMPLES : 0;
    if (engine.maxPixelRatio !== resolution) {
      engine.maxPixelRatio = resolution;
      engine.resize();
    }
    this.applyCamera();
  }

  /** Only when it changes: at the end of a map the game shows it by itself. */
  private showScoreboard(on: boolean): void {
    if (on === this.hasScoreboard) return;
    this.hasScoreboard = on;
    this.engine.command(on ? '+scores' : '-scores');
    // It fades with the time of the demo, which may stand still
    if (!on) this.engine.gameHud.scoreFadeTime = 0;
  }

  /** The scoreboard has more players than fit. */
  scrollScoreboard(isDown: boolean): void {
    const { engine } = this;
    const { scoreboard, camera } = this.settings;
    // The engine has the wheel in the free camera
    if (scoreboard && camera !== 'free') engine.gameHud.scroll(engine.scoreboardView(), isDown);
  }

  /** Puts the picture into an element until the returned function is called. */
  mount(host: HTMLElement, events: ViewEvents): () => void {
    this.events = events;
    const unmount = this.engine.mount(host);
    return () => {
      unmount();
      this.engine.renderer.domElement.remove();
      this.events = null;
      this.close();
    };
  }

  /** While hidden nothing is drawn or heard, and the page counts the time by itself. */
  show(on: boolean): void {
    if (on === this.isShown) return;
    this.isShown = on;
    this.engine.sounds?.sound.setSilent(!on);
    if (on) this.engine.start();
    else this.engine.stop();
    setDriver(on && this.mode ? this.driver(this.mode) : null);
  }

  private driver(mode: DemoMode): ClockDriver {
    return {
      seek: (t) => (mode.scrubbing ? mode.scrubEnd(t) : mode.seek(t)),
      scrub: (t) => mode.scrub(t),
      play: (on) => {
        mode.paused = !on;
      },
      setSpeed: (speed) => this.engine.command(`timescale ${speed}`),
    };
  }

  /** Loads the map of a demo and shows it at the time of the page. */
  async play(demo: OpenDemo): Promise<void> {
    const run = ++this.run;
    const { engine } = this;
    // At once: a frame of the old demo would move the time of the new one
    if (this.open !== demo) this.leaveDemo();
    const fs = await initGameFiles();
    const source = getActiveGameSource();
    if (run !== this.run) return;
    if (!fs || !source) throw new Error('The game files could not be loaded, so there is no 3D.');
    if (fs === this.files && this.open === demo) return;
    this.leaveDemo();
    if (fs !== this.files) {
      this.files = null;
      const { assets } = engine;
      const isOpen = await engine.openGame(source.base, { start: false, fs });
      // Its map is closed now, so this frees the old textures. The first call spares the last map's
      assets?.beginMap();
      assets?.beginMap();
      if (run !== this.run) return;
      if (!isOpen) throw new Error('The game files could not be opened for 3D.');
      this.files = fs;
    }
    for (const { map } of demo.report.maps) useStandIn(fs, map);
    this.open = demo;
    this.apply(this.settings);
    const mode = await engine.playDemo(demo.bytes, {
      name: demo.name,
      playback: demo.playback,
      time: (currentTime() - demoStart()) / 1000,
      paused: true,
    });
    if (run !== this.run) return;
    if (!mode) {
      this.open = null;
      throw new Error('This demo cannot be shown in 3D.');
    }
    this.mode = mode;
    this.spectator.tracks = demo.tracks;
    engine.sounds?.sound.setSilent(!this.isShown);
    this.apply(this.settings);
    if (this.isShown) setDriver(this.driver(mode));
  }

  private leaveDemo(): void {
    this.setReady(false);
    setDriver(null);
    if (this.engine.demoCamera.active) this.engine.demoCamera.toggle([0, 0, 0], [0, 0, 0]);
    this.spectator.setTarget(null);
    this.spectator.tracks = null;
    this.trails.clear();
    this.mode = null;
    this.open = null;
    this.engine.demo = null;
  }

  /** Frees the maps and their textures. */
  private close(): void {
    this.run++;
    this.show(false);
    this.leaveDemo();
    closeMap(this.engine);
  }
}

const isTyping = () =>
  Boolean(document.activeElement?.matches('input:not([type=checkbox]), textarea, select'));

let shared: DemoEngine | null = null;

export function demoEngine(settings: ViewSettings): DemoEngine {
  shared ??= new DemoEngine(settings);
  return shared;
}
