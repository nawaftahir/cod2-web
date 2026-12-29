import { Show, createEffect, createSignal, onSettled } from 'solid-js';
import type { XAnim } from '@cod2-web/formats';
import { animationFrame, animationLength, type SkeletonBone } from '@cod2-web/renderer';
import { navigateTo, navigationRevision } from '../../app/registry';
import { IconRefresh } from '../../components/Icons';
import { spacePressesFocused } from '../../lib/focus';
import { customModelIndexing } from '../../lib/customModels';
import { vfsRevision } from '../../lib/sources';
import { BUTTON, Toggle } from '../effects/parts';
import { stageEdits } from '../effects/stageStore';
import { effectsStatus, refreshCustomEffectsFromVfs } from '../effects/store';
import { XAnimBar } from '../models/XAnimBar';
import type { PlayerRefStance } from '../models/types';
import { AnimCatalog } from './AnimCatalog';
import { AnimInspector } from './AnimInspector';
import {
  acquireAnimViewport,
  releaseAnimViewport,
  type AnimViewportController,
} from './AnimViewport';
import { START_NOTE_TOKEN } from './noteTriggers';
import {
  activeAnim,
  activeBindings,
  activeModelEntry,
  animDeltaOnly,
  animHasNotesOnly,
  animLoopOnly,
  animModsOnly,
  animSearchQuery,
  animSortBy,
  animsLoadError,
  animsLoadStatus,
  loadAnimsWorkspaceManifests,
  refreshCustomAnimsFromVfs,
  selectedAnimId,
  selectedModelId,
  setSelectedAnimId,
  setSelectedModelId,
  syncAnimsUrlFromLocation,
  writeAnimsUrlState,
} from './store';

function bindAnimShortcuts(handlers: {
  onTogglePlay: () => void;
  onStep: (delta: number) => void;
  onRestart: () => void;
}): () => void {
  const onKey = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const focused = document.activeElement;
    if (focused?.matches('input, textarea, select')) return;
    if (e.key === ' ') {
      if (spacePressesFocused()) return;
      handlers.onTogglePlay();
    } else if (e.key === ',') {
      handlers.onStep(-1);
    } else if (e.key === '.') {
      handlers.onStep(1);
    } else if (e.key === 'r') {
      handlers.onRestart();
    } else {
      return;
    }
    e.preventDefault();
  };
  window.addEventListener('keydown', onKey);
  return () => window.removeEventListener('keydown', onKey);
}

function CatalogStatus() {
  return (
    <div class="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
      <Show when={animsLoadStatus() === 'error'} fallback={<p>Loading animations...</p>}>
        <p>The list of animations could not be loaded.</p>
        <code class="text-[12px] text-red">{animsLoadError()}</code>
        <button
          type="button"
          title="Try loading the animation manifests again"
          onClick={() => void loadAnimsWorkspaceManifests()}
          class={BUTTON}
        >
          Retry
        </button>
      </Show>
    </div>
  );
}

export default function AnimsView() {
  const [stageStatus, setStageStatus] = createSignal<'loading' | 'ready' | 'error'>('loading');
  const [stageError, setStageError] = createSignal<string | null>(null);
  const [loadedAnim, setLoadedAnim] = createSignal<XAnim | null>(null);
  const [modelBones, setModelBones] = createSignal<readonly SkeletonBone[]>([]);
  const [animTime, setAnimTime] = createSignal<number>(0);
  const [playing, setPlaying] = createSignal<boolean>(true);
  const [speed, setSpeed] = createSignal<number>(1);
  const [rootMotion, setRootMotion] = createSignal<boolean>(false);
  const [showGrid, setShowGrid] = createSignal<boolean>(true);
  const [stance, setStance] = createSignal<PlayerRefStance>('off');
  const [turntable, setTurntable] = createSignal<boolean>(false);
  const [lastFiredNote, setLastFiredNote] = createSignal<string | null>(null);
  const [retryCount, setRetryCount] = createSignal<number>(0);
  const [viewportCtrl, setViewportCtrl] = createSignal<AnimViewportController | null>(null);

  let noteFlashTimer = 0;

  const togglePlay = () => {
    const next = !playing();
    const a = loadedAnim();
    if (next && a && !a.looping && animTime() >= animationLength(a) - 1e-4) {
      setAnimTime(0);
      viewportCtrl()?.restart();
    }
    setPlaying(next);
  };

  const stepFrame = (delta: number) => {
    const a = loadedAnim();
    if (!a) return;
    const duration = animationLength(a);
    const lastFrame = Math.max(1, a.frameCount - 1);
    const curFrame = Math.round(animationFrame(a, animTime()));
    const nextFrame = a.looping
      ? (curFrame + delta + lastFrame) % lastFrame
      : Math.max(0, Math.min(lastFrame, curFrame + delta));
    const nextTime = (nextFrame / lastFrame) * duration;
    setPlaying(false);
    setAnimTime(nextTime);
    viewportCtrl()?.seek(nextTime);
  };

  const restartAnim = () => {
    setAnimTime(0);
    setPlaying(true);
    viewportCtrl()?.restart();
  };

  onSettled(() => {
    syncAnimsUrlFromLocation();
    void loadAnimsWorkspaceManifests();
    const unbindKeys = bindAnimShortcuts({
      onTogglePlay: togglePlay,
      onStep: stepFrame,
      onRestart: restartAnim,
    });
    return () => {
      unbindKeys();
      if (noteFlashTimer) window.clearTimeout(noteFlashTimer);
      const active = viewportCtrl();
      if (active) {
        releaseAnimViewport(active);
        setViewportCtrl(null);
      }
    };
  });

  createEffect(
    () => navigationRevision(),
    () => syncAnimsUrlFromLocation(),
    { defer: true },
  );

  createEffect(
    () => ({ ready: animsLoadStatus() === 'ready', rev: vfsRevision() }),
    ({ ready, rev }) => {
      if (ready) void refreshCustomAnimsFromVfs(rev);
    },
  );

  createEffect(
    () => ({ ready: effectsStatus() === 'ready', rev: vfsRevision() }),
    ({ ready, rev }) => {
      if (ready) void refreshCustomEffectsFromVfs(rev);
    },
  );

  createEffect(
    () => ({
      q: animSearchQuery(),
      loop: animLoopOnly(),
      delta: animDeltaOnly(),
      notes: animHasNotesOnly(),
      mods: animModsOnly(),
      sort: animSortBy(),
      anim: selectedAnimId() ?? activeAnim()?.id ?? null,
      model: selectedModelId(),
    }),
    (state) => writeAnimsUrlState(state),
    { defer: true },
  );

  const attachViewport = (el: HTMLDivElement) => {
    const c = acquireAnimViewport(el, {
      onStatus: (status, error) => {
        setStageStatus(status);
        setStageError(error ?? null);
        if (status === 'error') setLoadedAnim(null);
      },
      onAnimLoaded: (anim) => {
        setLoadedAnim(anim);
        setPlaying(true);
      },
      onModelLoaded: (bones) => setModelBones(bones),
      onAnimTime: (t) => setAnimTime(t),
      onPlayingChange: (p) => setPlaying(p),
      onNoteFired: (name) => {
        setLastFiredNote(name);
        if (noteFlashTimer) window.clearTimeout(noteFlashTimer);
        noteFlashTimer = window.setTimeout(() => setLastFiredNote(null), 650);
      },
    });
    c.setDisplay(showGrid(), stance(), turntable());
    setViewportCtrl(c);
  };

  // Load model + anim whenever the viewport mounts or selection / VFS / retry changes
  createEffect(
    () => ({
      ready: animsLoadStatus() === 'ready',
      ctrl: viewportCtrl(),
      anim: activeAnim(),
      model: activeModelEntry(),
      rev: vfsRevision(),
      retry: retryCount(),
    }),
    ({ ready, ctrl, anim, model }) => {
      if (!ready || !ctrl || !anim || !model) return;
      setLastFiredNote(null);
      void ctrl.loadScene(model.id, anim.id, stageEdits());
    },
  );

  createEffect(
    () => ({ ctrl: viewportCtrl(), playing: playing(), speed: speed(), root: rootMotion() }),
    ({ ctrl, playing: p, speed: s, root: r }) => {
      ctrl?.setPlayback(p, s, r);
    },
  );

  createEffect(
    () => ({ ctrl: viewportCtrl(), grid: showGrid(), stance: stance(), turntable: turntable() }),
    ({ ctrl, grid, stance: st, turntable: tt }) => {
      ctrl?.setDisplay(grid, st, tt);
    },
  );

  createEffect(
    () => ({ ctrl: viewportCtrl(), bindings: activeBindings(), own: stageEdits() }),
    ({ ctrl, bindings, own }) => {
      ctrl?.setBindings(bindings, own);
    },
  );

  return (
    <Show when={animsLoadStatus() === 'ready'} fallback={<CatalogStatus />}>
      <div class="flex min-h-0 flex-1 flex-col overflow-y-auto lg:flex-row lg:overflow-hidden">
        <AnimCatalog />

        <Show
          when={activeAnim()}
          fallback={
            <div class="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
              <p>There is no animation named &quot;{selectedAnimId()}&quot;.</p>
              <button
                type="button"
                title="Show the default animation"
                onClick={() => setSelectedAnimId(null)}
                class={BUTTON}
              >
                Show another one
              </button>
            </div>
          }
        >
          {(entry) => (
            <>
              <section class="flex min-w-0 flex-col max-lg:shrink-0 lg:flex-1">
                <div class="flex flex-wrap items-center gap-1.5 border-b border-border bg-bg-1 px-3 py-2 text-[12px]">
                  <span class="truncate font-mono text-text-0" title={`xanim/${entry().id}`}>
                    {entry().id}
                  </span>
                  <Show when={activeModelEntry()}>
                    {(m) => (
                      <button
                        type="button"
                        title="Open this model in Models"
                        onClick={() =>
                          navigateTo('models', `inspect=${encodeURIComponent(m().id)}`)
                        }
                        class="truncate rounded border border-border bg-bg-0 px-2 py-0.5 font-mono text-[11px] text-text-1 hover:border-border-strong hover:text-accent"
                      >
                        on {m().id}
                      </button>
                    )}
                  </Show>

                  <div class="ml-auto flex flex-wrap items-center gap-1.5">
                    <Toggle
                      label="Grid"
                      title="Show or hide the 16u / 64u Radiant unit grid"
                      value={showGrid()}
                      onChange={setShowGrid}
                    />
                    <Toggle
                      label="Player ref"
                      title="Show a 72u standing player hull for scale"
                      value={stance() === 'stand'}
                      onChange={(on) => setStance(on ? 'stand' : 'off')}
                    />
                    <Toggle
                      label="Turntable"
                      title="Slowly orbit the camera around the model"
                      value={turntable()}
                      onChange={setTurntable}
                    />
                    <button
                      type="button"
                      title="Restart animation from frame 0 (R)"
                      onClick={restartAnim}
                      class={BUTTON}
                    >
                      Restart
                    </button>
                    <button
                      type="button"
                      title="Reframe the camera on the model"
                      onClick={() => viewportCtrl()?.resetCamera()}
                      class={BUTTON}
                    >
                      <IconRefresh />
                      Reset view
                    </button>
                  </div>
                </div>

                <div class="relative flex min-h-80 flex-1 flex-col bg-bg-0">
                  <div ref={attachViewport} class="relative min-h-0 flex-1" />

                  <Show when={!activeModelEntry()}>
                    <div class="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-bg-0 p-6 text-center">
                      <Show
                        when={selectedModelId()}
                        fallback={
                          <p>
                            No model has the bones of this animation. Pick one in the Model tab.
                          </p>
                        }
                      >
                        {(id) => (
                          <>
                            <p>
                              {customModelIndexing()
                                ? 'Reading mods...'
                                : `There is no model named "${id()}".`}
                            </p>
                            <button
                              type="button"
                              title="Show this animation on the model that fits it best"
                              onClick={() => setSelectedModelId(null)}
                              class={BUTTON}
                            >
                              Use a fitting model
                            </button>
                          </>
                        )}
                      </Show>
                    </div>
                  </Show>

                  <Show when={activeModelEntry() && stageStatus() === 'loading'}>
                    <p class="pointer-events-none absolute bottom-2 left-3 rounded bg-bg-1/80 px-1.5 text-[11px] text-text-1">
                      Loading animation...
                    </p>
                  </Show>

                  <Show when={lastFiredNote()}>
                    {(note) => (
                      <p class="pointer-events-none absolute top-2 left-3 rounded border border-accent/60 bg-bg-1/90 px-2 py-0.5 font-mono text-[11px] text-accent">
                        Effect played: {note() === START_NOTE_TOKEN ? 'frame 0' : note()}
                      </p>
                    )}
                  </Show>

                  <Show when={stageStatus() === 'error'}>
                    <div
                      role="alert"
                      class="absolute top-3 right-3 left-3 flex items-center gap-3 rounded border border-red bg-bg-1 px-3 py-2 text-[12px] text-text-0"
                    >
                      <span class="min-w-0 flex-1 break-words">
                        Could not load this animation or model. {stageError()}
                      </span>
                      <button
                        type="button"
                        title="Try loading the game files again"
                        onClick={() => setRetryCount((n) => n + 1)}
                        class={BUTTON}
                      >
                        Retry
                      </button>
                    </div>
                  </Show>
                </div>

                <Show when={activeModelEntry() && loadedAnim()}>
                  {(anim) => (
                    <XAnimBar
                      animId={entry().id}
                      anim={anim()}
                      time={animTime()}
                      playing={playing()}
                      speed={speed()}
                      rootMotion={rootMotion()}
                      onTogglePlay={togglePlay}
                      onStep={stepFrame}
                      onSeek={(t) => {
                        setPlaying(false);
                        setAnimTime(t);
                        viewportCtrl()?.seek(t);
                      }}
                      onSpeedChange={setSpeed}
                      onRootMotionChange={setRootMotion}
                    />
                  )}
                </Show>
              </section>

              <AnimInspector
                anim={entry()}
                model={activeModelEntry()}
                modelBones={modelBones()}
                lastFiredNote={lastFiredNote()}
                onSeekToNote={(timeFrac) => {
                  const a = loadedAnim();
                  if (!a) return;
                  const t = timeFrac * animationLength(a);
                  setPlaying(false);
                  setAnimTime(t);
                  viewportCtrl()?.seek(t);
                }}
                onTestBinding={(b) => viewportCtrl()?.triggerBindingNow(b)}
              />
            </>
          )}
        </Show>
      </div>
    </Show>
  );
}
