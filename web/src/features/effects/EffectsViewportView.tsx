import { createEffect, onSettled } from 'solid-js';
import { effectsViewport } from './EffectsViewport';
import {
  aim,
  stageEdits,
  autoRepeat,
  backdrop,
  effectSource,
  hiddenElements,
  playing,
  repeatMs,
  rig,
  seedLocked,
  setEngineLog,
  setStageLoading,
  setTelemetry,
  showGrid,
  showLights,
  showMarks,
  showPlayer,
  soloElement,
  speed,
} from './stageStore';

/** The WebGL canvas, kept in step with the stage's settings. */
export function EffectsViewportView() {
  const viewport = effectsViewport();
  let wrap: HTMLDivElement | undefined;

  onSettled(() => {
    if (!wrap) return undefined;
    return viewport.attach(wrap, {
      onLoading: setStageLoading,
      onTelemetry: setTelemetry,
      onLog: setEngineLog,
    });
  });

  createEffect(
    () => ({
      backdrop: backdrop(),
      grid: showGrid(),
      player: showPlayer(),
      lights: showLights(),
      marks: showMarks(),
    }),
    (display) => viewport.setDisplay(display),
  );

  createEffect(
    () => ({ rig: rig(), aim: aim() }),
    (scene) => viewport.setScene(scene.rig, scene.aim),
  );

  createEffect(
    () => ({
      playing: playing(),
      repeatMs: autoRepeat() ? repeatMs() : 0,
      speed: speed(),
      seedLocked: seedLocked(),
    }),
    (playback) => viewport.setPlayback(playback),
  );

  createEffect(
    () => ({ hidden: hiddenElements(), solo: soloElement() }),
    ({ hidden, solo }) => viewport.setShown((i) => (solo === null ? !hidden.has(i) : solo === i)),
  );

  createEffect(
    () => ({ source: effectSource(), edits: stageEdits() }),
    ({ source, edits }) => {
      if (source.state !== 'ready') return;
      const { fs, file, text } = source;
      void viewport.load({ fs, file, text, edits });
    },
  );

  return (
    <div
      ref={(el) => {
        wrap = el;
      }}
      class="relative min-h-0 min-w-0 flex-1 overflow-hidden"
    />
  );
}
