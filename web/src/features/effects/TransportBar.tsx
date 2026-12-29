import { For, Show } from 'solid-js';
import {
  IconPause,
  IconPlay,
  IconRefresh,
  IconStepBack,
  IconStepForward,
} from '../../components/Icons';
import { effectsViewport } from './EffectsViewport';
import { BUTTON, FIELD, Toggle } from './parts';
import {
  autoRepeat,
  playing,
  repeatMs,
  seedLocked,
  setAutoRepeat,
  setPlaying,
  setRepeatMs,
  setSeedLocked,
  setSpeed,
  setTelemetry,
  speed,
  telemetry,
} from './stageStore';

const SPEEDS = [0.1, 0.25, 0.5, 1, 2, 4];
const STEP_MS = 10;
const MIN_REPEAT_MS = 100;
const MAX_SEED = 0xffff_ffff;

export function togglePlaying(): void {
  setPlaying((on) => !on);
}

export function restart(seed?: number): void {
  setPlaying(true);
  if (seed !== undefined) setTelemetry((t) => ({ ...t, seed }));
  effectsViewport().restart(seed);
}

export function stepBy(direction: 1 | -1): void {
  setPlaying(false);
  effectsViewport().step(direction * STEP_MS);
}

function trigger(): void {
  setPlaying(true);
  effectsViewport().trigger();
}

function burst(): void {
  setPlaying(true);
  effectsViewport().burst();
}

const seconds = (ms: number) => (ms / 1000).toFixed(2);

export function TransportBar() {
  return (
    <div class="flex flex-col gap-2 border-t border-border bg-bg-1 px-3 py-2">
      <div class="flex items-center gap-2">
        <button
          type="button"
          onClick={() => togglePlaying()}
          title={playing() ? 'Pause (Space)' : 'Play (Space)'}
          aria-label={playing() ? 'Pause' : 'Play'}
          class={BUTTON}
        >
          <Show when={playing()} fallback={<IconPlay />}>
            <IconPause />
          </Show>
        </button>
        <button
          type="button"
          onClick={() => stepBy(-1)}
          title="Step 10 ms back (, key)"
          aria-label="Step back"
          class={BUTTON}
        >
          <IconStepBack />
        </button>
        <button
          type="button"
          onClick={() => stepBy(1)}
          title="Step 10 ms forward (. key)"
          aria-label="Step forward"
          class={BUTTON}
        >
          <IconStepForward />
        </button>
        <input
          type="range"
          aria-label="Time in the effect"
          title="Drag to any moment of the effect"
          min={0}
          max={Math.max(telemetry().lengthMs, STEP_MS)}
          step={STEP_MS}
          value={Math.min(telemetry().playMs, telemetry().lengthMs)}
          disabled={telemetry().lengthMs === 0}
          onInput={(e) => {
            const playMs = e.currentTarget.valueAsNumber;
            setPlaying(false);
            // The slider stays where it was put until the stage gets there
            setTelemetry((t) => ({ ...t, playMs }));
            effectsViewport().seekPlay(playMs);
          }}
          class="min-w-0 flex-1 accent-accent"
        />
        <span class="tabular shrink-0 font-mono text-[11px] text-text-1">
          {seconds(telemetry().playMs)} / {seconds(telemetry().lengthMs)} s
        </span>
      </div>

      <div class="flex flex-wrap items-center gap-1.5 text-[11px] text-text-1">
        <button
          type="button"
          onClick={() => trigger()}
          title="Play it once more without clearing what is still on screen"
          class={BUTTON}
        >
          Trigger
        </button>
        <button
          type="button"
          onClick={() => burst()}
          title="Play it 5 times on different spots, 100 ms apart"
          class={BUTTON}
        >
          Burst x5
        </button>
        <button
          type="button"
          onClick={() => restart()}
          title="Clear the stage and play it again exactly the same (R key)"
          class={BUTTON}
        >
          <IconRefresh />
          Restart
        </button>

        <span class="ml-2">Seed</span>
        <input
          type="number"
          aria-label="Seed"
          title="The number behind the random parts. The same seed always looks the same"
          min={0}
          max={MAX_SEED}
          value={telemetry().seed}
          onChange={(e) => {
            const seed = e.currentTarget.valueAsNumber;
            if (seed >= 0 && seed <= MAX_SEED) restart(Math.floor(seed));
            else e.currentTarget.value = String(telemetry().seed);
          }}
          class={`${FIELD} tabular w-28 font-mono`}
        />
        <button
          type="button"
          title="Play it with a new random seed"
          onClick={() => restart(Math.floor(Math.random() * MAX_SEED))}
          class={BUTTON}
        >
          Random
        </button>
        <Toggle
          label="Lock"
          title="On: every play looks the same. Off: every play differs, as in the game"
          value={seedLocked()}
          onChange={setSeedLocked}
        />

        <div class="ml-auto flex items-center gap-1.5">
          <Toggle
            label="Repeat"
            title="Keep playing it again and again"
            value={autoRepeat()}
            onChange={setAutoRepeat}
          />
          <input
            type="number"
            aria-label="Time between plays in milliseconds"
            title="Milliseconds between two plays"
            min={MIN_REPEAT_MS}
            max={30000}
            step={50}
            value={repeatMs()}
            disabled={!autoRepeat()}
            onChange={(e) => {
              const ms = e.currentTarget.valueAsNumber;
              if (ms >= MIN_REPEAT_MS) setRepeatMs(ms);
              else e.currentTarget.value = String(repeatMs());
            }}
            class={`${FIELD} tabular w-20 font-mono`}
          />
          <span>ms</span>
          <select
            aria-label="Speed"
            title="Slow motion or fast forward"
            value={speed()}
            onChange={(e) => setSpeed(Number(e.currentTarget.value))}
            class={FIELD}
          >
            <For each={SPEEDS}>{(s) => <option value={s}>{s}x</option>}</For>
          </select>
        </div>
      </div>
    </div>
  );
}
