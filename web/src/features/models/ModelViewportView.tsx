import { For, createEffect, createSignal, onSettled } from 'solid-js';
import type { XAnim } from '@cod2-web/formats';
import { vfsRevision } from '../../lib/sources';
import {
  acquireModelViewport,
  releaseModelViewport,
  type LoadedViewportModel,
  type ModelViewportController,
} from './ModelViewport';
import type { ProjectedTagPin, TagPinMeta } from './poseOverlays';
import type {
  AttachmentSpec,
  LightingPreset,
  PlayerRefStance,
  ShadingMode,
  SunSettings,
} from './types';

function buildLoadKey(
  id: string,
  lod: number,
  atts: readonly AttachmentSpec[],
  rev: number,
  attempt: number,
): string {
  return `${id}|${lod}|${rev}|${attempt}|${atts.map((a) => `${a.model}@${a.tag}`).join(',')}`;
}

function applyPinStyle(el: HTMLButtonElement, pin: ProjectedTagPin): void {
  if (pin.visible) {
    el.style.display = '';
    el.style.transform = `translate3d(${pin.x.toFixed(1)}px, ${pin.y.toFixed(1)}px, 0) translate(-50%, -130%)`;
  } else {
    el.style.display = 'none';
  }
}

export function ModelViewportView(props: {
  modelId: string;
  lodIndex: number;
  attachments: readonly AttachmentSpec[];
  lighting: LightingPreset;
  sun: SunSettings;
  shading: ShadingMode;
  showSkeleton: boolean;
  showTags: boolean;
  showCollision: boolean;
  showGrid: boolean;
  showBbox: boolean;
  playerStance: PlayerRefStance;
  turntable: boolean;
  selectedBoneIndex: number;
  hiddenSurfaces: ReadonlySet<number>;
  soloSurface: number | null;
  activeAnim: XAnim | null;
  playing: boolean;
  playbackSpeed: number;
  rootMotion: boolean;
  /** A new number loads the model again. */
  attempt: number;
  onSelectBone: (boneIndex: number) => void;
  onStatusChange: (status: 'loading' | 'ready' | 'fallback', error?: string) => void;
  onModelLoaded: (info: LoadedViewportModel) => void;
  onAnimTime: (timeSec: number) => void;
  onPlayingChange: (playing: boolean) => void;
  onControllerReady: (ctrl: ModelViewportController | null) => void;
}) {
  const [tagList, setTagList] = createSignal<readonly TagPinMeta[]>([]);
  const [ctrl, setCtrl] = createSignal<ModelViewportController | null>(null);
  const pinEls = new Map<number, HTMLButtonElement>();
  const latestPins = new Map<number, ProjectedTagPin>();
  let wrapEl: HTMLDivElement | undefined;
  let lastLoadKey = '';

  const applyTagPositions = (pins: readonly ProjectedTagPin[]) => {
    latestPins.clear();
    for (const pin of pins) {
      latestPins.set(pin.boneIndex, pin);
      const el = pinEls.get(pin.boneIndex);
      if (el) applyPinStyle(el, pin);
    }
  };

  onSettled(() => {
    const wrap = wrapEl;
    if (!wrap) return undefined;

    const instance = acquireModelViewport(wrap, {
      onStatus: (st, err) => props.onStatusChange(st, err),
      onLoaded: (info) => props.onModelLoaded(info),
      onAnimTime: (t) => props.onAnimTime(t),
      onPlayingChange: (p) => props.onPlayingChange(p),
      onTagList: (tags) => {
        pinEls.clear();
        latestPins.clear();
        setTagList(tags);
      },
      onTagPositions: applyTagPositions,
    });
    props.onControllerReady(instance);
    setCtrl(instance);

    return () => {
      props.onControllerReady(null);
      releaseModelViewport(instance);
      setCtrl(null);
      lastLoadKey = '';
      pinEls.clear();
      latestPins.clear();
    };
  });

  createEffect(
    () => ({ c: ctrl(), lighting: props.lighting, sun: props.sun }),
    ({ c, lighting, sun }) => {
      c?.setLighting(lighting, sun);
    },
  );

  createEffect(
    () => ({ c: ctrl(), mode: props.shading }),
    ({ c, mode }) => {
      c?.setShading(mode);
    },
  );

  createEffect(
    () => ({
      c: ctrl(),
      showSkeleton: props.showSkeleton,
      showTags: props.showTags,
      showCollision: props.showCollision,
      showGrid: props.showGrid,
      showBbox: props.showBbox,
      playerStance: props.playerStance,
      turntable: props.turntable,
      selectedBoneIndex: props.selectedBoneIndex,
    }),
    ({ c, ...flags }) => {
      c?.setDisplayFlags(flags);
    },
  );

  createEffect(
    () => ({ c: ctrl(), hidden: props.hiddenSurfaces, solo: props.soloSurface }),
    ({ c, hidden, solo }) => {
      c?.setSurfaceVisibility(hidden, solo);
    },
  );

  createEffect(
    () => ({
      c: ctrl(),
      anim: props.activeAnim,
      playing: props.playing,
      speed: props.playbackSpeed,
      rootMotion: props.rootMotion,
    }),
    ({ c, anim, playing, speed, rootMotion }) => {
      c?.setAnimation(anim, playing, speed, rootMotion);
    },
  );

  createEffect(
    () => ({
      c: ctrl(),
      id: props.modelId,
      lod: props.lodIndex,
      atts: props.attachments,
      rev: vfsRevision(),
      attempt: props.attempt,
    }),
    ({ c, id, lod, atts, rev, attempt }) => {
      if (!c) return;
      const key = buildLoadKey(id, lod, atts, rev, attempt);
      if (key === lastLoadKey) return;
      lastLoadKey = key;
      void c.loadModel(id, lod, atts);
    },
  );

  return (
    <div
      ref={(el) => {
        wrapEl = el;
      }}
      class="relative min-h-0 min-w-0 flex-1 overflow-hidden bg-[#0b0e14]"
    >
      <div class="pointer-events-none absolute inset-0 overflow-hidden">
        <For each={tagList()}>
          {(tag) => (
            <button
              ref={(el) => {
                pinEls.set(tag.boneIndex, el);
                const cached = latestPins.get(tag.boneIndex);
                if (cached) applyPinStyle(el, cached);
                else el.style.display = 'none';
              }}
              type="button"
              onClick={() => props.onSelectBone(tag.boneIndex)}
              class={`pointer-events-auto absolute top-0 left-0 rounded border px-1.5 py-0.5 font-mono text-[11px] leading-none will-change-transform transition-[border-color,background-color,color] duration-150 ${
                props.selectedBoneIndex === tag.boneIndex
                  ? 'border-accent bg-accent text-bg-0 font-medium'
                  : 'border-border-strong bg-bg-0/85 text-cyan hover:border-cyan hover:text-text-0'
              }`}
            >
              {tag.name}
            </button>
          )}
        </For>
      </div>
    </div>
  );
}
