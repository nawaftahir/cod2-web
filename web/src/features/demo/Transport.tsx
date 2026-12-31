import { For, Show, createSignal } from 'solid-js';
import {
  IconChevronLeft,
  IconChevronRight,
  IconPause,
  IconPlay,
  IconStepBack,
  IconStepForward,
} from '../../components/Icons';
import { BUTTON, FIELD, MAIN_BUTTON, Toggle } from '../effects/parts';
import {
  SPEEDS,
  clip,
  clock,
  currentTime,
  isRunning,
  loop,
  markClip,
  parseClock,
  play,
  playing,
  seek,
  setClip,
  setLoop,
  setSpeed,
  speed,
  time,
} from './clock';
import { demo, stepKill, stepRound } from './store';

/** One server frame of the demo on or back. */
export function stepFrame(by: 1 | -1): void {
  const times = demo()?.playback.info.timeline.snapshotTimes ?? [];
  const now = currentTime();
  const next = by > 0 ? times.find((t) => t > now + 0.5) : times.findLast((t) => t < now - 0.5);
  play(false);
  if (next !== undefined) seek(next);
}

export const togglePlay = () => play(!isRunning());

export function Transport(props: { onHelp: () => void }) {
  const [wrongTime, setWrongTime] = createSignal(false);
  const hasClip = () => clip().from !== null || clip().to !== null;

  return (
    <div class="flex flex-wrap items-center gap-1.5 px-3 py-2 text-[11px] text-text-2">
      <button
        type="button"
        title="Previous round ([)"
        aria-label="Previous round"
        disabled={!demo()?.report.rounds.length}
        onClick={() => stepRound(-1)}
        class={BUTTON}
      >
        <IconChevronLeft />
        Round
      </button>
      <button
        type="button"
        title="One server frame back (,)"
        aria-label="One frame back"
        onClick={() => stepFrame(-1)}
        class={BUTTON}
      >
        <IconStepBack />
      </button>
      <button
        type="button"
        title={playing() ? 'Pause (Space)' : 'Play (Space)'}
        aria-label={playing() ? 'Pause' : 'Play'}
        onClick={togglePlay}
        class={`${MAIN_BUTTON} w-12`}
      >
        <Show when={playing()} fallback={<IconPlay />}>
          <IconPause />
        </Show>
      </button>
      <button
        type="button"
        title="One server frame forward (.)"
        aria-label="One frame forward"
        onClick={() => stepFrame(1)}
        class={BUTTON}
      >
        <IconStepForward />
      </button>
      <button
        type="button"
        title="Next round (])"
        aria-label="Next round"
        disabled={!demo()?.report.rounds.length}
        onClick={() => stepRound(1)}
        class={BUTTON}
      >
        Round
        <IconChevronRight />
      </button>
      <button
        type="button"
        title="3 seconds before the previous kill (J)"
        aria-label="Previous kill"
        onClick={() => stepKill(-1)}
        class={BUTTON}
      >
        <IconChevronLeft />
        Kill
      </button>
      <button
        type="button"
        title="3 seconds before the next kill (K)"
        aria-label="Next kill"
        onClick={() => stepKill(1)}
        class={BUTTON}
      >
        Kill
        <IconChevronRight />
      </button>

      <input
        aria-label="Go to a time"
        aria-invalid={wrongTime() ? 'true' : undefined}
        title="Type a time like 12:30 and press Enter"
        value={clock(time(), true)}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => {
          const t = parseClock(e.currentTarget.value);
          setWrongTime(t === null);
          if (t !== null) seek(t);
        }}
        class={`${FIELD} tabular w-20 text-right font-mono aria-invalid:border-red`}
      />
      <span class="tabular font-mono">/ {clock(demo()?.report.end ?? 0)}</span>

      <select
        aria-label="Speed"
        title="Speed (up and down keys)"
        value={speed()}
        onChange={(e) => setSpeed(Number(e.currentTarget.value))}
        class={FIELD}
      >
        <For each={SPEEDS}>{(s) => <option value={s}>{s}x</option>}</For>
      </select>

      <span class="ml-auto flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          title="The clip starts here (I)"
          onClick={() => markClip('from')}
          class={BUTTON}
        >
          Clip start
        </button>
        <button
          type="button"
          title="The clip ends here (O)"
          onClick={() => markClip('to')}
          class={BUTTON}
        >
          Clip end
        </button>
        <Show when={hasClip()}>
          <span class="tabular font-mono text-text-1">
            {clip().from === null ? 'start' : clock(clip().from ?? 0, true)} -{' '}
            {clip().to === null ? 'end' : clock(clip().to ?? 0, true)}
          </span>
          <button
            type="button"
            title="Forget the clip (X)"
            onClick={() => setClip({ from: null, to: null })}
            class={BUTTON}
          >
            Clear
          </button>
        </Show>
        <Toggle
          label="Loop"
          title="Play the clip again and again (L)"
          value={loop()}
          onChange={setLoop}
        />
        <button type="button" title="Keys of this page (?)" onClick={props.onHelp} class={BUTTON}>
          Shortcuts
        </button>
      </span>
    </div>
  );
}
