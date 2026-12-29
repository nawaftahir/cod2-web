import { Show } from 'solid-js';
import { triggerDownload } from '../../lib/dds';
import { IconCamera } from '../../components/Icons';
import { effectsViewport } from './EffectsViewport';
import { BUTTON, Segmented, Toggle } from './parts';
import {
  aim,
  backdrop,
  chooseRig,
  rig,
  setAim,
  setBackdrop,
  setShowGrid,
  setShowLights,
  setShowMarks,
  setShowPlayer,
  showGrid,
  showLights,
  showMarks,
  showPlayer,
} from './stageStore';
import type { EffectEntry } from './types';

const RIG_OPTIONS = [
  { id: 'floor', label: 'Floor', title: 'Play on open ground' },
  { id: 'wall', label: 'Wall', title: 'Ground with a wall, for bullet hits and marks' },
  { id: 'box', label: 'Box', title: 'A 64 unit crate: debris falls off its edges' },
  { id: 'room', label: 'Room', title: 'A closed room: snow and rain stop at its roof' },
  { id: 'air', label: 'Air', title: 'No surfaces, for muzzle flashes and bursts in the air' },
] as const;

const AIM_OPTIONS = [
  { id: 'up', label: 'Up', title: 'Points up, like an explosion on the ground' },
  { id: 'forward', label: 'Forward', title: 'Points sideways, like a muzzle flash or a wall hit' },
  { id: 'down', label: 'Down', title: 'Points down from above the ground' },
  { id: 'wall', label: 'Into wall', title: 'Points at the wall from a distance' },
  { id: 'orbit', label: 'Moving', title: 'The effect moves along a path, for trails' },
] as const;

const BACKDROP_OPTIONS = [
  { id: 'night', label: 'Night', title: 'Dark: best for fire, sparks and lights' },
  { id: 'studio', label: 'Studio', title: 'Neutral grey' },
  { id: 'day', label: 'Day', title: 'Bright: best for smoke and dust' },
] as const;

export function StageToolbar(props: { entry: EffectEntry }) {
  const saveImage = async () => {
    const blob = await effectsViewport().snapshot();
    if (blob) triggerDownload(`${props.entry.id.replaceAll('/', '_')}.png`, blob);
  };

  return (
    <div class="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-bg-1 px-3 py-2">
      <div class="flex min-w-0 items-center gap-2">
        <h1 class="truncate text-[14px] font-semibold text-text-0">{props.entry.pretty}</h1>
        <code class="truncate text-[11px] text-text-2">{props.entry.file}</code>
        <Show when={props.entry.isCustom}>
          <span class="shrink-0 rounded bg-accent/20 px-1 py-0.5 font-mono text-[10px] text-accent">
            {props.entry.sourceName}
          </span>
        </Show>
      </div>

      <div class="flex flex-wrap items-center gap-1.5">
        <Segmented label="Surfaces" options={RIG_OPTIONS} value={rig()} onChange={chooseRig} />
        <Segmented label="Direction" options={AIM_OPTIONS} value={aim()} onChange={setAim} />
        <Segmented
          label="Backdrop"
          options={BACKDROP_OPTIONS}
          value={backdrop()}
          onChange={setBackdrop}
        />
        <Toggle
          label="Grid"
          title="Lines every 16 and 64 units, as in Radiant"
          value={showGrid()}
          onChange={setShowGrid}
        />
        <Toggle
          label="Player"
          title="Outline of a standing player (72 units high), to judge the size"
          value={showPlayer()}
          onChange={setShowPlayer}
        />
        <Toggle
          label="Lights"
          title="Show how far the effect's lights reach"
          value={showLights()}
          onChange={setShowLights}
        />
        <Toggle
          label="Decals"
          title="Marks left on surfaces, such as craters and bullet holes"
          value={showMarks()}
          onChange={setShowMarks}
        />
        <button
          type="button"
          title="Fit the effect in view again"
          onClick={() => effectsViewport().resetCamera()}
          class={BUTTON}
        >
          Reset view
        </button>
        <button
          type="button"
          title="Save this moment as a PNG with a transparent background"
          aria-label="Save image"
          onClick={() => void saveImage()}
          class={BUTTON}
        >
          <IconCamera />
        </button>
      </div>
    </div>
  );
}
